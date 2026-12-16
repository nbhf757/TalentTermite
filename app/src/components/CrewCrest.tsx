// Crew crests (Nathan 2026-12-16): Vanguard and Damage Control shields, white on transparent, cut from the emblems
// Nathan sent. They sit on the Charcoal Pro charcoal (#2b2f33): a banner at the top of the crew scoreboard and the
// bonus page, and a small charcoal badge next to the crew's name in lists. Crews without a crest show nothing.
import type { ReactNode } from 'react';
import vanguard from '../assets/crews/vanguard.png';
import damageControl from '../assets/crews/damage-control.png';
import crawlForce from '../assets/crews/crawl-force.webp';

// Crawl Force (Kyle's crew, was "Wood crew", Nathan 2026-12-16) is a full-color wide wordmark, so it gets a wider slot.
type Crest = { src: string; motto?: string; wide?: boolean };
const CRESTS: Record<string, Crest> = {
  Vanguard: { src: vanguard },
  'Damage Control': { src: damageControl, motto: 'Do it right the first time' },
  'Crawl Force': { src: crawlForce, wide: true },
};

/** The crest for a crew name, also for labels like "Damage Control (William)". */
export function crestFor(crew: string | null | undefined): Crest | undefined {
  if (!crew) return undefined;
  return CRESTS[crew] ?? CRESTS[Object.keys(CRESTS).find(k => crew.startsWith(`${k} (`)) ?? ''];
}

/** Small charcoal badge with the shield, for leaderboards and lists. */
export function CrewBadge({ crew, size = 22 }: { crew: string | null | undefined; size?: number }) {
  const c = crestFor(crew);
  if (!c) return null;
  return <span className={`crew-badge${c.wide ? ' wide' : ''}`} style={{ width: c.wide ? Math.round(size * 1.5) : size, height: size }} aria-hidden><img src={c.src} alt="" /></span>;
}

/** Charcoal banner with the crest, the crew name and a line under it (date, page name). */
export function CrewBanner({ crew, sub, children }: { crew: string; sub?: ReactNode; children?: ReactNode }) {
  const c = crestFor(crew);
  if (!c) return null;
  return (
    <div className="crew-banner">
      <img className={`crew-banner-crest${c.wide ? ' wide' : ''}`} src={c.src} alt={`${crew} crest`} />
      <div className="crew-banner-text">
        <div className="crew-banner-name">{crew}</div>
        {c.motto && <div className="crew-banner-motto">{c.motto}</div>}
        {sub && <div className="crew-banner-sub">{sub}</div>}
      </div>
      {children && <div className="crew-banner-side">{children}</div>}
    </div>
  );
}
