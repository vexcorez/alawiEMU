<div align="center">

<img src="public/brand/rex-mascot.png" alt="Rex — alawiEMU Mascot" width="96" />

# alawiEMU

**Your games. Your progress. Your people. Everywhere.**

A fast, installable Progressive Web App for multi-system retro gaming, cross-device save continuity, and real-time Couch Play — powered by **[alawiEMUx](https://github.com/vexcorez/alawiEMUx)**.

[![Live Demo](https://img.shields.io/badge/Live-alawiemu.lol-F97316?style=for-the-badge&logo=googlechrome&logoColor=white)](https://www.alawiemu.lol)
[![Systems](https://img.shields.io/badge/Systems-42%20Consoles-22C55E?style=for-the-badge)](docs/assets/benchmark-chart.jpg)
[![PWA](https://img.shields.io/badge/PWA-Installable-0EA5E9?style=for-the-badge)](https://www.alawiemu.lol)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](tsconfig.json)
[![License](https://img.shields.io/badge/License-MIT-zinc?style=for-the-badge)](LICENSE)

<br />

<img src="docs/assets/screenshot-desktop.png" alt="alawiEMU Desktop Hub" width="92%" />

</div>

---

## Why Developers & Players Choose alawiEMU

- **42 Systems, Zero Installs** — Boot cartridges, optical discs, arcade ROM sets, home computers, and fantasy consoles straight in the browser via dual WebAssembly runtimes.
- **Native-Feel Mobile PWA** — Full safe-area notch / Dynamic Island protection, dedicated mobile header, spring-physics bottom tab bar, and responsive touch overlays.
- **Fast Single-Copy Storage** — OPFS-first binary caching eliminates double disk writes and keeps large disc images responsive on phones and laptops.
- **Persistent BIOS & Firmware Vault** — Upload dumps once; SHA-256 verification and automatic boot-time mounting handle Sega CD, 3DO, PC-FX, Amiga, Neo Geo, Atari 5200/Lynx, ColecoVision, and more.
- **Real-Time Multi-Stream Couch Play** — Opt-in WebRTC video streaming with independent P1–P4 controller ports, hardware Gamepad API support, and crowd modifiers.
- **Live RAM Hooks & Soul Link** — Built-in RAM X-Ray scanner and encrypted Pokémon Gen 1–5 party decoding for synchronized challenge runs.
- **Bring-Your-Own-Backend Friendly** — Ships with a clean Express API server for local self-hosting and optional encrypted cloud synchronization.

---

## Interface Gallery

| Desktop Hub | 42 Supported Consoles | Mobile PWA |
| :---: | :---: | :---: |
| <img src="docs/assets/screenshot-desktop.png" alt="alawiEMU Desktop Hub" width="380" /> | <img src="docs/assets/screenshot-consoles.png" alt="42 Supported Consoles" width="380" /> | <img src="docs/assets/screenshot-mobile.png" alt="alawiEMU Mobile PWA" width="180" /> |

---

## Runtime Architecture (`alawiEMUx`)

<div align="center">
  <img src="docs/assets/architecture-flowchart.jpg" alt="alawiEMU × alawiEMUx Runtime Architecture" width="100%" />
</div>

### How It Works Under the Hood

1. **ROM Drop & Archive Inspector** (`src/workers/romWorker.ts`, `@alawiemux/vfs`)
   - Off-thread magic-byte inspection detects NES, SNES/SMC, GB/GBC/GBA, N64 (auto `.z64`/`.v64`/`.n64` endian normalization), NDS, 3DS, Sega Genesis/32X/CD/Saturn, PS1, PSP, 3DO, PC-FX, Atari 7800/Lynx, Neo Geo, and DOS archives.
   - Smart ZIP handling preserves MAME/CPS/Neo Geo arcade chip sets intact while automatically routing DOS archives and rewriting `.cue`/`.m3u` disc references.
   - Unified SHA-256 fingerprinting (`full` for ≤ 16 MB, `head + mid + tail + size` for large disc images) prevents hash collisions across ROM hacks and multi-disc games.
2. **Dual WASM Runtime Router** (`@alawiemux/runtime`)
   - **`LibretroWasmHost`** powers classic cartridge, handheld, arcade, and 16-bit cores with `L2`/`R2`/`L3`/`R3` mapping, live volume gain control, and multi-disc tray commands (`Eject / Prev / Next`).
   - **`EjsWasmHost`** powers 3D and threaded cores with `COOP`/`COEP` `SharedArrayBuffer` isolation, NDS touchscreen forwarding, true 2-stick analog axes (`-32767..32767`), N64 C-buttons, and computer keyboard passthrough.
3. **OPFS Virtual FS & Persistent BIOS Vault** (`src/lib/biosVault.ts`, `src/lib/localDb.ts`)
   - Stores ROM binaries once in OPFS (with automatic IndexedDB fallback for older browsers) and auto-mounts user-provided firmware before every boot.
4. **Fluid Motion & Hardware-Aware Rendering** (`src/components/MotionPrimitives.tsx`, `src/styles/tokens.css`)
   - Spring-driven navigation pills, staggered reveals, and tactile hover/tap micro-interactions automatically disable under **Low-End Safe** mode or `prefers-reduced-motion`.

---

## Benchmarks & Web Emulator Comparison

<div align="center">
  <img src="docs/assets/benchmark-chart.jpg" alt="Supported Systems Comparison — Browser Emulation Platforms" width="100%" />
</div>

### Feature Comparison vs. Popular Web Emulators

| Capability | **alawiEMU** (`alawiEMUx`) | RetroArch Web | EmulatorJS | WebRcade | Afterplay.io | Eclipse |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Built-in Systems** | **42** | 38 | 31 | 21 | 14 | 7 |
| **Threaded WASM (`COOP`/`COEP`)** | ✅ PSP, DOS | ⚠️ Manual | ✅ Partial | ❌ | ⚠️ Paid tier | ❌ |
| **Single-Copy OPFS ROM Cache** | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Persistent BIOS Vault w/ SHA-256** | ✅ | ⚠️ Manual FS | ❌ | ⚠️ Feed URL | ❌ | ❌ |
| **Magic-Byte Auto-Detection + Override** | ✅ | ⚠️ Manual core | ⚠️ Extension | ⚠️ Feed config | ⚠️ Extension | ⚠️ Extension |
| **Multi-Disc `.cue`/`.m3u` Tray Swap** | ✅ | ✅ | ⚠️ Limited | ⚠️ Limited | ⚠️ Limited | ❌ |
| **NDS Touch + Dual Analog Axes** | ✅ | ✅ | ✅ | ⚠️ Limited | ✅ | ❌ |
| **WebRTC Multi-Stream Couch Play** | ✅ P1–P4 | ⚠️ Relay | ⚠️ Limited | ❌ | ❌ | ❌ |
| **Live RAM X-Ray & Soul Link Hooks** | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Native-Safe Mobile PWA** | ✅ | ⚠️ Dated UI | ⚠️ Basic | ⚠️ TV-first | ✅ | ✅ |
| **Open Source (MIT)** | ✅ | ✅ GPL | ✅ GPL | ✅ Apache | ❌ Closed | ⚠️ Custom |

### Measured Engine Benchmarks

Measured locally with `npm run bench` — **Node v24.14.1 (`win32/x64`)**:

| Benchmark | Workload | Elapsed | Throughput |
| :--- | :--- | ---: | :--- |
| **ROM Header Detection** (10 systems) | 10,000 scans | **22.06 ms** | `2.21 µs/ROM` (**453,266 ROMs/s**) |
| **N64 Endianness Swap** (`.v64 → .z64`) | 32 MB ROM | **53.59 ms** | **597 MB/s** |
| **8 MB Chunk Split + Reassembly** | 64 MB (8 chunks) | **22.46 ms** | **2,850 MB/s** |
| **Save-State Fast Checksum** | 4 MB state | **17.14 ms** | **233 MB/s** |
| **Multi-Format Cheat Validation** | 10,000 codes | **17.91 ms** | **558,431 codes/s** |

Reproduce anytime with:

```bash
npm run bench
```

---

## Supported Systems & Performance Matrix (42 Consoles)

| Category | System | ID | Performance Rating | BIOS | Special Features |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Nintendo** | NES / Famicom | `nes` | 🟢 60 FPS Native | Optional (`disksys.rom`) | Game Genie, Rewind, Instant States |
| | Super Nintendo | `snes` | 🟢 60 FPS Native | HLE | LoROM/HiROM + SMC Header Support |
| | Game Boy | `gb` | 🟢 60 FPS Native | Optional (`gb_bios.bin`) | DMG LCD Filter, Soul Link RAM |
| | Game Boy Color | `gbc` | 🟢 60 FPS Native | Optional (`gbc_bios.bin`) | Color LCD, Soul Link RAM |
| | Game Boy Advance | `gba` | 🟢 60 FPS Native | Optional (`gba_bios.bin`) | mGBA Speed, Soul Link RAM |
| | Virtual Boy | `vb` | 🟢 50 FPS Native | HLE | Classic Red/Black Display |
| | Nintendo 64 | `n64` | 🟡 Full Speed | HLE | Auto `.z64/.v64/.n64`, Analog + C-Buttons |
| | Nintendo DS | `nds` | 🟡 Full Speed | Optional (`bios7/9.bin`) | Dual Screen + Touch Pointer |
| | Game & Watch | `gw` | 🟢 60 FPS Native | HLE | Ultra-light LCD |
| | Nintendo 3DS | `3ds` | ⚪ Advisory | — | Library & Metadata Ready |
| | Pokémon Mini | `pokemini` | ⚪ Advisory | — | Library & Metadata Ready |
| **Sega** | Master System | `sms` | 🟢 60 FPS Native | HLE | Rewind, Instant States |
| | Genesis / Mega Drive | `md` | 🟢 60 FPS Native | HLE | 6-Button Fight Pad |
| | Game Gear | `gg` | 🟢 60 FPS Native | HLE | Handheld LCD Filter |
| | Sega CD / Mega-CD | `segacd` | 🟡 Full Speed | Required (`bios_CD_U.bin`) | Multi-Disc `.cue`/`.m3u` |
| | Sega 32X | `sega32x` | 🟡 Full Speed | HLE | 6-Button Support |
| | Sega Saturn | `saturn` | 🟠 Demanding | Optional (`saturn_bios.bin`) | Multi-Disc `.cue`/`.m3u` |
| **Sony** | PlayStation 1 | `psx` | 🟡 Full Speed | Optional (`scph5501.bin`) | Multi-Disc Tray, Analog, `.pbp`/`.chd` |
| | PlayStation Portable | `psp` | 🟠 Threaded WASM | HLE | `SharedArrayBuffer`, Analog, CWCheat |
| **Atari** | Atari 2600 | `a2600` | 🟢 60 FPS Native | HLE | Instant Boot |
| | Atari 5200 | `a5200` | 🟢 60 FPS Native | Required (`5200.rom`) | Instant Boot |
| | Atari 7800 | `a7800` | 🟢 60 FPS Native | HLE | Header Detection |
| | Atari Lynx | `lynx` | 🟢 60 FPS Native | Required (`lynxboot.img`) | Color Handheld |
| | Atari Jaguar | `jaguar` | 🟠 Demanding | HLE | 64-bit Cartridge |
| **Arcade** | Capcom CPS-1 | `arcade_cps1` | 🟢 60 FPS Native | HLE | Safe `.zip` ROM Sets |
| | Capcom CPS-2 | `arcade_cps2` | 🟢 60 FPS Native | HLE | 6-Button Fight Pad |
| | SNK Neo Geo MVS/AES | `arcade_neogeo` | 🟡 Full Speed | Required (`neogeo.zip`) | `.zip` & `.neo` Support |
| | MAME 2003-Plus | `arcade_mame` | 🟡 Full Speed | HLE | Broad Classic Arcade |
| **Handhelds & Classic** | PC Engine / TG-16 | `pce` | 🟢 60 FPS Native | Optional (`syscard3.pce`) | HuCard & CD Support |
| | NEC PC-FX | `pcfx` | 🟠 Demanding | Required (`pcfx.rom`) | Disc Header Detection |
| | Neo Geo Pocket / Color | `ngp` | 🟢 60 FPS Native | HLE | Crisp Pocket Display |
| | WonderSwan / Color | `wswan` | 🟢 75 FPS Native | HLE | High-Refresh Handheld |
| | 3DO Interactive | `3do` | 🟠 Demanding | Required (`panafz1.bin`) | Opera Disc Header |
| | ColecoVision | `coleco` | 🟢 60 FPS Native | Required (`colecovision.rom`) | Instant Boot |
| **Computers** | MS-DOS (DOSBox Pure) | `dos` | 🟠 Threaded WASM | HLE | Keyboard/Mouse + `.zip`/`.dosz` |
| | Commodore 64 | `c64` | 🟢 50 FPS Native | HLE | Keyboard Passthrough |
| | Commodore 128 | `c128` | 🟢 50 FPS Native | HLE | Keyboard Passthrough |
| | Commodore Amiga | `amiga` | 🟡 Full Speed | Required (`kick34005.A500`) | Keyboard + `.adf`/`.hdf` |
| | MSX / MSX2 | `msx` | 🟢 60 FPS Native | HLE | Keyboard + `.mx1`/`.mx2`/`.dsk` |
| | Sinclair ZX Spectrum | `zxspectrum` | 🟢 50 FPS Native | HLE | Keyboard + Tape/Snapshots |
| **Fantasy** | TIC-80 | `tic80` | 🟢 60 FPS Native | HLE | Instant Homebrew Boot |
| | WASM-4 | `wasm4` | 🟢 60 FPS Native | HLE | Native `.wasm`/`.w4` Carts |

---

## Project Structure

```text
alawiEMU/
├── api/                     # Serverless API entrypoint
├── docs/assets/             # README screenshots, flowchart & benchmark visuals
├── public/brand/            # Rex mascot & PWA icon assets
├── scripts/
│   └── benchmark.ts         # Reproducible engine benchmark suite
├── src/
│   ├── components/          # Views, AppShell, EmulatorStage, Settings, GameDetail
│   │   └── reactbits/       # Interactive motion components
│   ├── lib/                 # BIOS vault, ROM detection, OPFS/IDB sync, WebRTC, cheats
│   ├── server/              # Express API server & unit tests
│   ├── styles/              # Design tokens, surfaces & ambient motion
│   └── workers/             # Off-thread ROM inspector & SHA-256 hasher
├── vendor/alawiemux/        # Bundled alawiEMUx SDK, dual WASM runtime, VFS & plugins
├── server.ts                # Local development & production HTTP server
└── vite.config.ts           # Vite 8, PWA manifest, aliases & COOP/COEP headers
```

---

## Tech Stack & Dependencies

| Layer | Packages |
| :--- | :--- |
| **UI & Styling** | `react` `^19.0.1`, `react-dom` `^19.0.1`, `tailwindcss` `^4.3.3`, `@tailwindcss/vite` `^4.3.3` |
| **Build & PWA** | `vite` `^8.3.0`, `@vitejs/plugin-react` `^6.1.1`, `vite-plugin-pwa` `^2.0.0`, `esbuild` `^0.28.0` |
| **Emulation & Motion** | `nostalgist` `^0.23.0`, `motion` `^12.23.24`, `gsap` `^3.15.1` |
| **Icons** | `lucide-react` `^0.546.0`, `@hugeicons/react` `^1.1.10`, `@hugeicons/core-free-icons` `^4.4.0` |
| **API & Tooling** | `express` `^4.21.2`, `dotenv` `^17.2.3`, `typescript` `^7.0.2`, `tsx` `^4.21.0` |

---

## Local Development

```bash
# 1. Install dependencies
npm install --legacy-peer-deps

# 2. Create local environment file (optional for offline play)
cp .env.example .env

# 3. Run dev server
npm run dev
```

### Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start local development server with API middleware |
| `npm run lint` | Run strict TypeScript typechecking (`tsc --noEmit`) |
| `npm test` | Run unit & API integration tests (`tsx --test`) |
| `npm run bench` | Run the reproducible engine benchmark suite |
| `npm run build` | Build production SPA & PWA bundle into `dist/` |
| `npm start` | Serve production build via Express |

> **WebRTC Relay (Optional):** Set `VITE_TURN_URL`, `VITE_TURN_USERNAME`, and `VITE_TURN_CREDENTIAL` in `.env` to enable TURN fallback for Couch Play on strict NAT / cellular networks.

---

## Bring-Your-Own-ROM (BYOR) & Privacy

alawiEMU does **not** host, bundle, link to, or distribute copyrighted commercial ROMs or proprietary console BIOS images. Users supply personal hardware dumps or openly licensed homebrew files. ROMs, saves, and BIOS files remain strictly private to the user's device and account.

---

## Attribution & License

<div align="center">

<img src="public/brand/rex-mascot.png" alt="Rex" width="44" />

Built by **Ali ([vexcorez](https://github.com/vexcorez))** · Powered by **[alawiEMUx](https://github.com/vexcorez/alawiEMUx)**

Licensed under the **[MIT License](LICENSE)**. Upstream emulation cores loaded at runtime remain under their respective licenses (GPL, MIT, MPL-2.0).

</div>
