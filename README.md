# alawiEMU

> **Early Beta Notice:** alawiEMU and the **alawiEMUx** runtime are currently in **Early Beta (`0.1.0-beta`)**. Expect bugs while multi-system cores, WebRTC Couch Play, Soul Link RAM hooks, and cloud syncing continue evolving. Back up critical saves periodically using Save Vault exports.

**alawiEMU** is an installable PWA retro-gaming hub, Cloud Save Vault, and WebRTC Couch Play platform powered by **[alawiEMUx](https://github.com/vexcorez/alawiEMUx)**, an open-source WebAssembly emulation engine and embeddable player SDK created by **Ali ([vexcorez](https://github.com/vexcorez/alawiEMUx))**.

---

## Architecture Overview (`alawiEMUx`)

Technical implementation details live here and inside `vendor/alawiemux/`:

- **Dual WASM Runtime Router (`@alawiemux/runtime`)**:
  - `LibretroWasmHost` & `EjsWasmHost` orchestrate Libretro WebAssembly cores with shared RetroArch configuration (`buildEjsRetroArchCfg`), hardware-friendly cubic audio resampling (`audio_resampler = "cc"`, `audio_latency = 128`, adaptive clock drift compensation `audio_rate_control_delta = 0.008`), N64 byte-order normalization (`.z64`/`.n64`/`.v64`), ZIP unpacking, and `.cue`/`.m3u` rewriting for multi-disc images.
  - Heavy 3D cores (`n64`, `nds`, `ps1`, `psp`, `saturn`, `3do`, `jaguar`, `amiga`, `dos`) automatically disable continuous rewind state serialization to prevent frame pacing hitching.
- **Demand-Paged Virtual Filesystem (`@alawiemux/vfs`)**:
  - Multi-tier OPFS + IndexedDB + bounded LRU memory cache alongside parallel 8 MB Cloud ROM chunking (`cloudRomChunker.ts`) with a 250 MB per-user quota in Supabase Storage (`rom-binaries`).
- **Live Memory Access & Pokémon Soul Link (`@alawiemux/plugin-soullink`)**:
  - Direct guest System RAM reads via Emscripten `_retro_get_memory_data(2)` / `_retro_get_memory_size(2)` (with `HEAPU8` fallback):
    - **Gen 1 (GB WRAM)** & **Gen 2 (GBC WRAM)** party struct decoding.
    - **Gen 3 (GBA EWRAM)** 100-byte party decryption using `key = personality ^ otId`, `pid % 24` Growth substructure permutation, and Gen 3 internal Hoenn ID mapping (`277..411` -> National Dex `252..386`).
    - **Gen 4 & Gen 5 (NDS Main RAM)** LCG PRNG block-A decryption seeded by checksum.
- **WebRTC Multi-Stream Couch Play (`webrtcParty.ts`)**:
  - Opt-in multi-stream video tracks so party members can stream simultaneously and select whom to watch alongside independent P1-P4 RetroPad controller forwarding (keyboard + hardware Gamepad API).
- **Zero-Stall Stage Compositing**:
  - Performance-tuned `EmulatorStage.tsx` isolates timer ticks in a memoized `SessionTimer`, throttles `FrameTelemetryLoop` telemetry snapshots (`% 15` frames), eliminates per-frame `getImageData` GPU readbacks, and avoids expensive SVG refraction overlays on live WebGL canvases.

---

## Supported Systems (42 Consoles)

| Brand / Category | Systems |
| :--- | :--- |
| **Nintendo (11)** | NES (`nes`), SNES (`snes`), Game Boy (`gb`), Game Boy Color (`gbc`), Game Boy Advance (`gba`), Virtual Boy (`vb`), Nintendo 64 (`n64`), Nintendo DS (`nds`), Game & Watch (`gw`), Nintendo 3DS (`3ds`), Pokemon Mini (`pokemini`) |
| **Sega (6)** | Master System (`sms`), Genesis / Mega Drive (`md`), Game Gear (`gg`), Sega CD (`segacd`), Sega 32X (`sega32x`), Sega Saturn (`saturn`) |
| **Sony (2)** | PlayStation 1 (`psx`), PlayStation Portable (`psp`) |
| **Atari (5)** | Atari 2600 (`a2600`), Atari 5200 (`a5200`), Atari 7800 (`a7800`), Atari Lynx (`lynx`), Atari Jaguar (`jaguar`) |
| **Arcade (4)** | Capcom CPS-1 (`arcade_cps1`), Capcom CPS-2 (`arcade_cps2`), SNK Neo Geo (`arcade_neogeo`), MAME 2003-Plus (`arcade_mame`) |
| **Handhelds & Classic (6)** | PC Engine / TurboGrafx-16 (`pce`), PC-FX (`pcfx`), Neo Geo Pocket / Color (`ngp`), WonderSwan / Color (`wswan`), 3DO (`3do`), ColecoVision (`coleco`) |
| **Computers (6)** | MS-DOS (`dos`), Commodore 64 (`c64`), Commodore 128 (`c128`), Amiga (`amiga`), MSX / MSX2 (`msx`), Sinclair ZX Spectrum (`zxspectrum`) |
| **Fantasy Consoles (2)** | TIC-80 (`tic80`), WASM-4 (`wasm4`) |

---

## Supabase Schema & Storage Integration

alawiEMU syncs user data across PostgreSQL tables and private Storage buckets:

- **Tables**:
  - `profiles`: user handles, bio, favorite consoles/games, performance/shader presets, privacy flags, and `companion_config` JSONB (Rex companion settings, onboarding state, Soul Link record).
  - `cloud_rom_vault`: indexed per-user ROM records (`rom_hash`, `title`, `filename`, `system_id`, `file_size_bytes`, `region_hint`, `storage_path`, `device_label`, `uploaded_at`).
  - `rom_library`: per-game library metadata (`custom_title`, `custom_artwork_url`, `completion_status`, `is_favorite`, `personal_rating`, `personal_review`, `personal_notes`, `shared_publicly`, `play_time_seconds`, `last_played_at`).
  - `save_slots`: inline or storage-backed SRAM, Save States, and Auto-Save records (`slot_label`, `payload_base64`, `storage_path`, `checksum`, `thumbnail_data_url`).
  - `user_achievements` & `user_milestones`: unlocked achievements and progression milestones synced bidirectionally with the Express workspace server.
  - `user_activity`, `activity_likes`, `activity_comments`: public feed checkpoints, Game Genie codes, shared games, and Soul Link recaps joined with `profiles`.
- **Storage Buckets** (strictly private per `auth.uid()`):
  - `rom-binaries`: 128 MB max object size, supporting chunked 8 MB parallel uploads up to 250 MB per-user quota.
  - `rom-saves`: 64 MB max object size for large N64 / NDS / PS1 / PSP save states.

---

## Bring-Your-Own-ROM (BYOR)

alawiEMU does not host, bundle, or distribute copyrighted commercial ROMs or proprietary console BIOS images. Users provide personal hardware dumps or openly licensed homebrew files.

---

## Local Development

```bash
# 1. Install dependencies
npm install --legacy-peer-deps

# 2. Configure environment variables
cp .env.example .env
# Populate NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
# SUPABASE_SERVICE_ROLE_KEY, and ALAWIEMU_SESSION_SECRET inside .env

# 3. Typecheck, test, build, or run dev server
npm run lint
npm test
npm run dev
```

## Production Build & Vercel Deployment

```bash
npm run build
npm start
```

Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `ALAWIEMU_SESSION_SECRET` in Vercel Environment Variables. The Vite SPA outputs to `dist/` while `/api/*` endpoints run as serverless Express routes via [`api/index.ts`](api/index.ts).

## Open-Source Credit & License

- **Creator & Engine Author:** **Ali ([vexcorez](https://github.com/vexcorez/alawiEMUx))**
- **Engine Repository:** [github.com/vexcorez/alawiEMUx](https://github.com/vexcorez/alawiEMUx)
- Licensed under the [MIT License](LICENSE). Third-party Libretro cores remain under their respective GPL / MIT / MPL-2.0 licenses.
