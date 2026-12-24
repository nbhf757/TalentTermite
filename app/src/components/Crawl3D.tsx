// "Your crawl space in 3D" (Nathan 2026-12-24): a card on the proposal and on the customer's link that opens the 3D view
// full screen. The viewer itself (three.js) loads only when it is opened.
import { Suspense, lazy, useState } from 'react';
import type { Scene } from '../lib/crawl3d';

export type SpotPhoto = { spot?: string; note: string; url: string };
const load = () => import('./Crawl3DViewer');
const Viewer = lazy(load);
/** Fetches the viewer ahead of time, while there is signal, so it still opens in a house with none. */
export const preload3d = () => { load().catch(() => undefined); };

export default function Crawl3DCard({ scene, off = [], photos = [], logo }: { scene: Scene; off?: string[]; photos?: SpotPhoto[]; logo?: string }) {
  const [open, setOpen] = useState(false);
  return (<>
    <p>See the space under your floor, built from your inspection drawing: what we found, and what it would look like with the work on this proposal done.</p>
    <button className="primary wide" onClick={() => setOpen(true)}>Open the 3D view</button>
    <p className="small muted">An illustration from the drawing, not a photo or an engineering plan.</p>
    {open && <Suspense fallback={<div className="c3d c3d-wait">Loading the 3D view…</div>}>
      <Viewer scene={scene} off={off} photos={photos} logo={logo} onClose={() => setOpen(false)} />
    </Suspense>}
  </>);
}
