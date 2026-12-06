export class VfsQuotaError extends Error {
  readonly code = 'OPFS_QUOTA_EXCEEDED' as const;
  readonly path: string;

  constructor(path: string, cause?: unknown) {
    const detail = cause instanceof Error ? `: ${cause.message}` : '';
    super(`Storage write failed for ${path}${detail}`);
    this.name = 'VfsQuotaError';
    this.path = path;
  }
}

export class BiosMismatchError extends Error {
  readonly code = 'MISSING_BIOS' as const;
  readonly filename: string;
  readonly expectedSha256?: string;
  readonly actualSha256?: string;

  constructor(filename: string, message: string, expectedSha256?: string, actualSha256?: string) {
    super(message);
    this.name = 'BiosMismatchError';
    this.filename = filename;
    if (expectedSha256 !== undefined) this.expectedSha256 = expectedSha256;
    if (actualSha256 !== undefined) this.actualSha256 = actualSha256;
  }
}
