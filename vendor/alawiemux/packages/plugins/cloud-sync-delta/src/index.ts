import { sha256BytesHex } from '@alawiemux/sdk';
import type { EmuPlugin, PluginContext, SramCloudAdapter } from '@alawiemux/types';

export interface CloudSyncStats {
  readonly uploadsPerformed: number;
  readonly duplicatesSkipped: number;
  readonly lastUploadedHash: string | null;
  readonly lastSyncAt: number | null;
}

export interface CloudSyncDeltaOptions {
  readonly adapter: SramCloudAdapter;
  readonly onStatsChange?: (stats: CloudSyncStats) => void;
}

export class CloudSyncDeltaPlugin implements EmuPlugin {
  readonly id = 'cloud-sync-delta';
  readonly name = 'Cloud Sync Delta SRAM';
  readonly version = '1.0.0';

  private readonly adapter: SramCloudAdapter;
  private readonly onStatsChange: ((stats: CloudSyncStats) => void) | undefined;
  private readonly lastSyncedHashByCart = new Map<string, string>();
  private uploadsPerformed = 0;
  private duplicatesSkipped = 0;
  private lastUploadedHash: string | null = null;
  private lastSyncAt: number | null = null;

  constructor(options: CloudSyncDeltaOptions) {
    this.adapter = options.adapter;
    this.onStatsChange = options.onStatsChange;
  }

  async onSramChanged(
    sramBytes: Uint8Array,
    providedSha256: string,
    ctx: PluginContext
  ): Promise<void> {
    const fp = ctx.getFingerprint();
    if (fp === null) {
      return;
    }

    const digest = providedSha256.length === 64 ? providedSha256 : sha256BytesHex(sramBytes);
    const previousDigest = this.lastSyncedHashByCart.get(fp.sha256);

    if (previousDigest === digest) {
      this.duplicatesSkipped += 1;
      ctx.emitLog('info', `Delta sync skipped unchanged SRAM (${digest.slice(0, 12)})`);
      this.emitStats();
      return;
    }

    await this.adapter.upload(fp.sha256, digest, new Uint8Array(sramBytes));
    this.lastSyncedHashByCart.set(fp.sha256, digest);
    this.uploadsPerformed += 1;
    this.lastUploadedHash = digest;
    this.lastSyncAt = Date.now();
    ctx.emitLog(
      'info',
      `Delta sync uploaded ${sramBytes.byteLength}B SRAM (${digest.slice(0, 12)})`
    );
    this.emitStats();
  }

  async syncManual(
    cartridgeSha256: string,
    sramBytes: Uint8Array
  ): Promise<{ readonly uploaded: boolean; readonly sha256: string }> {
    const digest = sha256BytesHex(sramBytes);
    if (this.lastSyncedHashByCart.get(cartridgeSha256) === digest) {
      this.duplicatesSkipped += 1;
      this.emitStats();
      return { uploaded: false, sha256: digest };
    }

    await this.adapter.upload(cartridgeSha256, digest, new Uint8Array(sramBytes));
    this.lastSyncedHashByCart.set(cartridgeSha256, digest);
    this.uploadsPerformed += 1;
    this.lastUploadedHash = digest;
    this.lastSyncAt = Date.now();
    this.emitStats();
    return { uploaded: true, sha256: digest };
  }

  getStats(): CloudSyncStats {
    return {
      uploadsPerformed: this.uploadsPerformed,
      duplicatesSkipped: this.duplicatesSkipped,
      lastUploadedHash: this.lastUploadedHash,
      lastSyncAt: this.lastSyncAt,
    };
  }

  private emitStats(): void {
    this.onStatsChange?.(this.getStats());
  }
}
