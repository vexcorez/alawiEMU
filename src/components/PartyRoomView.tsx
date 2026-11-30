import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Gamepad2,
  MonitorPlay,
  Radio,
  Send,
  Shield,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import type { RomEntry } from '../lib/localDb';
import type { PartyRoomRecord, PlatformUser } from '../lib/platformTypes';
import { createSupabasePartyRoom, getCurrentSupabaseUser, getSupabasePartyRoom } from '../lib/supabase';
import {
  generatePartyCode,
  PartyRealtimeSession,
  type CrowdModifierType,
  type PartyChatMessage,
  type PartyMemberPresence,
} from '../lib/webrtcParty';
import { DinoSprite } from './DinoSprite';
import { TactileButton } from './MotionPrimitives';

interface PartyRoomViewProps {
  roomCodeFromUrl: string | null;
  currentUser: PlatformUser | null;
  roms: RomEntry[];
  onNavigate: (path: string) => void;
  onLaunchRomInParty: (rom: RomEntry, roomCode: string) => void;
  onPartyActivity?: () => void;
}

// Keyboard to EmulatorJS Player 2 button index map (RetroPad standard indices)
const P2_KEY_MAP: Record<string, { index: number; label: string }> = {
  ArrowUp: { index: 4, label: 'Up' },
  KeyW: { index: 4, label: 'Up' },
  ArrowDown: { index: 5, label: 'Down' },
  KeyS: { index: 5, label: 'Down' },
  ArrowLeft: { index: 6, label: 'Left' },
  KeyA: { index: 6, label: 'Left' },
  ArrowRight: { index: 7, label: 'Right' },
  KeyD: { index: 7, label: 'Right' },
  KeyZ: { index: 0, label: 'B' },
  KeyX: { index: 8, label: 'A' },
  KeyQ: { index: 10, label: 'L' },
  KeyE: { index: 11, label: 'R' },
  Enter: { index: 3, label: 'Start' },
  ShiftRight: { index: 2, label: 'Select' },
};

export const PartyRoomView: React.FC<PartyRoomViewProps> = ({
  roomCodeFromUrl,
  currentUser,
  roms,
  onNavigate,
  onLaunchRomInParty,
  onPartyActivity,
}) => {
  const [joinCodeInput, setJoinCodeInput] = useState(roomCodeFromUrl || '');
  const [roomTitleInput, setRoomTitleInput] = useState('Friday Night Couch Co-Op');
  const [selectedRomId, setSelectedRomId] = useState(roms[0]?.id || '');
  const [allowCrowdModifiers, setAllowCrowdModifiers] = useState(true);
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(
    roomCodeFromUrl ? roomCodeFromUrl.toUpperCase() : null
  );
  const [roomRecord, setRoomRecord] = useState<PartyRoomRecord | null>(null);
  const [members, setMembers] = useState<PartyMemberPresence[]>([]);
  const [messages, setMessages] = useState<PartyChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [connState, setConnState] = useState<string>('idle');
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [p2InputEnabled, setP2InputEnabled] = useState(false);
  const [activeKeys, setActiveKeys] = useState<string[]>([]);
  const [copiedLink, setCopiedLink] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const sessionRef = useRef<PartyRealtimeSession | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (roomCodeFromUrl) {
      setActiveRoomCode(roomCodeFromUrl.toUpperCase());
      setJoinCodeInput(roomCodeFromUrl.toUpperCase());
    }
  }, [roomCodeFromUrl]);

  useEffect(() => {
    if (videoRef.current && remoteStream) {
      videoRef.current.srcObject = remoteStream;
    }
  }, [remoteStream]);

  // Connect to Realtime Presence & WebRTC Signaling channel whenever activeRoomCode changes
  useEffect(() => {
    if (!activeRoomCode || !currentUser) return;
    let cancelled = false;

    void getSupabasePartyRoom(activeRoomCode).then((rec) => {
      if (!cancelled && rec) setRoomRecord(rec);
    });

    const session = new PartyRealtimeSession(
      activeRoomCode,
      {
        userId: currentUser.id,
        username: currentUser.username,
        displayName: currentUser.displayName,
        companion: currentUser.companion,
        role: 'spectator',
        nowPlayingTitle: currentUser.currentlyPlaying?.title,
        nowPlayingSystem: currentUser.currentlyPlaying?.systemId,
        joinedAt: new Date().toISOString(),
      },
      {
        onPresenceChange: (nextMembers) => {
          if (!cancelled) setMembers(nextMembers);
        },
        onChatMessage: (msg) => {
          if (!cancelled) setMessages((prev) => [...prev.slice(-60), msg]);
        },
        onRemoteStream: (stream) => {
          if (!cancelled) {
            setRemoteStream(stream);
            setStatusNotice('Live P2P Couch Co-Op video feed connected!');
          }
        },
        onConnectionStateChange: (state) => {
          if (!cancelled) setConnState(state);
        },
        onCrowdModifier: (mod) => {
          if (!cancelled) {
            setStatusNotice(`${mod.senderName} triggered "${mod.type}"!`);
            window.setTimeout(() => setStatusNotice(null), 3200);
          }
        },
      }
    );

    sessionRef.current = session;
    void session.connect().then((ok) => {
      if (!cancelled && ok) {
        onPartyActivity?.();
      }
    });

    return () => {
      cancelled = true;
      setRemoteStream(null);
      void session.destroy();
      if (sessionRef.current === session) sessionRef.current = null;
    };
  }, [activeRoomCode, currentUser]);

  // Forward Player 2 keyboard inputs over WebRTC RTCDataChannel (zero Postgres writes)
  useEffect(() => {
    if (!p2InputEnabled) return;
    const handleKey = (pressed: boolean) => (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const mapped = P2_KEY_MAP[e.code];
      if (!mapped) return;
      e.preventDefault();
      sessionRef.current?.sendPlayer2Input(mapped.index, pressed);
      setActiveKeys((prev) => {
        if (pressed) return prev.includes(mapped.label) ? prev : [...prev, mapped.label];
        return prev.filter((k) => k !== mapped.label);
      });
    };

    const down = handleKey(true);
    const up = handleKey(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [p2InputEnabled]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const code = generatePartyCode();
    const chosenRom = roms.find((r) => r.id === selectedRomId) || null;
    const sbUser = await getCurrentSupabaseUser();
    if (sbUser && currentUser) {
      const res = await createSupabasePartyRoom(sbUser, {
        code,
        hostUsername: currentUser.username,
        title: roomTitleInput.trim() || 'Couch Co-Op Room',
        gameHash: chosenRom?.romHash || null,
        gameTitle: chosenRom?.title || null,
        systemId: chosenRom?.systemId || null,
        allowCrowdModifiers,
      });
      if (res.room) setRoomRecord(res.room);
    }
    setActiveRoomCode(code);
    onNavigate(`/party/${code}`);
  };

  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = joinCodeInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (clean.length < 4) {
      setErrorMsg('Enter a valid 6-character party invite code.');
      return;
    }
    setErrorMsg(null);
    setActiveRoomCode(clean);
    onNavigate(`/party/${clean}`);
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || !sessionRef.current) return;
    const sent = await sessionRef.current.sendChat(chatInput);
    if (sent) {
      setMessages((prev) => [...prev.slice(-60), sent]);
      setChatInput('');
    }
  };

  const handleTriggerModifier = async (type: CrowdModifierType) => {
    if (!sessionRef.current) return;
    const res = await sessionRef.current.sendCrowdModifier(type);
    if (!res.ok && res.error) {
      setStatusNotice(res.error);
      window.setTimeout(() => setStatusNotice(null), 2600);
    } else {
      setStatusNotice(`Sent ${type} modifier to host screen!`);
      window.setTimeout(() => setStatusNotice(null), 2600);
    }
  };

  const handleCopyInvite = () => {
    if (!activeRoomCode) return;
    const url = `${window.location.origin}/party/${activeRoomCode}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2000);
  };

  const hostMember = members.find((m) => m.role === 'host') || members[0] || null;

  if (!currentUser) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <Users className="w-10 h-10 text-[#D4441F] mx-auto" />
        <h1 className="font-display text-2xl font-bold">Sign in to join Couch Co-Op Parties</h1>
        <p className="text-sm text-neutral-500">
          Party Rooms use real-time presence and direct WebRTC streaming for 2–4 player local multiplayer classics.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-neutral-200 dark:border-[#24272E]">
        <div>
          <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
            WebRTC P2P Couch Co-Op · Watch Parties · Live Presence
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight">
            {activeRoomCode ? `Party Room ${activeRoomCode}` : 'Couch Co-Op & Watch Parties'}
          </h1>
        </div>
        {activeRoomCode && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleCopyInvite}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:border-[#D4441F] text-xs font-mono font-semibold cursor-pointer"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedLink ? 'Invite Copied' : `/party/${activeRoomCode}`}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveRoomCode(null);
                onNavigate('/party');
              }}
              className="px-3.5 py-2 min-h-[40px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] text-xs font-medium cursor-pointer"
            >
              Leave Room
            </button>
          </div>
        )}
      </div>

      {/* Lobby: Create or Join Room */}
      {!activeRoomCode ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateRoom}
            className="lg:col-span-7 rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 space-y-5"
          >
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-[#D4441F]" />
              <h2 className="font-display text-lg font-bold">Host a Couch Co-Op Party</h2>
            </div>
            <p className="text-xs text-neutral-500 leading-relaxed">
              Built for native local-multiplayer classics (Smash 64, Mario Kart, Streets of Rage, Contra, Tekken 3).
              Your EmulatorJS canvas and audio stream peer-to-peer over WebRTC while Player 2 sends controller inputs directly.
            </p>
            <div>
              <label htmlFor="party-title" className="block text-xs font-medium text-neutral-500 mb-1.5">
                Party Room Title
              </label>
              <input
                id="party-title"
                type="text"
                value={roomTitleInput}
                onChange={(e) => setRoomTitleInput(e.target.value)}
                maxLength={80}
                className="w-full px-3.5 py-2.5 min-h-[42px] rounded-lg bg-neutral-50 dark:bg-[#111214] border border-neutral-300 dark:border-[#2B2F36] text-sm"
              />
            </div>

            {roms.length > 0 && (
              <div>
                <label htmlFor="party-rom" className="block text-xs font-medium text-neutral-500 mb-1.5">
                  Featured Cartridge (optional)
                </label>
                <select
                  id="party-rom"
                  value={selectedRomId}
                  onChange={(e) => setSelectedRomId(e.target.value)}
                  className="w-full px-3.5 py-2.5 min-h-[42px] rounded-lg bg-neutral-50 dark:bg-[#111214] border border-neutral-300 dark:border-[#2B2F36] text-sm"
                >
                  {roms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title} ({r.systemId.toUpperCase()})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <label className="flex items-center gap-2.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={allowCrowdModifiers}
                onChange={(e) => setAllowCrowdModifiers(e.target.checked)}
                className="accent-[#D4441F]"
              />
              <span>Allow Crowd Interference (rate-limited Screen Flip, DMG Filter &amp; Confetti)</span>
            </label>

            <TactileButton
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-sm font-semibold cursor-pointer"
            >
              <Users className="w-4 h-4" />
              <span>Create 6-Char Invite Room</span>
            </TactileButton>
          </form>

          <form
            onSubmit={handleJoinRoom}
            className="lg:col-span-5 rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 space-y-4 flex flex-col justify-between"
          >
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <Gamepad2 className="w-4 h-4 text-[#7C9A7A]" />
                <h2 className="font-display text-lg font-bold">Join by Invite Code</h2>
              </div>
              <p className="text-xs text-neutral-500 leading-relaxed">
                Enter a friend&apos;s 6-character code to spectate their live run, jump in as Player 2 over WebRTC, or trigger crowd modifiers.
              </p>
              <div>
                <label htmlFor="join-code" className="block text-xs font-medium text-neutral-500 mb-1.5">
                  Room Code
                </label>
                <input
                  id="join-code"
                  type="text"
                  maxLength={8}
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  placeholder="XK922A"
                  className="w-full px-4 py-3 min-h-[46px] rounded-lg bg-neutral-50 dark:bg-[#111214] border border-neutral-300 dark:border-[#2B2F36] font-mono text-lg tracking-widest uppercase text-center"
                />
              </div>
              {errorMsg && <p className="text-xs text-red-500">{errorMsg}</p>}
            </div>

            <TactileButton
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-lg bg-[#141518] dark:bg-[#24272E] hover:bg-[#D4441F] text-white text-sm font-semibold cursor-pointer"
            >
              <MonitorPlay className="w-4 h-4" />
              <span>Enter Party Room</span>
            </TactileButton>
          </form>
        </div>
      ) : (
        /* ACTIVE PARTY ROOM */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 8 cols: Live WebRTC Stage + P2 Controller + Host Launcher */}
          <div className="lg:col-span-8 space-y-5">
            <div className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-[#111214] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#24272E] flex flex-wrap items-center justify-between gap-3 text-xs text-neutral-300">
                <div className="flex items-center gap-2 font-mono">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      remoteStream ? 'bg-emerald-400' : connState === 'connected' ? 'bg-[#7C9A7A]' : 'bg-amber-400'
                    }`}
                  />
                  <span>{roomRecord?.title || `Room ${activeRoomCode}`}</span>
                  <span className="text-neutral-500">· {connState}</span>
                </div>
                <div className="flex items-center gap-2">
                  {hostMember && hostMember.userId !== currentUser.id && (
                    <button
                      type="button"
                      onClick={() => void sessionRef.current?.requestStreamFromHost(hostMember.userId)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-xs font-semibold cursor-pointer"
                    >
                      <MonitorPlay className="w-3.5 h-3.5" />
                      <span>Connect to Host Stream</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setP2InputEnabled((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                      p2InputEnabled
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                        : 'border-[#2B2F36] text-neutral-300 hover:border-[#D4441F]'
                    }`}
                  >
                    <Gamepad2 className="w-3.5 h-3.5" />
                    <span>{p2InputEnabled ? 'Player 2 Active' : 'Take Player 2 Pad'}</span>
                  </button>
                </div>
              </div>

              <div className="aspect-video bg-[#0B0C0E] relative flex items-center justify-center">
                {remoteStream ? (
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="p-8 text-center max-w-md space-y-4">
                    <MonitorPlay className="w-10 h-10 text-neutral-600 mx-auto" />
                    <div className="font-display text-lg font-bold text-white">
                      Waiting for Host Emulator Stream
                    </div>
                    <p className="text-xs text-neutral-400 leading-relaxed">
                      Hosting this room? Launch any local-multiplayer cartridge below to stream your
                      live 60fps canvas + audio directly into Party Room <span className="font-mono text-[#FF7A52]">{activeRoomCode}</span>.
                    </p>
                    {roms.length > 0 && (
                      <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-2">
                        <select
                          aria-label="Choose cartridge to stream"
                          value={selectedRomId || roms[0]?.id}
                          onChange={(e) => setSelectedRomId(e.target.value)}
                          className="px-3 py-2 rounded-lg bg-[#191B1F] border border-[#2B2F36] text-xs text-white"
                        >
                          {roms.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.title} ({r.systemId.toUpperCase()})
                            </option>
                          ))}
                        </select>
                        <TactileButton
                          type="button"
                          onClick={() => {
                            const target = roms.find((r) => r.id === (selectedRomId || roms[0]?.id));
                            if (target) onLaunchRomInParty(target, activeRoomCode);
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-xs font-semibold cursor-pointer"
                        >
                          <Radio className="w-3.5 h-3.5" />
                          <span>Host &amp; Stream Cartridge</span>
                        </TactileButton>
                      </div>
                    )}
                  </div>
                )}

                {p2InputEnabled && (
                  <div className="absolute bottom-3 left-3 px-3 py-1.5 rounded-lg bg-black/75 border border-emerald-500/40 font-mono text-[11px] text-emerald-300">
                    P2 Controls: Arrows/WASD · Z=B · X=A · Enter=Start
                    {activeKeys.length > 0 ? ` · Pressing: ${activeKeys.join('+')}` : ''}
                  </div>
                )}
              </div>
            </div>

            {/* Crowd Modifiers Bar */}
            <div className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-display font-bold">
                  <Zap className="w-4 h-4 text-[#D4441F]" />
                  <span>Live Crowd Modifiers</span>
                </div>
                <p className="text-xs text-neutral-500">
                  Rate-limited (6s) visual effects applied to the host&apos;s screen when Crowd Interference is enabled.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleTriggerModifier('flip-screen')}
                  className="px-3 py-2 rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:border-[#D4441F] text-xs font-medium cursor-pointer"
                >
                  Flip Screen 10s
                </button>
                <button
                  type="button"
                  onClick={() => void handleTriggerModifier('dmg-green')}
                  className="px-3 py-2 rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:border-[#7C9A7A] text-xs font-medium cursor-pointer"
                >
                  DMG Green Filter
                </button>
                <button
                  type="button"
                  onClick={() => void handleTriggerModifier('confetti')}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:border-amber-500 text-xs font-medium cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>Spawn Confetti</span>
                </button>
              </div>
            </div>

            {statusNotice && (
              <div role="status" className="px-4 py-2.5 rounded-lg bg-[#7C9A7A]/15 border border-[#7C9A7A]/40 text-xs font-medium text-[#7C9A7A]">
                {statusNotice}
              </div>
            )}
          </div>

          {/* Right 4 cols: Live Presence Roster + Ephemeral Party Chat */}
          <div className="lg:col-span-4 space-y-5">
            <div className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#7C9A7A]" />
                  <span>In Room ({members.length})</span>
                </h2>
                <span className="font-mono text-[11px] text-neutral-500 flex items-center gap-1">
                  <Shield className="w-3 h-3" /> P2P
                </span>
              </div>
              <ul className="space-y-2.5">
                {members.map((m) => (
                  <li
                    key={m.userId}
                    className="p-2.5 rounded-lg border border-neutral-200 dark:border-[#24272E] bg-neutral-50 dark:bg-[#141619] flex items-center gap-3"
                  >
                    <DinoSprite config={m.companion} mood={m.nowPlayingTitle ? 'playing' : 'idle'} size={36} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-xs font-semibold truncate">
                        <span>{m.displayName}</span>
                        <span className="font-mono text-[10px] text-[#FF7A52] uppercase">
                          {m.role}
                        </span>
                      </div>
                      <div className="text-[11px] text-neutral-500 truncate">
                        {m.nowPlayingTitle
                          ? `Now Playing: ${m.nowPlayingTitle}`
                          : `@${m.username} · Ready`}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-5 flex flex-col h-80">
              <h2 className="font-display text-base font-bold mb-3">Party Chat</h2>
              <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 text-xs">
                {messages.length === 0 ? (
                  <p className="text-neutral-500">
                    Share code <span className="font-mono font-semibold">{activeRoomCode}</span> to invite friends.
                  </p>
                ) : (
                  messages.map((msg) => (
                    <div key={msg.id} className="leading-relaxed">
                      <span className="font-semibold text-[#D4441F] dark:text-[#FF7A52]">
                        {msg.displayName}:
                      </span>{' '}
                      <span className="text-neutral-700 dark:text-neutral-300">{msg.body}</span>
                    </div>
                  ))
                )}
              </div>
              <form onSubmit={handleSendChat} className="mt-3 pt-3 border-t border-neutral-200 dark:border-[#24272E] flex gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  maxLength={240}
                  placeholder="Say something..."
                  className="flex-1 px-3 py-2 rounded-lg bg-neutral-50 dark:bg-[#111214] border border-neutral-300 dark:border-[#2B2F36] text-xs"
                />
                <button
                  type="submit"
                  aria-label="Send party chat message"
                  className="px-3 py-2 rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
