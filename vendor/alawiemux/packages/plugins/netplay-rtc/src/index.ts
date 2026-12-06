import type {
  EmuPlugin,
  NetplaySignalMessage,
  NetplaySignalingAdapter,
  PluginContext,
} from '@alawiemux/types';

export type NetplayRole = 'host' | 'guest' | 'spectator';
export type ControllerPort = 1 | 2 | 3 | 4;

export interface NetplayStatus {
  readonly connected: boolean;
  readonly role: NetplayRole;
  readonly port: ControllerPort | null;
  readonly peerId: string;
  readonly channelState: string;
  readonly packetsSent: number;
  readonly packetsReceived: number;
  readonly activeStreams: number;
}

export interface NetplayRtcOptions {
  readonly peerId: string;
  readonly role: NetplayRole;
  readonly port?: ControllerPort | null;
  readonly signaling: NetplaySignalingAdapter;
  readonly iceServers?: readonly RTCIceServer[];
  readonly onRemoteStream?: (stream: MediaStream, peerId: string) => void;
  readonly onRemoteInput?: (port: ControllerPort, inputMask: number, peerId: string) => void;
  readonly onStatusChange?: (status: NetplayStatus) => void;
}

// Binary lockstep packet: 9 bytes [frameIndex: u32 LE, inputMask: u32 LE, port: u8]
export function encodeInputPacket(
  frameIndex: number,
  inputMask: number,
  port: ControllerPort = 2
): ArrayBuffer {
  const buf = new ArrayBuffer(9);
  const view = new DataView(buf);
  view.setUint32(0, frameIndex >>> 0, true);
  view.setUint32(4, inputMask >>> 0, true);
  view.setUint8(8, port);
  return buf;
}

export function decodeInputPacket(buf: ArrayBuffer): {
  readonly frameIndex: number;
  readonly inputMask: number;
  readonly port: ControllerPort;
} {
  const view = new DataView(buf);
  const rawPort = buf.byteLength >= 9 ? view.getUint8(8) : 2;
  const port: ControllerPort =
    rawPort === 1 || rawPort === 2 || rawPort === 3 || rawPort === 4 ? rawPort : 2;
  return {
    frameIndex: view.getUint32(0, true),
    inputMask: view.getUint32(4, true),
    port,
  };
}

export class NetplayRtcPlugin implements EmuPlugin {
  readonly id = 'netplay-rtc';
  readonly name = 'WebRTC Multi-Stream Couch Co-Op';
  readonly version = '2.0.0';

  private readonly options: NetplayRtcOptions;
  private ctx: PluginContext | null = null;
  private outboundPeers = new Map<string, RTCPeerConnection>();
  private inboundPeers = new Map<string, RTCPeerConnection>();
  private dataChannels = new Map<string, RTCDataChannel>();
  private localStream: MediaStream | null = null;
  private assignedPort: ControllerPort | null;
  private unsubscribeSignal: (() => void) | null = null;
  private remoteInputByPort = new Map<ControllerPort, number>();
  private packetsSent = 0;
  private packetsReceived = 0;

  constructor(options: NetplayRtcOptions) {
    this.options = options;
    this.assignedPort = options.port ?? (options.role === 'host' ? 1 : options.role === 'guest' ? 2 : null);
  }

  onInit(ctx: PluginContext): void {
    this.ctx = ctx;
    this.unsubscribeSignal = this.options.signaling.onMessage((msg) => {
      void this.handleSignal(msg);
    });
  }

  assignPort(port: ControllerPort | null): void {
    this.assignedPort = port;
    this.notifyStatus();
  }

  async publishStream(stream: MediaStream): Promise<void> {
    this.localStream = stream;
    for (const [peerId, pc] of this.outboundPeers.entries()) {
      for (const track of stream.getTracks()) {
        pc.addTrack(track, stream);
      }
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await this.options.signaling.send({
        type: 'offer',
        peerId: this.options.peerId,
        payload: JSON.stringify({ targetId: peerId, sdp: offer }),
      });
    }
    this.notifyStatus();
  }

  unpublishStream(): void {
    this.localStream = null;
    for (const pc of this.outboundPeers.values()) {
      pc.close();
    }
    this.outboundPeers.clear();
    this.notifyStatus();
  }

  async watchPeer(targetPeerId: string): Promise<void> {
    if (targetPeerId === this.options.peerId) return;
    await this.options.signaling.send({
      type: 'offer',
      peerId: this.options.peerId,
      payload: JSON.stringify({ requestStreamFrom: targetPeerId }),
    });
  }

  unwatchPeer(targetPeerId: string): void {
    const pc = this.inboundPeers.get(targetPeerId);
    if (pc) {
      pc.close();
      this.inboundPeers.delete(targetPeerId);
    }
    this.notifyStatus();
  }

  async connect(canvasStream?: MediaStream): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined') {
      this.ctx?.emitLog('warn', 'WebRTC RTCPeerConnection is unavailable in this environment');
      return;
    }
    if (canvasStream !== undefined) {
      this.localStream = canvasStream;
    }
    const pc = this.createPeer('default', this.options.role === 'host');
    if (this.localStream !== undefined && this.localStream !== null) {
      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }
    if (this.options.role === 'host') {
      const channel = pc.createDataChannel('alawiemux-lockstep', {
        ordered: false,
        maxRetransmits: 0,
      });
      this.bindDataChannel('default', channel);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await this.options.signaling.send({
        type: 'offer',
        peerId: this.options.peerId,
        payload: JSON.stringify(offer),
      });
    } else {
      pc.ondatachannel = (event) => {
        this.bindDataChannel('default', event.channel);
      };
    }
    this.notifyStatus();
  }

  onInputPoll(inputMask: number, frameIndex: number): number {
    if (this.assignedPort !== null) {
      const pkt = encodeInputPacket(frameIndex, inputMask, this.assignedPort);
      for (const dc of this.dataChannels.values()) {
        if (dc.readyState === 'open') {
          dc.send(pkt);
          this.packetsSent += 1;
        }
      }
    }

    const p2Mask = this.remoteInputByPort.get(2) ?? 0;
    if (this.options.role === 'spectator') {
      return p2Mask;
    }
    return inputMask | p2Mask;
  }

  getStatus(): NetplayStatus {
    const anyOpen = Array.from(this.dataChannels.values()).some((dc) => dc.readyState === 'open');
    const anyConnected =
      Array.from(this.outboundPeers.values()).some((pc) => pc.connectionState === 'connected') ||
      Array.from(this.inboundPeers.values()).some((pc) => pc.connectionState === 'connected');
    return {
      connected: anyConnected || anyOpen,
      role: this.options.role,
      port: this.assignedPort,
      peerId: this.options.peerId,
      channelState: anyOpen ? 'open' : 'idle',
      packetsSent: this.packetsSent,
      packetsReceived: this.packetsReceived,
      activeStreams: this.inboundPeers.size + (this.localStream !== null ? 1 : 0),
    };
  }

  onDestroy(): void {
    this.unsubscribeSignal?.();
    this.unsubscribeSignal = null;
    for (const dc of this.dataChannels.values()) dc.close();
    for (const pc of this.outboundPeers.values()) pc.close();
    for (const pc of this.inboundPeers.values()) pc.close();
    this.dataChannels.clear();
    this.outboundPeers.clear();
    this.inboundPeers.clear();
    this.remoteInputByPort.clear();
    this.ctx = null;
  }

  private createPeer(peerId: string, outbound: boolean): RTCPeerConnection {
    const pc = new RTCPeerConnection({
      iceServers: this.options.iceServers
        ? [...this.options.iceServers]
        : [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    if (outbound) {
      this.outboundPeers.set(peerId, pc);
    } else {
      this.inboundPeers.set(peerId, pc);
    }
    pc.ontrack = (event) => {
      const stream = event.streams[0];
      if (stream !== undefined) {
        this.options.onRemoteStream?.(stream, peerId);
      }
    };
    pc.onicecandidate = (event) => {
      if (event.candidate !== null) {
        void this.options.signaling.send({
          type: 'ice',
          peerId: this.options.peerId,
          payload: JSON.stringify(event.candidate.toJSON()),
        });
      }
    };
    pc.onconnectionstatechange = () => this.notifyStatus();
    return pc;
  }

  private bindDataChannel(peerId: string, channel: RTCDataChannel): void {
    channel.binaryType = 'arraybuffer';
    this.dataChannels.set(peerId, channel);
    channel.onopen = () => this.notifyStatus();
    channel.onclose = () => this.notifyStatus();
    channel.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer && event.data.byteLength >= 8) {
        const packet = decodeInputPacket(event.data);
        this.remoteInputByPort.set(packet.port, packet.inputMask);
        this.packetsReceived += 1;
        this.options.onRemoteInput?.(packet.port, packet.inputMask, peerId);
      }
    };
  }

  private async handleSignal(message: NetplaySignalMessage): Promise<void> {
    if (message.peerId === this.options.peerId) return;
    const parsed = JSON.parse(message.payload) as Record<string, unknown>;

    if (typeof parsed['requestStreamFrom'] === 'string') {
      if (parsed['requestStreamFrom'] === this.options.peerId && this.localStream !== null) {
        const pc = this.createPeer(message.peerId, true);
        for (const track of this.localStream.getTracks()) {
          pc.addTrack(track, this.localStream);
        }
        const dc = pc.createDataChannel('alawiemux-lockstep', { ordered: false, maxRetransmits: 0 });
        this.bindDataChannel(message.peerId, dc);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await this.options.signaling.send({
          type: 'offer',
          peerId: this.options.peerId,
          payload: JSON.stringify(offer),
        });
      }
      return;
    }

    if (message.type === 'offer') {
      const desc = (parsed['sdp'] ?? parsed) as RTCSessionDescriptionInit;
      const pc = this.createPeer(message.peerId, false);
      pc.ondatachannel = (event) => this.bindDataChannel(message.peerId, event.channel);
      await pc.setRemoteDescription(desc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await this.options.signaling.send({
        type: 'answer',
        peerId: this.options.peerId,
        payload: JSON.stringify(answer),
      });
    } else if (message.type === 'answer') {
      const pc = this.outboundPeers.get(message.peerId) ?? this.outboundPeers.get('default');
      if (pc) await pc.setRemoteDescription(parsed as unknown as RTCSessionDescriptionInit);
    } else if (message.type === 'ice') {
      const candidate = parsed as unknown as RTCIceCandidateInit;
      const pc =
        this.inboundPeers.get(message.peerId) ??
        this.outboundPeers.get(message.peerId) ??
        this.inboundPeers.get('default') ??
        this.outboundPeers.get('default');
      if (pc) await pc.addIceCandidate(candidate);
    }
  }

  private notifyStatus(): void {
    this.options.onStatusChange?.(this.getStatus());
  }
}
