import type { WatermarkMode } from '@alawiemux/types';

// 5x7 crisp bitmap font glyphs for native in-canvas AlawiEMUx boot splash and watermark.
const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

const BRAND_TEXT = 'ALAWIEMUX';
const BOOT_SPLASH_MS = 1500;

function blendPixel(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  alpha: number
): void {
  if (x < 0 || y < 0 || x >= width || y >= height || alpha <= 0) return;
  const idx = (y * width + x) * 4;
  const inv = 1 - alpha;
  rgba[idx] = Math.round((rgba[idx] ?? 0) * inv + r * alpha);
  rgba[idx + 1] = Math.round((rgba[idx + 1] ?? 0) * inv + g * alpha);
  rgba[idx + 2] = Math.round((rgba[idx + 2] ?? 0) * inv + b * alpha);
  rgba[idx + 3] = 255;
}

function drawRect(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  x0: number,
  y0: number,
  rectW: number,
  rectH: number,
  r: number,
  g: number,
  b: number,
  alpha: number
): void {
  const xEnd = Math.min(width, Math.round(x0 + rectW));
  const yEnd = Math.min(height, Math.round(y0 + rectH));
  const xStart = Math.max(0, Math.round(x0));
  const yStart = Math.max(0, Math.round(y0));
  for (let y = yStart; y < yEnd; y += 1) {
    for (let x = xStart; x < xEnd; x += 1) {
      blendPixel(rgba, width, height, x, y, r, g, b, alpha);
    }
  }
}

function drawBitmapText(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  text: string,
  originX: number,
  originY: number,
  scale: number,
  r: number,
  g: number,
  b: number,
  alpha: number
): void {
  const upper = text.toUpperCase();
  const advance = 6 * scale;
  for (let c = 0; c < upper.length; c += 1) {
    const glyph = GLYPHS[upper[c] ?? ' '];
    if (glyph === undefined) continue;
    const gx = originX + c * advance;
    for (let row = 0; row < glyph.length; row += 1) {
      const line = glyph[row] ?? '';
      for (let col = 0; col < line.length; col += 1) {
        if (line[col] === '1') {
          drawRect(
            rgba,
            width,
            height,
            gx + col * scale,
            originY + row * scale,
            scale,
            scale,
            r,
            g,
            b,
            alpha
          );
        }
      }
    }
  }
}

export class CanvasBrandingCompositor {
  private mode: WatermarkMode;
  private bootStartedAtMs: number | null = null;
  private scratch: Uint8ClampedArray | null = null;

  constructor(mode: WatermarkMode = 'boot-only') {
    this.mode = mode;
  }

  setMode(mode: WatermarkMode): void {
    this.mode = mode;
  }

  triggerBootSplash(nowMs: number = performance.now()): void {
    this.bootStartedAtMs = nowMs;
  }

  composite(
    sourceRgba: Uint8ClampedArray,
    width: number,
    height: number,
    nowMs: number = performance.now()
  ): Uint8ClampedArray {
    if (this.mode === 'hidden') {
      return sourceRgba;
    }

    const bootElapsed = this.bootStartedAtMs !== null ? nowMs - this.bootStartedAtMs : Infinity;
    const inBootSplash = bootElapsed >= 0 && bootElapsed < BOOT_SPLASH_MS;
    const showCornerBadge = this.mode === 'always' && !inBootSplash;

    if (!inBootSplash && !showCornerBadge) {
      return sourceRgba;
    }

    if (this.scratch === null || this.scratch.byteLength !== sourceRgba.byteLength) {
      this.scratch = new Uint8ClampedArray(sourceRgba.byteLength);
    }
    this.scratch.set(sourceRgba);

    if (inBootSplash) {
      const fade =
        bootElapsed < 160
          ? bootElapsed / 160
          : bootElapsed > BOOT_SPLASH_MS - 300
            ? Math.max(0, (BOOT_SPLASH_MS - bootElapsed) / 300)
            : 1;
      const scale = Math.max(1, Math.floor(width / 120));
      const textW = BRAND_TEXT.length * 6 * scale - scale;
      const textH = 7 * scale;
      const padX = Math.max(6, scale * 6);
      const padY = Math.max(4, scale * 4);
      const boxW = textW + padX * 2;
      const boxH = textH + padY * 2 + scale * 2;
      const boxX = Math.floor((width - boxW) / 2);
      const boxY = Math.floor((height - boxH) / 2);

      drawRect(this.scratch, width, height, boxX, boxY, boxW, boxH, 11, 13, 16, 0.88 * fade);
      drawRect(this.scratch, width, height, boxX, boxY, boxW, 1, 56, 189, 248, 0.85 * fade);
      drawRect(this.scratch, width, height, boxX, boxY + boxH - 1, boxW, 1, 34, 40, 52, 0.9 * fade);
      drawBitmapText(
        this.scratch,
        width,
        height,
        BRAND_TEXT,
        boxX + padX,
        boxY + padY,
        scale,
        230,
        237,
        243,
        0.96 * fade
      );
      const barW = Math.max(
        2,
        Math.floor((boxW - padX * 2) * Math.min(1, bootElapsed / BOOT_SPLASH_MS))
      );
      drawRect(
        this.scratch,
        width,
        height,
        boxX + padX,
        boxY + boxH - padY + scale,
        barW,
        Math.max(1, scale),
        56,
        189,
        248,
        0.9 * fade
      );
      return this.scratch;
    }

    const scale = 1;
    const textW = BRAND_TEXT.length * 6 * scale - 1;
    const padX = 4;
    const padY = 3;
    const boxW = textW + padX * 2;
    const boxH = 7 + padY * 2;
    const boxX = Math.max(2, width - boxW - 4);
    const boxY = Math.max(2, height - boxH - 4);
    drawRect(this.scratch, width, height, boxX, boxY, boxW, boxH, 11, 13, 16, 0.55);
    drawBitmapText(
      this.scratch,
      width,
      height,
      BRAND_TEXT,
      boxX + padX,
      boxY + padY,
      scale,
      230,
      237,
      243,
      0.72
    );
    return this.scratch;
  }
}
