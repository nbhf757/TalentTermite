// Materials and recipes for the bill of materials (admins only; RLS allows writes for admins).
// A recipe says how much of each material one unit of a price item uses, plus any per-job amount.
// Seeded recipes start as DRAFT; ticking "Confirmed" tells the office the quantities are right.
// Each item also has a labor estimate in person-hours and any outside cost (electrician, dumpster). Together with
// material costs these give every proposal an estimated margin (Jobs screen, admins only). John owns the hour estimates.
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';

type Material = { id: string; name: string; unit: string; unit_cost: number | null; supplier: string | null; active: boolean; sort_order: number };
type Item = { id: string; section: string; name: string; unit: string };
type RecipeRow = { material_id: string; qty_per_unit: string; fixed_qty: string };
type Recipes = Record<string, { rows: RecipeRow[]; draft: boolean }>;
/** What crews actually used (crew material logs, Nathan 2026-12-15): per item and material, over `jobs` jobs. */
type Suggest = { price_item_id: string; material_id: string; jobs: number; per_unit: number | null; per_job: number | null };
/** Show a crew-log suggestion once this many jobs logged the item. */
const SUGGEST_MIN_JOBS = 3;
const UNIT: Record<string, string> = { each: 'each', lf: 'lf', sf: 'sq ft', hour: 'hour', lump: 'job' };
const n = (s: string) => (s.trim() === '' ? 0 : Number(s));
type Est = { per_unit: string; fixed: string; other: string; note: string; draft: boolean };
type Settings = { labor_cost_per_person_hour: string; material_tax_pct: string; margin_flag_pct: string };
const blankEst: Est = { per_unit: '0', fixed: '0', other: '', note: '', draft: true };

export default function MaterialsEditor({ onClose }: { onClose: () => void }) {
  const [mats, setMats] = useState<Material[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [recipes, setRecipes] = useState<Recipes>({});
  const [matEdits, setMatEdits] = useState<Record<string, Partial<Material>>>({});
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState('');
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [ests, setEsts] = useState<Record<string, Est>>({});
  const [estDirty, setEstDirty] = useState<Set<string>>(new Set());
  const [settings, setSettings] = useState<Settings | null>(null);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [sugg, setSugg] = useState<Record<string, Suggest[]>>({});

  const load = async () => {
    const [m, i, r, e, st] = await Promise.all([
      supabase!.from('materials').select('id,name,unit,unit_cost,supplier,active,sort_order').order('sort_order'),
      // active items, plus hidden materials-only items (FieldRoutes products with no price-book item)
      supabase!.from('price_items').select('id,section,name,unit').or('active.eq.true,source.eq.materials_only').order('section').order('sort_order'),
      supabase!.from('price_item_recipe').select('price_item_id,material_id,qty_per_unit,fixed_qty,draft'),
      supabase!.from('price_item_estimate').select('price_item_id,person_hours_per_unit,person_hours_fixed,other_cost_per_unit,other_cost_note,draft'),
      supabase!.from('cost_settings').select('labor_cost_per_person_hour,material_tax_pct,margin_flag_pct').maybeSingle(),
    ]);
    const err = m.error ?? i.error ?? r.error ?? e.error ?? st.error;
    if (err) { setMsg(err.message); return; }
    setMats(m.data as Material[]); setItems(i.data as Item[]);
    const rec: Recipes = {};
    for (const x of r.data as { price_item_id: string; material_id: string; qty_per_unit: number; fixed_qty: number; draft: boolean }[]) {
      const e = rec[x.price_item_id] ??= { rows: [], draft: false };
      e.rows.push({ material_id: x.material_id, qty_per_unit: String(Number(x.qty_per_unit)), fixed_qty: String(Number(x.fixed_qty)) });
      e.draft = e.draft || x.draft;
    }
    setRecipes(rec); setDirty(new Set()); setMatEdits({});
    const es: Record<string, Est> = {};
    for (const x of (e.data ?? []) as { price_item_id: string; person_hours_per_unit: number; person_hours_fixed: number; other_cost_per_unit: number | null; other_cost_note: string | null; draft: boolean }[])
      es[x.price_item_id] = { per_unit: String(Number(x.person_hours_per_unit)), fixed: String(Number(x.person_hours_fixed)),
        other: x.other_cost_per_unit == null ? '' : String(Number(x.other_cost_per_unit)), note: x.other_cost_note ?? '', draft: x.draft };
    setEsts(es); setEstDirty(new Set());
    const sd = st.data as Record<string, number> | null;
    setSettings(sd ? { labor_cost_per_person_hour: String(Number(sd.labor_cost_per_person_hour)), material_tax_pct: String(Number(sd.material_tax_pct)), margin_flag_pct: String(Number(sd.margin_flag_pct)) } : null);
    setSettingsDirty(false);
    // Crew-log suggestions are optional: the page works without them.
    const sg = await supabase!.rpc('recipe_suggestions');
    const by: Record<string, Suggest[]> = {};
    if (!sg.error) for (const x of (sg.data ?? []) as Suggest[]) if (x.jobs >= SUGGEST_MIN_JOBS) (by[x.price_item_id] ??= []).push(x);
    setSugg(by);
  };
  useEffect(() => { load(); }, []);

  const matVal = <K extends keyof Material>(m: Material, k: K) => (k in (matEdits[m.id] ?? {}) ? matEdits[m.id][k] : m[k]) as Material[K];
  const setMat = (m: Material, k: keyof Material, v: unknown) => setMatEdits(e => ({ ...e, [m.id]: { ...e[m.id], [k]: v } }));
  const touch = (id: string) => setDirty(d => new Set(d).add(id));
  const setRecipe = (id: string, f: (r: { rows: RecipeRow[]; draft: boolean }) => { rows: RecipeRow[]; draft: boolean }) => {
    setRecipes(r => ({ ...r, [id]: f(r[id] ?? { rows: [], draft: true }) })); touch(id);
  };
  const setEst = (id: string, patch: Partial<Est>) => { setEsts(e => ({ ...e, [id]: { ...(e[id] ?? blankEst), ...patch } })); setEstDirty(d => new Set(d).add(id)); };
  const changes = Object.keys(matEdits).length + dirty.size + estDirty.size + (settingsDirty ? 1 : 0);

  const save = async () => {
    setBusy(true); setMsg('');
    try {
      for (const [id, e] of Object.entries(matEdits)) {
        const u: Record<string, unknown> = { ...e };
        if ('unit_cost' in u) {
          const c = String(u.unit_cost ?? '').replace(/[$,]/g, '').trim();
          if (c !== '' && !(Number(c) >= 0)) throw new Error(`"${u.unit_cost}" is not a cost.`);
          u.unit_cost = c === '' ? null : Number(c);
        }
        if ('supplier' in u) u.supplier = String(u.supplier ?? '').trim() || null;
        const { error } = await supabase!.from('materials').update(u).eq('id', id);
        if (error) throw new Error(error.message);
      }
      for (const id of dirty) {
        const r = recipes[id] ?? { rows: [], draft: true };
        const rows = r.rows.filter(x => x.material_id);
        for (const x of rows) if (!(n(x.qty_per_unit) >= 0 && n(x.fixed_qty) >= 0)) throw new Error(`${items.find(i => i.id === id)?.name}: amounts must be numbers.`);
        if (new Set(rows.map(x => x.material_id)).size !== rows.length) throw new Error(`${items.find(i => i.id === id)?.name}: a material is listed twice.`);
        const del = await supabase!.from('price_item_recipe').delete().eq('price_item_id', id);
        if (del.error) throw new Error(del.error.message);
        if (rows.length) {
          const ins = await supabase!.from('price_item_recipe').insert(rows.map(x => ({
            price_item_id: id, material_id: x.material_id, qty_per_unit: n(x.qty_per_unit), fixed_qty: n(x.fixed_qty), draft: r.draft,
          })));
          if (ins.error) throw new Error(ins.error.message);
        }
      }
      const ests2 = [...estDirty].map(id => {
        const x = ests[id] ?? blankEst, name = items.find(i => i.id === id)?.name;
        const other = x.other.replace(/[$,]/g, '').trim();
        if (!(n(x.per_unit) >= 0 && n(x.fixed) >= 0)) throw new Error(`${name}: hours must be numbers.`);
        if (other !== '' && !(Number(other) >= 0)) throw new Error(`${name}: outside cost must be a number.`);
        return { price_item_id: id, person_hours_per_unit: n(x.per_unit), person_hours_fixed: n(x.fixed),
          other_cost_per_unit: other === '' ? null : Number(other), other_cost_note: x.note.trim() || null, draft: x.draft, updated_at: new Date().toISOString() };
      });
      if (ests2.length) {
        const { error } = await supabase!.from('price_item_estimate').upsert(ests2);
        if (error) throw new Error(error.message);
      }
      if (settingsDirty && settings) {
        const v = { labor_cost_per_person_hour: Number(settings.labor_cost_per_person_hour), material_tax_pct: Number(settings.material_tax_pct), margin_flag_pct: Number(settings.margin_flag_pct) };
        if (!Object.values(v).every(x => x >= 0)) throw new Error('Cost settings must be numbers.');
        const { error } = await supabase!.from('cost_settings').update({ ...v, updated_at: new Date().toISOString() }).eq('id', true);
        if (error) throw new Error(error.message);
      }
      await load(); setMsg('Saved. Materials lists and job margin estimates use these now.');
    } catch (e) { setMsg(`Not saved: ${(e as Error).message}`); }
    setBusy(false);
  };

  const addMaterial = async () => {
    const name = prompt('Material name (include the size you buy, e.g. "2 x 6 x 12 treated lumber")')?.trim();
    if (!name) return;
    const unit = prompt('Unit you order it in (each, roll, box, bag, sheet…)', 'each')?.trim() || 'each';
    const { error } = await supabase!.from('materials').insert({ name, unit, sort_order: (mats[mats.length - 1]?.sort_order ?? 0) + 10 });
    if (error) setMsg(error.message); else load();
  };

  const shown = useMemo(() => items.filter(i => !filter || i.name.toLowerCase().includes(filter.toLowerCase())), [items, filter]);
  const drafts = items.filter(i => recipes[i.id]?.draft).length;

  return (
    <div className="screen">
      <div className="row-between">
        <h2 style={{ margin: 0 }}>Materials and labor</h2>
        <button onClick={() => { if (!changes || confirm('Discard unsaved changes?')) onClose(); }}>Done</button>
      </div>
      <p className="muted small">
        When a proposal is signed, these amounts turn into a materials list for Lindsey and the office. Amounts round up to whole units.
        {drafts > 0 && <> <strong className="warn-text">{drafts} item{drafts === 1 ? ' still has' : 's still have'} DRAFT amounts.</strong> Check them and tick Confirmed.</>}
      </p>

      {settings && (
        <section className="card">
          <h3>Job cost settings</h3>
          <p className="muted small">Used for the estimated margin on the Jobs screen. Only admins see costs.</p>
          <div className="labor-row small" style={{ borderTop: 0 }}>
            <label>Labor $ per person-hour<input inputMode="decimal" value={settings.labor_cost_per_person_hour} onChange={e => { setSettings({ ...settings, labor_cost_per_person_hour: e.target.value }); setSettingsDirty(true); }} /></label>
            <label>Sales tax on materials %<input inputMode="decimal" value={settings.material_tax_pct} onChange={e => { setSettings({ ...settings, material_tax_pct: e.target.value }); setSettingsDirty(true); }} /></label>
            <label>Flag margin under %<input inputMode="decimal" value={settings.margin_flag_pct} onChange={e => { setSettings({ ...settings, margin_flag_pct: e.target.value }); setSettingsDirty(true); }} /></label>
          </div>
        </section>
      )}

      <section className="card">
        <h3>What one unit of each item takes</h3>
        <input placeholder="Find an item" value={filter} onChange={e => setFilter(e.target.value)} style={{ width: '100%', marginBottom: 8 }} />
        {shown.map(i => {
          const r = recipes[i.id];
          return (
            <details key={i.id} className={`recipe${dirty.has(i.id) || estDirty.has(i.id) ? ' dirty' : ''}`}>
              <summary>
                <strong>{i.name}</strong>{' '}
                <span className="small muted">{r?.rows.length ? `${r.rows.length} material${r.rows.length === 1 ? '' : 's'}` : 'no materials'}{ests[i.id] ? `, ${Number(ests[i.id].per_unit) || 0} hr per ${UNIT[i.unit] ?? i.unit}` : ', no hours'}</span>
                {r?.draft && <span className="draft-tag">DRAFT</span>}
                {(sugg[i.id] ?? []).length > 0 && <span className="sugg-tag">crew data</span>}
              </summary>
              {(r?.rows ?? []).map((x, k) => (
                <div key={k} className="recipe-row">
                  <select value={x.material_id} onChange={e => setRecipe(i.id, o => ({ ...o, rows: o.rows.map((y, j) => j === k ? { ...y, material_id: e.target.value } : y) }))}>
                    <option value="">Pick a material…</option>
                    {mats.filter(m => m.active || m.id === x.material_id).map(m => <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>)}
                  </select>
                  <label className="small">per {UNIT[i.unit] ?? i.unit}
                    <input inputMode="decimal" value={x.qty_per_unit} onChange={e => setRecipe(i.id, o => ({ ...o, rows: o.rows.map((y, j) => j === k ? { ...y, qty_per_unit: e.target.value } : y) }))} />
                    {n(x.qty_per_unit) > 0 && n(x.qty_per_unit) < 1 && <span className="recipe-hint">1 per {Math.round(1 / n(x.qty_per_unit)).toLocaleString()} {UNIT[i.unit] ?? i.unit}</span>}
                  </label>
                  <label className="small">per job
                    <input inputMode="decimal" value={x.fixed_qty} onChange={e => setRecipe(i.id, o => ({ ...o, rows: o.rows.map((y, j) => j === k ? { ...y, fixed_qty: e.target.value } : y) }))} />
                  </label>
                  <button className="link" onClick={() => setRecipe(i.id, o => ({ ...o, rows: o.rows.filter((_, j) => j !== k) }))}>Remove</button>
                </div>
              ))}
              {(sugg[i.id] ?? []).length > 0 && (
                <div className="recipe-sugg small">
                  <strong>What crews logged</strong>
                  {(sugg[i.id] ?? []).map(g => {
                    const m = mats.find(x => x.id === g.material_id);
                    const perUnit = i.unit !== 'lump' && g.per_unit != null;
                    const val = perUnit ? g.per_unit! : (g.per_job ?? 0);
                    const row = r?.rows.find(x => x.material_id === g.material_id);
                    const now = row ? (perUnit ? n(row.qty_per_unit) : n(row.fixed_qty)) : null;
                    const same = now != null && Math.abs(now - val) < 1e-6;
                    return (
                      <div key={g.material_id} className="row-between">
                        <span>{m?.name ?? 'Material'}: <b>{Number(val.toFixed(4))}</b> {perUnit ? `per ${UNIT[i.unit] ?? i.unit}` : 'per job'}
                          <span className="muted"> · {g.jobs} jobs{now != null ? ` · recipe ${now}` : ' · not in recipe'}</span></span>
                        {!same && <button className="link" onClick={() => setRecipe(i.id, o => {
                          const has = o.rows.some(x => x.material_id === g.material_id);
                          const put = (x: RecipeRow) => perUnit ? { ...x, qty_per_unit: String(Number(val.toFixed(6))) } : { ...x, fixed_qty: String(Number(val.toFixed(2))) };
                          return { ...o, rows: has ? o.rows.map(x => x.material_id === g.material_id ? put(x) : x)
                            : [...o.rows, put({ material_id: g.material_id, qty_per_unit: '0', fixed_qty: '0' })] };
                        })}>Use this</button>}
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="row-between small">
                <button onClick={() => setRecipe(i.id, o => ({ ...o, rows: [...o.rows, { material_id: '', qty_per_unit: '0', fixed_qty: '0' }] }))}>Add material</button>
                <label><input type="checkbox" checked={!!r && !r.draft} onChange={e => setRecipe(i.id, o => ({ ...o, draft: !e.target.checked }))} /> Confirmed</label>
              </div>
              {(() => { const x = ests[i.id] ?? blankEst; return (
                <div className="labor-row small">
                  <strong style={{ flexBasis: '100%' }}>Labor (person-hours){x.draft && <span className="draft-tag">DRAFT</span>}</strong>
                  <label>per {UNIT[i.unit] ?? i.unit}<input inputMode="decimal" value={x.per_unit} onChange={e => setEst(i.id, { per_unit: e.target.value })} /></label>
                  <label>per job<input inputMode="decimal" value={x.fixed} onChange={e => setEst(i.id, { fixed: e.target.value })} /></label>
                  <label>outside $ per {UNIT[i.unit] ?? i.unit}<input inputMode="decimal" placeholder="none" value={x.other} onChange={e => setEst(i.id, { other: e.target.value })} /></label>
                  <label>for<input className="note" placeholder="e.g. electrician" value={x.note} onChange={e => setEst(i.id, { note: e.target.value })} /></label>
                  <label><input type="checkbox" checked={!x.draft} onChange={e => setEst(i.id, { draft: !e.target.checked })} /> Confirmed</label>
                </div>
              ); })()}
            </details>
          );
        })}
      </section>

      <section className="card">
        <div className="row-between"><h3>Material list</h3><button onClick={addMaterial}>Add material</button></div>
        <p className="muted small">Cost is optional. When every material on a job has a cost, the list shows an estimated material cost.</p>
        {mats.map(m => (
          <div key={m.id} className={`mat-row${matEdits[m.id] ? ' dirty' : ''}`}>
            <input value={matVal(m, 'name')} onChange={e => setMat(m, 'name', e.target.value)} />
            <input className="short" value={matVal(m, 'unit')} onChange={e => setMat(m, 'unit', e.target.value)} />
            <input className="short" inputMode="decimal" placeholder="$ cost" value={String(matVal(m, 'unit_cost') ?? '')} onChange={e => setMat(m, 'unit_cost', e.target.value)} />
            <input className="short" placeholder="Supplier" value={matVal(m, 'supplier') ?? ''} onChange={e => setMat(m, 'supplier', e.target.value)} />
            <label className="small"><input type="checkbox" checked={matVal(m, 'active')} onChange={e => setMat(m, 'active', e.target.checked)} /> Used</label>
          </div>
        ))}
      </section>

      <div className="save-bar">
        {msg && <span className="small">{msg}</span>}
        <button className="primary" disabled={!changes || busy} onClick={save}>{busy ? 'Saving…' : changes ? `Save ${changes} change${changes === 1 ? '' : 's'}` : 'No changes'}</button>
      </div>
    </div>
  );
}
