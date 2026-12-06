import React from 'react';
import {
  AlertTriangle,
  Database,
  FileCode2,
  FileText,
  Lock,
  Scale,
  ShieldCheck,
} from 'lucide-react';

export const LegalView: React.FC = () => {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16 space-y-10">
      <header className="pb-6 border-b border-neutral-200 dark:border-white/10 space-y-3">
        <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full border border-[#F97316]/35 bg-[#F97316]/10 text-[11px] font-semibold text-[#F97316]">
          Early Beta · Living Legal &amp; Policy Documentation
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">
          Legal, Privacy, Beta Terms &amp; Licenses
        </h1>
        <p className="text-sm sm:text-base text-neutral-600 dark:text-neutral-400 max-w-2xl leading-relaxed">
          Plain-language policy documentation covering Early Beta expectations, Terms of Use, Bring-Your-Own-ROM copyright boundaries, Cloud Vault privacy &amp; data deletion, and open-source attributions.
        </p>

        <nav
          aria-label="Legal sections"
          className="flex flex-wrap gap-2 pt-2 text-xs font-medium"
        >
          {[
            { href: '#beta-disclaimer', label: '01. Early Beta' },
            { href: '#terms', label: '02. Terms of Use' },
            { href: '#rom-policy', label: '03. BYOR & DMCA' },
            { href: '#storage-policy', label: '04. Cloud Storage & Large ROMs' },
            { href: '#privacy', label: '05. Privacy & Data Deletion' },
            { href: '#security', label: '06. Security' },
            { href: '#cores', label: '07. Open-Source & Credits' },
          ].map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-white/10 bg-white dark:bg-[#14161C] hover:border-[#F97316] transition-colors"
            >
              {item.label}
            </a>
          ))}
        </nav>
      </header>

      <section id="beta-disclaimer" className="bento-tile p-6 space-y-3 border-[#F97316]/30">
        <div className="flex items-center gap-2.5 text-[#F97316]">
          <AlertTriangle className="w-5 h-5" />
          <h2 className="font-display text-xl font-bold text-[#141518] dark:text-[#F4F4F5]">
            01. Early Beta Software Disclaimer
          </h2>
        </div>
        <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
          alawiEMU and the custom <strong>alawiEMUx</strong> runtime are currently in <strong>Early Beta</strong>. Features such as WebRTC Couch Play, Soul Link realtime sync, and cross-device Cloud Vault syncing are under active development and may contain bugs or experience breaking schema updates.
        </p>
        <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
          The software is provided &ldquo;as is&rdquo; without warranty of any kind. Always export periodic manual <code>.sav</code> / <code>.state</code> backups from your Cloud Save Vault before updating browsers or clearing site storage.
        </p>
      </section>

      <section id="terms" className="pt-6 border-t border-neutral-200 dark:border-white/10 space-y-3">
        <div className="flex items-center gap-2.5 text-[#F97316]">
          <FileText className="w-5 h-5" />
          <h2 className="font-display text-xl font-bold text-[#141518] dark:text-[#F4F4F5]">
            02. Terms of Use &amp; Acceptable Conduct
          </h2>
        </div>
        <ul className="space-y-2 text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed list-disc pl-5">
          <li>
            You are responsible for safeguarding your account password and any files uploaded into your private 250 MB Cloud ROM Vault or Save Vault.
          </li>
          <li>
            Do not upload malicious executables, attempt to bypass authentication rate limits, probe other users&apos; storage buckets, or abuse public Community feeds / Party Rooms with spam or harassment.
          </li>
          <li>
            Service availability, free cloud storage quotas, and WebRTC relay signaling limits may be adjusted during the Early Beta period to keep the platform fast for everyone.
          </li>
        </ul>
      </section>

      <section id="rom-policy" className="pt-6 border-t border-neutral-200 dark:border-white/10 space-y-3">
        <div className="flex items-center gap-2.5 text-[#F97316]">
          <Scale className="w-5 h-5" />
          <h2 className="font-display text-xl font-bold text-[#141518] dark:text-[#F4F4F5]">
            03. Bring-Your-Own-ROM (BYOR) &amp; DMCA Compliance
          </h2>
        </div>
        <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
          alawiEMU is a browser emulation platform, library manager, and Save Vault. We do not host, distribute, link to, or sell copyrighted commercial ROM images or proprietary console BIOS files.
        </p>
        <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
          You represent that any ROM or disc backup loaded into alawiEMU is legally dumped from hardware media you personally own or is openly licensed homebrew software. Public Community cards exchange only titles, notes, cheat text, and checkpoints, never copyrighted ROM binaries. For copyright/DMCA inquiries related to community metadata, open an issue or contact the maintainer via{' '}
          <a
            href="https://github.com/vexcorez/alawiEMUx"
            target="_blank"
            rel="noreferrer"
            className="text-[#F97316] underline"
          >
            github.com/vexcorez/alawiEMUx
          </a>
          .
        </p>
      </section>

      <section id="storage-policy" className="pt-6 border-t border-neutral-200 dark:border-white/10 space-y-3">
        <div className="flex items-center gap-2.5 text-[#F97316]">
          <Lock className="w-5 h-5" />
          <h2 className="font-display text-xl font-bold text-[#141518] dark:text-[#F4F4F5]">
            04. Cloud Storage Quota &amp; Large ROM Policy
          </h2>
        </div>
        <ul className="space-y-2.5 text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed list-disc pl-5">
          <li>
            <strong>250 MB Standard Quota:</strong> Every account includes 250 MB of private Cloud ROM Vault storage for syncing games across devices.
          </li>
          <li>
            <strong>One Large ROM Exception (&gt;200 MB):</strong> If your total used storage is under 250 MB and you have no large ROMs stored yet, you may upload one large ROM over 200 MB (up to 700 MB) even if that single file pushes your total past 250 MB.
          </li>
          <li>
            <strong>Upload Lock Above 250 MB:</strong> While a large ROM keeps your Cloud Vault above 250 MB, uploading any additional ROMs (small or large) is locked until you delete the large ROM or free enough space below 250 MB.
          </li>
          <li>
            <strong>Full Deletion:</strong> Deleting a game removes its binary chunks, metadata, and optional saves from both your browser cache and Cloud Vault immediately.
          </li>
        </ul>
      </section>

      <section id="privacy" className="pt-6 border-t border-neutral-200 dark:border-white/10 space-y-3">
        <div className="flex items-center gap-2.5 text-[#22C55E]">
          <Database className="w-5 h-5" />
          <h2 className="font-display text-xl font-bold text-[#141518] dark:text-[#F4F4F5]">
            05. Privacy, Storage &amp; Data Deletion Rights
          </h2>
        </div>
        <ul className="space-y-2.5 text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed list-disc pl-5">
          <li>
            <strong>Local Browser Storage:</strong> Game binaries, emulator cores, and local save slots stay on your device for offline playback.
          </li>
          <li>
            <strong>Private Account Vault:</strong> When signed in, your profile, saves, backups, cheats, and uploaded ROMs are scoped strictly to your account.
          </li>
          <li>
            <strong>Export &amp; Full Deletion Requests:</strong> You can export your data as JSON or submit a full account &amp; data deletion request anytime in <strong>Settings &rarr; Data &amp; Deletion</strong>.
          </li>
          <li>
            <strong>Zero Ad Tracking:</strong> alawiEMU runs zero third-party ad SDKs, telemetry brokers, or cross-site tracking cookies.
          </li>
        </ul>
      </section>

      <section id="security" className="pt-6 border-t border-neutral-200 dark:border-white/10 space-y-3">
        <div className="flex items-center gap-2.5 text-[#22C55E]">
          <ShieldCheck className="w-5 h-5" />
          <h2 className="font-display text-xl font-bold text-[#141518] dark:text-[#F4F4F5]">
            06. Security &amp; Account Isolation
          </h2>
        </div>
        <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
          Authentication endpoints are rate-limited, passwords are salted and hashed, and session tokens stay in memory rather than persistent web storage. Save payloads and cheat inputs are sanitized and size-checked before commit.
        </p>
      </section>

      <section id="cores" className="pt-6 border-t border-neutral-200 dark:border-white/10 space-y-3">
        <div className="flex items-center gap-2.5 text-[#22C55E]">
          <FileCode2 className="w-5 h-5" />
          <h2 className="font-display text-xl font-bold text-[#141518] dark:text-[#F4F4F5]">
            07. Open-Source Engine &amp; Core Attributions
          </h2>
        </div>
        <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
          alawiEMU runs on the custom worker-isolated WebAssembly runtime <strong>alawiEMUx</strong>, created by{' '}
          <strong className="text-[#141518] dark:text-[#F4F4F5]">Ali (vexcorez)</strong> and released under the MIT License at{' '}
          <a
            href="https://github.com/vexcorez/alawiEMUx"
            target="_blank"
            rel="noreferrer"
            className="text-[#F97316] underline hover:opacity-80"
          >
            github.com/vexcorez/alawiEMUx
          </a>
          . Developers are welcome to fork, embed, and build upon <code>alawiEMUx</code> with attribution to Ali (vexcorez).
        </p>
        <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
          In-browser execution orchestrates open-source Libretro WebAssembly cores (GPLv3 / MIT / MPL-2.0 depending on core) including FCEUmm, Snes9x, Gambatte, mGBA, Genesis Plus GX, Mupen64Plus-Next, DeSmuME, PCSX ReARMed, and PPSSPP, alongside React Bits UI primitives (MIT). Console names and trademarks remain the property of their respective owners.
        </p>
      </section>
    </div>
  );
};
