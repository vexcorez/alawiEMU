import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Download,
  Eye,
  EyeOff,
  Gamepad2,
  HardDrive,
  Keyboard,
  Loader2,
  Maximize2,
  Play,
  Plus,
  RotateCcw,
  Save,
  Settings2,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  formatByteSize,
  getPerformancePresetConfig,
  validateCheatCode,
  type PerformancePreset,
  type SaveSlotRecord,
  type ShaderMode,
} from '../lib/emulatorLogic';
import {
  base64ToUint8Array,
  commitSaveSlot,
  deleteSaveSlot,
  detectDeviceLabel,
  getRomBinaryWithCloudFallback,
  listCheatsForRom,
  listSaves,
  removeCheatRecord,
  saveCheatRecord,
  touchRomLastPlayed,
  uint8ArrayToBase64,
  type RomEntry,
} from '../lib/localDb';
import { postGameSession } from '../lib/platformApi';
import {
  DEFAULT_COMPANION_CONFIG,
  type CompanionConfig,
  type CompanionMood,
  type PlatformUser,
  type UserAchievementRecord,
} from '../lib/platformTypes';
import { detectPokemonRom } from '../lib/pokemonRam';
import { playCartridgeBootSound } from '../lib/retroAudio';
import {
  getCurrentSupabaseUser,
  publishSupabaseActivityPost,
  type CloudCheatRecord,
} from '../lib/supabase';
import { CONSOLE_SYSTEMS, type CheatFormat } from '../lib/systems';
import type { CrowdModifierType, PartyRealtimeSession } from '../lib/webrtcParty';
import { DinoSprite } from './DinoSprite';
import {
  ChiptuneOscilloscope,
  PartyCoopPanel,
  RamXRayPanel,
  SoulLinkPanel,
  type FrozenRamEntry,
  type LivePartyMon,
  type RamCandidate,
} from './EmulatorAdvancedPanels';
import { CartridgeInsertFrame, SlideDrawer, TactileButton } from './MotionPrimitives';

type DrawerTab = 'saves' | 'cheats' | 'xray' | 'soullink' | 'party' | 'settings';
type AspectMode = 'native' | '4:3' | '16:9' | 'stretch';

interface EmulatorStageProps {
  rom: RomEntry;
  performancePreset: PerformancePreset;
  currentUser?: PlatformUser | null;
  companionConfig?: CompanionConfig;
  initialPartyCode?: string | null;
  initialCheckpointBase64?: string | null;
  onChangePreset: (preset: PerformancePreset) => void;
  onBack: () => void;
  onRomCached?: () => void;
  onSavesUpdated: () => void;
  onAchievementsUnlocked: (records?: UserAchievementRecord[]) => void;
  onGamepadDetected: () => void;
  onCheatsCountChange: (count: number) => void;
  onRamScanPerformed?: () => void;
  onSoulLinkUpdated?: () => void;
  onPartySessionStarted?: () => void;
  onCheckpointShared?: () => void;
  onCommunityCheatPublished?: () => void;
}

function buildCoreIframeHtml(params: {
  romUrl: string;
  romHash: string;
  core: string;
  romName: string;
  shader: ShaderMode;
  preset: PerformancePreset;
  bridgeToken: string;
  initialSramBase64: string | null;
}): string {
  const safeName = params.romName.replace(/[<>"'&]/g, '');
  const safeCore = params.core.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeHash = params.romHash.replace(/[^a-fA-F0-9]/g, '');
  const threads = params.preset === 'crisp' && typeof SharedArrayBuffer !== 'undefined';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <style>
    html, body, #game { margin: 0; padding: 0; width: 100%; height: 100%; background: #0C0D0F; overflow: hidden; }
  </style>
</head>
<body>
  <div id="game"></div>
  <script>
    (function () {
      var BRIDGE_TOKEN = ${JSON.stringify(params.bridgeToken)};
      var INITIAL_SRAM_B64 = ${JSON.stringify(params.initialSramBase64)};
      var gameStarted = false;
      var lastSramChecksum = null;
      var sramPollTimer = null;

      function postToHost(type, payload) {
        try {
          window.parent.postMessage(
            Object.assign({ type: type, bridgeToken: BRIDGE_TOKEN }, payload || {}),
            '*'
          );
        } catch (e) {}
      }

      function decodeB64(b64) {
        var bin = atob(b64);
        var out = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
      }

      function encodeB64(bytes) {
        if (!bytes || !bytes.length) return '';
        var chunkSize = 0x8000;
        var parts = [];
        for (var i = 0; i < bytes.length; i += chunkSize) {
          var slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
          var str = '';
          for (var j = 0; j < slice.length; j++) str += String.fromCharCode(slice[j]);
          parts.push(str);
        }
        return btoa(parts.join(''));
      }

      function fastChecksum(bytes) {
        if (!bytes || !bytes.length) return '0:0';
        var h1 = 0xdeadbeef ^ bytes.length;
        var h2 = 0x41c6ce57 ^ bytes.length;
        var step = bytes.length > 65536 ? Math.floor(bytes.length / 16384) : 1;
        for (var i = 0; i < bytes.length; i += step) {
          var ch = bytes[i];
          h1 = Math.imul(h1 ^ ch, 2654435761);
          h2 = Math.imul(h2 ^ ch, 1597334677);
        }
        h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
        h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
        return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0') + ':' + bytes.length;
      }

      function hasMeaningfulBytes(bytes) {
        if (!bytes || bytes.length < 16) return false;
        var first = bytes[0];
        if (first !== 0 && first !== 255) return true;
        for (var i = 1; i < bytes.length; i++) {
          if (bytes[i] !== first) return true;
        }
        return false;
      }

      function getGM() {
        return window.EJS_emulator && window.EJS_emulator.gameManager
          ? window.EJS_emulator.gameManager
          : null;
      }

      function readSramBytes(forceFlush) {
        var gm = getGM();
        if (!gm || !gm.getSaveFile) return null;
        try {
          var raw = gm.getSaveFile(forceFlush !== false);
          if (!raw) return null;
          return raw instanceof Uint8Array ? raw : new Uint8Array(raw);
        } catch (e) {
          return null;
        }
      }

      function emitSramIfChanged(rawBytes, forceEmit, reason) {
        if (!rawBytes || !rawBytes.length) return false;
        var bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
        if (!hasMeaningfulBytes(bytes)) return false;
        var sum = fastChecksum(bytes);
        if (!forceEmit && sum === lastSramChecksum) return false;
        lastSramChecksum = sum;
        postToHost('alawi:sram-captured', {
          payloadBase64: encodeB64(bytes),
          byteSize: bytes.byteLength,
          reason: reason || 'auto'
        });
        return true;
      }

      function injectSramBytes(bytes, shouldRestart) {
        var gm = getGM();
        if (!gm || !gm.FS || !gm.getSaveFilePath) return false;
        try {
          var savePath = gm.getSaveFilePath();
          if (!savePath) return false;
          var slashIdx = savePath.lastIndexOf('/');
          if (slashIdx > 0) {
            var dir = savePath.slice(0, slashIdx);
            try { gm.FS.mkdirTree(dir); } catch (e) {}
          }
          try {
            if (gm.FS.analyzePath(savePath).exists) gm.FS.unlink(savePath);
          } catch (e) {}
          gm.FS.writeFile(savePath, bytes);
          if (typeof gm.loadSaveFiles === 'function') {
            gm.loadSaveFiles();
          }
          try { gm.FS.syncfs(false, function () {}); } catch (e) {}
          lastSramChecksum = fastChecksum(bytes);
          if (shouldRestart && typeof gm.restart === 'function') {
            gm.restart();
          }
          return true;
        } catch (e) {
          return false;
        }
      }

      async function captureThumbnailDataUrl() {
        try {
          var canvas = document.querySelector('#game canvas') || document.querySelector('canvas');
          if (canvas && canvas.width > 0 && canvas.height > 0) {
            var thumb = document.createElement('canvas');
            var targetW = 192;
            var targetH = Math.max(96, Math.round((canvas.height / canvas.width) * targetW));
            thumb.width = targetW;
            thumb.height = targetH;
            var ctx = thumb.getContext('2d');
            if (ctx) {
              ctx.drawImage(canvas, 0, 0, targetW, targetH);
              var url = thumb.toDataURL('image/jpeg', 0.72);
              if (url && url.length > 64) return url;
            }
          }
        } catch (e) {}

        var gm = getGM();
        if (gm && typeof gm.screenshot === 'function') {
          try {
            var pngBytes = await Promise.race([
              gm.screenshot(),
              new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 700); })
            ]);
            if (pngBytes && pngBytes.length) {
              return 'data:image/png;base64,' + encodeB64(new Uint8Array(pngBytes));
            }
          } catch (e) {}
        }
        return undefined;
      }

      async function captureStateAndThumb() {
        var gm = getGM();
        if (!gm || typeof gm.getState !== 'function') {
          throw new Error('Emulator is still booting. Wait a moment and try again.');
        }
        var raw = await Promise.resolve(gm.getState());
        var bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
        if (!bytes || bytes.byteLength === 0) {
          throw new Error('Could not capture save state from emulator core.');
        }
        var thumb = await captureThumbnailDataUrl();
        return {
          payloadBase64: encodeB64(bytes),
          byteSize: bytes.byteLength,
          thumbnailDataUrl: thumb
        };
      }

      window.EJS_player = '#game';
      window.EJS_core = ${JSON.stringify(safeCore)};
      window.EJS_gameName = ${JSON.stringify(safeName)};
      window.EJS_gameID = ${JSON.stringify(safeHash)};
      window.EJS_gameUrl = ${JSON.stringify(params.romUrl)};
      window.EJS_color = '#D4441F';
      window.EJS_startOnLoaded = true;
      window.EJS_pathtodata = 'https://cdn.emulatorjs.org/stable/data/';
      window.EJS_threads = ${threads ? 'true' : 'false'};
      window.EJS_defaultOptions = {
        'shader': ${JSON.stringify(params.shader === 'crt' ? 'crt-easymode.glslp' : 'disabled')}
      };

      var bootSramApplied = false;
      window.EJS_onGameStart = function () {
        gameStarted = true;

        // Auto-inject saved in-game battery file (SRAM) from Cloud Save Vault / IndexedDB once on boot
        if (INITIAL_SRAM_B64 && !bootSramApplied) {
          bootSramApplied = true;
          try {
            var restored = injectSramBytes(decodeB64(INITIAL_SRAM_B64), true);
            if (restored) {
              postToHost('alawi:sram-restored', {});
            }
          } catch (e) {}
        }

        // Hook EmulatorJS native saveSaveFiles event for instant in-game save detection
        try {
          if (window.EJS_emulator && typeof window.EJS_emulator.on === 'function') {
            window.EJS_emulator.on('saveSaveFiles', function (data) {
              emitSramIfChanged(data, false, 'in-game');
            });
          }
        } catch (e) {}

        // Poll SRAM every 6 seconds to catch in-game saves automatically without user clicks
        if (sramPollTimer) clearInterval(sramPollTimer);
        sramPollTimer = setInterval(function () {
          if (!gameStarted) return;
          var sram = readSramBytes(true);
          if (sram) emitSramIfChanged(sram, false, 'in-game');
        }, 6000);

        postToHost('alawi:core-ready', {});
      };

      // Also mirror saves triggered from EmulatorJS's own built-in toolbar straight into Cloud Save Vault
      window.EJS_onSaveState = function (evt) {
        try {
          var stateRaw = evt && evt.state ? evt.state : evt;
          if (!stateRaw) return;
          var bytes = stateRaw instanceof Uint8Array ? stateRaw : new Uint8Array(stateRaw);
          if (!bytes.byteLength) return;
          var thumbUrl = undefined;
          if (evt && evt.screenshot) {
            var shotBytes = evt.screenshot instanceof Uint8Array ? evt.screenshot : new Uint8Array(evt.screenshot);
            if (shotBytes.byteLength) {
              thumbUrl = 'data:image/png;base64,' + encodeB64(shotBytes);
            }
          }
          postToHost('alawi:toolbar-state-saved', {
            payloadBase64: encodeB64(bytes),
            byteSize: bytes.byteLength,
            thumbnailDataUrl: thumbUrl
          });
        } catch (e) {}
      };

      window.EJS_onSaveSave = function () {
        var sram = readSramBytes(false);
        if (sram) emitSramIfChanged(sram, true, 'in-game');
      };

      window.addEventListener('pagehide', function () {
        if (!gameStarted) return;
        var sram = readSramBytes(true);
        if (sram) emitSramIfChanged(sram, false, 'exit');
      });

      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'hidden' && gameStarted) {
          var sram = readSramBytes(true);
          if (sram) emitSramIfChanged(sram, false, 'background');
        }
      });

      window.addEventListener('message', async function (event) {
        var msg = event && event.data;
        if (!msg || msg.bridgeToken !== BRIDGE_TOKEN) return;

        if (msg.type === 'alawi:cmd-save-state') {
          try {
            var stateResult = await captureStateAndThumb();
            var sramBytes = readSramBytes(true);
            var sramB64 = null;
            var sramSize = 0;
            if (sramBytes && hasMeaningfulBytes(sramBytes)) {
              lastSramChecksum = fastChecksum(sramBytes);
              sramB64 = encodeB64(sramBytes);
              sramSize = sramBytes.byteLength;
            }
            postToHost('alawi:state-captured', {
              requestId: msg.requestId,
              slotNumber: msg.slotNumber,
              slotLabel: msg.slotLabel,
              saveType: msg.saveType || 'state',
              payloadBase64: stateResult.payloadBase64,
              byteSize: stateResult.byteSize,
              thumbnailDataUrl: stateResult.thumbnailDataUrl,
              sramBase64: sramB64,
              sramByteSize: sramSize
            });
          } catch (err) {
            postToHost('alawi:cmd-error', {
              requestId: msg.requestId,
              error: (err && err.message) ? err.message : 'Could not capture save state.'
            });
          }
          return;
        }

        if (msg.type === 'alawi:cmd-sync-sram') {
          var sramNow = readSramBytes(true);
          if (sramNow && hasMeaningfulBytes(sramNow)) {
            lastSramChecksum = fastChecksum(sramNow);
            postToHost('alawi:sram-manual-result', {
              requestId: msg.requestId,
              ok: true,
              payloadBase64: encodeB64(sramNow),
              byteSize: sramNow.byteLength
            });
          } else {
            postToHost('alawi:sram-manual-result', {
              requestId: msg.requestId,
              ok: false,
              error: 'No in-game battery save written yet. Save inside the game menu first, or use Save State.'
            });
          }
          return;
        }

        if (msg.type === 'alawi:cmd-flush-exit') {
          var exitSram = readSramBytes(true);
          var exitSramB64 = null;
          var exitSramSize = 0;
          if (exitSram && hasMeaningfulBytes(exitSram)) {
            lastSramChecksum = fastChecksum(exitSram);
            exitSramB64 = encodeB64(exitSram);
            exitSramSize = exitSram.byteLength;
          }
          var autoState = null;
          if (gameStarted) {
            try {
              autoState = await captureStateAndThumb();
            } catch (e) {}
          }
          postToHost('alawi:exit-flushed', {
            requestId: msg.requestId,
            sramBase64: exitSramB64,
            sramByteSize: exitSramSize,
            stateBase64: autoState ? autoState.payloadBase64 : null,
            stateByteSize: autoState ? autoState.byteSize : 0,
            thumbnailDataUrl: autoState ? autoState.thumbnailDataUrl : undefined
          });
          return;
        }

        if (msg.type === 'alawi:cmd-load-state') {
          try {
            var gm = getGM();
            if (!gm || typeof gm.loadState !== 'function') {
              throw new Error('Wait for the game to finish booting before loading a state.');
            }
            var bytes = decodeB64(msg.payloadBase64);
            gm.loadState(bytes);
            postToHost('alawi:load-complete', {
              requestId: msg.requestId,
              ok: true,
              label: msg.label || 'Save State'
            });
          } catch (err) {
            postToHost('alawi:cmd-error', {
              requestId: msg.requestId,
              error: (err && err.message) ? err.message : 'Could not load save state.'
            });
          }
          return;
        }

        if (msg.type === 'alawi:cmd-load-sram') {
          try {
            var sramBytesToLoad = decodeB64(msg.payloadBase64);
            var ok = injectSramBytes(sramBytesToLoad, true);
            if (!ok) {
              throw new Error('Wait for the game to finish booting before loading an in-game save.');
            }
            postToHost('alawi:load-complete', {
              requestId: msg.requestId,
              ok: true,
              label: msg.label || 'In-Game Save'
            });
          } catch (err) {
            postToHost('alawi:cmd-error', {
              requestId: msg.requestId,
              error: (err && err.message) ? err.message : 'Could not load in-game save.'
            });
          }
          return;
        }

        // --- V2 Bridge: HEAPU8 RAM X-Ray Scanner, Live Poke & Freeze ---
        if (msg.type === 'alawi:cmd-ram-scan') {
          try {
            var gmScan = getGM();
            var heap = gmScan && gmScan.Module && gmScan.Module.HEAPU8 ? gmScan.Module.HEAPU8 : null;
            if (!heap || !heap.length) {
              postToHost('alawi:ram-scan-result', { addresses: [], totalMatches: 0, heapLength: 0 });
              return;
            }
            var width = msg.byteWidth === 2 ? 2 : 1;
            var targetVal = Number(msg.value) || 0;
            var mode = msg.mode || 'exact';
            var prev = Array.isArray(msg.prevCandidates) ? msg.prevCandidates : [];
            var readAt = function (addr) {
              return width === 2 ? (heap[addr] | (heap[addr + 1] << 8)) : heap[addr];
            };
            var matches = [];
            var total = 0;
            if (prev.length > 0 && !msg.reset) {
              for (var pIdx = 0; pIdx < prev.length; pIdx++) {
                var item = prev[pIdx];
                if (!item || item.addr < 0 || item.addr + width > heap.length) continue;
                var curV = readAt(item.addr);
                var okMatch = false;
                if (mode === 'exact') okMatch = curV === targetVal;
                else if (mode === 'decreased') okMatch = targetVal > 0 ? (item.value - curV === targetVal) : (curV < item.value);
                else if (mode === 'increased') okMatch = targetVal > 0 ? (curV - item.value === targetVal) : (curV > item.value);
                if (okMatch) {
                  total++;
                  if (matches.length < 4000) matches.push({ addr: item.addr, value: curV });
                }
              }
            } else {
              var scanLimit = Math.min(heap.length - width, 2 * 1024 * 1024);
              for (var a = 0; a < scanLimit; a += width) {
                var v = readAt(a);
                if (v === targetVal) {
                  total++;
                  if (matches.length < 4000) matches.push({ addr: a, value: v });
                }
              }
            }
            postToHost('alawi:ram-scan-result', {
              addresses: matches,
              totalMatches: total,
              heapLength: heap.length
            });
          } catch (e) {
            postToHost('alawi:ram-scan-result', { addresses: [], totalMatches: 0, heapLength: 0 });
          }
          return;
        }

        if (msg.type === 'alawi:cmd-ram-write') {
          try {
            var gmW = getGM();
            var heapW = gmW && gmW.Module && gmW.Module.HEAPU8 ? gmW.Module.HEAPU8 : null;
            if (heapW && typeof msg.addr === 'number' && msg.addr >= 0 && msg.addr + 1 < heapW.length) {
              var wVal = Number(msg.value) || 0;
              heapW[msg.addr] = wVal & 0xff;
              if (msg.byteWidth === 2) {
                heapW[msg.addr + 1] = (wVal >>> 8) & 0xff;
              }
            }
          } catch (e) {}
          return;
        }

        if (msg.type === 'alawi:cmd-ram-freeze') {
          window.__alawiFrozen = Array.isArray(msg.frozen) ? msg.frozen : [];
          if (!window.__alawiFreezeTimer && window.__alawiFrozen.length > 0) {
            window.__alawiFreezeTimer = setInterval(function () {
              var list = window.__alawiFrozen || [];
              if (!list.length) return;
              var gmF = getGM();
              var heapF = gmF && gmF.Module && gmF.Module.HEAPU8 ? gmF.Module.HEAPU8 : null;
              if (!heapF) return;
              for (var fi = 0; fi < list.length; fi++) {
                var f = list[fi];
                if (f.addr >= 0 && f.addr + 1 < heapF.length) {
                  heapF[f.addr] = f.value & 0xff;
                  if (f.byteWidth === 2) heapF[f.addr + 1] = (f.value >>> 8) & 0xff;
                }
              }
            }, 100);
          }
          return;
        }

        // --- V2 Bridge: Pokémon Live Party RAM Reader (Gen 1-5) ---
        if (msg.type === 'alawi:cmd-read-pokemon') {
          try {
            var gmP = getGM();
            var heapP = gmP && gmP.Module && gmP.Module.HEAPU8 ? gmP.Module.HEAPU8 : null;
            if (!heapP) return;
            var stride = Number(msg.stride) || 100;
            var offsets = Array.isArray(msg.structOffsets) ? msg.structOffsets : [];
            var partyOut = [];
            for (var oi = 0; oi < offsets.length && partyOut.length === 0; oi++) {
              var base = offsets[oi];
              if (base <= 0 || base + stride * 6 >= heapP.length) continue;
              var temp = [];
              for (var slot = 0; slot < 6; slot++) {
                var off = base + slot * stride;
                var sp = heapP[off] | (heapP[off + 1] << 8);
                var lv = stride === 100 ? heapP[off + 84] : heapP[off + 33];
                var hp = stride === 100 ? (heapP[off + 86] | (heapP[off + 87] << 8)) : (heapP[off + 1] << 8) | heapP[off + 2];
                var mhp = stride === 100 ? (heapP[off + 88] | (heapP[off + 89] << 8)) : (heapP[off + 34] << 8) | heapP[off + 35];
                if (sp > 0 && sp <= 721 && lv > 0 && lv <= 100 && mhp > 0 && mhp <= 999 && hp <= mhp) {
                  temp.push({ speciesId: sp, level: lv, hp: hp, maxHp: mhp });
                }
              }
              if (temp.length > 0) partyOut = temp;
            }
            postToHost('alawi:pokemon-party', { party: partyOut });
          } catch (e) {}
          return;
        }

        // --- V2 Bridge: WebRTC Player 2 Controller Input ---
        if (msg.type === 'alawi:cmd-p2-input') {
          try {
            var gm2 = getGM();
            if (gm2 && typeof gm2.simulateInput === 'function') {
              gm2.simulateInput(1, Number(msg.keyIndex) || 0, msg.pressed ? 1 : 0);
            }
          } catch (e) {}
        }
      });
    })();
  </script>
  <script src="https://cdn.emulatorjs.org/stable/data/loader.js"></script>
</body>
</html>`;
}

export const EmulatorStage: React.FC<EmulatorStageProps> = ({
  rom,
  performancePreset,
  currentUser = null,
  companionConfig = DEFAULT_COMPANION_CONFIG,
  initialPartyCode = null,
  initialCheckpointBase64 = null,
  onChangePreset,
  onBack,
  onRomCached,
  onSavesUpdated,
  onAchievementsUnlocked,
  onGamepadDetected,
  onCheatsCountChange,
  onRamScanPerformed,
  onSoulLinkUpdated,
  onPartySessionStarted,
  onCheckpointShared,
  onCommunityCheatPublished,
}) => {
  const sys = CONSOLE_SYSTEMS[rom.systemId];
  const perfConfig = getPerformancePresetConfig(performancePreset);
  const pokemonProfile = useMemo(
    () => detectPokemonRom(rom.title, rom.systemId),
    [rom.title, rom.systemId]
  );

  const [shader, setShader] = useState<ShaderMode>(perfConfig.recommendedShader);
  const [aspectMode, setAspectMode] = useState<AspectMode>('native');
  const [immersiveMode, setImmersiveMode] = useState(false);
  const [activeTab, setActiveTab] = useState<DrawerTab>(
    initialPartyCode ? 'party' : pokemonProfile.isPokemon ? 'soullink' : 'saves'
  );
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [connectedGamepad, setConnectedGamepad] = useState<string | null>(null);
  const [sessionSeconds, setSessionSeconds] = useState(0);

  // Mechanical Boot Theatre
  const [bootTheatreVisible, setBootTheatreVisible] = useState(true);

  // Toggleable In-Player Rex PIP + Mood Engine (idle sleep, Quick Load spam sweat, celebrate)
  const [rexPipVisible, setRexPipVisible] = useState(true);
  const [rexPipMood, setRexPipMood] = useState<CompanionMood>('playing');
  const [rexPipNote, setRexPipNote] = useState<string | null>(null);
  const quickLoadTimestampsRef = useRef<number[]>([]);
  const lastActivityRef = useRef<number>(Date.now());
  const audioSamplesRef = useRef<number[]>([]);

  // RAM X-Ray State
  const [ramCandidates, setRamCandidates] = useState<RamCandidate[]>([]);
  const [ramTotalMatches, setRamTotalMatches] = useState(0);
  const [ramHeapLength, setRamHeapLength] = useState(0);
  const [ramScanning, setRamScanning] = useState(false);
  const [frozenRam, setFrozenRam] = useState<FrozenRamEntry[]>([]);

  // Soul Link & Party Co-Op State
  const [liveParty, setLiveParty] = useState<LivePartyMon[]>([]);
  const [partnerParty] = useState<LivePartyMon[]>([]);
  const [activePartyCode, setActivePartyCode] = useState<string>(initialPartyCode || '');
  const [allowCrowdInterference, setAllowCrowdInterference] = useState(true);
  const [activeCrowdEffect, setActiveCrowdEffect] = useState<CrowdModifierType | null>(null);
  const [faintBanner, setFaintBanner] = useState<string | null>(null);
  const partySessionRef = useRef<PartyRealtimeSession | null>(null);
  const checkpointAppliedRef = useRef(false);

  const [coreReady, setCoreReady] = useState(false);
  const [savingNow, setSavingNow] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [loadingSlotId, setLoadingSlotId] = useState<string | null>(null);
  const [sharingSlotId, setSharingSlotId] = useState<string | null>(null);
  const [exitingWithSave, setExitingWithSave] = useState(false);
  const [lastAutoSyncAt, setLastAutoSyncAt] = useState<string | null>(null);
  const [showManualUpload, setShowManualUpload] = useState(false);

  const [saves, setSaves] = useState<SaveSlotRecord[]>([]);
  const [slotLabelInput, setSlotLabelInput] = useState('');
  const [cheats, setCheats] = useState<CloudCheatRecord[]>([]);
  const [newCheatName, setNewCheatName] = useState('');
  const [newCheatFormat, setNewCheatFormat] = useState<CheatFormat>(sys.defaultCheatFormat);
  const [newCheatCode, setNewCheatCode] = useState('');
  const [cheatError, setCheatError] = useState<string | null>(null);
  const [submittingCheat, setSubmittingCheat] = useState(false);

  const [wasmIframeSrcDoc, setWasmIframeSrcDoc] = useState<string | null>(null);
  const [wasmError, setWasmError] = useState<string | null>(null);
  const [bootMessage, setBootMessage] = useState<string>('Booting cartridge runtime...');

  const stageWrapperRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const saveFileInputRef = useRef<HTMLInputElement | null>(null);
  const unloggedSecondsRef = useRef(0);
  const romRef = useRef(rom);
  romRef.current = rom;

  const onRomCachedRef = useRef(onRomCached);
  onRomCachedRef.current = onRomCached;
  const onSavesUpdatedRef = useRef(onSavesUpdated);
  onSavesUpdatedRef.current = onSavesUpdated;

  const bridgeTokenRef = useRef<string>(
    `alawi-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  );
  const exitResolverRef = useRef<(() => void) | null>(null);

  const activeCheatCount = useMemo(() => cheats.filter((c) => c.enabled).length, [cheats]);

  const latestLoadableState = useMemo(
    () =>
      saves.find(
        (s) => (s.saveType === 'state' || s.saveType === 'autosave') && Boolean(s.payloadBase64)
      ) ?? null,
    [saves]
  );

  // Mechanical Boot Theatre chime + CRT warm-up on cartridge mount
  useEffect(() => {
    setBootTheatreVisible(true);
    playCartridgeBootSound();
    const timer = window.setTimeout(() => setBootTheatreVisible(false), 780);
    return () => window.clearTimeout(timer);
  }, [rom.id]);

  // Track idle state for Rex PIP (switches to sleeping after 10 minutes of inactivity)
  useEffect(() => {
    const bump = () => {
      lastActivityRef.current = Date.now();
      setRexPipMood((prev) => (prev === 'sleeping' ? 'playing' : prev));
    };
    window.addEventListener('keydown', bump, { passive: true });
    window.addEventListener('pointerdown', bump, { passive: true });
    const idleCheck = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current > 10 * 60 * 1000) {
        setRexPipMood('sleeping');
        setRexPipNote('Zzz... cartridge standing by.');
      }
    }, 30000);
    return () => {
      window.removeEventListener('keydown', bump);
      window.removeEventListener('pointerdown', bump);
      window.clearInterval(idleCheck);
    };
  }, []);

  useEffect(() => {
    onCheatsCountChange(activeCheatCount);
  }, [activeCheatCount, onCheatsCountChange]);

  const flashStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((prev) => (prev === msg ? null : prev));
    }, 3400);
  }, []);

  const refreshVault = useCallback(async () => {
    const [loadedSaves, loadedCheats] = await Promise.all([
      listSaves(rom.romHash),
      listCheatsForRom(rom.romHash),
    ]);
    setSaves(loadedSaves);
    setCheats(loadedCheats);
  }, [rom.romHash]);

  useEffect(() => {
    refreshVault();
  }, [refreshVault]);

  const postToEmulator = useCallback((msg: Record<string, unknown>): boolean => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return false;
    win.postMessage({ ...msg, bridgeToken: bridgeTokenRef.current }, '*');
    return true;
  }, []);

  // Listen for live save/state/restore events coming back from the emulator runtime iframe
  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      const data = event.data;
      if (!data || data.bridgeToken !== bridgeTokenRef.current) return;

      if (data.type === 'alawi:core-ready') {
        setCoreReady(true);
        if (initialCheckpointBase64 && !checkpointAppliedRef.current) {
          checkpointAppliedRef.current = true;
          window.setTimeout(() => {
            postToEmulator({
              type: 'alawi:cmd-load-state',
              requestId: `checkpoint-${Date.now()}`,
              payloadBase64: initialCheckpointBase64,
              label: 'Community Checkpoint',
            });
          }, 550);
        }
        return;
      }

      if (data.type === 'alawi:ram-scan-result') {
        setRamScanning(false);
        setRamCandidates(Array.isArray(data.addresses) ? data.addresses : []);
        setRamTotalMatches(Number(data.totalMatches) || 0);
        setRamHeapLength(Number(data.heapLength) || 0);
        return;
      }

      if (data.type === 'alawi:pokemon-party' && Array.isArray(data.party)) {
        setLiveParty(data.party as LivePartyMon[]);
        return;
      }

      if (data.type === 'alawi:sram-restored') {
        flashStatus('In-game save restored automatically from your Cloud Save Vault.');
        return;
      }

      if (data.type === 'alawi:sram-captured' && typeof data.payloadBase64 === 'string') {
        try {
          const saved = await commitSaveSlot({
            rom: romRef.current,
            slotNumber: 0,
            slotLabel: 'In-Game Save',
            saveType: 'sram',
            payloadBase64: data.payloadBase64,
            byteSize: Number(data.byteSize) || 0,
            skipIfUnchanged: true,
          });
          setLastAutoSyncAt(new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
          await refreshVault();
          onSavesUpdatedRef.current();
          if (data.reason === 'in-game') {
            flashStatus(
              saved.syncStatus === 'synced'
                ? 'In-game save synced to Cloud Save Vault.'
                : 'In-game save stored in local vault.'
            );
          }
        } catch {
          // Ignore background auto-save transient errors
        }
        return;
      }

      if (data.type === 'alawi:toolbar-state-saved' && typeof data.payloadBase64 === 'string') {
        try {
          const saved = await commitSaveSlot({
            rom: romRef.current,
            slotNumber: 1,
            slotLabel: 'Quick Save',
            saveType: 'state',
            payloadBase64: data.payloadBase64,
            byteSize: Number(data.byteSize) || 0,
            thumbnailDataUrl:
              typeof data.thumbnailDataUrl === 'string' ? data.thumbnailDataUrl : undefined,
          });
          setLastAutoSyncAt(new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
          await refreshVault();
          onSavesUpdatedRef.current();
          flashStatus(
            saved.syncStatus === 'synced'
              ? 'Save State synced to Cloud Save Vault.'
              : 'Save State saved to local vault.'
          );
        } catch {
          // Non-fatal
        }
        return;
      }

      if (data.type === 'alawi:state-captured' && typeof data.payloadBase64 === 'string') {
        try {
          const slotNumber = typeof data.slotNumber === 'number' ? data.slotNumber : 1;
          const slotLabel =
            typeof data.slotLabel === 'string' && data.slotLabel.trim()
              ? data.slotLabel.trim()
              : slotNumber === 1
              ? 'Quick Save'
              : `Slot 0${slotNumber}`;
          const saveType = data.saveType === 'autosave' ? 'autosave' : 'state';

          const savedState = await commitSaveSlot({
            rom: romRef.current,
            slotNumber,
            slotLabel,
            saveType,
            payloadBase64: data.payloadBase64,
            byteSize: Number(data.byteSize) || 0,
            thumbnailDataUrl:
              typeof data.thumbnailDataUrl === 'string' ? data.thumbnailDataUrl : undefined,
          });

          // Also sync the in-game SRAM battery save alongside every state save when present
          if (typeof data.sramBase64 === 'string' && data.sramBase64.length > 0) {
            await commitSaveSlot({
              rom: romRef.current,
              slotNumber: 0,
              slotLabel: 'In-Game Save',
              saveType: 'sram',
              payloadBase64: data.sramBase64,
              byteSize: Number(data.sramByteSize) || 0,
            });
          }

          setSlotLabelInput('');
          setSavingNow(false);
          setJustSaved(true);
          window.setTimeout(() => setJustSaved(false), 2200);
          setLastAutoSyncAt(new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
          await refreshVault();
          onSavesUpdatedRef.current();
          flashStatus(
            savedState.syncStatus === 'synced'
              ? `Saved "${slotLabel}" to Cloud Save Vault (${formatByteSize(savedState.byteSize)}).`
              : `Saved "${slotLabel}" locally (${formatByteSize(savedState.byteSize)}).`
          );
        } catch {
          setSavingNow(false);
          flashStatus('Could not save state. Try again in a moment.');
        }
        return;
      }

      if (data.type === 'alawi:sram-manual-result') {
        setSavingNow(false);
        if (data.ok && typeof data.payloadBase64 === 'string') {
          const saved = await commitSaveSlot({
            rom: romRef.current,
            slotNumber: 0,
            slotLabel: 'In-Game Save',
            saveType: 'sram',
            payloadBase64: data.payloadBase64,
            byteSize: Number(data.byteSize) || 0,
          });
          setJustSaved(true);
          window.setTimeout(() => setJustSaved(false), 2200);
          setLastAutoSyncAt(new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
          await refreshVault();
          onSavesUpdatedRef.current();
          flashStatus(
            saved.syncStatus === 'synced'
              ? `In-game save synced to Cloud Save Vault (${formatByteSize(saved.byteSize)}).`
              : `In-game save stored locally (${formatByteSize(saved.byteSize)}).`
          );
        } else {
          flashStatus(data.error || 'Save inside the game menu first, or click Save State.');
        }
        return;
      }

      if (data.type === 'alawi:exit-flushed') {
        try {
          if (typeof data.sramBase64 === 'string' && data.sramBase64.length > 0) {
            await commitSaveSlot({
              rom: romRef.current,
              slotNumber: 0,
              slotLabel: 'In-Game Save',
              saveType: 'sram',
              payloadBase64: data.sramBase64,
              byteSize: Number(data.sramByteSize) || 0,
            });
          }
          if (typeof data.stateBase64 === 'string' && data.stateBase64.length > 0) {
            await commitSaveSlot({
              rom: romRef.current,
              slotNumber: 0,
              slotLabel: 'Auto-Save Checkpoint',
              saveType: 'autosave',
              payloadBase64: data.stateBase64,
              byteSize: Number(data.stateByteSize) || 0,
              thumbnailDataUrl:
                typeof data.thumbnailDataUrl === 'string' ? data.thumbnailDataUrl : undefined,
            });
          }
          onSavesUpdatedRef.current();
        } finally {
          const resolve = exitResolverRef.current;
          exitResolverRef.current = null;
          resolve?.();
        }
        return;
      }

      if (data.type === 'alawi:load-complete') {
        setLoadingSlotId(null);
        flashStatus(`Loaded "${data.label || 'Save'}" directly into the game.`);
        return;
      }

      if (data.type === 'alawi:cmd-error') {
        setSavingNow(false);
        setLoadingSlotId(null);
        flashStatus(data.error || 'Action could not be completed yet. Wait for the game to boot.');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [flashStatus, refreshVault]);

  // Automatic live playtime tracking & Currently Playing status lifecycle
  useEffect(() => {
    const deviceLabel = detectDeviceLabel();
    const localHour = new Date().getHours();
    let mounted = true;
    const currentRom = romRef.current;

    postGameSession({
      romHash: currentRom.romHash,
      romTitle: currentRom.title,
      systemId: currentRom.systemId,
      durationSeconds: 0,
      deviceLabel,
      localHour,
      isStart: true,
    })
      .then((res) => {
        if (mounted && res.newlyUnlocked.length > 0) {
          onAchievementsUnlocked(res.newlyUnlocked);
        }
      })
      .catch(() => {});

    const tick = window.setInterval(() => {
      setSessionSeconds((s) => s + 1);
      unloggedSecondsRef.current += 1;

      if (unloggedSecondsRef.current >= 30) {
        const chunk = unloggedSecondsRef.current;
        unloggedSecondsRef.current = 0;
        void touchRomLastPlayed(romRef.current, chunk).catch(() => {});
        postGameSession({
          romHash: romRef.current.romHash,
          romTitle: romRef.current.title,
          systemId: romRef.current.systemId,
          durationSeconds: chunk,
          deviceLabel,
          localHour: new Date().getHours(),
        })
          .then((res) => {
            if (mounted && res.newlyUnlocked.length > 0) {
              onAchievementsUnlocked(res.newlyUnlocked);
            }
          })
          .catch(() => {});
      }
    }, 1000);

    return () => {
      mounted = false;
      window.clearInterval(tick);
      const remaining = unloggedSecondsRef.current;
      unloggedSecondsRef.current = 0;
      if (remaining > 0) {
        void touchRomLastPlayed(romRef.current, remaining).catch(() => {});
      }
      void postGameSession({
        romHash: romRef.current.romHash,
        romTitle: romRef.current.title,
        systemId: romRef.current.systemId,
        durationSeconds: remaining,
        deviceLabel,
        localHour: new Date().getHours(),
        isEnd: true,
      }).catch(() => {});
    };
  }, [rom.id, rom.romHash, onAchievementsUnlocked]);

  useEffect(() => {
    const onGamepadConnected = (e: GamepadEvent) => {
      setConnectedGamepad(e.gamepad.id);
      onGamepadDetected();
    };
    const onGamepadDisconnected = () => setConnectedGamepad(null);
    window.addEventListener('gamepadconnected', onGamepadConnected);
    window.addEventListener('gamepaddisconnected', onGamepadDisconnected);
    return () => {
      window.removeEventListener('gamepadconnected', onGamepadConnected);
      window.removeEventListener('gamepaddisconnected', onGamepadDisconnected);
    };
  }, [onGamepadDetected]);

  // Boot the emulator runtime AND pre-load any Cloud / Local in-game battery save (SRAM)
  useEffect(() => {
    if (!sys.ejsCore) {
      setWasmIframeSrcDoc(null);
      setCoreReady(false);
      return;
    }

    let revokedUrl: string | null = null;
    let cancelled = false;
    setCoreReady(false);
    const currentRom = romRef.current;

    setBootMessage(
      currentRom.cloudSyncStatus === 'cloud-only'
        ? 'Downloading cartridge & saves from your alawiEMU Cloud Vault...'
        : 'Loading cartridge & syncing Cloud Saves...'
    );

    (async () => {
      const [romResult, existingSaves] = await Promise.all([
        getRomBinaryWithCloudFallback(currentRom),
        listSaves(currentRom.romHash).catch(() => [] as SaveSlotRecord[]),
      ]);
      if (cancelled) return;

      setSaves(existingSaves);

      if (!romResult.buffer) {
        setWasmError(
          romResult.error ||
            'ROM binary not found locally or in your Cloud Vault. Re-import this cartridge.'
        );
        return;
      }
      if (romResult.downloadedFromCloud) {
        flashStatus('Downloaded cartridge from alawiEMU Cloud Vault and cached offline.');
        onRomCachedRef.current?.();
      }

      // Find the newest in-game battery save (SRAM) to inject automatically at boot
      const latestSram =
        existingSaves.find((s) => s.saveType === 'sram' && Boolean(s.payloadBase64)) ?? null;

      const blob = new Blob([romResult.buffer], { type: 'application/octet-stream' });
      revokedUrl = URL.createObjectURL(blob);
      setWasmError(null);
      setWasmIframeSrcDoc(
        buildCoreIframeHtml({
          romUrl: revokedUrl,
          romHash: currentRom.romHash,
          core: sys.ejsCore!,
          romName: currentRom.title,
          shader,
          preset: performancePreset,
          bridgeToken: bridgeTokenRef.current,
          initialSramBase64: latestSram?.payloadBase64 || null,
        })
      );
    })();

    return () => {
      cancelled = true;
      if (revokedUrl) URL.revokeObjectURL(revokedUrl);
    };
  }, [rom.id, rom.romHash, sys.ejsCore, shader, performancePreset, flashStatus]);

  const handleQuickSave = useCallback(
    (useCustomName = false) => {
      if (!coreReady) {
        flashStatus('Wait for the game to finish booting, then click Save.');
        return;
      }
      setSavingNow(true);
      const customLabel = useCustomName ? slotLabelInput.trim() : '';
      let slotNumber = 1;
      if (customLabel) {
        const usedStateSlots = new Set(
          saves.filter((s) => s.saveType === 'state').map((s) => s.slotNumber)
        );
        for (let i = 2; i <= 9; i++) {
          if (!usedStateSlots.has(i)) {
            slotNumber = i;
            break;
          }
        }
      }

      const sent = postToEmulator({
        type: 'alawi:cmd-save-state',
        requestId: `save-${Date.now()}`,
        slotNumber,
        slotLabel: customLabel || 'Quick Save',
        saveType: 'state',
      });
      if (!sent) {
        setSavingNow(false);
        flashStatus('Emulator is not ready yet.');
      }
    },
    [coreReady, flashStatus, postToEmulator, saves, slotLabelInput]
  );

  const handleManualSyncSram = useCallback(() => {
    if (!coreReady) {
      flashStatus('Wait for the game to finish booting first.');
      return;
    }
    setSavingNow(true);
    const sent = postToEmulator({
      type: 'alawi:cmd-sync-sram',
      requestId: `sram-${Date.now()}`,
    });
    if (!sent) {
      setSavingNow(false);
      flashStatus('Emulator is not ready yet.');
    }
  }, [coreReady, flashStatus, postToEmulator]);

  const handleLoadSlot = useCallback(
    (slot: SaveSlotRecord) => {
      if (!coreReady) {
        flashStatus('Wait for the game to finish booting before loading a save.');
        return;
      }
      if (!slot.payloadBase64) {
        flashStatus('Save file data is still syncing from Cloud Vault. Refresh in a moment.');
        return;
      }

      // Detect rapid Quick Load spam (5+ loads within 2 minutes) -> Rex sweats!
      const now = Date.now();
      quickLoadTimestampsRef.current = [
        ...quickLoadTimestampsRef.current.filter((t) => now - t < 120_000),
        now,
      ];
      if (quickLoadTimestampsRef.current.length >= 5) {
        setRexPipMood('sweating');
        setRexPipNote('5 quick-loads in 2 min... rough boss?');
        window.setTimeout(() => {
          setRexPipMood('playing');
          setRexPipNote(null);
        }, 7000);
      }

      setLoadingSlotId(slot.id);
      const sent = postToEmulator({
        type: slot.saveType === 'sram' ? 'alawi:cmd-load-sram' : 'alawi:cmd-load-state',
        requestId: `load-${Date.now()}`,
        payloadBase64: slot.payloadBase64,
        label:
          slot.slotLabel ||
          (slot.saveType === 'sram'
            ? 'In-Game Save'
            : slot.saveType === 'autosave'
            ? 'Auto-Save'
            : `Slot 0${slot.slotNumber}`),
      });
      if (!sent) {
        setLoadingSlotId(null);
        flashStatus('Emulator is not ready yet.');
      }
    },
    [coreReady, flashStatus, postToEmulator]
  );

  // Poll Pokémon party RAM every 3 seconds when Soul Link tab is open on a Pokémon ROM
  useEffect(() => {
    if (!coreReady || !pokemonProfile.isPokemon || pokemonProfile.partyStructOffsets.length === 0) {
      return;
    }
    const timer = window.setInterval(() => {
      postToEmulator({
        type: 'alawi:cmd-read-pokemon',
        structOffsets: pokemonProfile.partyStructOffsets,
        stride: pokemonProfile.partySlotStride,
      });
    }, 3000);
    return () => window.clearInterval(timer);
  }, [coreReady, pokemonProfile, postToEmulator]);

  const handleShareCheckpoint = async (slot: SaveSlotRecord) => {
    if (!slot.payloadBase64) return;
    const sbUser = await getCurrentSupabaseUser();
    if (!currentUser || !sbUser) {
      flashStatus('Sign in to publish Jump-In Checkpoints to Community.');
      return;
    }
    setSharingSlotId(slot.id);
    try {
      const label = slot.slotLabel || `Slot 0${slot.slotNumber}`;
      const res = await publishSupabaseActivityPost(sbUser, {
        username: currentUser.username,
        displayName: currentUser.displayName,
        postType: 'checkpoint',
        title: `${rom.title} — ${label}`,
        body: `Jump-In Save State (${formatByteSize(slot.byteSize)}). Boot directly into this moment if you own the matching cartridge.`,
        romHash: rom.romHash,
        systemId: rom.systemId,
        payload: {
          savePayloadBase64: slot.payloadBase64,
          byteSize: slot.byteSize,
          slotLabel: label,
        },
      });
      if (res.ok) {
        flashStatus(`Shared "${label}" as a Community Jump-In Checkpoint!`);
        onCheckpointShared?.();
        setRexPipMood('celebrating');
        window.setTimeout(() => setRexPipMood('playing'), 3500);
      } else {
        flashStatus(res.error || 'Could not publish checkpoint.');
      }
    } finally {
      setSharingSlotId(null);
    }
  };

  const handleRunRamScan = (params: {
    mode: 'exact' | 'increased' | 'decreased';
    value: number;
    byteWidth: 1 | 2;
    reset: boolean;
  }) => {
    setRamScanning(true);
    postToEmulator({
      type: 'alawi:cmd-ram-scan',
      mode: params.mode,
      value: params.value,
      byteWidth: params.byteWidth,
      reset: params.reset,
      prevCandidates: params.reset ? [] : ramCandidates,
    });
    onRamScanPerformed?.();
  };

  const handleWriteRam = (addr: number, value: number, byteWidth: 1 | 2) => {
    postToEmulator({ type: 'alawi:cmd-ram-write', addr, value, byteWidth });
    setRamCandidates((prev) => prev.map((c) => (c.addr === addr ? { ...c, value } : c)));
    flashStatus(`Wrote ${value} to 0x${addr.toString(16).toUpperCase()}.`);
    onRamScanPerformed?.();
  };

  const handleToggleFreezeRam = (addr: number, value: number, byteWidth: 1 | 2) => {
    setFrozenRam((prev) => {
      const exists = prev.some((f) => f.addr === addr);
      const next = exists ? prev.filter((f) => f.addr !== addr) : [...prev, { addr, value, byteWidth }];
      postToEmulator({ type: 'alawi:cmd-ram-freeze', frozen: next });
      return next;
    });
    onRamScanPerformed?.();
  };

  const handlePublishRamCode = async (params: {
    name: string;
    codeValue: string;
    addrHex: string;
  }) => {
    const record: CloudCheatRecord = {
      id: `cheat-${crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36)}`,
      romHash: rom.romHash,
      systemId: rom.systemId,
      name: params.name,
      codeFormat: sys.defaultCheatFormat,
      codeValue: params.codeValue,
      enabled: true,
      createdAt: new Date().toISOString(),
      syncStatus: 'local',
    };
    await saveCheatRecord(record);
    await refreshVault();

    const sbUser = await getCurrentSupabaseUser();
    if (currentUser && sbUser) {
      await publishSupabaseActivityPost(sbUser, {
        username: currentUser.username,
        displayName: currentUser.displayName,
        postType: 'cheat_code',
        title: `${rom.title}: ${params.name}`,
        body: `Verified via RAM X-Ray at ${params.addrHex}.`,
        romHash: rom.romHash,
        systemId: rom.systemId,
        payload: {
          name: params.name,
          codeFormat: sys.defaultCheatFormat,
          codeValue: params.codeValue,
        },
      });
    }
    onCommunityCheatPublished?.();
    flashStatus(`Published "${params.name}" to your Cheats & Community.`);
  };

  const handleCaptureHostCanvasStream = (): MediaStream | null => {
    try {
      const iframeDoc = iframeRef.current?.contentDocument;
      const canvas = iframeDoc?.querySelector('#game canvas') || iframeDoc?.querySelector('canvas');
      if (canvas && typeof (canvas as HTMLCanvasElement).captureStream === 'function') {
        return (canvas as HTMLCanvasElement).captureStream(60);
      }
    } catch {
      // Cross-origin guard
    }
    return null;
  };

  const handleCrowdModifier = (kind: CrowdModifierType, senderName: string) => {
    if (!allowCrowdInterference) return;
    setActiveCrowdEffect(kind);
    const label =
      kind === 'flip-screen'
        ? 'Flipped Screen (10s)'
        : kind === 'dmg-green'
        ? 'DMG Pea-Soup Filter (12s)'
        : 'Confetti Burst';
    flashStatus(`${senderName} triggered Crowd Modifier: ${label}!`);
    window.setTimeout(() => {
      setActiveCrowdEffect((cur) => (cur === kind ? null : cur));
    }, kind === 'dmg-green' ? 12000 : kind === 'flip-screen' ? 10000 : 4000);
  };

  const handleBackWithAutoSave = useCallback(async () => {
    if (!coreReady || exitingWithSave) {
      onBack();
      return;
    }
    setExitingWithSave(true);
    await new Promise<void>((resolve) => {
      const timeout = window.setTimeout(() => {
        exitResolverRef.current = null;
        resolve();
      }, 1500);
      exitResolverRef.current = () => {
        window.clearTimeout(timeout);
        resolve();
      };
      const sent = postToEmulator({
        type: 'alawi:cmd-flush-exit',
        requestId: `exit-${Date.now()}`,
      });
      if (!sent) {
        window.clearTimeout(timeout);
        exitResolverRef.current = null;
        resolve();
      }
    });
    setExitingWithSave(false);
    onBack();
  }, [coreReady, exitingWithSave, onBack, postToEmulator]);

  const handleImportSaveFile = async (file: File) => {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const base64 = uint8ArrayToBase64(bytes);
    const isSram = /\.(sav|srm|dsv|eep|fla|sra)$/i.test(file.name);
    const saveType = isSram ? 'sram' : 'state';
    const slotNumber = isSram ? 0 : Math.min(9, saves.filter((s) => s.saveType === 'state').length + 1);

    const saved = await commitSaveSlot({
      rom,
      slotNumber,
      slotLabel: slotLabelInput.trim() || (isSram ? 'Imported In-Game Save' : file.name.replace(/\.[^.]+$/, '')),
      saveType,
      payloadBase64: base64,
      byteSize: bytes.byteLength,
    });

    setSlotLabelInput('');
    await refreshVault();
    onSavesUpdated();

    // If the game is already running, immediately offer/inject SRAM if imported
    if (isSram && coreReady) {
      postToEmulator({
        type: 'alawi:cmd-load-sram',
        requestId: `import-${Date.now()}`,
        payloadBase64: base64,
        label: saved.slotLabel || file.name,
      });
    } else {
      flashStatus(
        saved.syncStatus === 'synced'
          ? `Imported "${saved.slotLabel || file.name}" to Cloud Save Vault. Click Load to restore it.`
          : `Imported "${saved.slotLabel || file.name}" locally (${formatByteSize(saved.byteSize)}).`
      );
    }
  };

  const handleDeleteSlot = async (slot: SaveSlotRecord) => {
    await deleteSaveSlot(slot);
    await refreshVault();
    onSavesUpdated();
    flashStatus(`Deleted "${slot.slotLabel || `Slot 0${slot.slotNumber}`}".`);
  };

  const handleExportSave = (slot: SaveSlotRecord) => {
    if (!slot.payloadBase64) return;
    const bytes = base64ToUint8Array(slot.payloadBase64);
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${rom.filename.replace(/\.[^.]+$/, '')}_slot${slot.slotNumber}.${
      slot.saveType === 'sram' ? 'sav' : 'state'
    }`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleToggleCheat = async (cheat: CloudCheatRecord) => {
    const updated: CloudCheatRecord = { ...cheat, enabled: !cheat.enabled };
    await saveCheatRecord(updated);
    await refreshVault();
    flashStatus(`${updated.name} ${updated.enabled ? 'enabled' : 'disabled'}.`);
  };

  const handleAddCheat = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheatError(null);

    const trimmedName = newCheatName.trim();
    if (!trimmedName) {
      setCheatError('Enter a name for this cheat.');
      return;
    }

    const clientCheck = validateCheatCode(newCheatFormat, newCheatCode);
    if (!clientCheck.valid) {
      setCheatError(clientCheck.error || 'Invalid cheat code format.');
      return;
    }

    setSubmittingCheat(true);
    try {
      const res = await fetch('/api/validate/cheat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          codeFormat: newCheatFormat,
          codeValue: newCheatCode,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.valid) {
        setCheatError(data.error || 'Server rejected cheat code.');
        return;
      }

      const record: CloudCheatRecord = {
        id: `cheat-${crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36)}`,
        romHash: rom.romHash,
        systemId: rom.systemId,
        name: data.sanitized.name,
        codeFormat: data.sanitized.codeFormat,
        codeValue: data.sanitized.codeValue,
        enabled: true,
        createdAt: new Date().toISOString(),
        syncStatus: 'local',
      };

      await saveCheatRecord(record);
      setNewCheatName('');
      setNewCheatCode('');
      await refreshVault();
      flashStatus(`Added "${record.name}".`);
    } catch {
      setCheatError('Could not validate cheat code. Check connection and try again.');
    } finally {
      setSubmittingCheat(false);
    }
  };

  const handleRemoveCheat = async (id: string) => {
    await removeCheatRecord(id);
    await refreshVault();
    flashStatus('Removed cheat entry.');
  };

  const handleToggleFullscreen = () => {
    if (!document.fullscreenElement) {
      stageWrapperRef.current?.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const stageAspectStyle = useMemo<React.CSSProperties>(() => {
    if (aspectMode === 'stretch') {
      return { width: '100%', height: '100%', maxWidth: '1100px', minHeight: '420px' };
    }
    if (aspectMode === '16:9') {
      return { maxWidth: '920px', aspectRatio: '16 / 9' };
    }
    if (aspectMode === '4:3') {
      return { maxWidth: '760px', aspectRatio: '4 / 3' };
    }
    return {
      maxWidth: sys.dualScreen ? '480px' : '840px',
      aspectRatio: sys.aspectRatio,
    };
  }, [aspectMode, sys.aspectRatio, sys.dualScreen]);

  const formattedSessionTimer = `${String(Math.floor(sessionSeconds / 60)).padStart(2, '0')}:${String(
    sessionSeconds % 60
  ).padStart(2, '0')}`;

  const drawerContent = (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-[#2B2F36] space-y-3 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-[#F4F4F5]">Console Deck</h2>
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label="Close console deck drawer"
            className="md:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg hover:bg-[#24272E] text-neutral-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Console deck sections"
          className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#111214] border border-[#24272E]"
        >
          {(
            [
              { id: 'saves', label: `Saves (${saves.length})` },
              { id: 'cheats', label: `Cheats (${activeCheatCount})` },
              { id: 'xray', label: 'X-Ray RAM' },
              { id: 'soullink', label: pokemonProfile.isPokemon ? 'Soul Link ●' : 'Soul Link' },
              { id: 'party', label: activePartyCode ? `Party (${activePartyCode})` : 'Party P2P' },
              { id: 'settings', label: 'Hardware' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activeTab === t.id}
              onClick={() => setActiveTab(t.id)}
              className={`py-1.5 px-1.5 min-h-[34px] rounded-md text-[11px] font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                activeTab === t.id
                  ? 'bg-[#D4441F] text-white'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {activeTab === 'saves' && (
          <div className="space-y-4">
            {/* Live Auto-Sync Status */}
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 flex items-start gap-2.5">
              <Cloud className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-[11px] leading-relaxed text-neutral-200">
                <div className="font-semibold text-emerald-300">
                  {coreReady
                    ? lastAutoSyncAt
                      ? `Auto-Save Active · Synced ${lastAutoSyncAt}`
                      : 'Auto-Save Active'
                    : 'Preparing Auto-Save Bridge...'}
                </div>
                <p className="text-neutral-400 mt-0.5">
                  Saving inside the game automatically syncs to your alawiEMU Cloud Save Vault and restores when you return on any device.
                </p>
              </div>
            </div>

            {/* Instant One-Click Save Controls */}
            {sys.id !== '3ds' && (
              <div className="rounded-lg border border-[#2B2F36] bg-[#141619] p-3.5 space-y-2.5">
                <label htmlFor="save-slot-label" className="block text-xs font-medium text-neutral-300">
                  Slot Label <span className="text-neutral-500 font-normal">(optional)</span>
                </label>
                <input
                  id="save-slot-label"
                  type="text"
                  value={slotLabelInput}
                  onChange={(e) => setSlotLabelInput(e.target.value)}
                  maxLength={60}
                  placeholder="e.g. Before Elite Four, Boss Room"
                  className="w-full px-3 py-2 min-h-[38px] rounded-lg bg-[#111214] border border-[#2B2F36] text-xs text-white focus:border-[#D4441F] focus:outline-none"
                />

                <TactileButton
                  type="button"
                  disabled={!coreReady || savingNow}
                  onClick={() => handleQuickSave(true)}
                  className="w-full py-2.5 px-4 min-h-[44px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {savingNow ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : justSaved ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>
                    {savingNow
                      ? 'Saving to Cloud...'
                      : justSaved
                      ? 'Saved to Cloud Vault!'
                      : slotLabelInput.trim()
                      ? `Save State "${slotLabelInput.trim().slice(0, 18)}"`
                      : 'Save State to Cloud Now'}
                  </span>
                </TactileButton>

                <button
                  type="button"
                  disabled={!coreReady || savingNow}
                  onClick={handleManualSyncSram}
                  className="w-full py-2 px-3 min-h-[38px] rounded-lg border border-[#2B2F36] hover:border-[#7C9A7A] bg-[#111214] disabled:opacity-50 text-xs font-medium text-neutral-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <HardDrive className="w-3.5 h-3.5 text-[#7C9A7A]" />
                  <span>Sync In-Game Battery Save Now</span>
                </button>
              </div>
            )}

            {/* Saved Slots List with One-Click Load */}
            {saves.length === 0 ? (
              <div className="rounded-lg border border-[#24272E] bg-[#141619] p-5 text-center space-y-2">
                <Cloud className="w-5 h-5 text-neutral-500 mx-auto" />
                <p className="text-xs text-neutral-400">
                  No saves for this cartridge yet. Click <span className="text-white font-medium">Save State to Cloud Now</span> above, or save normally inside the game.
                </p>
              </div>
            ) : (
              <ul className="space-y-2.5">
                {saves.map((slot) => {
                  const typeLabel =
                    slot.saveType === 'sram'
                      ? 'In-Game Save'
                      : slot.saveType === 'autosave'
                      ? 'Auto-Save'
                      : 'Save State';
                  const isLoadingThis = loadingSlotId === slot.id;
                  return (
                    <li
                      key={slot.id}
                      className="rounded-lg border border-[#2B2F36] bg-[#141619] p-3 space-y-2.5"
                    >
                      <div className="flex items-start gap-2.5">
                        {slot.thumbnailDataUrl && (
                          <img
                            src={slot.thumbnailDataUrl}
                            alt={slot.slotLabel || `Slot ${slot.slotNumber}`}
                            className="w-16 h-12 rounded object-cover border border-[#2B2F36] bg-black shrink-0"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#F4F4F5] truncate">
                              {slot.slotLabel || (slot.saveType === 'sram' ? 'In-Game Save' : `Slot 0${slot.slotNumber}`)}
                            </span>
                            <span
                              className={`text-[11px] font-mono shrink-0 ${
                                slot.syncStatus === 'synced' ? 'text-emerald-400' : 'text-amber-400'
                              }`}
                            >
                              {slot.syncStatus === 'synced' ? 'Cloud' : 'Local'}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] font-mono text-neutral-400">
                            {typeLabel} · {formatByteSize(slot.byteSize)}
                          </div>
                          <div className="text-[10px] font-mono text-neutral-500 tabular-nums">
                            {new Date(slot.updatedAt).toLocaleString()}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 pt-0.5">
                        {sys.id !== '3ds' && (
                          <button
                            type="button"
                            disabled={!coreReady || !slot.payloadBase64 || isLoadingThis}
                            onClick={() => handleLoadSlot(slot)}
                            className="flex-1 py-1.5 px-2.5 min-h-[36px] rounded-md bg-[#7C9A7A] hover:bg-[#6E8B6C] disabled:opacity-45 text-[#111214] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            {isLoadingThis ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Play className="w-3.5 h-3.5 fill-current" />
                            )}
                            <span>{isLoadingThis ? 'Loading...' : 'Load'}</span>
                          </button>
                        )}
                        {(slot.saveType === 'state' || slot.saveType === 'autosave') &&
                          slot.payloadBase64 && (
                            <button
                              type="button"
                              disabled={sharingSlotId === slot.id}
                              onClick={() => void handleShareCheckpoint(slot)}
                              aria-label="Share Jump-In Checkpoint to Community"
                              title="Share Jump-In Checkpoint to Community"
                              className="min-w-[36px] min-h-[36px] rounded-md bg-[#24272E] hover:bg-[#D4441F] text-neutral-200 hover:text-white flex items-center justify-center cursor-pointer"
                            >
                              {sharingSlotId === slot.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Share2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() => handleExportSave(slot)}
                          aria-label={`Download ${slot.slotLabel || `Slot ${slot.slotNumber}`}`}
                          title="Download backup file"
                          className="min-w-[36px] min-h-[36px] rounded-md bg-[#24272E] hover:bg-[#323741] text-neutral-200 flex items-center justify-center cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSlot(slot)}
                          aria-label={`Delete ${slot.slotLabel || `Slot ${slot.slotNumber}`}`}
                          title="Delete save"
                          className="min-w-[36px] min-h-[36px] rounded-md border border-[#2B2F36] hover:border-red-500/60 hover:text-red-400 flex items-center justify-center text-neutral-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Optional Advanced Import for External .sav / .state Files */}
            <div className="pt-2 border-t border-[#24272E]">
              <button
                type="button"
                onClick={() => setShowManualUpload((v) => !v)}
                className="w-full flex items-center justify-between py-1.5 text-xs text-neutral-400 hover:text-neutral-200 cursor-pointer"
              >
                <span>Import external .sav / .state file</span>
                {showManualUpload ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
              {showManualUpload && (
                <button
                  type="button"
                  onClick={() => saveFileInputRef.current?.click()}
                  className="mt-2 w-full py-2.5 px-3 min-h-[40px] rounded-lg border border-dashed border-[#3A3F4A] hover:border-[#D4441F] bg-[#141619] text-xs font-medium text-neutral-300 flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[#FF7A52]" />
                  <span>Choose .sav / .srm / .state File</span>
                </button>
              )}
            </div>
          </div>
        )}

        {activeTab === 'cheats' && (
          <div className="space-y-5">
            <div className="space-y-2.5">
              {cheats.length === 0 ? (
                <p className="text-xs text-neutral-400 rounded-lg border border-[#24272E] bg-[#141619] p-4">
                  No cheats saved for this cartridge yet. Add Action Replay, GameShark, CWCheat, or Game Genie codes below.
                </p>
              ) : (
                cheats.map((cheat) => (
                  <div
                    key={cheat.id}
                    className="rounded-lg border border-[#2B2F36] bg-[#141619] p-3 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#F4F4F5]">{cheat.name}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-neutral-400 break-all">
                        {cheat.codeValue}
                      </div>
                      <div className="mt-1 text-[11px] text-neutral-500">{cheat.codeFormat}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={cheat.enabled}
                        aria-label={`Toggle ${cheat.name}`}
                        onClick={() => handleToggleCheat(cheat)}
                        className={`px-3 py-1.5 min-h-[36px] rounded-md text-xs font-medium transition-colors cursor-pointer ${
                          cheat.enabled
                            ? 'bg-[#7C9A7A] text-[#111214] font-semibold'
                            : 'bg-[#24272E] text-neutral-400 hover:text-white'
                        }`}
                      >
                        {cheat.enabled ? 'Active' : 'Off'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveCheat(cheat.id)}
                        aria-label={`Delete cheat ${cheat.name}`}
                        className="min-w-[36px] min-h-[36px] rounded-md hover:bg-red-500/10 text-neutral-500 hover:text-red-400 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleAddCheat} className="pt-4 border-t border-[#24272E] space-y-3">
              <h3 className="text-xs font-semibold text-neutral-300">Add Cheat Code</h3>

              <div>
                <label htmlFor="cheat-name" className="block text-xs text-neutral-400 mb-1">
                  Description
                </label>
                <input
                  id="cheat-name"
                  type="text"
                  value={newCheatName}
                  onChange={(e) => setNewCheatName(e.target.value)}
                  placeholder="e.g. Max Coins"
                  className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-[#111214] border border-[#2B2F36] text-xs text-white focus:border-[#D4441F] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="cheat-format" className="block text-xs text-neutral-400 mb-1">
                  Code Format
                </label>
                <select
                  id="cheat-format"
                  value={newCheatFormat}
                  onChange={(e) => setNewCheatFormat(e.target.value as CheatFormat)}
                  className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-[#111214] border border-[#2B2F36] text-xs text-white focus:border-[#D4441F] focus:outline-none"
                >
                  <option value="action-replay">Action Replay (DS / GBA)</option>
                  <option value="gameshark">GameShark (GBA / N64 / PS1)</option>
                  <option value="cwcheat">CWCheat (PSP)</option>
                  <option value="game-genie">Game Genie (SNES / NES / GB)</option>
                </select>
              </div>

              <div>
                <label htmlFor="cheat-value" className="block text-xs text-neutral-400 mb-1">
                  Hex Code
                </label>
                <textarea
                  id="cheat-value"
                  rows={2}
                  value={newCheatCode}
                  onChange={(e) => setNewCheatCode(e.target.value)}
                  placeholder={
                    newCheatFormat === 'cwcheat'
                      ? '_L 0x20001234 0x000003E7'
                      : newCheatFormat === 'game-genie'
                      ? '7E00-01FF'
                      : '0202450C 000003E7'
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#111214] border border-[#2B2F36] font-mono text-xs text-white focus:border-[#D4441F] focus:outline-none"
                />
              </div>

              {cheatError && (
                <p role="alert" className="text-xs text-red-400">
                  {cheatError}
                </p>
              )}

              <TactileButton
                type="submit"
                disabled={submittingCheat}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 min-h-[42px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{submittingCheat ? 'Validating...' : 'Validate & Save Cheat'}</span>
              </TactileButton>
            </form>
          </div>
        )}

        {activeTab === 'xray' && (
          <RamXRayPanel
            coreReady={coreReady}
            candidates={ramCandidates}
            totalMatches={ramTotalMatches}
            heapLength={ramHeapLength}
            scanning={ramScanning}
            frozenEntries={frozenRam}
            onRunScan={handleRunRamScan}
            onResetScan={() => {
              setRamCandidates([]);
              setRamTotalMatches(0);
            }}
            onWriteAddress={handleWriteRam}
            onToggleFreeze={handleToggleFreezeRam}
            onPublishCode={handlePublishRamCode}
          />
        )}

        {activeTab === 'soullink' && (
          <SoulLinkPanel
            romTitle={rom.title}
            romHash={rom.romHash}
            systemId={rom.systemId}
            currentUser={currentUser}
            liveParty={liveParty}
            partnerParty={partnerParty}
            roomCode={activePartyCode}
            faintBanner={faintBanner}
            onDismissFaintBanner={() => setFaintBanner(null)}
            onBroadcastFaint={(monName, routeName) => {
              void partySessionRef.current?.sendSoulLinkEvent('faint-alert', {
                pokemonName: monName,
                routeName,
              });
              flashStatus(`Soul Link Faint recorded: ${monName} (${routeName}).`);
            }}
            onSoulLinkUpdated={onSoulLinkUpdated}
          />
        )}

        {activeTab === 'party' && (
          <PartyCoopPanel
            romTitle={rom.title}
            romHash={rom.romHash}
            systemId={rom.systemId}
            currentUser={currentUser}
            companionConfig={companionConfig}
            initialPartyCode={initialPartyCode}
            allowCrowdInterference={allowCrowdInterference}
            onToggleCrowdInterference={setAllowCrowdInterference}
            onAttachHostCanvasStream={handleCaptureHostCanvasStream}
            onP2InputReceived={(keyIndex, pressed) => {
              postToEmulator({ type: 'alawi:cmd-p2-input', keyIndex, pressed });
            }}
            onCrowdModifierReceived={handleCrowdModifier}
            onSoulLinkFaintReceived={(monName, routeName, senderName) => {
              setFaintBanner(`${senderName} lost ${monName} on ${routeName}! Box your linked partner.`);
              setActiveTab('soullink');
            }}
            onPartyConnected={(code, session) => {
              setActivePartyCode(code);
              partySessionRef.current = session;
              onPartySessionStarted?.();
            }}
            onPartyDisconnected={() => {
              setActivePartyCode('');
              partySessionRef.current = null;
            }}
          />
        )}

        {activeTab === 'settings' && (
          <div className="space-y-5 text-xs">
            <div className="space-y-2">
              <div className="font-semibold text-neutral-200">Hardware Performance Profile</div>
              <div className="grid grid-cols-1 gap-2">
                {(['low-end', 'balanced', 'crisp'] as PerformancePreset[]).map((p) => {
                  const cfg = getPerformancePresetConfig(p);
                  const active = performancePreset === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => onChangePreset(p)}
                      className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-[#D4441F] bg-[#D4441F]/10'
                          : 'border-[#2B2F36] bg-[#141619] hover:border-[#3E4450]'
                      }`}
                    >
                      <div className="flex items-center justify-between font-medium text-[#F4F4F5]">
                        <span>{cfg.label}</span>
                        {active && <Check className="w-3.5 h-3.5 text-[#FF7A52]" />}
                      </div>
                      <p className="mt-1 text-[11px] text-neutral-400">{cfg.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-[#24272E]">
              <div className="font-semibold text-neutral-200">Aspect Ratio</div>
              <div className="grid grid-cols-4 gap-1.5">
                {(['native', '4:3', '16:9', 'stretch'] as AspectMode[]).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => setAspectMode(ratio)}
                    className={`py-2 px-1.5 min-h-[36px] rounded-lg border text-[11px] font-medium capitalize cursor-pointer ${
                      aspectMode === ratio
                        ? 'border-[#D4441F] bg-[#D4441F] text-white'
                        : 'border-[#2B2F36] bg-[#141619] text-neutral-400 hover:text-white'
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-[#24272E]">
              <div className="font-semibold text-neutral-200">Display Filter</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['clean', 'lcd', 'crt'] as ShaderMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setShader(mode)}
                    className={`py-2 px-2 min-h-[38px] rounded-lg border text-xs font-medium capitalize cursor-pointer ${
                      shader === mode
                        ? 'border-[#D4441F] bg-[#D4441F] text-white'
                        : 'border-[#2B2F36] bg-[#141619] text-neutral-400 hover:text-white'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-[#24272E] space-y-2">
              <div className="font-semibold text-neutral-200 flex items-center gap-1.5">
                <Gamepad2 className="w-3.5 h-3.5 text-[#7C9A7A]" />
                <span>Controller Status</span>
              </div>
              <p className="text-[11px] text-neutral-400">
                {connectedGamepad
                  ? `Connected: ${connectedGamepad}`
                  : 'Connect any USB or Bluetooth controller, or use built-in touch and keyboard controls.'}
              </p>
            </div>

            <div className="pt-3 border-t border-[#24272E] space-y-1.5">
              <div className="font-semibold text-neutral-200 flex items-center gap-1.5">
                <Keyboard className="w-3.5 h-3.5 text-[#7C9A7A]" />
                <span>Quick Keyboard Controls</span>
              </div>
              <p className="text-[11px] text-neutral-400 font-mono">
                Arrow Keys: D-Pad · Z / X: A / B · Enter: Start · Shift: Select · Space: Fast Forward
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div ref={stageWrapperRef} className="min-h-screen flex flex-col bg-[#111214] text-[#F4F4F5]">
      <input
        ref={saveFileInputRef}
        type="file"
        accept=".sav,.srm,.state,.dsv,.eep,.fla,.sra"
        aria-label="Import save file"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleImportSaveFile(file);
            e.target.value = '';
          }
        }}
      />

      <header className="h-14 px-3 sm:px-5 border-b border-[#24272E] bg-[#15171B] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            disabled={exitingWithSave}
            onClick={() => {
              void handleBackWithAutoSave();
            }}
            aria-label="Save progress and return to library"
            className="min-w-[40px] min-h-[40px] rounded-lg border border-[#2B2F36] hover:bg-[#21242A] disabled:opacity-60 flex items-center justify-center text-neutral-300 shrink-0 cursor-pointer"
          >
            {exitingWithSave ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#FF7A52]" />
            ) : (
              <ArrowLeft className="w-4 h-4" />
            )}
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-sm sm:text-base font-bold truncate">{rom.title}</h1>
            <div className="text-[11px] font-mono text-neutral-400 tabular-nums truncate">
              {sys.shortName} · Session {formattedSessionTimer}
              {lastAutoSyncAt ? ` · Synced ${lastAutoSyncAt}` : coreReady ? ' · Auto-Save On' : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <ChiptuneOscilloscope active={coreReady} samplesRef={audioSamplesRef} />

          <button
            type="button"
            onClick={() => setRexPipVisible((v) => !v)}
            title={rexPipVisible ? 'Hide Rex PIP' : 'Show Rex PIP'}
            className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 min-h-[38px] rounded-lg border text-xs font-mono cursor-pointer ${
              rexPipVisible
                ? 'border-[#7C9A7A]/60 bg-[#7C9A7A]/10 text-[#7C9A7A]'
                : 'border-[#2B2F36] text-neutral-400 hover:text-white'
            }`}
          >
            <span>{companionConfig.name || 'Rex'}</span>
          </button>

          {sys.id !== '3ds' && (
            <>
              <TactileButton
                type="button"
                disabled={!coreReady || savingNow}
                onClick={() => handleQuickSave(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                {savingNow ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : justSaved ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>{savingNow ? 'Saving...' : justSaved ? 'Saved!' : 'Quick Save'}</span>
              </TactileButton>

              {latestLoadableState && (
                <button
                  type="button"
                  disabled={!coreReady || loadingSlotId !== null}
                  onClick={() => handleLoadSlot(latestLoadableState)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-lg border border-[#2B2F36] hover:border-[#7C9A7A] hover:bg-[#21242A] disabled:opacity-50 text-neutral-200 text-xs font-medium whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-[#7C9A7A]" />
                  <span className="hidden sm:inline">Quick Load</span>
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={() => setImmersiveMode((v) => !v)}
            aria-label={immersiveMode ? 'Show console deck' : 'Enter immersive focus mode'}
            className="hidden md:inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg border border-[#2B2F36] hover:bg-[#21242A] text-xs text-neutral-300 cursor-pointer"
          >
            {immersiveMode ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{immersiveMode ? 'Show Deck' : 'Focus'}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleFullscreen}
            aria-label="Toggle fullscreen"
            className="hidden lg:flex min-w-[38px] min-h-[38px] rounded-lg border border-[#2B2F36] hover:bg-[#21242A] items-center justify-center text-neutral-300 cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            aria-label="Open saves, cheats, and hardware settings"
            className="md:hidden inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg border border-[#2B2F36] bg-[#191B1F] text-xs font-medium text-neutral-200 cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>Deck</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex flex-col md:flex-row min-h-0">
        <div className="flex-1 flex flex-col items-center justify-center p-3 sm:p-6 bg-[#0E0F12] relative">
          {statusMessage && (
            <div
              role="status"
              aria-live="polite"
              className="absolute top-4 left-1/2 -translate-x-1/2 z-20 px-3.5 py-2 rounded-lg bg-[#191B1F] border border-[#3A3F4A] text-xs font-medium text-[#F4F4F5] flex items-center gap-2 whitespace-nowrap max-w-[92vw] truncate"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#FF7A52] shrink-0" />
              <span className="truncate">{statusMessage}</span>
            </div>
          )}

          <CartridgeInsertFrame
            keyId={rom.id}
            className="w-full flex-1 flex items-center justify-center min-h-[320px]"
          >
            {sys.id === '3ds' ? (
              <div className="max-w-lg rounded-xl border border-[#2B2F36] bg-[#191B1F] p-6 space-y-4">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="font-display text-lg font-bold">
                      3DS Low-End Device Protection Notice
                    </h2>
                    <p className="mt-1.5 text-sm text-neutral-400 leading-relaxed">
                      alawiEMU parsed your Nintendo 3DS header (
                      <span className="font-mono text-xs text-neutral-200">
                        {rom.regionHint} · {rom.romHash.slice(0, 12)}
                      </span>
                      ). Full 3DS hardware acceleration requires sustained desktop WebGPU + 4GB+ RAM and would overwhelm low-end mobile browsers.
                    </p>
                  </div>
                </div>
                <p className="text-xs text-neutral-400">
                  You can still manage, validate, and sync your 3DS save files and Action Replay cheats in your Cloud Save Vault using the Console Deck panel.
                </p>
              </div>
            ) : wasmError ? (
              <div className="max-w-md rounded-xl border border-red-500/40 bg-[#191B1F] p-6 text-sm text-red-300">
                {wasmError}
              </div>
            ) : wasmIframeSrcDoc ? (
              <div
                className={`relative rounded-xl overflow-hidden border border-[#2B2F36] bg-black w-full transition-all duration-300 ${
                  activeCrowdEffect === 'flip-screen' ? 'rotate-180' : ''
                } ${
                  activeCrowdEffect === 'dmg-green'
                    ? 'sepia hue-rotate-[55deg] saturate-150 contrast-125'
                    : ''
                }`}
                style={stageAspectStyle}
              >
                <iframe
                  ref={iframeRef}
                  title={`${rom.title} Console Runtime`}
                  srcDoc={wasmIframeSrcDoc}
                  allow="autoplay; gamepad; fullscreen"
                  className="w-full h-full border-0"
                />

                {/* Mechanical Boot Theatre CRT Warm-Up Curtain */}
                {bootTheatreVisible && (
                  <div
                    onClick={() => setBootTheatreVisible(false)}
                    className="absolute inset-0 z-20 bg-[#0A0B0E] flex flex-col items-center justify-center gap-2 cursor-pointer"
                  >
                    <div className="w-3/4 h-[2px] bg-[#7C9A7A] shadow-[0_0_18px_#7C9A7A] animate-pulse" />
                    <span className="font-mono text-[11px] text-[#7C9A7A] tracking-widest uppercase">
                      CARTRIDGE LOCKED · {sys.shortName} BUS READY
                    </span>
                  </div>
                )}

                {/* Crowd Modifier Confetti Overlay */}
                {activeCrowdEffect === 'confetti' && (
                  <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                    <div className="px-3 py-1.5 rounded-md bg-[#D4441F]/90 text-white font-mono text-xs font-bold animate-bounce">
                      CROWD CHEER!
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-sm font-mono text-neutral-400">{bootMessage}</div>
            )}
          </CartridgeInsertFrame>

          {/* Compact Toggleable In-Player Rex PIP */}
          {rexPipVisible && (
            <div className="hidden sm:flex items-center gap-2.5 absolute bottom-4 right-4 z-10 px-2.5 py-2 rounded-xl border border-[#2B2F36] bg-[#15171B]/95 backdrop-blur-sm shadow-lg">
              <DinoSprite config={companionConfig} mood={rexPipMood} size={42} showBackground />
              <div className="max-w-[160px]">
                <div className="font-mono text-[10px] text-[#7C9A7A] uppercase tracking-wider">
                  {companionConfig.name || 'Rex'} · {rexPipMood}
                </div>
                <div className="text-[11px] text-neutral-300 truncate">
                  {rexPipNote || (coreReady ? 'Watching SRAM bus...' : 'Spinning up ROM...')}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRexPipVisible(false)}
                aria-label="Hide companion PIP"
                className="text-neutral-500 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {!immersiveMode && (
          <aside className="hidden md:flex md:w-[370px] lg:w-[400px] border-l border-[#24272E] bg-[#191B1F] flex-col shrink-0 max-h-[calc(100vh-3.5rem)]">
            {drawerContent}
          </aside>
        )}
      </div>

      <SlideDrawer
        open={mobileDrawerOpen}
        onClose={() => setMobileDrawerOpen(false)}
        title="Console Deck"
      >
        {drawerContent}
      </SlideDrawer>
    </div>
  );
};
