import { useEffect, useState } from 'react';
import { loadOutsideProposals, outsideAge, SOURCE_LABEL, summarizeOutside, type OutsideRow } from '../lib/outsideProposals';
import { STALE_DAYS } from '../lib/openProposals';
import { money as $ } from '../lib/proposalDoc';

/** Open SmarterLaunch and ArcSite proposals, under Sales > Open proposals (Nathan 2026-12-14). Read-only copies. */
export default function OutsideProposals() {
  const [rows, setRows] = useState<OutsideRow[] | null>(null);
  const [err, setErr] = useState('');
  const [src, setSrc] = useState<'all' | OutsideRow['source']>('all');
  useEffect(() => { loadOutsideProposals().then(setRows).catch(e => setErr((e as Error).message)); }, []);
  if (err) return <div className="screen"><p className="warn small">{err}</p></div>;
  if (!rows) return null;
  const s = summarizeOutside(rows);
  const line = (k: 'smarterlaunch' | 'arcsite') => `${SOURCE_LABEL[k]}: ${s[k].count} open, ${$(s[k].value)}${s[k].stale ? ` (${s[k].stale} over ${STALE_DAYS} days)` : ''}`;
  const shown = s.rows.filter(r => src === 'all' || r.source === src);
  return (
    <div className="screen">
      <h3>SmarterLaunch and ArcSite</h3>
      {rows.length === 0 ? (
        <p className="small muted">None copied in yet. The daily copy from SmarterLaunch and ArcSite runs on the office computer (PC1005).</p>
      ) : (<>
        <p className="small">{line('smarterlaunch')}. {line('arcsite')}.</p>
        <p className="small muted">Copied from the office computer {s.syncedAt ? new Date(s.syncedAt).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''}. Change them in SmarterLaunch or ArcSite.</p>
        <div className="chips">
          {(['all', 'smarterlaunch', 'arcsite'] as const).map(k => (
            <button key={k} className={src === k ? 'chip on' : 'chip'} onClick={() => setSrc(k)}>{k === 'all' ? 'Both' : SOURCE_LABEL[k]}</button>
          ))}
        </div>
        {shown.map(r => {
          const age = outsideAge(r);
          return (
            <section key={`${r.source}:${r.external_id}`} className={`card open-row${age > STALE_DAYS ? ' stale' : ''}`}>
              <div className="row-between"><strong>{r.customer ?? 'Customer'}</strong><span>{r.amount != null ? $(r.amount) : ''}</span></div>
              {r.address && <div className="small muted">{r.address}</div>}
              <div className="small">
                <span className="draft-tag">{SOURCE_LABEL[r.source]}</span>{' '}
                {r.rep && <>{r.rep} · </>}
                {r.sent_at ? <span className={age > STALE_DAYS ? 'warn-text' : ''}>{age === 0 ? 'sent today' : `${age} day${age === 1 ? '' : 's'} open`}</span> : 'date unknown'}
                {r.status && <span className="muted"> · {r.status}</span>}
                {r.url && <> · <a href={r.url} target="_blank" rel="noreferrer">Open in {SOURCE_LABEL[r.source]}</a></>}
              </div>
            </section>
          );
        })}
      </>)}
    </div>
  );
}
