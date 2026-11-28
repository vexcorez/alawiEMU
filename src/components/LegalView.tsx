import React from 'react';
import { Lock, Scale, ShieldCheck, FileCode2 } from 'lucide-react';

export const LegalView: React.FC = () => {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16 space-y-12">
      <header className="pb-6 border-b border-neutral-200 dark:border-[#24272E] space-y-3">
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">
          Trust, Privacy & Legal Policy
        </h1>
        <p className="text-sm sm:text-base text-neutral-600 dark:text-neutral-400 max-w-2xl leading-relaxed">
          Plain-language documentation covering ROM ownership, local browser sandboxing, alawiEMU account data isolation, community sharing boundaries, and open-source core licenses.
        </p>
      </header>

      <section id="rom-policy" className="space-y-3">
        <div className="flex items-center gap-2.5 text-[#D4441F] dark:text-[#FF7A52]">
          <Scale className="w-5 h-5" />
          <h2 className="font-display text-xl font-bold text-[#141518] dark:text-[#F4F4F5]">
            01. Bring-Your-Own-ROM & Copyright Compliance
          </h2>
        </div>
        <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
          alawiEMU is a retro-gaming platform, library manager, and Cloud Save Vault. We do not host, distribute, link to, or transmit copyrighted commercial ROM images or proprietary console BIOS dumps.
        </p>
        <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
          You are solely responsible for ensuring that any ROM or disc backup loaded into alawiEMU is legally dumped from hardware media you personally own. Shared Game Cards in the community exchange only title, console, ratings, and personal notes—never cartridge binaries.
        </p>
      </section>

      <section className="pt-8 border-t border-neutral-200 dark:border-[#24272E] space-y-3">
        <div className="flex items-center gap-2.5 text-[#7C9A7A]">
          <Lock className="w-5 h-5" />
          <h2 className="font-display text-xl font-bold text-[#141518] dark:text-[#F4F4F5]">
            02. Privacy & Data Boundaries
          </h2>
        </div>
        <ul className="space-y-2.5 text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed list-disc pl-5">
          <li>
            <strong>Private owner-only Cloud ROM Vault:</strong> Imported ROM backups are cached locally in your browser&apos;s IndexedDB for offline play and synced exclusively to your private account vault so you can access your own backups across devices. Other accounts can never list, view, or download your ROM files.
          </li>
          <li>
            <strong>Account-scoped cloud sync:</strong> Your alawiEMU account privately syncs your cartridge backups, save states, backup versions, playtime sessions, collections, achievements, and custom cheat definitions.
          </li>
          <li>
            <strong>Granular community privacy:</strong> You control whether your profile is Public, Followers Only, or Private, and can hide activity, Currently Playing status, or gaming statistics at any time in Account Settings. Public Game Cards share only title, console, ratings, and review text—never ROM files.
          </li>
          <li>
            <strong>Zero ad tracking:</strong> alawiEMU loads no third-party ad networks or behavioral tracking pixels.
          </li>
        </ul>
      </section>

      <section className="pt-8 border-t border-neutral-200 dark:border-[#24272E] space-y-3">
        <div className="flex items-center gap-2.5 text-[#7C9A7A]">
          <ShieldCheck className="w-5 h-5" />
          <h2 className="font-display text-xl font-bold text-[#141518] dark:text-[#F4F4F5]">
            03. Security & Account Isolation
          </h2>
        </div>
        <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
          alawiEMU platform infrastructure enforces strict per-user access control so private saves, private notes, and private profiles cannot be read or modified by other accounts. Passwords are salted and hashed server-side, sessions use signed tokens, and save payloads and cheat codes are validated before cloud commit.
        </p>
      </section>

      <section id="cores" className="pt-8 border-t border-neutral-200 dark:border-[#24272E] space-y-3">
        <div className="flex items-center gap-2.5 text-[#7C9A7A]">
          <FileCode2 className="w-5 h-5" />
          <h2 className="font-display text-xl font-bold text-[#141518] dark:text-[#F4F4F5]">
            04. Open-Source Emulation Core Attributions
          </h2>
        </div>
        <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
          In-browser execution uses community-maintained open-source Libretro / RetroArch emulation cores (licensed under GPLv3 / MIT / MPL-2.0 depending on core), including mGBA, DeSmuME / melonDS, PPSSPP, PCSX ReARMed, Mupen64Plus, Snes9x, FCEUmm, Gambatte, and Genesis Plus GX, delivered with EmulatorJS open-source web core loaders. All console trademarks remain the property of their respective owners.
        </p>
      </section>
    </div>
  );
};
