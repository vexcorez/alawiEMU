import type { RealtimeChannel } from '@supabase/supabase-js';
import type { CompanionConfig } from './platformTypes';
import type { SystemId } from './systems';
import { getSupabaseClientAsync } from './supabase';

export interface PartyMemberPresence {
  userId: string;
  username: string;
  displayName: string;
  companion: CompanionConfig;
  role: 'host' | 'player2' | 'spectator';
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

export interface SoulLinkBroadcastEvent {
  type: 'party-update' | 'faint-alert' | 'encounters-sync';
  senderId: string;
  senderName: string;
  payload: unknown;
}

export function generatePartyCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export interface PartyChannelCallbacks {
  onPresenceChange?: (members: PartyMemberPresence[]) => void;
  onChatMessage?: (message: PartyChatMessage) => void;
  onCrowdModifier?: (modifier: CrowdModifierEvent) => void;
  onRemoteStream?: (stream: MediaStream) => void;
  onPlayer2Input?: (packet: Player2InputPacket) => void;
  onConnectionStateChange?: (state: string) => void;
  onSoulLinkEvent?: (event: SoulLinkBroadcastEvent) => void;
}

/**
 * Ephemeral Supabase Realtime Presence + Broadcast + WebRTC P2P Couch Co-Op session.
 * Never writes frame or controller input packets to Postgres.
 */
export class PartyRealtimeSession {
  readonly roomCode: string;
  readonly selfPresence: PartyMemberPresence;
  private channel: RealtimeChannel | null = null;
  private peerConnections = new Map<string, RTCPeerConnection>();
  private dataChannels = new Map<string, RTCDataChannel>();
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
    this.selfPresence = selfPresence;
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
        if (entries.length > 0) members.push(entries[0]);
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

    channel.on('broadcast', { event: 'webrtc-request-offer' }, ({ payload }) => {
      if (!payload || payload.targetId !== this.selfPresence.userId) return;
      if (this.localStream && typeof payload.requesterId === 'string') {
        void this.createOfferForPeer(payload.requesterId);
      }
    });

    channel.on('broadcast', { event: 'webrtc-offer' }, ({ payload }) => {
      if (!payload || payload.targetId !== this.selfPresence.userId) return;
      if (typeof payload.senderId === 'string' && payload.sdp) {
        void this.handleIncomingOffer(payload.senderId, payload.sdp as RTCSessionDescriptionInit);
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
        void this.handleIncomingIce(payload.senderId, payload.candidate as RTCIceCandidateInit);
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
   * Host attaches the captured EmulatorJS canvas + audio MediaStream.
   */
  setHostStream(stream: MediaStream | null): void {
    this.stopLocalStream();
    this.localStream = stream;
    this.callbacks.onConnectionStateChange?.(stream ? 'hosting' : 'connected');
  }

  /**
   * Guest or spectator requests a direct WebRTC P2P offer from the room host.
   */
  async requestStreamFromHost(hostUserId: string): Promise<void> {
    if (!this.channel) return;
    this.callbacks.onConnectionStateChange?.('connecting-p2p');
    await this.channel.send({
      type: 'broadcast',
      event: 'webrtc-request-offer',
      payload: {
        requesterId: this.selfPresence.userId,
        targetId: hostUserId,
      },
    });
  }

  /**
   * Player 2 sends lightweight controller bitmask packet over RTCDataChannel (zero DB writes).
   */
  sendPlayer2Input(keyIndex: number, pressed: boolean): void {
    const payload = JSON.stringify({ keyIndex, pressed });
    for (const dc of this.dataChannels.values()) {
      if (dc.readyState === 'open') {
        dc.send(payload);
      }
    }
  }

  private getOrCreatePeer(peerId: string, isInitiator: boolean): RTCPeerConnection {
    const existing = this.peerConnections.get(peerId);
    if (existing) {
      existing.close();
      this.peerConnections.delete(peerId);
    }

    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.peerConnections.set(peerId, pc);

    pc.onicecandidate = (ev) => {
      if (ev.candidate && this.channel) {
        void this.channel.send({
          type: 'broadcast',
          event: 'webrtc-ice',
          payload: {
            senderId: this.selfPresence.userId,
            targetId: peerId,
            candidate: ev.candidate.toJSON(),
          },
        });
      }
    };

    pc.onconnectionstatechange = () => {
      this.callbacks.onConnectionStateChange?.(pc.connectionState);
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.peerConnections.delete(peerId);
        this.dataChannels.delete(peerId);
      }
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams[0];
      if (stream) {
        this.callbacks.onRemoteStream?.(stream);
      }
    };

    if (isInitiator) {
      const dc = pc.createDataChannel('p2-inputs', { ordered: false, maxRetransmits: 0 });
      this.bindDataChannel(peerId, dc);
    } else {
      pc.ondatachannel = (ev) => {
        this.bindDataChannel(peerId, ev.channel);
      };
    }

    return pc;
  }

  private bindDataChannel(peerId: string, dc: RTCDataChannel): void {
    this.dataChannels.set(peerId, dc);
    dc.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as Player2InputPacket;
        if (typeof parsed.keyIndex === 'number' && typeof parsed.pressed === 'boolean') {
          this.callbacks.onPlayer2Input?.(parsed);
        }
      } catch {
        // Ignore malformed packets
      }
    };
  }

  private async createOfferForPeer(peerId: string): Promise<void> {
    if (!this.localStream || !this.channel) return;
    const pc = this.getOrCreatePeer(peerId, true);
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
        targetId: peerId,
        sdp: offer,
      },
    });
  }

  private async handleIncomingOffer(
    hostPeerId: string,
    sdp: RTCSessionDescriptionInit
  ): Promise<void> {
    if (!this.channel) return;
    const pc = this.getOrCreatePeer(hostPeerId, false);
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await this.channel.send({
      type: 'broadcast',
      event: 'webrtc-answer',
      payload: {
        senderId: this.selfPresence.userId,
        targetId: hostPeerId,
        sdp: answer,
      },
    });
  }

  private async handleIncomingAnswer(
    peerId: string,
    sdp: RTCSessionDescriptionInit
  ): Promise<void> {
    const pc = this.peerConnections.get(peerId);
    if (!pc) return;
    await pc.setRemoteDescription(new RTCSessionDescription(sdp)).catch(() => {});
  }

  private async handleIncomingIce(
    peerId: string,
    candidate: RTCIceCandidateInit
  ): Promise<void> {
    const pc = this.peerConnections.get(peerId);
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
    for (const dc of this.dataChannels.values()) {
      try {
        dc.close();
      } catch {
        // Ignore
      }
    }
    this.dataChannels.clear();
    for (const pc of this.peerConnections.values()) {
      try {
        pc.close();
      } catch {
        // Ignore
      }
    }
    this.peerConnections.clear();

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
