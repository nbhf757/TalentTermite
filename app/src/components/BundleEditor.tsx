// Bundle packages for the price editors (Ricky's feedback, Nathan 2026-12-18 "You set bundles, reps pick"):
// a name, a line for the customer, and the price items in it. Reps add the whole bundle with one tap on the Work step;
// the customer sees one package with one price. Items keep their own book prices (no bundle discount).
import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

type Item = { id: string; name: string; section: string; active: boolean };
type B = { id?: string; name: string; pitch: string | null; item_ids: string[]; sort_order: number; active: boolean };

export default function BundleEditor({ items }: { items: Item[] }) {
  const [list, setList] = useState<B[]>([]);
  const [msg, setMsg] = useState('');
  const load = async () => {
    const { data, error } = await supabase!.from('bundles').select('id,name,pitch,item_ids,sort_order,active').order('sort_order');
    if (error) setMsg(error.message); else setList(data as B[]);
  };
  useEffect(() => { load(); }, []);
  const name = (id: string) => items.find(i => i.id === id)?.name ?? 'Item no longer in the price book';
  const patch = (i: number, p: Partial<B>) => setList(l => l.map((b, k) => (k === i ? { ...b, ...p } : b)));
  const save = async (b: B) => {
    if (!b.name.trim()) { setMsg('Give the package a name.'); return; }
    if (!b.item_ids.length) { setMsg(`Add at least one item to "${b.name}".`); return; }
    const row = { name: b.name.trim(), pitch: b.pitch?.trim() || null, item_ids: b.item_ids, sort_order: b.sort_order, active: b.active, updated_at: new Date().toISOString() };
    const { error } = b.id ? await supabase!.from('bundles').update(row).eq('id', b.id) : await supabase!.from('bundles').insert(row);
    if (error) { setMsg(`Not saved: ${error.message}`); return; }
    setMsg(`Saved "${row.name}". Reps see it next time their app loads online.`); load();
  };
  const remove = async (b: B, i: number) => {
    if (!b.id) { setList(l => l.filter((_, k) => k !== i)); return; }
    if (!confirm(`Delete the package "${b.name}"? Proposals already made keep it.`)) return;
    const { error } = await supabase!.from('bundles').delete().eq('id', b.id);
    if (error) setMsg(error.message); else load();
  };
  const offered = items.filter(i => i.active);
  return (
    <section className="card">
      <h3>Packages reps can add in one tap</h3>
      <p className="muted small">Pick the items that go together (for example vapor barrier, sanitize, borate and a dehumidifier). On the Work step the rep taps the package and every item goes on at its normal price; the customer sees one package with one price and can't pick items out of it.</p>
      {list.map((b, i) => (
        <div key={b.id ?? `new${i}`} className="price-row">
          <div className="form-grid">
            <label>Package name<input value={b.name} placeholder="Basic Crawl Space Package" onChange={e => patch(i, { name: e.target.value })} /></label>
            <label>Line for the customer<input value={b.pitch ?? ''} placeholder="Keeps your crawl space dry, clean and protected." onChange={e => patch(i, { pitch: e.target.value })} /></label>
          </div>
          <ul className="small" style={{ margin: '6px 0', paddingLeft: 18 }}>
            {b.item_ids.map(id => <li key={id}>{name(id)} <button className="link small" onClick={() => patch(i, { item_ids: b.item_ids.filter(x => x !== id) })}>remove</button></li>)}
          </ul>
          <div className="row">
            <select value="" onChange={e => { if (e.target.value) patch(i, { item_ids: [...b.item_ids, e.target.value] }); }}>
              <option value="">Add an item…</option>
              {offered.filter(o => !b.item_ids.includes(o.id)).map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            <label className="small"><input type="checkbox" checked={b.active} onChange={e => patch(i, { active: e.target.checked })} /> Offered</label>
            <button className="primary" onClick={() => save(b)}>Save</button>
            <button onClick={() => remove(b, i)}>Delete</button>
          </div>
        </div>
      ))}
      <button onClick={() => setList(l => [...l, { name: '', pitch: null, item_ids: [], sort_order: (l.length + 1) * 10, active: true }])}>+ New package</button>
      {msg && <p className="small">{msg}</p>}
    </section>
  );
}
