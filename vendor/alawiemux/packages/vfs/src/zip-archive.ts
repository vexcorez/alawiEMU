export interface ZipEntryHeader {
  readonly fullName: string;
  readonly baseName: string;
  readonly method: number;
  readonly compressedSize: number;
  readonly uncompressedSize: number;
  readonly localHeaderOffset: number;
}

const UTF8_DECODER = new TextDecoder('utf-8');

export async function inflateDeflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream is unavailable for deflate-raw ZIP extraction.');
  }
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  void writer.write(compressed as BufferSource).then(() => writer.close());

  const reader = stream.readable.getReader();
  const parts: Uint8Array[] = [];
  let totalBytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    totalBytes += value.byteLength;
  }

  const output = new Uint8Array(totalBytes);
  let offset = 0;
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i]!;
    output.set(part, offset);
    offset += part.byteLength;
    parts[i] = new Uint8Array(0);
  }
  return output;
}

export function readZipDirectory(zipBytes: Uint8Array): ZipEntryHeader[] | null {
  if (
    zipBytes.byteLength < 30 ||
    zipBytes[0] !== 0x50 ||
    zipBytes[1] !== 0x4b ||
    zipBytes[2] !== 0x03 ||
    zipBytes[3] !== 0x04
  ) {
    return null;
  }

  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const searchStart = Math.max(0, zipBytes.byteLength - 65_557);
  let eocdOffset = -1;
  for (let i = zipBytes.byteLength - 22; i >= searchStart; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return null;

  const entryCount = view.getUint16(eocdOffset + 10, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);
  const entries: ZipEntryHeader[] = [];

  for (let idx = 0; idx < entryCount; idx += 1) {
    if (cdOffset + 46 > zipBytes.byteLength || view.getUint32(cdOffset, true) !== 0x02014b50) {
      break;
    }
    const method = view.getUint16(cdOffset + 10, true);
    const compressedSize = view.getUint32(cdOffset + 20, true);
    const uncompressedSize = view.getUint32(cdOffset + 24, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localHeaderOffset = view.getUint32(cdOffset + 42, true);

    const fullName = UTF8_DECODER.decode(zipBytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    const baseName = fullName.split('/').pop() ?? fullName;

    entries.push({
      fullName,
      baseName,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    cdOffset += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

export async function extractZipEntryBytes(
  zipBytes: Uint8Array,
  entry: ZipEntryHeader
): Promise<Uint8Array | null> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const lho = entry.localHeaderOffset;
  if (lho + 30 > zipBytes.byteLength || view.getUint32(lho, true) !== 0x04034b50) {
    return null;
  }
  const localNameLen = view.getUint16(lho + 26, true);
  const localExtraLen = view.getUint16(lho + 28, true);
  const dataStart = lho + 30 + localNameLen + localExtraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > zipBytes.byteLength) {
    return null;
  }

  const payload = zipBytes.subarray(dataStart, dataEnd);
  if (entry.method === 0) {
    return new Uint8Array(payload);
  }
  if (entry.method === 8) {
    return inflateDeflateRaw(payload);
  }
  return null;
}
