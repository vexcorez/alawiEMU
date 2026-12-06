interface BrandMarkProps {
  readonly logoSrc?: string;
  readonly brandName?: string;
  readonly size?: 'sm' | 'md' | 'lg' | 'xl';
}

export function BrandMark({ logoSrc, brandName = 'AlawiEMUx', size = 'md' }: BrandMarkProps) {
  const dim =
    size === 'sm'
      ? 'h-8 w-8 rounded-xl'
      : size === 'lg'
        ? 'h-14 w-14 rounded-[20px]'
        : size === 'xl'
          ? 'h-20 w-20 rounded-[26px]'
          : 'h-11 w-11 rounded-2xl';

  if (logoSrc !== undefined && logoSrc.length > 0) {
    return (
      <div
        className={`${dim} shrink-0 overflow-hidden border border-white/20 bg-white/5 shadow-sm`}
      >
        <img
          src={logoSrc}
          alt={brandName}
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      aria-label={`${brandName} Rex emblem`}
      className={`${dim} liquid-glass relative flex shrink-0 items-center justify-center overflow-hidden`}
    >
      <svg viewBox="0 0 48 48" fill="none" className="h-[72%] w-[72%]">
        <defs>
          <linearGradient
            id="rexBodyGrad"
            x1="10"
            y1="6"
            x2="40"
            y2="42"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="var(--emu-accent, #34D399)" />
            <stop offset="100%" stopColor="#059669" />
          </linearGradient>
        </defs>
        <path
          d="M16 10.5C16 8.5 17.8 7 20 7H32.5C36.6 7 39.5 9.8 39.5 13.8V18.5C39.5 21 37.6 22.8 35.1 22.8H29.4L27.2 25.2H33.5C34.9 25.2 36 26.3 36 27.7C36 29.1 34.9 30.2 33.5 30.2H24.6V35.2C24.6 38.4 22.1 41 18.9 41H14.2C11.9 41 10.2 39.1 10.6 36.8L12.6 24.4C13.2 20.5 14.3 15.6 16 10.5Z"
          fill="url(#rexBodyGrad)"
        />
        <path
          d="M12.2 14.2L9 16.4L11.6 19.2M10.8 22L7.5 24.4L10.3 27.2"
          stroke="white"
          strokeOpacity="0.65"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="29.2" cy="13.4" r="2.1" fill="#07110D" />
        <circle cx="29.9" cy="12.7" r="0.7" fill="white" />
        <path
          d="M27.4 18.8H35.6"
          stroke="#07110D"
          strokeOpacity="0.45"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
