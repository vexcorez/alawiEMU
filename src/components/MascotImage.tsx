import React, { useState } from 'react';
import { Gamepad2 } from 'lucide-react';

interface MascotImageProps {
  src: string;
  alt: string;
  className?: string;
  aspectClass?: string;
  priority?: boolean;
}

export const MascotImage: React.FC<MascotImageProps> = ({
  src,
  alt,
  className = '',
  aspectClass = 'aspect-[4/3]',
  priority = false,
}) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`${aspectClass} ${className} flex flex-col items-center justify-center bg-[#191B1F] border border-[#2B2F36] text-neutral-400 p-6 text-center`}
      >
        <Gamepad2 className="w-10 h-10 text-[#7C9A7A] mb-3" />
        <span className="text-xs font-mono text-neutral-400">alawiEMU Mascot Artwork</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading={priority ? 'eager' : 'lazy'}
      onError={() => setFailed(true)}
      className={`${className} block object-cover`}
    />
  );
};
