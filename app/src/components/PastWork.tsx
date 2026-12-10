// Past-work photos on the Proposal step (Nathan 2026-12-10): the groups that match the work quoted, each with an
// on/off checkbox (two photos go right under the matching item on the proposal), and a full-screen viewer of every folder (videos too)
// for showing the homeowner on the iPad. The photos come from the SharePoint folders; nothing is uploaded here.
import { useEffect, useMemo, useState } from 'react';
import { FOLDERS, GROUP_LABEL, groupPhotos, photoUrls, type DocPhoto, type Photo } from '../lib/pastWork';

export function PastWorkPick({ photos, groups, off, onToggle }: { photos: Photo[]; groups: string[]; off: string[]; onToggle: (g: string) => void }) {
  const all = useMemo(() => groups.filter(g => g !== 'dehu_stats').map(g => ({ group: g, title: GROUP_LABEL[g] ?? g, photos: groupPhotos(photos, g) })).filter(g => g.photos.length), [photos, groups]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [viewer, setViewer] = useState(false);
  useEffect(() => { photoUrls(all.flatMap(g => g.photos.map(p => p.path))).then(setUrls); }, [all]);
  if (!photos.length) return null;
  return (
    <section className="card prop-sec">
      <div className="row-between"><h3>Our past work</h3><button onClick={() => setViewer(true)}>Show photos</button></div>
      {all.length ? <>
        <p className="small muted">Two photos from jobs like this one go right under the matching work on the proposal. Untick any you don't want.</p>
        {all.map(g => (
          <div key={g.group} className="pw-group">
            <label className="check">
              <input type="checkbox" checked={!off.includes(g.group)} onChange={() => onToggle(g.group)} />
              <span><strong>{g.title}</strong> ({g.photos.length} photo{g.photos.length > 1 ? 's' : ''})</span>
            </label>
            {!off.includes(g.group) && (
              <div className="pw-thumbs">
                {g.photos.map(p => (
                  <figure key={p.path}>{urls[p.path] ? <img src={urls[p.path]} alt={p.caption || g.title} loading="lazy" /> : <div className="pw-ph" />}
                    {p.caption && <figcaption>{p.caption}</figcaption>}</figure>
                ))}
              </div>
            )}
          </div>
        ))}
      </> : <p className="small muted">No photos match the work on this proposal yet. Show photos has everything.</p>}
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

/** Two photos under a quoted item, as on the PDF. */
export function ItemPhotos({ photos }: { photos: DocPhoto[] }) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = photos.map(p => p.path).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { photoUrls(photos.map(p => p.path)).then(setUrls); }, [key]);
  return (
    <div className="pw-thumbs pw-inline">
      {photos.map(p => (
        <figure key={p.path}>{urls[p.path] ? <img src={urls[p.path]} alt={p.caption} loading="lazy" /> : <div className="pw-ph" />}
          {p.caption && <figcaption>{p.caption}</figcaption>}</figure>
      ))}
    </div>
  );
}
