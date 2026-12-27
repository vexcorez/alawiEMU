import type { RealtimeChannel } from '@supabase/supabase-js';
import type { CompanionConfig } from './platformTypes';
import type { SystemId } from './systems';
import { getSupabaseClientAsync } from './supabase';

export type ControllerPortNumber = 1 | 2 | 3 | 4;

export interface PartyMemberPresence {
  userId: string;
  username: string;
  displayName: string;
  companion: CompanionConfig;
  role: 'host' | 'player2' | 'spectator';
  isStreaming?: boolean;
  streamTitle?: string;
  controllerPort?: ControllerPortNumber | null;
  controllingHostId?: string | null;
  nowPlayingTitle?: string;
  nowPlayingSystem?: SystemId;
  joinedAt: string;
}

export interface PartyChatMessage {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  body: string;
  createdAt: string;
}

export type CrowdModifierType = 'flip-screen' | 'dmg-green' | 'confetti';

export interface CrowdModifierEvent {
  id: string;
  type: CrowdModifierType;
  senderName: string;
  durationMs: number;
  sentAt: number;
}

export interface Player2InputPacket {
  keyIndex: number;
  pressed: boolean;
}

export interface ControllerPortInputPacket {
  port: ControllerPortNumber;
  targetHostId: string;
  keyIndex: number;
  pressed: boolean;
  senderId: string;
}

export interface SoulLinkBroadcastEvent {
  type: 'party-update' | 'faint-alert' | 'encounters-sync';
  senderId: string;
  senderName: string;
  payload: unknown;
}

export function generatePartyCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

const TURN_URL = (import.meta.env.VITE_TURN_URL || '').trim();
const TURN_USERNAME = (import.meta.env.VITE_TURN_USERNAME || '').trim();
const TURN_CREDENTIAL = (import.meta.env.VITE_TURN_CREDENTIAL || '').trim();

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    ...(TURN_URL
      ? [
          {
            urls: TURN_URL,
            ...(TURN_USERNAME ? { username: TURN_USERNAME } : {}),
            ...(TURN_CREDENTIAL ? { credential: TURN_CREDENTIAL } : {}),
          },
        ]
      : []),
  ],
};

export interface PartyChannelCallbacks {
  onPresenceChange?: (members: PartyMemberPresence[]) => void;
  onChatMessage?: (message: PartyChatMessage) => void;
  onCrowdModifier?: (modifier: CrowdModifierEvent) => void;
  onRemoteStream?: (stream: MediaStream) => void;
  onRemoteStreamsChange?: (streams: Map<string, MediaStream>) => void;
  onPlayer2Input?: (packet: Player2InputPacket) => void;
  onPortInput?: (packet: ControllerPortInputPacket) => void;
  onConnectionStateChange?: (state: string) => void;
  onSoulLinkEvent?: (event: SoulLinkBroadcastEvent) => void;
}

/**
 * Ephemeral Supabase Realtime Presence + Broadcast + Multi-Stream WebRTC Couch Co-Op session.
 * Supports simultaneous multi-user broadcasts, strictly opt-in stream watching, and independent P1-P4 ports.
 */
export class PartyRealtimeSession {
  readonly roomCode: string;
  readonly selfPresence: PartyMemberPresence;
  private channel: RealtimeChannel | null = null;
  private outboundPeers = new Map<string, RTCPeerConnection>();
  private inboundPeers = new Map<string, RTCPeerConnection>();
  private outboundDataChannels = new Map<string, RTCDataChannel>();
  private inboundDataChannels = new Map<string, RTCDataChannel>();
  private inboundStreams = new Map<string, MediaStream>();
  private latestMembers: PartyMemberPresence[] = [];
  private localStream: MediaStream | null = null;
  private callbacks: PartyChannelCallbacks;
  private lastModifierSentAt = 0;
  private destroyed = false;

  constructor(
    roomCode: string,
    selfPresence: PartyMemberPresence,
    callbacks: PartyChannelCallbacks
  ) {
    this.roomCode = roomCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    this.selfPresence = {
      isStreaming: false,
      controllerPort: null,
      controllingHostId: null,
      ...selfPresence,
    };
    this.callbacks = callbacks;
  }

  async connect(): Promise<boolean> {
    const client = await getSupabaseClientAsync();
    if (!client || this.destroyed) return false;

    const channel = client.channel(`alawiemu:party:${this.roomCode}`, {
      config: {
        presence: { key: this.selfPresence.userId },
        broadcast: { self: false },
      },
    });

    channel.on('presence', { event: 'sync' }, () => {
      const state = channel.presenceState<PartyMemberPresence>();
      const members: PartyMemberPresence[] = [];
      for (const entries of Object.values(state)) {
        if (entries.length > 0 && entries[0]) members.push(entries[0]);
      }
      this.latestMembers = members;

      // Clean up watched streams if a streamer stopped broadcasting or left
      let streamsChanged = false;
      for (const streamerId of Array.from(this.inboundStreams.keys())) {
        const activeStreamer = members.find((m) => m.userId === streamerId && m.isStreaming);
        if (!activeStreamer) {
          this.cleanupInboundPeer(streamerId);
          streamsChanged = true;
        }
      }
      if (streamsChanged) {
        this.emitInboundStreams();
      }

      this.callbacks.onPresenceChange?.(members);
    });

    channel.on('broadcast', { event: 'party-chat' }, ({ payload }) => {
      if (payload && typeof payload.body === 'string') {
        this.callbacks.onChatMessage?.(payload as PartyChatMessage);
      }
    });

    channel.on('broadcast', { event: 'crowd-modifier' }, ({ payload }) => {
      if (payload && typeof payload.type === 'string') {
        this.callbacks.onCrowdModifier?.(payload as CrowdModifierEvent);
      }
    });

    channel.on('broadcast', { event: 'soul-link' }, ({ payload }) => {
      if (payload && typeof payload.type === 'string') {
        this.callbacks.onSoulLinkEvent?.(payload as SoulLinkBroadcastEvent);
      }
    });

    channel.on('broadcast', { event: 'port-input' }, ({ payload }) => {
      if (!payload || typeof payload.keyIndex !== 'number' || typeof payload.pressed !== 'boolean') {
        return;
      }
      const pkt = payload as ControllerPortInputPacket;
      if (pkt.targetHostId !== this.selfPresence.userId) return;
      this.callbacks.onPortInput?.(pkt);
      if (pkt.port === 2) {
        this.callbacks.onPlayer2Input?.({ keyIndex: pkt.keyIndex, pressed: pkt.pressed });
      }
    });

    channel.on('broadcast', { event: 'webrtc-request-offer' }, ({ payload }) => {
      if (!payload || payload.targetId !== this.selfPresence.userId) return;
      if (this.localStream && typeof payload.requesterId === 'string') {
        void this.createOutboundOfferForViewer(payload.requesterId);
      }
    });

    channel.on('broadcast', { event: 'webrtc-offer' }, ({ payload }) => {
      if (!payload || payload.targetId !== this.selfPresence.userId) return;
      if (typeof payload.senderId === 'string' && payload.sdp) {
        void this.handleIncomingStreamOffer(
          payload.senderId,
          payload.sdp as RTCSessionDescriptionInit
        );
      }
    });

    channel.on('broadcast', { event: 'webrtc-answer' }, ({ payload }) => {
      if (!payload || payload.targetId !== this.selfPresence.userId) return;
      if (typeof payload.senderId === 'string' && payload.sdp) {
        void this.handleIncomingAnswer(payload.senderId, payload.sdp as RTCSessionDescriptionInit);
      }
    });

    channel.on('broadcast', { event: 'webrtc-ice' }, ({ payload }) => {
      if (!payload || payload.targetId !== this.selfPresence.userId) return;
      if (typeof payload.senderId === 'string' && payload.candidate) {
        const channelRole = payload.channelRole === 'from-viewer' ? 'from-viewer' : 'from-streamer';
        void this.handleIncomingIce(
          payload.senderId,
          payload.candidate as RTCIceCandidateInit,
          channelRole
        );
      }
    });

    this.channel = channel;

    return new Promise<boolean>((resolve) => {
      channel.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track(this.selfPresence).catch(() => {});
          this.callbacks.onConnectionStateChange?.('connected');
          resolve(true);
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          this.callbacks.onConnectionStateChange?.('error');
          resolve(false);
        }
      });
    });
  }

  async updatePresence(patch: Partial<PartyMemberPresence>): Promise<void> {
    Object.assign(this.selfPresence, patch);
    if (this.channel) {
      await this.channel.track(this.selfPresence).catch(() => {});
    }
  }

  async sendChat(body: string): Promise<PartyChatMessage | null> {
    const clean = body.trim().slice(0, 280);
    if (!clean || !this.channel) return null;
    const msg: PartyChatMessage = {
      id: `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      userId: this.selfPresence.userId,
      username: this.selfPresence.username,
      displayName: this.selfPresence.displayName,
      body: clean,
      createdAt: new Date().toISOString(),
    };
    await this.channel.send({
      type: 'broadcast',
      event: 'party-chat',
      payload: msg,
    });
    return msg;
  }

  async sendCrowdModifier(type: CrowdModifierType): Promise<{ ok: boolean; error?: string }> {
    const now = Date.now();
    if (now - this.lastModifierSentAt < 6000) {
      return { ok: false, error: 'Modifier cooldown (6s) active.' };
    }
    if (!this.channel) return { ok: false, error: 'Not connected to party room.' };
    this.lastModifierSentAt = now;
    const event: CrowdModifierEvent = {
      id: `mod-${now.toString(36)}`,
      type,
      senderName: this.selfPresence.displayName,
      durationMs: type === 'confetti' ? 3500 : 10_000,
      sentAt: now,
    };
    await this.channel.send({
      type: 'broadcast',
      event: 'crowd-modifier',
      payload: event,
    });
    return { ok: true };
  }

  async sendSoulLinkEvent(type: SoulLinkBroadcastEvent['type'], payload: unknown): Promise<void> {
    if (!this.channel) return;
    await this.channel.send({
      type: 'broadcast',
      event: 'soul-link',
      payload: {
        type,
        senderId: this.selfPresence.userId,
        senderName: this.selfPresence.displayName,
        payload,
      } satisfies SoulLinkBroadcastEvent,
    });
  }

  /**
   * Starts or stops broadcasting this user's own canvas + audio stream.
   * Multiple party members can broadcast simultaneously without blocking each other.
   */
  async startBroadcast(stream: MediaStream, streamTitle?: string): Promise<void> {
    this.stopLocalStream();
    this.localStream = stream;
    await this.updatePresence({
      role: 'host',
      isStreaming: true,
      streamTitle: streamTitle || this.selfPresence.nowPlayingTitle || 'Live Gameplay',
    });
    this.callbacks.onConnectionStateChange?.('hosting');
  }

  async stopBroadcast(): Promise<void> {
    this.stopLocalStream();
    for (const [viewerId, pc] of this.outboundPeers.entries()) {
      try {
        pc.close();
      } catch {
        // Ignore
      }
      this.outboundPeers.delete(viewerId);
      this.outboundDataChannels.delete(viewerId);
    }
    await this.updatePresence({
      isStreaming: false,
      streamTitle: undefined,
    });
    this.callbacks.onConnectionStateChange?.('connected');
  }

  /**
   * Backwards-compatible wrapper for startBroadcast / stopBroadcast.
   */
  setHostStream(stream: MediaStream | null): void {
    if (stream) {
      void this.startBroadcast(stream);
    } else {
      void this.stopBroadcast();
    }
  }

  /**
   * Strictly opt-in: requests a live P2P WebRTC video/audio stream from a specific streamer.
   */
  async watchStreamer(streamerUserId: string): Promise<void> {
    if (!this.channel || streamerUserId === this.selfPresence.userId) return;
    this.callbacks.onConnectionStateChange?.('connecting-p2p');
    await this.channel.send({
      type: 'broadcast',
      event: 'webrtc-request-offer',
      payload: {
        requesterId: this.selfPresence.userId,
        targetId: streamerUserId,
      },
    });
  }

  stopWatchingStreamer(streamerUserId: string): void {
    this.cleanupInboundPeer(streamerUserId);
    this.emitInboundStreams();
  }

  /**
   * Backwards-compatible alias for watchStreamer.
   */
  async requestStreamFromHost(hostUserId: string): Promise<void> {
    await this.watchStreamer(hostUserId);
  }

  async joinControllerPort(
    port: ControllerPortNumber,
    hostUserId: string
  ): Promise<void> {
    await this.updatePresence({
      role: port === 2 ? 'player2' : this.selfPresence.role,
      controllerPort: port,
      controllingHostId: hostUserId,
    });
  }

  async leaveControllerPort(): Promise<void> {
    await this.updatePresence({
      role: this.selfPresence.isStreaming ? 'host' : 'spectator',
      controllerPort: null,
      controllingHostId: null,
    });
  }

  /**
   * Sends controller input for a specific port (P1-P4) to the target host.
   * Uses low-latency RTCDataChannel when connected to that host, and falls back
   * immediately to Supabase Realtime broadcast so input never fails even without video.
   */
  sendPortInput(
    port: ControllerPortNumber,
    targetHostId: string,
    keyIndex: number,
    pressed: boolean
  ): void {
    const packet: ControllerPortInputPacket = {
      port,
      targetHostId,
      keyIndex,
      pressed,
      senderId: this.selfPresence.userId,
    };

    const dc =
      this.inboundDataChannels.get(targetHostId) ?? this.outboundDataChannels.get(targetHostId);
    if (dc && dc.readyState === 'open') {
      try {
        dc.send(JSON.stringify(packet));
        return;
      } catch {
        // Fall through to Realtime broadcast
      }
    }

    if (this.channel) {
      void this.channel.send({
        type: 'broadcast',
        event: 'port-input',
        payload: packet,
      });
    }
  }

  /**
   * Backwards-compatible P2 input helper (targets explicitly assigned host or first streamer/host).
   */
  sendPlayer2Input(keyIndex: number, pressed: boolean): void {
    const targetHostId =
      this.selfPresence.controllingHostId ??
      this.latestMembers.find((m) => m.userId !== this.selfPresence.userId && m.isStreaming)
        ?.userId ??
      this.latestMembers.find((m) => m.userId !== this.selfPresence.userId && m.role === 'host')
        ?.userId ??
      this.latestMembers.find((m) => m.userId !== this.selfPresence.userId)?.userId;
    if (!targetHostId) return;
    this.sendPortInput(this.selfPresence.controllerPort ?? 2, targetHostId, keyIndex, pressed);
  }

  private emitInboundStreams(): void {
    const copy = new Map(this.inboundStreams);
    this.callbacks.onRemoteStreamsChange?.(copy);
    const first = copy.values().next().value;
    if (first) {
      this.callbacks.onRemoteStream?.(first);
    }
  }

  private cleanupInboundPeer(streamerId: string): void {
    const existing = this.inboundPeers.get(streamerId);
    if (existing) {
      try {
        existing.close();
      } catch {
        // Ignore
      }
      this.inboundPeers.delete(streamerId);
    }
    this.inboundDataChannels.delete(streamerId);
    this.inboundStreams.delete(streamerId);
  }

  private createOutboundPeer(viewerId: string): RTCPeerConnection {
    const existing = this.outboundPeers.get(viewerId);
    if (existing) {
      try {
        existing.close();
      } catch {
        // Ignore
      }
      this.outboundPeers.delete(viewerId);
    }

    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.outboundPeers.set(viewerId, pc);

    pc.onicecandidate = (ev) => {
      if (ev.candidate && this.channel) {
        void this.channel.send({
          type: 'broadcast',
          event: 'webrtc-ice',
          payload: {
            senderId: this.selfPresence.userId,
            targetId: viewerId,
            channelRole: 'from-streamer',
            candidate: ev.candidate.toJSON(),
          },
        });
      }
    };

    pc.onconnectionstatechange = () => {
      this.callbacks.onConnectionStateChange?.(pc.connectionState);
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.outboundPeers.delete(viewerId);
        this.outboundDataChannels.delete(viewerId);
      }
    };

    const dc = pc.createDataChannel('port-inputs', { ordered: false, maxRetransmits: 0 });
    this.bindDataChannel(viewerId, dc, 'outbound');
    return pc;
  }

  private createInboundPeer(streamerId: string): RTCPeerConnection {
    this.cleanupInboundPeer(streamerId);
    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.inboundPeers.set(streamerId, pc);

    pc.onicecandidate = (ev) => {
      if (ev.candidate && this.channel) {
        void this.channel.send({
          type: 'broadcast',
          event: 'webrtc-ice',
          payload: {
            senderId: this.selfPresence.userId,
            targetId: streamerId,
            channelRole: 'from-viewer',
            candidate: ev.candidate.toJSON(),
          },
        });
      }
    };

    pc.onconnectionstatechange = () => {
      this.callbacks.onConnectionStateChange?.(pc.connectionState);
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.cleanupInboundPeer(streamerId);
        this.emitInboundStreams();
      }
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams[0];
      if (stream) {
        this.inboundStreams.set(streamerId, stream);
        this.emitInboundStreams();
      }
    };

    pc.ondatachannel = (ev) => {
      this.bindDataChannel(streamerId, ev.channel, 'inbound');
    };

    return pc;
  }

  private bindDataChannel(
    peerId: string,
    dc: RTCDataChannel,
    direction: 'outbound' | 'inbound'
  ): void {
    if (direction === 'outbound') {
      this.outboundDataChannels.set(peerId, dc);
    } else {
      this.inboundDataChannels.set(peerId, dc);
    }

    dc.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as Partial<ControllerPortInputPacket>;
        if (typeof parsed.keyIndex === 'number' && typeof parsed.pressed === 'boolean') {
          const port: ControllerPortNumber =
            parsed.port === 1 || parsed.port === 2 || parsed.port === 3 || parsed.port === 4
              ? parsed.port
              : 2;
          const pkt: ControllerPortInputPacket = {
            port,
            targetHostId: parsed.targetHostId ?? this.selfPresence.userId,
            keyIndex: parsed.keyIndex,
            pressed: parsed.pressed,
            senderId: parsed.senderId ?? peerId,
          };
          this.callbacks.onPortInput?.(pkt);
          if (pkt.port === 2) {
            this.callbacks.onPlayer2Input?.({ keyIndex: pkt.keyIndex, pressed: pkt.pressed });
          }
        }
      } catch {
        // Ignore malformed packets
      }
    };
  }

  private async createOutboundOfferForViewer(viewerId: string): Promise<void> {
    if (!this.localStream || !this.channel) return;
    const pc = this.createOutboundPeer(viewerId);
    for (const track of this.localStream.getTracks()) {
      pc.addTrack(track, this.localStream);
    }
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await this.channel.send({
      type: 'broadcast',
      event: 'webrtc-offer',
      payload: {
        senderId: this.selfPresence.userId,
        targetId: viewerId,
        sdp: offer,
      },
    });
  }

  private async handleIncomingStreamOffer(
    streamerId: string,
    sdp: RTCSessionDescriptionInit
  ): Promise<void> {
    if (!this.channel) return;
    const pc = this.createInboundPeer(streamerId);
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await this.channel.send({
      type: 'broadcast',
      event: 'webrtc-answer',
      payload: {
        senderId: this.selfPresence.userId,
        targetId: streamerId,
        sdp: answer,
      },
    });
  }

  private async handleIncomingAnswer(
    viewerId: string,
    sdp: RTCSessionDescriptionInit
  ): Promise<void> {
    const pc = this.outboundPeers.get(viewerId);
    if (!pc) return;
    await pc.setRemoteDescription(new RTCSessionDescription(sdp)).catch(() => {});
  }

  private async handleIncomingIce(
    peerId: string,
    candidate: RTCIceCandidateInit,
    channelRole: 'from-streamer' | 'from-viewer'
  ): Promise<void> {
    const pc =
      channelRole === 'from-viewer'
        ? this.outboundPeers.get(peerId)
        : this.inboundPeers.get(peerId);
    if (!pc) return;
    await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
  }

  private stopLocalStream(): void {
    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore
        }
      }
      this.localStream = null;
    }
  }

  async destroy(): Promise<void> {
    this.destroyed = true;
    this.stopLocalStream();
    for (const dc of [...this.outboundDataChannels.values(), ...this.inboundDataChannels.values()]) {
      try {
        dc.close();
      } catch {
        // Ignore
      }
    }
    this.outboundDataChannels.clear();
    this.inboundDataChannels.clear();

    for (const pc of [...this.outboundPeers.values(), ...this.inboundPeers.values()]) {
      try {
        pc.close();
      } catch {
        // Ignore
      }
    }
    this.outboundPeers.clear();
    this.inboundPeers.clear();
    this.inboundStreams.clear();

    if (this.channel) {
      const client = await getSupabaseClientAsync();
      await this.channel.untrack().catch(() => {});
      if (client) {
        await client.removeChannel(this.channel).catch(() => {});
      }
      this.channel = null;
    }
  }
}
