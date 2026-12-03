import type { ReactNode } from 'react';
export type IconName = 'sun' | 'moon' | 'settings' | 'check' | 'wake' | 'back' | 'chevron' | 'plus' | 'trash' | 'up' | 'down' | 'close' | 'download' | 'upload';
const paths: Record<IconName, ReactNode> = {
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/></>,
  moon: <path d="M20 14A8.5 8.5 0 0 1 10 4a8.5 8.5 0 1 0 10 10Z"/>,
  settings: <><path d="m10 3-.6 2.2-2 .9-2-.6-2 3.4L5 10.5v3L3.4 15l2 3.4 2-.6 2 .9.6 2.3h4l.6-2.3 2-.9 2 .6 2-3.4-1.6-1.5v-3l1.6-1.6-2-3.4-2 .6-2-.9L14 3z"/><circle cx="12" cy="12" r="3"/></>,
  check: <path d="m5 12 4.5 4.5L19 7"/>,
  wake: <><path d="M3 18h18M6 18a6 6 0 0 1 12 0M12 3v3M4 8l2 2m14-2-2 2"/><path d="m9 10 3-3 3 3M12 7v6"/></>,
  back: <path d="m14 5-7 7 7 7"/>, chevron: <path d="m9 6 6 6-6 6"/>,
  plus: <path d="M12 5v14M5 12h14"/>, trash: <><path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></>,
  up: <path d="m6 14 6-6 6 6"/>, down: <path d="m6 10 6 6 6-6"/>, close: <path d="m6 6 12 12M6 18 18 6"/>,
  download: <><path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/></>, upload: <><path d="M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4"/></>,
};
export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
