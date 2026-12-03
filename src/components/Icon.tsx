export type IconName = 'clock' | 'schedule' | 'settings' | 'sun' | 'moon' | 'plus' | 'close' | 'edit' | 'download' | 'upload' | 'copy' | 'trash' | 'up' | 'down' | 'check' | 'wake' | 'chevron';
const paths: Record<IconName, React.ReactNode> = {
  clock: <><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/></>,
  schedule: <><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8 9h1m3 0h4M8 15h1m3 0h4"/></>,
  settings: <><path d="m10 3-.6 2.2-2 .9-2-.6-2 3.4L5 10.5v3L3.4 15l2 3.4 2-.6 2 .9.6 2.3h4l.6-2.3 2-.9 2 .6 2-3.4-1.6-1.5v-3l1.6-1.6-2-3.4-2 .6-2-.9L14 3z"/><circle cx="12" cy="12" r="3"/></>,
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/></>,
  moon: <path d="M20 14A8.5 8.5 0 0 1 10 4a8.5 8.5 0 1 0 10 10Z"/>,
  plus: <path d="M12 5v14M5 12h14"/>, close: <path d="m6 6 12 12M6 18 18 6"/>,
  edit: <><path d="m14 5 5 5M4 20l5-1L20 8a2 2 0 0 0-5-5L4 14z"/></>,
  download: <><path d="M12 3v12m-4-4 4 4 4-4M4 15v5h16v-5"/></>,
  upload: <><path d="M12 16V4m-4 4 4-4 4 4M4 15v5h16v-5"/></>,
  copy: <><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/></>,
  trash: <><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></>,
  up: <path d="m6 14 6-6 6 6"/>, down: <path d="m6 10 6 6 6-6"/>,
  check: <path d="m5 12 4 4L19 6"/>,
  wake: <><path d="M3 17h18M6 17a6 6 0 0 1 12 0M12 3v3M4 8l2 2m14-2-2 2"/></>,
  chevron: <path d="m9 6 6 6-6 6"/>,
};
export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
