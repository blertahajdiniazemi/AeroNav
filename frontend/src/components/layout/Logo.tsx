import clsx from 'clsx';

export function LogoMark({ className, size = 32 }: { className?: string; size?: number }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} className={clsx('shrink-0', className)} aria-hidden>
      <defs>
        <linearGradient id="an-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2563eb" />
          <stop offset="1" stopColor="#38bdf8" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="44" height="44" rx="13" fill="url(#an-g)" />
      <path d="M24 10c-5.5 0-10 4.3-10 9.8 0 7 8.3 15.4 9.3 16.4a1 1 0 0 0 1.4 0c1-1 9.3-9.4 9.3-16.4 0-5.5-4.5-9.8-10-9.8Z" fill="#fff" opacity=".95" />
      <path d="M30.6 17.8 27.3 20l-5.7-1.8-1 .9 3.7 2.6-1.7 1.9-2.2-.3-.7.7 2.2 1.5 1.5 2.2.7-.7-.3-2.2 1.9-1.7 2.6 3.7.9-1-1.8-5.7 2.2-3.3c.4-.6.1-1.3-.5-1.2-.2 0-.3.1-.5.2Z" fill="#2563eb" />
    </svg>
  );
}

export function Logo({ className, size = 32, withText = true }: { className?: string; size?: number; withText?: boolean }) {
  return (
    <span className={clsx('inline-flex items-center gap-2', className)}>
      <LogoMark size={size} />
      {withText && <span className="text-lg font-bold tracking-tight text-fg">AeroNav</span>}
    </span>
  );
}
