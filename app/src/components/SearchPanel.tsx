import { useEffect, useMemo, useRef, useState } from 'react';
import type { Customer } from '../screens/CustomerScreen';
import { supabase } from '../lib/supabase';
import { helpFor } from '../lib/help';
import { tabsFor, type View } from '../lib/nav';
import { loadProposalsForSearch, loadWdisForSearch, matches, proposalFields, proposalState, wdiFields, type FoundProposal } from '../lib/search';
import type { SavedWdi } from '../lib/wdiSubmit';
import { WDI_KIND_LABEL } from '../lib/wdi';

type Props = {
  role: string; calls?: boolean; onClose: () => void; onTab: (v: View) => void; onHelp: (q: string) => void;
  onReopen: (r: FoundProposal) => void; onDuplicate: (r: FoundProposal) => void; onRevise: (r: SavedWdi) => void; onCustomer: (c: Customer) => void;
};
const $ = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

/** One search box: saved proposals, WDIs, Help topics and tabs; FieldRoutes customers on request. */
export default function SearchPanel({ role, calls, onClose, onTab, onHelp, onReopen, onDuplicate, onRevise, onCustomer }: Props) {
  const [q, setQ] = useState('');
  const [props, setProps] = useState<(FoundProposal & { phone: string })[] | null>(null);
  const [wdis, setWdis] = useState<SavedWdi[]>([]);
  const [fr, setFr] = useState<{ q: string; rows: Customer[]; busy: boolean; msg: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const office = ['admin', 'manager', 'office'].includes(role);

  useEffect(() => {
    input.current?.focus();
    loadProposalsForSearch().then(setProps).catch(() => setProps([]));
    loadWdisForSearch().then(setWdis);
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  const t = q.trim();
  const tabs = useMemo(() => tabsFor(role).filter(x => t && matches([x.label], t)), [role, t]);
  const help = useMemo(() => (t.length >= 2 ? helpFor(role, t, calls).flatMap(s => s.topics.map(x => ({ s: s.title, ...x }))).slice(0, 5) : []), [role, t, calls]);
  const ps = useMemo(() => (props ?? []).filter(r => matches(proposalFields(r), t)).slice(0, 15), [props, t]);
  const ws = useMemo(() => wdis.filter(r => matches(wdiFields(r), t)).slice(0, 10), [wdis, t]);

  const searchFr = async () => {
    if (!supabase || t.length < 3) return;
    if (!navigator.onLine) { setFr({ q: t, rows: [], busy: false, msg: "You're offline. FieldRoutes search needs signal." }); return; }
    setFr({ q: t, rows: [], busy: true, msg: '' });
    const { data, error } = await supabase.functions.invoke('fr-customer-search', { body: { q: t } });
    setFr({ q: t, rows: error ? [] : data.customers ?? [], busy: false, msg: error ? "Couldn't search FieldRoutes right now." : data.customers?.length ? '' : 'No FieldRoutes match.' });
  };

  const nothing = t && !tabs.length && !help.length && !ps.length && !ws.length;
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()} role="dialog" aria-label="Search">
        <div className="row">
          <input ref={input} style={{ flex: 1 }} placeholder="Customer, address, phone, proposal #, or a word" value={q}
            onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === 'Enter' && searchFr()} />
          <button onClick={onClose}>Close</button>
        </div>
        {!t && <p className="small muted">Finds saved proposals and WDIs, Help topics and tabs. Press Search FieldRoutes to look up a customer and start a proposal.</p>}
        {t && props === null && <p className="small muted">Loading saved proposals…</p>}
        {tabs.map(x => <button key={x.view} className="result" onClick={() => { onTab(x.view); onClose(); }}><strong>{x.icon} {x.label}</strong><span className="small muted">Tab</span></button>)}
        {ps.length > 0 && <h4 className="sr-head">Proposals</h4>}
        {ps.map(r => {
          const canOpen = r.status !== 'signed' && r.status !== 'lost' && !!r.app_draft;
          return (
            <div key={r.id} className="result-row">
            <button className="result" onClick={() => { if (canOpen) onReopen(r); else if (office) onTab('board'); onClose(); }}>
              <strong>#{r.number} {r.customer} · {$(r.total)}</strong>
              <span className="small muted">{r.address}{r.rep ? ` · ${r.rep}` : ''} · {proposalState(r)}{canOpen ? ' · tap to open and sign' : office ? ' · tap for Board' : ''}</span>
            </button>
            {r.app_draft && <button aria-label={`Duplicate #${r.number}`} onClick={() => { onDuplicate(r); onClose(); }}>Duplicate</button>}
            </div>
          );
        })}
        {ws.length > 0 && <h4 className="sr-head">WDI reports</h4>}
        {ws.map(r => (
          <button key={r.id} className="result" disabled={!office || !r.app_draft} onClick={() => { onRevise(r); onClose(); }}>
            <strong>WDI #{r.number} · {r.customers?.address || 'No address'}</strong>
            <span className="small muted">{WDI_KIND_LABEL[r.kind]} · {[r.customers?.first_name, r.customers?.last_name].filter(Boolean).join(' ')} · {r.inspected_on} · {r.inspector_name}</span>
          </button>
        ))}
        {help.length > 0 && <h4 className="sr-head">Help</h4>}
        {help.map(h => <button key={h.s + h.title} className="result" onClick={() => { onHelp(h.title); onClose(); }}><strong>? {h.title}</strong><span className="small muted">{h.s}</span></button>)}
        {nothing && <p className="small muted">Nothing saved in the app matches.</p>}
        {t.length >= 3 && (
          <section className="card">
            <button className="primary" disabled={fr?.busy} onClick={searchFr}>{fr?.busy ? 'Searching…' : `Search FieldRoutes for "${t}"`}</button>
            {fr && fr.q === t && fr.msg && <p className="small muted">{fr.msg}</p>}
            {fr && fr.q === t && fr.rows.map(c => (
              <button key={c.fr_customer_id} className="result" onClick={() => { onCustomer(c); onClose(); }}>
                <strong>{c.first_name} {c.last_name}{c.company ? ` (${c.company})` : ''}</strong>
                <span className="small muted">{c.address}, {c.city} · {c.phone} · tap to start a proposal</span>
              </button>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
