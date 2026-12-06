import type { SystemId } from '@alawiemux/types';

export class CoreLoadError extends Error {
  readonly code: 'CORE_UNAVAILABLE' | 'WORKER_FAULT';
  readonly systemId?: SystemId;
  readonly coreId?: string;

  constructor(
    message: string,
    options: {
      readonly code?: 'CORE_UNAVAILABLE' | 'WORKER_FAULT';
      readonly systemId?: SystemId;
      readonly coreId?: string;
    } = {}
  ) {
    super(message);
    this.name = 'CoreLoadError';
    this.code = options.code ?? 'WORKER_FAULT';
    if (options.systemId !== undefined) this.systemId = options.systemId;
    if (options.coreId !== undefined) this.coreId = options.coreId;
  }
}
