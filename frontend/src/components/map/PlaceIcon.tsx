'use client';

import clsx from 'clsx';
import { ICON_PATHS, ICON_TEXT } from './icons';
import { iconColor, type IconKey } from './palette';

/** Inline SVG version of a map icon for lists and panels (same glyphs as the map). */
export function PlaceIcon({ icon, className, size = 20 }: { icon: IconKey; className?: string; size?: number }) {
  const text = ICON_TEXT[icon];
  const path = ICON_PATHS[icon] ?? ICON_PATHS.landmark!;
  const bg = iconColor(icon, 'light');
  return (
    <span className={clsx('inline-flex shrink-0 items-center justify-center rounded-full text-white', className)} style={{ background: bg, width: size * 1.7, height: size * 1.7 }} aria-hidden>
      {text ? (
        <span className="font-bold leading-none" style={{ fontSize: size * (text.length > 1 ? 0.62 : 0.85), fontStyle: text === 'i' ? 'italic' : undefined }}>
          {text}
        </span>
      ) : (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round">
          <path d={path} />
        </svg>
      )}
    </span>
  );
}
