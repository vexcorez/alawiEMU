import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Gamepad2,
  MonitorPlay,
  Radio,
  Send,
  Shield,
  Sparkles,
  Tv,
  Users,
  Zap,
} from 'lucide-react';
import type { RomEntry } from '../lib/localDb';
import type { PartyRoomRecord, PlatformUser } from '../lib/platformTypes';
import {
  createSupabasePartyRoom,
  getCurrentSupabaseUser,
  getSupabasePartyRoom,
} from '../lib/supabase';
import {
  generatePartyCode,
  PartyRealtimeSession,
  type ControllerPortNumber,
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

// Keyboard to alawiEMU Player 2-4 button index map (RetroPad standard indices)
const PORT_KEY_MAP: Record<string, { index: number; label: string }> = {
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

const StreamVideoTile: React.FC<{
  streamerName: string;
  stream: MediaStream;
  onStopWatching: () => void;
}> = ({ streamerName, stream, onStopWatching }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
    }
  }, [stream]);

  return (
    <div className="rounded-xl border border-[var(--border-specular)] bg-[#08090B] overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2 border-b border-[var(--border-hairline)] bg-[#181A20]">
        <div className="flex items-center gap-2 text-xs font-medium text-[#F4F4F5]">
          <span className="w-2 h-2 rounded-full bg-[#22C55E]" />
          <span>{streamerName}</span>
        </div>
        <button
          type="button"
          onClick={onStopWatching}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--border-hairline)] text-[11px] font-medium text-[#A1A1AA] hover:text-white hover:bg-[#22252E] cursor-pointer"
        >
          <EyeOff className="w-3 h-3" strokeWidth={1.5} />
          <span>Stop Watching</span>
        </button>
      </div>
      <video
        ref={videoRef}
        autoPlay
        playsInline
        controls
        className="w-full aspect-video object-contain bg-black"
      />
    </div>
  );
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
  const [watchedStreams, setWatchedStreams] = useState<Map<string, MediaStream>>(new Map());
  const [assignedPort, setAssignedPort] = useState<ControllerPortNumber | null>(null);
  const [targetHostId, setTargetHostId] = useState<string | null>(null);
  const [activeKeys, setActiveKeys] = useState<string[]>([]);
  const [copiedLink, setCopiedLink] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const sessionRef = useRef<PartyRealtimeSession | null>(null);

  useEffect(() => {
    if (roomCodeFromUrl) {
      setActiveRoomCode(roomCodeFromUrl.toUpperCase());
      setJoinCodeInput(roomCodeFromUrl.toUpperCase());
    }
  }, [roomCodeFromUrl]);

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
        isStreaming: false,
        controllerPort: null,
        controllingHostId: null,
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
        onRemoteStreamsChange: (streams) => {
          if (!cancelled) {
            setWatchedStreams(streams);
            setStatusNotice('Live P2P stream feed updated.');
          }
        },
        onConnectionStateChange: (state) => {
          if (!cancelled) setConnState(state);
        },
        onCrowdModifier: (mod) => {
          if (!cancelled) {
            setStatusNotice(`${mod.senderName} triggered "${mod.type}".`);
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
      setWatchedStreams(new Map());
      setAssignedPort(null);
      setTargetHostId(null);
      void session.destroy();
      if (sessionRef.current === session) sessionRef.current = null;
    };
  }, [activeRoomCode, currentUser]);

  // Forward assigned Port (P2-P4) keyboard inputs directly to the chosen host
  useEffect(() => {
    if (assignedPort === null || !targetHostId) return;
    const handleKey = (pressed: boolean) => (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const mapped = PORT_KEY_MAP[e.code];
      if (!mapped) return;
      e.preventDefault();
      sessionRef.current?.sendPortInput(assignedPort, targetHostId, mapped.index, pressed);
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
  }, [assignedPort, targetHostId]);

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

  const handleJoinPort = async (port: ControllerPortNumber, hostId: string) => {
    if (!sessionRef.current) return;
    if (assignedPort === port && targetHostId === hostId) {
      await sessionRef.current.leaveControllerPort();
      setAssignedPort(null);
      setTargetHostId(null);
      setActiveKeys([]);
      return;
    }
    await sessionRef.current.joinControllerPort(port, hostId);
    setAssignedPort(port);
    setTargetHostId(hostId);
    setStatusNotice(`Assigned to Port ${port}. Use arrow keys + Z/X to control host.`);
    window.setTimeout(() => setStatusNotice(null), 3200);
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
      setStatusNotice(`Sent ${type} modifier.`);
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

  const streamers = members.filter((m) => m.isStreaming);
  const defaultTargetHost =
    streamers.find((m) => m.userId !== currentUser?.id) ??
    members.find((m) => m.userId !== currentUser?.id) ??
    null;

  if (!currentUser) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="bento-tile p-8 text-center space-y-5">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[#F97316]/30 bg-[#F97316]/10 text-[11px] font-semibold text-[#F97316]">
            <span>Early Beta · WebRTC Couch Play</span>
          </div>
          <Users className="w-10 h-10 text-[#F97316] mx-auto" strokeWidth={1.5} />
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold">
              Sign in to join Party Rooms
            </h1>
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Share your screen with friends, plug into Player 2 through 4, or track a Pokemon Soul Link run live.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <TactileButton
              type="button"
              onClick={() => onNavigate('/login')}
              className="px-5 py-2.5 min-h-[42px] rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-xs font-semibold cursor-pointer"
            >
              Sign In
            </TactileButton>
            <button
              type="button"
              onClick={() => onNavigate('/signup')}
              className="px-5 py-2.5 min-h-[42px] rounded-xl border border-neutral-300 dark:border-white/10 hover:border-[#F97316] text-xs font-semibold cursor-pointer"
            >
              Create Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-8 text-[#F4F4F5]">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[var(--border-hairline)]">
        <div>
          <p className="text-xs text-[#A1A1AA]">
            Early Beta · Watch Parties &amp; Shared Controllers
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight">
            {activeRoomCode ? `Party Room ${activeRoomCode}` : 'Party Room'}
          </h1>
        </div>
        {activeRoomCode && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleCopyInvite}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg border border-[var(--border-hairline)] bg-[#181A20] hover:border-[#F97316] text-xs font-semibold cursor-pointer tactile-press"
            >
              {copiedLink ? (
                <Check className="w-3.5 h-3.5 text-[#22C55E]" strokeWidth={1.5} />
              ) : (
                <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
              )}
              <span>{copiedLink ? 'Invite Copied' : `/party/${activeRoomCode}`}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveRoomCode(null);
                onNavigate('/party');
              }}
              className="px-3.5 py-2 min-h-[40px] rounded-lg border border-[var(--border-hairline)] bg-[#181A20] hover:bg-[#22252E] text-xs font-medium cursor-pointer tactile-press"
            >
              Leave Room
            </button>
          </div>
        )}
      </div>

      {!activeRoomCode ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={(e) => void handleCreateRoom(e)}
            className="lg:col-span-7 bento-tile p-6 space-y-5 bg-[#14161C]"
          >
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-[#F97316]" strokeWidth={1.5} />
              <h2 className="font-display text-lg font-bold">Create a Couch Co-Op Party</h2>
            </div>
            <p className="text-xs text-[#A1A1AA] leading-relaxed">
              Multiple party members can broadcast their screens simultaneously. Watching is strictly opt-in, and any member can claim Controller Port 2, 3, or 4 independently.
            </p>
            <div>
              <label htmlFor="party-title" className="block text-xs font-medium text-[#A1A1AA] mb-1.5">
                Party Room Title
              </label>
              <input
                id="party-title"
                type="text"
                value={roomTitleInput}
                onChange={(e) => setRoomTitleInput(e.target.value)}
                maxLength={80}
                className="w-full px-3.5 py-2.5 min-h-[42px] rounded-lg bg-[#101114] border border-[var(--border-hairline)] text-sm text-[#F4F4F5]"
              />
            </div>

            {roms.length > 0 && (
              <div>
                <label htmlFor="party-rom" className="block text-xs font-medium text-[#A1A1AA] mb-1.5">
                  Featured Cartridge (optional)
                </label>
                <select
                  id="party-rom"
                  value={selectedRomId}
                  onChange={(e) => setSelectedRomId(e.target.value)}
                  className="w-full px-3.5 py-2.5 min-h-[42px] rounded-lg bg-[#101114] border border-[var(--border-hairline)] text-sm text-[#F4F4F5]"
                >
                  {roms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title} ({r.systemId.toUpperCase()})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <label className="flex items-center gap-2.5 text-xs text-[#A1A1AA] cursor-pointer">
              <input
                type="checkbox"
                checked={allowCrowdModifiers}
                onChange={(e) => setAllowCrowdModifiers(e.target.checked)}
                className="accent-[#F97316]"
              />
              <span>Allow spectators to send rate-limited Crowd Modifiers</span>
            </label>

            <TactileButton
              type="submit"
              className="w-full py-3 px-4 min-h-[46px] rounded-lg bg-[#F97316] hover:bg-[#FB923C] text-[#08090B] text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Zap className="w-4 h-4" strokeWidth={1.5} />
              <span>Create Party Room</span>
            </TactileButton>
          </form>

          <form
            onSubmit={handleJoinRoom}
            className="lg:col-span-5 rounded-xl border border-[var(--border-hairline)] bg-[#181A20] p-6 space-y-5 flex flex-col justify-between"
          >
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <Gamepad2 className="w-4 h-4 text-[#22C55E]" strokeWidth={1.5} />
                <h2 className="font-display text-lg font-bold">Join by Invite Code</h2>
              </div>
              <p className="text-xs text-[#A1A1AA] leading-relaxed">
                Enter a 6-character code to join the lobby, choose which live stream to watch, or plug into Port 2-4.
              </p>
              <div>
                <label htmlFor="join-code" className="block text-xs font-medium text-[#A1A1AA] mb-1.5">
                  Room Code
                </label>
                <input
                  id="join-code"
                  type="text"
                  maxLength={8}
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  placeholder="e.g. K7M9QP"
                  className="w-full px-3.5 py-2.5 min-h-[46px] rounded-lg bg-[#101114] border border-[var(--border-hairline)] text-lg tracking-widest uppercase text-[#F4F4F5]"
                />
              </div>
              {errorMsg && <p className="text-xs text-[#EF4444]">{errorMsg}</p>}
            </div>

            <TactileButton
              type="submit"
              className="w-full py-3 px-4 min-h-[46px] rounded-lg border border-[var(--border-specular)] bg-[#22252E] hover:bg-[#2A2E39] text-white text-sm font-semibold cursor-pointer"
            >
              Join Party Room
            </TactileButton>
          </form>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Opt-In Multi-Stream Viewport & Port Controls */}
          <div className="lg:col-span-8 space-y-4">
            {watchedStreams.size > 0 ? (
              <div
                className={`grid gap-4 ${
                  watchedStreams.size > 1 ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {Array.from(watchedStreams.entries()).map(([streamerId, stream]) => {
                  const m = members.find((mem) => mem.userId === streamerId);
                  return (
                    <StreamVideoTile
                      key={streamerId}
                      streamerName={m ? `${m.displayName} (@${m.username})` : 'Party Streamer'}
                      stream={stream}
                      onStopWatching={() => sessionRef.current?.stopWatchingStreamer(streamerId)}
                    />
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[#08090B] p-8 text-center space-y-4">
                <MonitorPlay className="w-10 h-10 text-[#71717A] mx-auto" strokeWidth={1.5} />
                <div className="space-y-1">
                  <div className="font-display text-lg font-bold text-[#F4F4F5]">
                    {roomRecord?.title || `Party ${activeRoomCode}`}
                  </div>
                  <p className="text-xs text-[#A1A1AA] max-w-md mx-auto">
                    {streamers.length > 0
                      ? `${streamers.length} member${streamers.length === 1 ? '' : 's'} currently broadcasting. Pick a stream below to watch opt-in, or launch your own game to broadcast too.`
                      : 'No active broadcasts yet. Launch a cartridge in this party to start streaming, or wait for a teammate.'}
                  </p>
                </div>

                {roms.length > 0 && (
                  <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                    <select
                      value={selectedRomId}
                      onChange={(e) => setSelectedRomId(e.target.value)}
                      className="px-3 py-2 rounded-lg bg-[#181A20] border border-[var(--border-hairline)] text-xs text-[#F4F4F5]"
                    >
                      {roms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        const r = roms.find((item) => item.id === selectedRomId) || roms[0];
                        if (r && activeRoomCode) onLaunchRomInParty(r, activeRoomCode);
                      }}
                      className="px-4 py-2 min-h-[38px] rounded-lg bg-[#F97316] hover:bg-[#FB923C] text-[#08090B] text-xs font-semibold cursor-pointer tactile-press"
                    >
                      Launch &amp; Broadcast Screen
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Independent Controller Port Assignment & Stream Roster */}
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[#181A20] divide-y divide-[var(--border-hairline)]">
              <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Gamepad2 className="w-4 h-4 text-[#F97316]" strokeWidth={1.5} />
                  <span>Controller Ports (P1-P4)</span>
                </div>
                <span className="text-[11px] text-[#A1A1AA] tabular-nums">
                  Link: {connState}
                </span>
              </div>

              <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {([2, 3, 4] as const).map((portNum) => {
                    const isMine = assignedPort === portNum;
                    const claimedBy = members.find(
                      (m) => m.controllerPort === portNum && m.userId !== currentUser.id
                    );
                    const hostTarget = defaultTargetHost?.userId ?? null;
                    return (
                      <button
                        key={portNum}
                        type="button"
                        disabled={!hostTarget}
                        onClick={() => {
                          if (hostTarget) void handleJoinPort(portNum, hostTarget);
                        }}
                        className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 tactile-press ${
                          isMine
                            ? 'bg-[#F97316] text-[#08090B]'
                            : 'border border-[var(--border-hairline)] bg-[#101114] text-[#F4F4F5] hover:bg-[#22252E]'
                        }`}
                      >
                        <span>{isMine ? `Leave Port ${portNum}` : `Join Port ${portNum}`}</span>
                        {claimedBy && !isMine && (
                          <span className="text-[10px] text-[#A1A1AA]">
                            (@{claimedBy.username})
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {assignedPort !== null && (
                  <div className="text-[11px] text-[#22C55E]">
                    {activeKeys.length > 0
                      ? `P${assignedPort} Active: ${activeKeys.join(' + ')}`
                      : `P${assignedPort} Ready: Arrows + Z/X`}
                  </div>
                )}
              </div>

              {/* Crowd Interference Row */}
              <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-medium text-[#A1A1AA]">
                  <Sparkles className="w-3.5 h-3.5 text-[#F97316]" strokeWidth={1.5} />
                  <span>Crowd Modifiers (6s cooldown)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleTriggerModifier('flip-screen')}
                    className="px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] bg-[#101114] hover:border-[#F97316] text-xs cursor-pointer"
                  >
                    Flip Screen
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTriggerModifier('dmg-green')}
                    className="px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] bg-[#101114] hover:border-[#22C55E] text-xs cursor-pointer"
                  >
                    DMG Filter
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTriggerModifier('confetti')}
                    className="px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] bg-[#101114] hover:border-[#F97316] text-xs cursor-pointer"
                  >
                    Confetti
                  </button>
                </div>
              </div>
            </div>

            {statusNotice && (
              <div className="rounded-lg border border-[var(--border-specular)] bg-[#181A20] px-4 py-2 text-xs text-[#F4F4F5]">
                {statusNotice}
              </div>
            )}
          </div>

          {/* Right: Flat Hairline Party Roster + Live Chat */}
          <aside className="lg:col-span-4 rounded-xl border border-[var(--border-hairline)] bg-[#181A20] divide-y divide-[var(--border-hairline)]">
            <div className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#22C55E]" strokeWidth={1.5} />
                  <span>Party Members ({members.length})</span>
                </h2>
                <span className="text-[10px] text-[#A1A1AA]">OPT-IN STREAMS</span>
              </div>

              <div className="divide-y divide-[var(--border-hairline)]">
                {members.map((m) => {
                  const isSelf = m.userId === currentUser.id;
                  const isWatching = watchedStreams.has(m.userId);
                  return (
                    <div
                      key={m.userId}
                      className="py-2.5 flex items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <DinoSprite config={m.companion} mood="excited" size={28} />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate flex items-center gap-1.5">
                            <span>{m.displayName}</span>
                            {m.isStreaming && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#22C55E]/15 text-[#22C55E] text-[9px] uppercase">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" />
                                Live
                              </span>
                            )}
                            {m.controllerPort && (
                              <span className="px-1.5 py-0.5 rounded bg-[#F97316] text-[#08090B] text-[9px] font-bold">
                                P{m.controllerPort}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#71717A] truncate">
                            {m.streamTitle || m.nowPlayingTitle || `@${m.username}`}
                          </div>
                        </div>
                      </div>

                      {!isSelf && m.isStreaming && (
                        <button
                          type="button"
                          onClick={() => {
                            if (isWatching) {
                              sessionRef.current?.stopWatchingStreamer(m.userId);
                            } else {
                              void sessionRef.current?.watchStreamer(m.userId);
                            }
                          }}
                          className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-semibold cursor-pointer tactile-press ${
                            isWatching
                              ? 'border border-[var(--border-hairline)] bg-[#22252E] text-white'
                              : 'bg-[#22C55E] text-[#08090B]'
                          }`}
                        >
                          {isWatching ? (
                            <>
                              <EyeOff className="w-3 h-3" strokeWidth={1.5} />
                              <span>Stop Watching</span>
                            </>
                          ) : (
                            <>
                              <Tv className="w-3 h-3" strokeWidth={1.5} />
                              <span>Watch Stream</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold">Party Chat</h2>
                <Shield className="w-3.5 h-3.5 text-[#71717A]" strokeWidth={1.5} />
              </div>

              <div className="h-52 overflow-y-auto space-y-2 pr-1 text-xs">
                {messages.length === 0 ? (
                  <p className="text-[#71717A]">
                    No chat messages yet. Say hello to your party.
                  </p>
                ) : (
                  messages.map((msg) => (
                    <div key={msg.id} className="leading-snug">
                      <span className="font-semibold text-[#FB923C]">{msg.displayName}: </span>
                      <span className="text-[#F4F4F5]">{msg.body}</span>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={(e) => void handleSendChat(e)} className="flex items-center gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  maxLength={280}
                  placeholder="Message party..."
                  className="flex-1 px-3 py-2 min-h-[38px] rounded-lg bg-[#101114] border border-[var(--border-hairline)] text-xs text-[#F4F4F5]"
                />
                <button
                  type="submit"
                  aria-label="Send message"
                  className="min-w-[38px] min-h-[38px] rounded-lg bg-[#F97316] hover:bg-[#FB923C] text-[#08090B] flex items-center justify-center cursor-pointer tactile-press"
                >
                  <Send className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </form>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
