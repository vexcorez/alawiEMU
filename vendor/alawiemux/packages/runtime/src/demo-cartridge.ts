import { INPUT_BIT, type SystemId } from '@alawiemux/types';
import type { CoreExecutionInstance } from './libretro-abi';

// Fixed guest RAM layout for built-in Signal Test cartridge (64KB linear space):
// 0x0010 (u16): Player X [8..151]
// 0x0012 (u16): Player Y [24..143]
// 0x0014 (u16): Score / Signal Lock Counter
// 0x0016 (u8):  Integrity / Lives (default 3)
// 0x0018 (u32): Frame Counter
// 0x0020 (u8):  Synth Waveform Mode (0=Pulse, 1=Triangle, 2=Saw)
// 0x0024 (u16): Active Synth Frequency Hz
// 0x0030 (u16): Beacon X
// 0x0032 (u16): Beacon Y
// 0x0100 (96B): 6-slot Pokemon-compatible party struct for Soul Link live inspection
export const DEMO_RAM_ADDR = {
  PLAYER_X: 0x0010,
  PLAYER_Y: 0x0012,
  SCORE: 0x0014,
  LIVES: 0x0016,
  FRAME_COUNT: 0x0018,
  WAVEFORM: 0x0020,
  SYNTH_FREQ: 0x0024,
  BEACON_X: 0x0030,
  BEACON_Y: 0x0032,
  PARTY_BASE: 0x0100,
} as const;

const WIDTH = 160;
const HEIGHT = 160;
const SAMPLE_RATE = 48_000;
const SAMPLES_PER_FRAME = 800;

export function createBuiltInDemoCartridge(): Uint8Array {
  // 192KB cartridge spans 3 VFS 64KB pages so demand paging and LRU telemetry are real.
  const bytes = new Uint8Array(196_608);
  // Valid WebAssembly binary magic + version 1 (\0asm\x01\0\0\0)
  bytes.set([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00], 0);
  const titleBytes = new TextEncoder().encode('ALAWIEMUX SIGNAL TEST');
  bytes.set(titleBytes, 16);
  for (let i = 64; i < bytes.byteLength; i += 1) {
    bytes[i] = ((i * 13) ^ (i >>> 8)) & 0xff;
  }
  return bytes;
}

export class SignalTestCore implements CoreExecutionInstance {
  readonly systemId: SystemId;
  readonly width = WIDTH;
  readonly height = HEIGHT;
  readonly targetHz = 60;
  readonly ram = new Uint8Array(65_536);
  readonly sram = new Uint8Array(8_192);
  readonly framebuffer = new Uint8ClampedArray(WIDTH * HEIGHT * 4);

  private readonly ramView: DataView;
  private readonly sramView: DataView;
  private readonly audioScratch = new Float32Array(SAMPLES_PER_FRAME * 2);
  private sramDirty = false;
  private synthPhase = 0;
  private toneTimer = 0;
  private prevInputMask = 0;

  constructor(systemId: SystemId = 'wasm4') {
    this.systemId = systemId;
    this.ramView = new DataView(this.ram.buffer);
    this.sramView = new DataView(this.sram.buffer);
    this.reset();
  }

  reset(): void {
    this.ram.fill(0);
    this.ramView.setUint16(DEMO_RAM_ADDR.PLAYER_X, 80, true);
    this.ramView.setUint16(DEMO_RAM_ADDR.PLAYER_Y, 84, true);
    this.ramView.setUint16(DEMO_RAM_ADDR.SCORE, 0, true);
    this.ram[DEMO_RAM_ADDR.LIVES] = 3;
    this.ramView.setUint32(DEMO_RAM_ADDR.FRAME_COUNT, 0, true);
    this.ram[DEMO_RAM_ADDR.WAVEFORM] = 0;
    this.ramView.setUint16(DEMO_RAM_ADDR.SYNTH_FREQ, 440, true);
    this.ramView.setUint16(DEMO_RAM_ADDR.BEACON_X, 122, true);
    this.ramView.setUint16(DEMO_RAM_ADDR.BEACON_Y, 52, true);

    // Seed 3 initial demo party entries at 0x0100 (16 bytes each) for Soul Link inspection.
    const partySeed: ReadonlyArray<readonly [number, number, number, number]> = [
      [25, 18, 42, 42],
      [6, 36, 108, 108],
      [131, 24, 96, 96],
    ];
    for (let i = 0; i < partySeed.length; i += 1) {
      const entry = partySeed[i];
      if (entry === undefined) continue;
      const base = DEMO_RAM_ADDR.PARTY_BASE + i * 16;
      this.ramView.setUint16(base, entry[0], true);
      this.ram[base + 2] = entry[1];
      this.ramView.setUint16(base + 4, entry[2], true);
      this.ramView.setUint16(base + 6, entry[3], true);
      this.ram[base + 8] = 0;
    }

    this.synthPhase = 0;
    this.toneTimer = 0;
    this.prevInputMask = 0;
    this.renderFrame(0);
  }

  stepFrame(inputMask: number, touchActive: boolean, touchX: number, touchY: number): Float32Array {
    const frame = (this.ramView.getUint32(DEMO_RAM_ADDR.FRAME_COUNT, true) + 1) >>> 0;
    this.ramView.setUint32(DEMO_RAM_ADDR.FRAME_COUNT, frame, true);

    let px = this.ramView.getUint16(DEMO_RAM_ADDR.PLAYER_X, true);
    let py = this.ramView.getUint16(DEMO_RAM_ADDR.PLAYER_Y, true);
    const speed = (inputMask & INPUT_BIT.B) !== 0 ? 3 : 2;

    if ((inputMask & INPUT_BIT.LEFT) !== 0) px -= speed;
    if ((inputMask & INPUT_BIT.RIGHT) !== 0) px += speed;
    if ((inputMask & INPUT_BIT.UP) !== 0) py -= speed;
    if ((inputMask & INPUT_BIT.DOWN) !== 0) py += speed;

    if (touchActive) {
      const tx = Math.round(touchX * (WIDTH - 16) + 8);
      const ty = Math.round(touchY * (HEIGHT - 36) + 22);
      px += Math.sign(tx - px) * Math.min(3, Math.abs(tx - px));
      py += Math.sign(ty - py) * Math.min(3, Math.abs(ty - py));
    }

    px = Math.max(8, Math.min(WIDTH - 9, px));
    py = Math.max(22, Math.min(HEIGHT - 17, py));
    this.ramView.setUint16(DEMO_RAM_ADDR.PLAYER_X, px, true);
    this.ramView.setUint16(DEMO_RAM_ADDR.PLAYER_Y, py, true);

    const risingEdge = inputMask & ~this.prevInputMask;
    if ((risingEdge & INPUT_BIT.A) !== 0) {
      const nextWave = ((this.ram[DEMO_RAM_ADDR.WAVEFORM] ?? 0) + 1) % 3;
      this.ram[DEMO_RAM_ADDR.WAVEFORM] = nextWave;
      this.ramView.setUint16(DEMO_RAM_ADDR.SYNTH_FREQ, 330 + nextWave * 110, true);
      this.toneTimer = 14;
    }
    if ((risingEdge & INPUT_BIT.SELECT) !== 0) {
      // Simulate party damage tick on Select so Soul Link HP watcher responds live.
      const hpAddr = DEMO_RAM_ADDR.PARTY_BASE + 4;
      const curHp = this.ramView.getUint16(hpAddr, true);
      const nextHp = curHp > 8 ? curHp - 8 : 0;
      this.ramView.setUint16(hpAddr, nextHp, true);
      this.toneTimer = 10;
    }

    const bx = this.ramView.getUint16(DEMO_RAM_ADDR.BEACON_X, true);
    const by = this.ramView.getUint16(DEMO_RAM_ADDR.BEACON_Y, true);
    if (Math.abs(px - bx) <= 8 && Math.abs(py - by) <= 8) {
      const score = (this.ramView.getUint16(DEMO_RAM_ADDR.SCORE, true) + 10) & 0xffff;
      this.ramView.setUint16(DEMO_RAM_ADDR.SCORE, score, true);
      const nextBx = 16 + ((frame * 37 + score * 13) % (WIDTH - 32));
      const nextBy = 28 + ((frame * 53 + score * 7) % (HEIGHT - 52));
      this.ramView.setUint16(DEMO_RAM_ADDR.BEACON_X, nextBx, true);
      this.ramView.setUint16(DEMO_RAM_ADDR.BEACON_Y, nextBy, true);
      this.ramView.setUint16(DEMO_RAM_ADDR.SYNTH_FREQ, 660 + (score % 240), true);
      this.toneTimer = 18;

      const prevHigh = this.sramView.getUint16(0, true);
      if (score > prevHigh) {
        this.sramView.setUint16(0, score, true);
        this.sramView.setUint32(4, frame, true);
        this.sramDirty = true;
      }
    }

    this.prevInputMask = inputMask;
    this.renderFrame(inputMask);
    return this.synthesizeAudio();
  }

  serializeState(): Uint8Array {
    const out = new Uint8Array(this.ram.byteLength + this.sram.byteLength + 16);
    const view = new DataView(out.buffer);
    view.setUint32(0, 0x414c5354, false); // ALST magic
    view.setUint32(4, 1, true);
    view.setUint32(8, this.ram.byteLength, true);
    view.setUint32(12, this.sram.byteLength, true);
    out.set(this.ram, 16);
    out.set(this.sram, 16 + this.ram.byteLength);
    return out;
  }

  deserializeState(state: Uint8Array): void {
    if (state.byteLength < 16 + this.ram.byteLength) {
      throw new Error('INVALID_STATE: Save state payload truncated');
    }
    const view = new DataView(state.buffer, state.byteOffset, state.byteLength);
    if (view.getUint32(0, false) !== 0x414c5354) {
      throw new Error('INVALID_STATE: Save state magic mismatch');
    }
    this.ram.set(state.subarray(16, 16 + this.ram.byteLength));
    const sramStart = 16 + this.ram.byteLength;
    const sramLen = Math.min(this.sram.byteLength, state.byteLength - sramStart);
    if (sramLen > 0) {
      this.sram.set(state.subarray(sramStart, sramStart + sramLen));
    }
    this.renderFrame(0);
  }

  isSramDirty(): boolean {
    return this.sramDirty;
  }

  clearSramDirty(): void {
    this.sramDirty = false;
  }

  private renderFrame(inputMask: number): void {
    const fb = this.framebuffer;
    const frame = this.ramView.getUint32(DEMO_RAM_ADDR.FRAME_COUNT, true);
    const px = this.ramView.getUint16(DEMO_RAM_ADDR.PLAYER_X, true);
    const py = this.ramView.getUint16(DEMO_RAM_ADDR.PLAYER_Y, true);
    const bx = this.ramView.getUint16(DEMO_RAM_ADDR.BEACON_X, true);
    const by = this.ramView.getUint16(DEMO_RAM_ADDR.BEACON_Y, true);
    const score = this.ramView.getUint16(DEMO_RAM_ADDR.SCORE, true);
    const lives = this.ram[DEMO_RAM_ADDR.LIVES] ?? 0;
    const wave = this.ram[DEMO_RAM_ADDR.WAVEFORM] ?? 0;

    for (let y = 0; y < HEIGHT; y += 1) {
      const isGridY = y >= 16 && y <= 146 && y % 16 === 0;
      for (let x = 0; x < WIDTH; x += 1) {
        const idx = (y * WIDTH + x) * 4;
        const isGridX = x % 16 === 0;
        let r = 11;
        let g = 14;
        let b = 19;

        if (y < 16 || y > 146) {
          r = 18;
          g = 22;
          b = 29;
        } else if (isGridX || isGridY) {
          r = 24;
          g = 31;
          b = 42;
        }

        fb[idx] = r;
        fb[idx + 1] = g;
        fb[idx + 2] = b;
        fb[idx + 3] = 255;
      }
    }

    this.drawHLine(0, WIDTH - 1, 16, 44, 56, 74);
    this.drawHLine(0, WIDTH - 1, 146, 44, 56, 74);

    const freqScale = 0.09 + wave * 0.05;
    for (let x = 4; x < WIDTH - 4; x += 1) {
      const phase = x * freqScale + frame * 0.14;
      let sample = Math.sin(phase);
      if (wave === 0) sample = sample >= 0 ? 0.72 : -0.72;
      else if (wave === 2) sample = ((phase / Math.PI) % 2) - 1;
      const wy = Math.round(82 + sample * (this.toneTimer > 0 ? 18 : 9));
      this.setPixel(x, wy, 16, 185, 129);
      this.setPixel(x, wy + 1, 12, 92, 68);
    }

    const pulse = (frame >> 3) & 1;
    const br = pulse === 0 ? 245 : 251;
    const bg = pulse === 0 ? 158 : 191;
    const bb = pulse === 0 ? 11 : 36;
    this.drawRect(bx - 3, by - 3, 7, 7, br, bg, bb);
    this.drawRect(bx - 1, by - 1, 3, 3, 11, 14, 19);

    this.drawHLine(Math.max(4, px - 10), Math.min(WIDTH - 5, px + 10), py, 56, 189, 248);
    this.drawVLine(px, Math.max(18, py - 10), Math.min(144, py + 10), 56, 189, 248);
    this.drawRect(px - 3, py - 3, 7, 7, 56, 189, 248);
    this.drawRect(px - 1, py - 1, 3, 3, 230, 237, 243);

    const clampedLives = Math.min(8, lives);
    for (let i = 0; i < clampedLives; i += 1) {
      this.drawRect(6 + i * 8, 5, 5, 6, 16, 185, 129);
    }
    const scoreBars = Math.min(16, Math.floor(score / 10));
    for (let i = 0; i < scoreBars; i += 1) {
      this.drawRect(74 + i * 5, 5, 3, 6, 56, 189, 248);
    }

    for (let bit = 0; bit < 12; bit += 1) {
      const pressed = (inputMask & (1 << bit)) !== 0;
      this.drawRect(
        6 + bit * 9,
        150,
        6,
        6,
        pressed ? 56 : 38,
        pressed ? 189 : 46,
        pressed ? 248 : 60
      );
    }

    const tickX = 122 + (frame % 32);
    this.drawRect(tickX, 151, 3, 4, 245, 158, 11);
  }

  private synthesizeAudio(): Float32Array {
    const out = this.audioScratch;
    if (this.toneTimer <= 0) {
      out.fill(0);
      return out;
    }

    const freq = this.ramView.getUint16(DEMO_RAM_ADDR.SYNTH_FREQ, true) || 440;
    const wave = this.ram[DEMO_RAM_ADDR.WAVEFORM] ?? 0;
    const phaseStep = freq / SAMPLE_RATE;
    const amp = Math.min(0.18, this.toneTimer * 0.012);

    for (let i = 0; i < SAMPLES_PER_FRAME; i += 1) {
      this.synthPhase = (this.synthPhase + phaseStep) % 1;
      let sample = 0;
      if (wave === 0) {
        sample = this.synthPhase < 0.5 ? amp : -amp;
      } else if (wave === 1) {
        sample = (4 * Math.abs(this.synthPhase - 0.5) - 1) * amp;
      } else {
        sample = (2 * this.synthPhase - 1) * amp;
      }
      out[i * 2] = sample;
      out[i * 2 + 1] = sample;
    }

    this.toneTimer -= 1;
    return out;
  }

  private setPixel(x: number, y: number, r: number, g: number, b: number): void {
    if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return;
    const idx = (y * WIDTH + x) * 4;
    this.framebuffer[idx] = r;
    this.framebuffer[idx + 1] = g;
    this.framebuffer[idx + 2] = b;
    this.framebuffer[idx + 3] = 255;
  }

  private drawRect(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    g: number,
    b: number
  ): void {
    for (let dy = 0; dy < h; dy += 1) {
      for (let dx = 0; dx < w; dx += 1) {
        this.setPixel(x + dx, y + dy, r, g, b);
      }
    }
  }

  private drawHLine(x0: number, x1: number, y: number, r: number, g: number, b: number): void {
    for (let x = x0; x <= x1; x += 1) {
      this.setPixel(x, y, r, g, b);
    }
  }

  private drawVLine(x: number, y0: number, y1: number, r: number, g: number, b: number): void {
    for (let y = y0; y <= y1; y += 1) {
      this.setPixel(x, y, r, g, b);
    }
  }
}
