<div align="center">

# alawiEMU

**Cloud-native, multi-system retro gaming platform and installable Progressive Web App.**

Powered by **[alawiEMUx](https://github.com/vexcorez/alawiEMUx)** — an open-source WebAssembly emulation engine and embeddable player SDK.

![Version](https://img.shields.io/badge/version-0.1.0--beta.1-F97316?style=flat-square)
![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-7.0-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8.3-646CFF?style=flat-square&logo=vite&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind_CSS-4.3-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-Ready-22C55E?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-zinc?style=flat-square)

[Live Platform](https://www.alawiemu.lol) · [Engine SDK (`alawiEMUx`)](https://github.com/vexcorez/alawiEMUx) · [Schema Setup](supabase/schema.sql) · [License](LICENSE)

</div>

> **Early Beta (`0.1.0-beta.1`):** alawiEMU and the bundled `alawiEMUx` runtime are under active development. Back up critical in-game saves periodically using Save Vault export tools.

---

## Table of Contents

- [Platform Overview](#platform-overview)
- [System Architecture](#system-architecture)
- [Core Engineering Capabilities](#core-engineering-capabilities)
- [Supported Systems (42 Consoles)](#supported-systems-42-consoles)
- [Project Structure](#project-structure)
- [Tech Stack & Dependencies](#tech-stack--dependencies)
- [Environment Variables](#environment-variables)
- [Local Development & Verification](#local-development--verification)
- [Database & Storage Architecture](#database--storage-architecture)
- [Production Deployment (Vercel)](#production-deployment-vercel)
- [Security, Privacy & BYOR Policy](#security-privacy--byor-policy)
- [Attribution & License](#attribution--license)

---

## Platform Overview

**alawiEMU** unifies browser-based multi-system emulation, cross-device save synchronization, social progression, and real-time multiplayer inside a responsive, mobile-first PWA:

- **42-System WebAssembly Emulation** across Nintendo, Sega, Sony, Atari, Arcade, Home Computers, Handhelds, and Fantasy Consoles.
- **Persistent BIOS & Firmware Vault** stored locally in IndexedDB with SHA-256 verification and automatic boot-time mounting.
- **OPFS-First Virtual Filesystem** with single-copy disk storage (IndexedDB fallback) and parallel 8 MB chunked cloud ROM transfers.
- **Cross-Device Cloud Save Vault** supporting battery SRAM, versioned Save States, automatic backups, conflict resolution, and thumbnails.
- **WebRTC Multi-Stream Couch Play** with opt-in video streaming, P1–P4 controller port forwarding, crowd modifiers, and optional TURN relay support.
- **Pokémon Soul Link RAM Hooks** decoding live party state across Generations 1–5 for synchronized co-op runs.
- **Native-Style Mobile PWA** with safe-area notch/Dynamic Island scrims, dedicated mobile header & bottom tab navigation, and spring-physics UI motion gated by low-end/reduced-motion preferences.

---

## System Architecture

```mermaid
flowchart LR
  subgraph Client["Frontend PWA (src/)"]
    UI["React 19 + Tailwind v4 UI<br/>(AppShell, Library, Saves, Party, Settings)"]
    Worker["ROM Inspector Worker<br/>(romWorker.ts)"]
    Motion["Motion & Safe-Area Layer<br/>(MotionPrimitives, tokens.css)"]
  end

  subgraph Engine["alawiEMUx Engine (vendor/alawiemux/)"]
    SDK["AlawiEMUx SDK<br/>(Input, Analog, Touch, Disc Control)"]
    Router["CoreSessionRouter<br/>(Unified Telemetry & Audio/Video API)"]
    RA["LibretroWasmHost<br/>(Nostalgist / RetroArch ZIP Cores)"]
    EJS["EjsWasmHost<br/>(EmulatorJS 7z Cores / Threaded WASM)"]
    VFS["VirtualFileSystem<br/>(ZIP Extractor, Fingerprinter, BIOS Mount)"]
  end

  subgraph Local["Browser Persistence"]
    OPFS["OPFS Cache<br/>(Primary ROM Binaries)"]
    IDB["IndexedDB<br/>(Saves, Cheats, Metadata, BIOS Vault)"]
  end

  subgraph Cloud["Backend & Cloud Infrastructure"]
    API["Express / Vercel Serverless API<br/>(api/index.ts, createApp.ts)"]
    SB["Supabase<br/>(Auth, Postgres, Storage, Realtime)"]
    RTC["WebRTC P2P Mesh<br/>(STUN + Optional TURN)"]
  end

  UI --> Worker
  UI --> SDK
  SDK --> Router
  Router --> RA
  Router --> EJS
  SDK --> VFS
  UI --> OPFS
  UI --> IDB
  UI --> API
  UI --> SB
  UI --> RTC
  API --> SB
```

---

## Core Engineering Capabilities

### Dual WASM Runtime & Cross-Origin Isolation
- **`LibretroWasmHost`** and **`EjsWasmHost`** route each console to the optimal WebAssembly core via `CoreSessionRouter`, sharing tuned audio pacing (`audio_resampler = "cc"`, `audio_latency = 128`, adaptive drift compensation `audio_rate_control_delta = 0.008`), live volume control, viewport resizing, and active-host telemetry.
- **Cross-Origin Isolation (`COOP`/`COEP`)** headers (`same-origin` / `credentialless`) are configured across `vercel.json`, `vite.config.ts`, and `src/server/createApp.ts` to enable `SharedArrayBuffer` for threaded cores (**PSP/PPSSPP**, **DOSBox Pure**) without blocking external fonts, boxart thumbnails, or CDN resources.
- **Heavy-core rewind protection** automatically disables continuous state serialization on demanding cores (`n64`, `nds`, `ps1`, `psp`, `saturn`, `3do`, `jaguar`, `amiga`, `dos`) to maintain smooth frame pacing.

### Unified ROM Detection, Archive Handling & Core Override
- **Magic-byte inspection** (`src/lib/emulatorLogic.ts` & `@alawiemux/vfs` `fingerprinter.ts`) accurately distinguishes optical and cartridge formats before generic ISO9660/raw-CD fallbacks:
  - **Sega CD** (`SEGADISC`/`SEGABOOT`), **Sega Saturn** (`SEGA SEGASATURN`), **3DO** (Opera header), **PC-FX** (`PC-FX:Hu_CD`)
  - **SNES** LoROM/HiROM (including 512-byte SMC copier headers via checksum complement verification)
  - **iNES / NES**, **N64** (`.z64`/`.v64`/`.n64` auto endian normalization), **GB / GBC / GBA / NDS / 3DS**, **Genesis / 32X / SMS / GG**, **PS1 / PSP**, **Atari 7800 / Lynx**, **Neo Geo** (`.neo`), **DOS** (`MZ`)
- **Archive safety** (`zip-rom-extractor.ts`): prevents small `.bin` chip dumps inside MAME/CPS/Neo Geo arcade `.zip` archives from being unpacked as standalone console ROMs, and automatically routes DOS `.zip` archives (containing `.exe`/`.com`/`.bat`/`.dosz`) to `dos`.
- **Unified large-ROM fingerprinting** (`<= 16 MB`: full SHA-256; `> 16 MB`: `head 64 KB + mid 64 KB + tail 64 KB + byteLength`) with a matching `0x9600`-byte main-thread worker fallback.
- **Console Core Override** in `GameDetailView` lets users manually reassign ambiguous `.zip`/`.iso`/`.bin` titles, and `EmulatorStage` honors user-selected `systemId` overrides instead of silently overwriting them.
- **Built-in Demo Cartridges** (`src/lib/demoRoms.ts`) include a valid 32 KB DMG Game Boy homebrew generator fallback so onboarding tests always boot cleanly without relying on external static files.

### Persistent BIOS & Firmware Vault
- Dedicated `alawiemu_bios_v1` IndexedDB store managed in **Settings → BIOS & Firmware Vault** (`src/lib/biosVault.ts`).
- Auto-matches uploaded BIOS dumps by filename or SHA-256 digest (`scph5501.bin`, `bios_CD_U/E/J.bin`, `saturn_bios.bin`, `panafz1.bin`, `pcfx.rom`, `syscard3.pce`, `disksys.rom`, `5200.rom`, `lynxboot.img`, `colecovision.rom`, `neogeo.zip`, `kick34005.A500`, `bios7/9.bin`, `firmware.bin`, `gb/gbc/gba_bios.bin`).
- Automatically mounts all stored BIOS files on core boot and displays live per-system BIOS status inside the emulator settings popover.

### Complete Input, Multi-Disc & Cheat Support
- **NDS Touchscreen**: normalized pointer/touch events forwarded directly to DeSmuME.
- **Analog & Extended Controls**: true 2-stick analog axis forwarding (`-32767..32767`) with deadzone filtering, `L2`/`R2`/`L3`/`R3` mapping on `LibretroWasmHost`, and N64 **C-Down** (`KeyK` / `R3`).
- **Home Computer Keyboard Passthrough**: automatically enabled for DOS, C64, C128, Amiga, MSX, and ZX Spectrum with a live on/off toggle in the player HUD.
- **Multi-Disc Tray Controls**: `.m3u` and `.cue` + companion `.bin` support with **Eject / Prev / Next** disc controls for optical consoles.
- **Expanded Cheats & Save Metadata**: validates multi-line `+`-joined RetroArch cheats, Action Replay, GameShark, CWCheat, and Game Genie (`XXXX-XXXX`, `SXIOPO`, `00F-12A-E69`), with cloud `code_value` limit raised to `2048` characters and optional `coreName` tracking on save states.

---

## Supported Systems (42 Consoles)

| Vendor / Category | Supported Systems |
| :--- | :--- |
| **Nintendo (11)** | NES (`nes`), SNES (`snes`), Game Boy (`gb`), Game Boy Color (`gbc`), Game Boy Advance (`gba`), Virtual Boy (`vb`), Nintendo 64 (`n64`), Nintendo DS (`nds`), Game & Watch (`gw`), Nintendo 3DS (`3ds`), Pokémon Mini (`pokemini`) |
| **Sega (6)** | Master System (`sms`), Genesis / Mega Drive (`md`), Game Gear (`gg`), Sega CD (`segacd`), Sega 32X (`sega32x`), Sega Saturn (`saturn`) |
| **Sony (2)** | PlayStation 1 (`psx`), PlayStation Portable (`psp`) |
| **Atari (5)** | Atari 2600 (`a2600`), Atari 5200 (`a5200`), Atari 7800 (`a7800`), Atari Lynx (`lynx`), Atari Jaguar (`jaguar`) |
| **Arcade (4)** | Capcom CPS-1 (`arcade_cps1`), Capcom CPS-2 (`arcade_cps2`), SNK Neo Geo (`arcade_neogeo`), MAME 2003-Plus (`arcade_mame`) |
| **Handhelds & Classic (6)** | PC Engine / TurboGrafx-16 (`pce`), PC-FX (`pcfx`), Neo Geo Pocket / Color (`ngp`), WonderSwan / Color (`wswan`), 3DO (`3do`), ColecoVision (`coleco`) |
| **Computers (6)** | MS-DOS (`dos`), Commodore 64 (`c64`), Commodore 128 (`c128`), Amiga (`amiga`), MSX / MSX2 (`msx`), Sinclair ZX Spectrum (`zxspectrum`) |
| **Fantasy Consoles (2)** | TIC-80 (`tic80`), WASM-4 (`wasm4`) |

---

## Project Structure

```text
alawiEMU/
├── api/
│   └── index.ts                  # Vercel serverless Express entrypoint
├── public/                       # PWA icons, manifest assets, brand artwork
├── src/
│   ├── components/               # React views, AppShell, EmulatorStage, Settings, GameDetail, etc.
│   │   └── reactbits/            # Interactive animated UI primitives
│   ├── lib/                      # BIOS vault, ROM detection, OPFS/IDB sync, Supabase, WebRTC, cheats
│   ├── server/                   # Express app (createApp.ts), platformStore.ts, API tests
│   ├── styles/                   # Design tokens, liquid-glass surfaces, ambient motion, low-end gating
│   ├── workers/                  # Web Worker ROM header inspector & SHA-256 hasher
│   ├── App.tsx                   # SPA router & workspace orchestration
│   ├── index.css                 # Tailwind v4 entry, PWA safe-area scrims, shader overlays
│   └── main.tsx                  # React bootstrap
├── supabase/
│   └── schema.sql                # Idempotent PostgreSQL & RLS schema guard
├── vendor/
│   └── alawiemux/                # Bundled alawiEMUx monorepo (runtime, sdk, vfs, renderer, audio, ui, plugins)
├── server.ts                     # Local Express + Vite middleware dev/prod server
├── vercel.json                   # Security & COOP/COEP headers, SPA/API rewrites
└── vite.config.ts                # Vite 8, PWA Workbox config, workspace aliases, COOP/COEP dev/preview headers
```

---

## Tech Stack & Dependencies

### Production Dependencies

| Package | Version | Role |
| :--- | :--- | :--- |
| `react` / `react-dom` | `^19.0.1` | Core UI runtime and concurrent rendering |
| `vite` | `^8.3.0` | Build tooling, ES worker bundling, dev server |
| `vite-plugin-pwa` | `^2.0.0` | Service worker generation, Workbox caching, installable PWA manifest |
| `tailwindcss` / `@tailwindcss/vite` | `^4.3.3` | Utility-first styling with CSS-first configuration |
| `@vitejs/plugin-react` | `^6.1.1` | React Fast Refresh and JSX transformation |
| `nostalgist` | `^0.23.0` | RetroArch Emscripten WASM launcher for Libretro ZIP cores |
| `@supabase/supabase-js` | `^2.119.2` | Authentication, PostgreSQL queries, Storage buckets, Realtime Presence/Broadcast |
| `express` | `^4.21.2` | REST API server for local development and Vercel serverless functions |
| `dotenv` | `^17.2.3` | Environment variable loading for the Node server |
| `motion` | `^12.23.24` | Spring-physics transitions, layout pills, and staggered reveals |
| `gsap` | `^3.15.1` | High-precision timeline animations for interactive components |
| `lucide-react` | `^0.546.0` | Primary crisp vector icon set |
| `@hugeicons/react` / `@hugeicons/core-free-icons` | `^1.1.10` / `^4.4.0` | Supplementary UI icon library |

### Development Dependencies

| Package | Version | Role |
| :--- | :--- | :--- |
| `typescript` | `^7.0.2` | Static type checking (`tsc --noEmit`) |
| `tsx` | `^4.21.0` | TypeScript execution for dev server and `node:test` test suites |
| `esbuild` | `^0.28.0` | Fast bundling peer dependency for Vite 8 |
| `tailwindcss` | `^4.3.3` | Styling compiler |
| `@types/express` | `^4.17.21` | Type definitions for Express |
| `@types/node` | `^22.14.0` | Type definitions for Node.js runtime APIs |
| `@types/react` / `@types/react-dom` | `^19.3.0` | Type definitions for React 19 |

---

## Environment Variables

Copy `.env.example` to `.env` for local development, or configure these in your Vercel project settings:

| Variable | Required | Scope | Description |
| :--- | :---: | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Cloud Sync | Public | Supabase project URL (`https://<ref>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Cloud Sync | Public | Supabase publishable / anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server | Private | Server-only admin key used strictly inside Express/Vercel API routes |
| `ALAWIEMU_SESSION_SECRET` | Production | Private | 32+ character random string used to sign server session tokens |
| `PORT` | Optional | Server | Local Express server port (default: `3000`) |
| `VITE_TURN_URL` | Optional | Public | TURN relay URL for WebRTC Couch Play across symmetric NAT / cellular |
| `VITE_TURN_USERNAME` | Optional | Public | TURN server username |
| `VITE_TURN_CREDENTIAL` | Optional | Public | TURN server credential |

> Never commit `.env` or expose `SUPABASE_SERVICE_ROLE_KEY` to client-side code. The `/api/runtime-config` endpoint exposes only the public Supabase URL and publishable key.

---

## Local Development & Verification

```bash
# 1. Install dependencies (legacy-peer-deps recommended for Vite 8 peer tree)
npm install --legacy-peer-deps

# 2. Configure environment variables
cp .env.example .env

# 3. Run the development server (Express API + Vite middleware)
npm run dev
```

### Quality & Verification Scripts

| Command | Description |
| :--- | :--- |
| `npm run lint` | Runs strict TypeScript typechecking (`tsc --noEmit`) |
| `npm test` | Executes all unit and API integration tests via `tsx --test` |
| `npm run build` | Builds the production Vite + PWA bundle into `dist/` |
| `npm start` | Runs the production Express server against `dist/` |
| `npm run clean` | Removes build artifacts (`dist`, `server.js`) |

---

## Database & Storage Architecture

Run [`supabase/schema.sql`](supabase/schema.sql) in the Supabase SQL Editor to apply idempotent table guards, unique indexes, and Row-Level Security (RLS) policies:

- **PostgreSQL Tables**: `profiles`, `cloud_rom_vault`, `rom_library`, `save_slots`, `cheats`, `user_achievements`, `user_milestones`, `user_activity`, `activity_likes`, `activity_comments`, `party_rooms`, `soul_links`.
- **Private Storage Buckets** (strictly scoped to `auth.uid()`):
  - `rom-binaries` — supports parallel 8 MB chunked uploads up to the per-user quota (250 MB baseline, single large-ROM allowance up to 700 MB).
  - `rom-saves` — stores large save states (N64, NDS, PS1, PSP) up to 64 MB per object.

---

## Production Deployment (Vercel)

1. Import the repository into Vercel with the default Vite build output (`dist/`).
2. Set the required [Environment Variables](#environment-variables) in **Project Settings → Environment Variables**.
3. Deploy — [`vercel.json`](vercel.json) routes `/api/*` requests to the serverless Express handler in [`api/index.ts`](api/index.ts), serves the SPA from `index.html`, and applies security + `COOP`/`COEP` headers globally.

---

## Security, Privacy & BYOR Policy

- **Bring-Your-Own-ROM (BYOR)**: alawiEMU does **not** host, bundle, link to, or distribute copyrighted commercial ROMs or proprietary console BIOS images. Users supply personal hardware dumps or openly licensed homebrew files.
- **Session & Storage Isolation**: Auth tokens for Express API calls stay strictly in JS memory (never persisted in `localStorage`), cover URLs are validated against XSS protocols (`sanitizeCoverUrl`), and ROM/BIOS binaries remain private to the owner.
- **Serverless Safety**: On Vercel, fallback Express storage uses `/tmp` and never writes into the read-only deployment directory.

---

## Attribution & License

- **Creator & Lead Engineer:** **Ali ([vexcorez](https://github.com/vexcorez))**
- **Core Emulation Engine:** [github.com/vexcorez/alawiEMUx](https://github.com/vexcorez/alawiEMUx)
- **License:** Distributed under the [MIT License](LICENSE). Third-party Libretro cores loaded dynamically at runtime remain subject to their respective upstream licenses (GPL, MIT, MPL-2.0).
