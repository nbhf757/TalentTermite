// Educational material for proposals (Nathan 2026-12-04), admins only: upload a third-party PDF or picture, say
// where it is from, which topic it belongs to and which price items it goes with (those make it "Suggested" for
// the rep). Originals are kept in SharePoint 03. Operations/Proposal Photos for Sales App/Educational Content.
import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

export const EDU_TOPICS = [
  'Wood moisture and dehumidifiers', 'Vapor barrier and encapsulation', 'Insulation and attic',
  'Structural repairs (joists, beams, piers)', 'Termites and wood destroying insects', 'Drainage and standing water',
  'Mold, fungus and air quality', 'Rodents and exclusion',
];
type Row = { id: string; title: string; source: string; topic: string; item_names: string[]; file_path: string; kind: 'pdf' | 'image'; active: boolean; sort: number };

export default function EducationEditor({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [items, setItems] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [draft, setDraft] = useState({ title: '', source: '', topic: EDU_TOPICS[0], item_names: [] as string[] });

  const load = async () => {
    if (!supabase) return;
    const [{ data: r, error }, { data: it }] = await Promise.all([
      supabase.from('edu_content').select('*').order('topic').order('sort'),
      supabase.from('price_items').select('name').eq('active', true).order('name'),
    ]);
    if (error) setMsg(error.message);
    setRows((r ?? []) as Row[]); setItems([...new Set((it ?? []).map(x => String(x.name)))]);
  };
  useEffect(() => { void load(); }, []);

  const add = async () => {
    if (!supabase || !file || !draft.title.trim()) return;
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name), isImg = /^image\/(png|jpe?g)$/.test(file.type);
    if (!isPdf && !isImg) { setMsg('Use a PDF, JPG or PNG.'); return; }
    if (file.size > 15 * 1024 * 1024) { setMsg('That file is over 15 MB. Use a smaller copy.'); return; }
    setBusy(true); setMsg('');
    const ext = isPdf ? 'pdf' : file.type === 'image/png' ? 'png' : 'jpg';
    const path = `${crypto.randomUUID()}.${ext}`;
    const up = await supabase.storage.from('education').upload(path, file, { contentType: isPdf ? 'application/pdf' : file.type });
    if (up.error) { setMsg(up.error.message); setBusy(false); return; }
    const { error } = await supabase.from('edu_content').insert({ title: draft.title.trim(), source: draft.source.trim(), topic: draft.topic,
      item_names: draft.item_names, file_path: path, kind: isPdf ? 'pdf' : 'image', sort: rows.length });
    if (error) setMsg(error.message); else { setDraft({ ...draft, title: '', source: '', item_names: [] }); setFile(null); setMsg('Added.'); }
    setBusy(false); void load();
  };
  const patch = async (id: string, p: Partial<Row>) => {
    if (!supabase) return;
    const { error } = await supabase.from('edu_content').update(p).eq('id', id);
    if (error) setMsg(error.message); else setRows(rs => rs.map(r => (r.id === id ? { ...r, ...p } : r)));
  };
  const toggleItem = (n: string) => setDraft(d => ({ ...d, item_names: d.item_names.includes(n) ? d.item_names.filter(x => x !== n) : [...d.item_names, n] }));

  return (
    <div className="screen">
      <div className="row-between"><h2>Educational material</h2><button onClick={onClose}>Done</button></div>
      <p className="small muted">Third-party documents and pictures the rep can attach to the end of a proposal. Keep the source on each one.</p>
      {msg && <p className="small">{msg}</p>}
      <section className="card">
        <h3>Add one</h3>
        <label>File (PDF, JPG or PNG)<input type="file" accept="application/pdf,image/png,image/jpeg" onChange={e => setFile(e.target.files?.[0] ?? null)} /></label>
        <label>Title<input value={draft.title} placeholder="Wood moisture and decay" onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
        <label>Source<input value={draft.source} placeholder="Clemson University Cooperative Extension" onChange={e => setDraft({ ...draft, source: e.target.value })} /></label>
        <label>Topic<select value={draft.topic} onChange={e => setDraft({ ...draft, topic: e.target.value })}>{EDU_TOPICS.map(t => <option key={t}>{t}</option>)}</select></label>
        <p className="small muted">Suggest it with these items:</p>
        <div className="edu-items">{items.map(n => <label key={n} className="check"><input type="checkbox" checked={draft.item_names.includes(n)} onChange={() => toggleItem(n)} /> {n}</label>)}</div>
        <button className="primary" disabled={busy || !file || !draft.title.trim()} onClick={add}>{busy ? 'Uploading...' : 'Add'}</button>
      </section>
      {EDU_TOPICS.map(t => rows.some(r => r.topic === t) && (
        <section key={t} className="card">
          <h3>{t}</h3>
          {rows.filter(r => r.topic === t).map(r => (
            <div key={r.id} className="row-between">
              <span><strong>{r.title}</strong> {r.source && <span className="muted small">({r.source})</span>} <span className="muted small">{r.kind.toUpperCase()}{r.item_names.length ? `, with ${r.item_names.join(', ')}` : ''}</span></span>
              <label className="check"><input type="checkbox" checked={r.active} onChange={() => patch(r.id, { active: !r.active })} /> In use</label>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
