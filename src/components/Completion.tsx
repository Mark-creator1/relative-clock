import type { CSSProperties } from 'react';
export function CheckMark({ className = '' }: { className?: string }) {
  return <svg className={`draw-check ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}
export function Particles({ large = false }: { large?: boolean }) {
  const count = large ? 15 : 7;
  return <span className={`particles ${large ? 'particles-large' : ''}`} aria-hidden="true">{Array.from({ length: count }, (_, i) => {
    const angle = i * Math.PI * 2 / count - Math.PI / 2;
    const distance = (large ? 66 : 27) + (i % 3) * (large ? 18 : 5);
    const style = { '--x': `${Math.cos(angle) * distance}px`, '--y': `${Math.sin(angle) * distance}px`, '--r': `${i * 61}deg`, '--delay': `${i % 3 * 14}ms` } as CSSProperties;
    return <i className="particle" key={i} style={style}/>;
  })}</span>;
}
export function Celebration({ animate, reducedMotion }: { animate: boolean; reducedMotion: boolean }) {
  return <div className={`celebration ${animate && !reducedMotion ? 'celebrating' : ''}`} data-testid="celebration" data-animating={animate && !reducedMotion} role="status">
    <div className="celebration-symbol"><CheckMark/>{animate && !reducedMotion && <><span className="success-ring"/><Particles large/></>}</div>
    <h2>今日圆满收工！</h2><p>每一份努力都值得庆祝。</p>
  </div>;
}
