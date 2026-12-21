// "Pick from CompanyCam" under Photos for the customer (Nathan 2026-12-21): shows the photos already in CompanyCam for
// this customer's address, newest day first. The rep taps photos to check them and adds them to the proposal; they show
// up as normal rep photos with the CompanyCam note, which the rep can edit. Address didn't match? Search CompanyCam.
import { useEffect, useState } from 'react';
import { groupByDay, importPhotos, listByAddress, listByProject, searchProjects, toggle, type CcList, type CcProject } from '../lib/ccPhotos';
import type { RepPhoto } from '../lib/repPhotos';

export default function CompanyCamPicker({ address, city, room, already, onAdd, onClose, what = 'proposal' }: {
  address: string; city: string; room: number; what?: string; already: string[]; onAdd: (p: RepPhoto[]) => void; onClose: () => void;
}) {
  const [data, setData] = useState<CcList | null>(null);
  const [err, setErr] = useState('');
  const [checked, setChecked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState(address);
  const [found, setFound] = useState<CcProject[] | null>(null);

  const load = (f: () => Promise<CcList>) => {
    setErr(''); setData(null); setChecked([]);
    f().then(setData).catch(e => setErr((e as Error).message));
  };
  useEffect(() => {
    if (address.trim()) load(() => listByAddress(address, city)); else setData({ none: true });
  }, [address, city]);

  const search = async () => {
    setErr(''); setFound(null);
    try { setFound(await searchProjects(q)); } catch (e) { setErr((e as Error).message); }
  };
  const add = async () => {
    if (!data || 'none' in data || !checked.length) return;
    setBusy(true); setErr('');
    try { onAdd(await importPhotos(data.project.id, checked)); onClose(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div className="cc-picker">
      <div className="cc-head">
        <strong>CompanyCam photos</strong>
        <button className="link" onClick={onClose}>Close</button>
      </div>
      {err && <p className="warn-text small">{err}</p>}
      {!data && !err && <p className="muted small">Looking for {address || 'this address'} in CompanyCam…</p>}
      {data && 'none' in data && (
        <div>
          <p className="small">{address.trim() ? <>No CompanyCam job found at <b>{address}</b>. Search for it:</> : 'Enter the customer address first, or search CompanyCam:'}</p>
          <div className="row">
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Address or customer name" onKeyDown={e => { if (e.key === 'Enter') search(); }} />
            <button onClick={search} disabled={q.trim().length < 3}>Search</button>
          </div>
          {found && !found.length && <p className="muted small">Nothing in CompanyCam matches that.</p>}
          {found?.map(p => (
            <button key={p.id} className="cc-proj" onClick={() => load(() => listByProject(p.id))}>
              <b>{p.name || p.address}</b>{p.address && p.name !== p.address && <span className="muted small"> {p.address}</span>}
            </button>
          ))}
        </div>
      )}
      {data && !('none' in data) && (<>
        <p className="small" style={{ marginTop: 0 }}>
          <b>{data.project.name || data.project.address}</b> · {data.photos.length} photo{data.photos.length === 1 ? '' : 's'}
          {data.project.url && <> · <a href={data.project.url} target="_blank" rel="noreferrer">Open in CompanyCam</a></>}
          {' · '}<button className="link" onClick={() => setData({ none: true })}>Wrong job?</button>
        </p>
        {!data.photos.length && <p className="muted small">No photos on this job yet.</p>}
        {groupByDay(data.photos).map(g => (
          <div key={g.day}>
            <div className="cc-day small muted">{g.day}{g.photos[0].by ? ` · ${[...new Set(g.photos.map(p => p.by).filter(Boolean))].join(', ')}` : ''}</div>
            <div className="cc-grid">
              {g.photos.map(p => {
                const on = checked.includes(p.id), had = already.includes(p.id);
                const n = checked.indexOf(p.id) + 1;
                return (
                  <button key={p.id} className={`cc-tile${on ? ' on' : ''}${had ? ' had' : ''}`} disabled={had}
                    title={p.note || ''} onClick={() => setChecked(c => toggle(c, p.id, room))}>
                    <img src={p.thumb} alt={p.note || 'CompanyCam photo'} loading="lazy" />
                    {on && <span className="cc-check">{n}</span>}
                    {had && <span className="cc-had">On proposal</span>}
                    {p.note && <span className="cc-note">{p.note}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <div className="cc-foot">
          <span className="small muted">{checked.length ? `${checked.length} checked` : 'Tap photos to check them'}{room <= checked.length ? ` (room for ${room})` : ''}</span>
          <button className="primary" disabled={!checked.length || busy} onClick={add}>
            {busy ? 'Adding…' : checked.length ? `Add ${checked.length} to the ${what}` : `Add to the ${what}`}
          </button>
        </div>
      </>)}
    </div>
  );
}
