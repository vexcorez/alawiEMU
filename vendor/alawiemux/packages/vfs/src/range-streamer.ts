export interface ByteBlockSource {
  readonly byteLength: number;
  readBlock(offset: number, length: number): Promise<Uint8Array>;
}

export class MemoryBlockSource implements ByteBlockSource {
  readonly byteLength: number;
  private readonly buffer: Uint8Array;

  constructor(bytes: Uint8Array) {
    this.buffer = bytes;
    this.byteLength = bytes.byteLength;
  }

  async readBlock(offset: number, length: number): Promise<Uint8Array> {
    const end = Math.min(this.byteLength, offset + length);
    return this.buffer.slice(offset, end);
  }
}

export class FileSliceBlockSource implements ByteBlockSource {
  readonly byteLength: number;
  private readonly file: Blob;

  constructor(file: Blob) {
    this.file = file;
    this.byteLength = file.size;
  }

  async readBlock(offset: number, length: number): Promise<Uint8Array> {
    const end = Math.min(this.byteLength, offset + length);
    const slice = this.file.slice(offset, end);
    const buffer = await slice.arrayBuffer();
    return new Uint8Array(buffer);
  }
}

export class HttpRangeBlockSource implements ByteBlockSource {
  readonly byteLength: number;
  private readonly url: string;
  private readonly fetchImpl: typeof fetch;

  constructor(url: string, byteLength: number, fetchImpl: typeof fetch = fetch) {
    this.url = url;
    this.byteLength = byteLength;
    this.fetchImpl = fetchImpl;
  }

  async readBlock(offset: number, length: number): Promise<Uint8Array> {
    if (offset >= this.byteLength || length <= 0) {
      return new Uint8Array(0);
    }
    const endInclusive = Math.min(this.byteLength - 1, offset + length - 1);
    const response = await this.fetchImpl(this.url, {
      headers: {
        Range: `bytes=${offset}-${endInclusive}`,
      },
    });
    if (response.status !== 206 && response.status !== 200) {
      throw new Error(`HTTP Range read failed (${response.status}) for ${this.url}`);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (response.status === 200 && bytes.byteLength > endInclusive - offset + 1) {
      return bytes.subarray(offset, endInclusive + 1);
    }
    return bytes;
  }
}
