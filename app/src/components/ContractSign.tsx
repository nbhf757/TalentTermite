import { useEffect } from 'react';
import { ACK, RIGHT_TO_CANCEL, STATEMENT, cancelBy } from '../lib/contract';

const url = (f: string) => `${import.meta.env.BASE_URL}${f}`;

/** What Virginia wants right above the customer's signature: the state's sheet, their right to cancel, and both acknowledged (Nathan 2026-12-29). */
export default function ContractSign({ statement, cancel, onChange }: { statement: boolean; cancel: boolean; onChange: (p: { statement?: boolean; cancel?: boolean }) => void }) {
  useEffect(() => { for (const p of STATEMENT.pages) new Image().src = url(p); }, []); // while there is signal, so it opens in a house with none
  return (
    <div className="contract-sign">
      <details>
        <summary>Virginia's Statement of Consumer Protections (tap to read)</summary>
        {STATEMENT.pages.map((p, i) => <img key={p} src={url(p)} alt={`Statement of Consumer Protections from Virginia's Board for Contractors, page ${i + 1} of 2`} style={{ width: '100%', border: '1px solid var(--line, #ddd)', marginTop: 8 }} />)}
        <p className="small"><a href={url(STATEMENT.file)} target="_blank" rel="noopener noreferrer">Open it as a PDF</a></p>
      </details>
      <label className="check small" style={{ gap: 8, margin: '10px 0' }}>
        <input type="checkbox" checked={statement} onChange={e => onChange({ statement: e.target.checked })} />{ACK.statement}
      </label>
      <label className="check small" style={{ gap: 8, margin: '10px 0' }}>
        <input type="checkbox" checked={cancel} onChange={e => onChange({ cancel: e.target.checked })} />{ACK.cancel}
      </label>
      <p style={{ fontWeight: 700, fontSize: 16, margin: '12px 0' }}>{RIGHT_TO_CANCEL.title}<br />{RIGHT_TO_CANCEL.text}<br />If signed today, the last day to cancel is {cancelBy(new Date())}.</p>
    </div>
  );
}
