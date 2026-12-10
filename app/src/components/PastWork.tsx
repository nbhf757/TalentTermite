// Past-work photos on the Proposal step (Nathan 2026-12-10): under each quoted item that has a matching SharePoint
// folder, the rep taps "Add photos" and picks which ones go on the proposal (none by default). The picked photos show
// under the item here and on the PDF. A card at the bottom opens a full-screen viewer of every folder (videos too)
// for showing the homeowner on the iPad. Nothing is uploaded here.
import { useEffect, useState } from 'react';
import { FOLDERS, MAX_PICKS_PER_ITEM, photoUrls, type DocPhoto, type Photo } from '../lib/pastWork';

export function PastWorkPick({ photos }: { photos: Photo[] }) {
  const [viewer, setViewer] = useState(false);
  if (!photos.length) return null;
  return (
    <section className="card prop-sec">
      <div className="row-between"><h3>Photos from past jobs</h3><button onClick={() => setViewer(true)}>Show photos</button></div>
      <p className="small muted">To put photos on this proposal, tap "Add photos" under an item above. None are included unless you pick them.</p>
      {viewer && <PastWorkViewer photos={photos} onClose={() => setViewer(false)} />}
    </section>
  );
}

/** Every folder, for flipping through with the homeowner. Tap a photo to see it big. */
export function PastWorkViewer({ photos, onClose }: { photos: Photo[]; onClose: () => void }) {
  const folders = FOLDERS.filter(f => photos.some(p => p.folder_key === f.key));
  const [tab, setTab] = useState(folders[0]?.key);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [big, setBig] = useState<Photo | null>(null);
  const shown = photos.filter(p => p.folder_key === tab);
  useEffect(() => { photoUrls(shown.map(p => p.storage_path)).then(u => setUrls(prev => ({ ...prev, ...u }))); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="pw-overlay" role="dialog" aria-label="Past work photos">
      <div className="pw-top">
        <div className="pw-tabs">{folders.map(f => (
          <button key={f.key} className={f.key === tab ? 'fb-tab active' : 'fb-tab'} onClick={() => { setTab(f.key); setBig(null); }}>{f.label}</button>
        ))}</div>
        <button className="fb-close pw-x" onClick={onClose} aria-label="Close">×</button>
      </div>
      {big ? (
        <div className="pw-big" onClick={() => setBig(null)}>
          {big.kind === 'video' ? <video src={urls[big.storage_path]} controls autoPlay playsInline onClick={e => e.stopPropagation()} />
            : <img src={urls[big.storage_path]} alt={big.name} />}
          <p className="small">Tap to go back</p>
        </div>
      ) : (
        <div className="pw-grid">
          {shown.map(p => (
            <button key={p.id} className="pw-cell" onClick={() => setBig(p)}>
              {p.kind === 'video' ? <div className="pw-video">▶ {p.name.replace(/\.[^.]+$/, '')}</div>
                : urls[p.storage_path] ? <img src={urls[p.storage_path]} alt={p.name} loading="lazy" /> : <div className="pw-ph" />}
            </button>
          ))}
          {!shown.length && <p className="small muted">No photos in this folder yet.</p>}
        </div>
      )}
    </div>
  );
}

/** Under one quoted item: the photos picked for it (as on the PDF) and, while editable, a picker of every photo in
 *  its folder. Tap a thumbnail to add or remove it. */
export function ItemPhotoPick({ options, picked, editable, onChange }: { options: DocPhoto[]; picked: string[]; editable: boolean; onChange: (paths: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const chosen = options.filter(p => picked.includes(p.path)).slice(0, MAX_PICKS_PER_ITEM);
  const need = (open ? options : chosen).map(p => p.path).filter(x => !urls[x]);
  const needKey = need.join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (need.length) photoUrls(need).then(u => setUrls(prev => ({ ...prev, ...u }))); }, [needKey]);
  const toggle = (path: string) => onChange(picked.includes(path) ? picked.filter(x => x !== path)
    : chosen.length >= MAX_PICKS_PER_ITEM ? picked : [...picked, path]);
  if (!chosen.length && !editable) return null;
  return (
    <div className="pw-item">
      {chosen.length > 0 && (
        <div className="pw-thumbs pw-inline">
          {chosen.map(p => (
            <figure key={p.path}>{urls[p.path] ? <img src={urls[p.path]} alt={p.caption} loading="lazy" /> : <div className="pw-ph" />}
              {p.caption && <figcaption>{p.caption}</figcaption>}</figure>
          ))}
        </div>
      )}
      {editable && <button type="button" className="link small pw-add" onClick={() => setOpen(!open)}>
        {open ? 'Done picking photos' : chosen.length ? `Change photos (${chosen.length} of ${options.length})` : `Add photos (${options.length} from past jobs)`}</button>}
      {editable && open && (
        <div className="pw-thumbs pw-pick">
          {options.map(p => {
            const on = picked.includes(p.path);
            return (
              <button key={p.path} type="button" className={on ? 'pw-opt on' : 'pw-opt'} onClick={() => toggle(p.path)} aria-pressed={on}>
                {urls[p.path] ? <img src={urls[p.path]} alt={p.caption} loading="lazy" /> : <div className="pw-ph" />}
                <span className="pw-tick">{on ? '✓' : '+'}</span>
                <span className="pw-cap">{p.caption}</span>
              </button>
            );
          })}
          <p className="small muted" style={{ width: '100%' }}>Up to {MAX_PICKS_PER_ITEM} photos per item.</p>
        </div>
      )}
    </div>
  );
}
