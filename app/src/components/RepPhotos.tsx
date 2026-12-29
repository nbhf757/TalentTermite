// "Photos for the customer" on the Work step (Nathan 2026-12-15): the rep takes or picks photos of things they want the
// customer to notice, adds a short note to each, and they go on the proposal (or pre-listing report) under "What we saw".
// Not a replacement for CompanyCam. Photos stay on the device until they upload, so no signal never loses one.
import { useRef, useState } from 'react';
import CompanyCamPicker from './CompanyCamPicker';
import SpotPicker, { spotName, spotsOn } from './SpotPicker';
import type { Section } from '../lib/footprint';
import { MAX_REP_PHOTOS, NOTE_MAX, dropLocal, keepPhoto, pendingCount, uploadOne, useRepPhotoUrl, type RepPhoto } from '../lib/repPhotos';

export default function RepPhotos({ list, onChange, what = 'proposal', property, spotsFrom }: {
  list: RepPhoto[]; onChange: (l: RepPhoto[]) => void; what?: string;
  spotsFrom?: Section[]; // drawing to tie photos to, for the 3D view (Nathan 2026-12-24)
  property?: { address: string; city: string }; // customer address: finds this home's CompanyCam photos (Nathan 2026-12-21)
}) {
  // Uploads finish after the rep may have typed notes: always build on the newest list and callback.
  const latest = useRef(list); latest.current = list;
  const change = useRef(onChange); change.current = onChange;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [cc, setCc] = useState(false);

  const upload = async (ps: RepPhoto[]) => {
    for (const p of ps) {
      try {
        const path = await uploadOne(p);
        change.current(latest.current.map(q => (q.id === p.id ? { ...q, path } : q)));
      } catch { /* stays on the device; sent again before the proposal goes out */ }
    }
  };
  const add = async (files: File[]) => {
    setErr(''); setBusy(true);
    try {
      const room = MAX_REP_PHOTOS - latest.current.length;
      if (files.length > room) setErr(`Up to ${MAX_REP_PHOTOS} photos. The first ${Math.max(room, 0)} were added.`);
      const kept: RepPhoto[] = [];
      for (const f of files.slice(0, Math.max(room, 0))) kept.push(await keepPhoto(f));
      change.current([...latest.current, ...kept]);
      setBusy(false);
      await upload(kept);
    } catch (e) { setErr(`Couldn't add the photo: ${(e as Error).message}`); }
    finally { setBusy(false); }
  };
  const note = (id: string, text: string) => change.current(latest.current.map(q => (q.id === id ? { ...q, note: text.slice(0, NOTE_MAX) } : q)));
  const spot = (id: string, s: string | undefined) => change.current(latest.current.map(q => (q.id === id ? { ...q, spot: s } : q)));
  const remove = (id: string) => { change.current(latest.current.filter(q => q.id !== id)); dropLocal(id); };
  const move = (i: number, d: -1 | 1) => {
    const l = [...latest.current], j = i + d;
    if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]]; change.current(l);
  };
  const waiting = pendingCount(list);

  return (
    <section className="card rep-photos">
      <h3>Photos for the customer</h3>
      <p className="small muted" style={{ marginTop: 0 }}>
        Show the customer what you saw: take a photo or pick ones already in CompanyCam, and add a short note. They go on the {what} under "What we saw". Optional. Keep taking your CompanyCam photos as usual.
      </p>
      {list.map((p, i) => <RepPhotoRow key={p.id} p={p} first={i === 0} last={i === list.length - 1} spotsFrom={spotsFrom} onSpot={s => spot(p.id, s)}
        onNote={t => note(p.id, t)} onRemove={() => remove(p.id)} onMove={d => move(i, d)} />)}
      {list.length < MAX_REP_PHOTOS && property && (cc
        ? <CompanyCamPicker address={property.address} city={property.city} room={MAX_REP_PHOTOS - list.length} what={what}
            already={list.map(p => p.cc).filter((x): x is string => !!x)}
            onAdd={ps => change.current([...latest.current, ...ps].slice(0, MAX_REP_PHOTOS))} onClose={() => setCc(false)} />
        : <button className="rep-add rep-cc" onClick={() => setCc(true)}>🗂️ Pick from CompanyCam photos of this home</button>)}
      {list.length < MAX_REP_PHOTOS && (
        <label className={`rep-add${busy ? ' busy' : ''}`}>
          📷 {busy ? 'Adding…' : list.length ? 'Add another photo' : 'Take or add a photo'}
          <input type="file" accept="image/*" multiple hidden disabled={busy}
            onChange={e => { const f = Array.from(e.target.files ?? []); e.target.value = ''; if (f.length) add(f); }} />
        </label>
      )}
      {waiting > 0 && (
        <p className="small muted">
          {waiting === 1 ? '1 photo is' : `${waiting} photos are`} saved on this iPad and will upload when you have signal.{' '}
          <button className="link" onClick={() => upload(latest.current.filter(q => !q.path))}>Try now</button>
        </p>
      )}
      {err && <p className="warn-text small">{err}</p>}
    </section>
  );
}

function RepPhotoRow({ p, first, last, spotsFrom, onSpot, onNote, onRemove, onMove }: {
  spotsFrom?: Section[]; onSpot: (id: string | undefined) => void;
  p: RepPhoto; first: boolean; last: boolean; onNote: (t: string) => void; onRemove: () => void; onMove: (d: -1 | 1) => void;
}) {
  const url = useRepPhotoUrl(p);
  const [picking, setPicking] = useState(false);
  const at = spotsFrom && spotsOn(spotsFrom).find(m => m.id === p.spot);
  return (
    <div className="rep-row">
      <div className="rep-thumb">{url ? <img src={url} alt="" /> : <span className="muted small">…</span>}
        {p.cc && <span className="rep-cc-tag" title="From CompanyCam">CC</span>}
        {!p.path && <span className="rep-wait" title="Saved on this iPad, uploads when you have signal">⏳</span>}</div>
      <div className="rep-body">
        <textarea rows={2} maxLength={NOTE_MAX} value={p.note} onChange={e => onNote(e.target.value)}
          placeholder="What should the customer see here? e.g. Rotted sill plate by the back door." />
        <div className="rep-actions small">
          {!p.note.trim() && <span className="muted">Add a short note so the customer knows what they're looking at.</span>}
          <span className="rep-btns">
            <button className="link" disabled={first} onClick={() => onMove(-1)} aria-label="Move up">↑</button>
            <button className="link" disabled={last} onClick={() => onMove(1)} aria-label="Move down">↓</button>
            <button className="link" onClick={onRemove}>Remove</button>
          </span>
        </div>
        {spotsFrom && (
          <button className="spot-btn small" aria-expanded={picking} onClick={() => setPicking(!picking)}>
            {picking ? 'Done' : at ? `📍 ${spotName(at)} (change)` : '📍 Pick the spot on the drawing, for the 3D view'}
          </button>
        )}
        {spotsFrom && picking && <SpotPicker sections={spotsFrom} value={at?.id} onPick={onSpot} />}
      </div>
    </div>
  );
}
