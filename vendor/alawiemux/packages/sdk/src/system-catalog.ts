import type { CoreManifest, CoreManifestEntry, SystemId } from '@alawiemux/types';
import manifestJson from '../../../cores/manifest.json';

const CORE_MANIFEST = manifestJson as unknown as CoreManifest;

export function getCoreManifest(): CoreManifest {
  return CORE_MANIFEST;
}

export function findSystemSpec(systemId: SystemId): CoreManifestEntry | undefined {
  return CORE_MANIFEST.systems.find((entry) => entry.id === systemId);
}

export function listAllSystems(): readonly CoreManifestEntry[] {
  return CORE_MANIFEST.systems;
}
