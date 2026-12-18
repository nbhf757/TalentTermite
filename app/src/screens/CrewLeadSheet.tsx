import { useState } from 'react';
import { CREW_ITEMS, sendCrewLead } from '../lib/crewLeads';

/**
 * "Customer wants more work" (William Silva's feedback, Dec 18 2026): on a job, the crew lead taps what the customer
 * asked about, adds a photo and sends. The office gets an email and follows up; it pays like a pest tech's lead.
 */
export default function CrewLeadSheet({ appointmentId, customer, address, onClose, onSent }: {
  appointmentId: string; customer?: string; address?: string; onClose: () => void; onSent: (msg: string) => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const toggle = (k: string) => setPicked(p => (p.includes(k) ? p.filter(x => x !== k) : [...p, k]));
  const other = picked.includes('other');
  const canSend = picked.length > 0 && (!other || note.trim().length > 0);

  const send = async () => {
    setBusy(true); setErr('');
    try {
      const r = await sendCrewLead(appointmentId, picked, note, photos);
      const noPhoto = photos.length ? '' : " No photo, so it won't count toward your $50.";
      onSent((r.emailed ? 'Sent to the office. Thanks for the lead!' : `Saved. The office will see it in the app${r.note ? ` (email: ${r.note})` : ''}.`) + noPhoto);
    } catch (e) {
      setErr(navigator.onLine ? (e as Error).message : "You're offline. Try again when you have signal.");
    } finally { setBusy(false); }
  };

  return (
    <section className="card pest-sheet">
      <button className="link" onClick={onClose}>← Back to the job</button>
      <h2 style={{ marginBottom: 2 }}>Customer wants more work</h2>
      <p className="muted" style={{ marginTop: 0 }}><strong>{customer}</strong>{address ? <><br />{address}</> : null}</p>
      <p className="small muted" style={{ margin: '8px 0' }}>Tap what they asked about:</p>
      <div className="pest-findings">
        {CREW_ITEMS.map(i => (
          <button key={i.key} className={`pest-finding${picked.includes(i.key) ? ' on' : ''}`} onClick={() => toggle(i.key)}>
            <span className="pest-box">{picked.includes(i.key) ? '✓' : ''}</span>{i.label}
          </button>
        ))}
        <button className={`pest-finding${other ? ' on' : ''}`} onClick={() => toggle('other')}>
          <span className="pest-box">{other ? '✓' : ''}</span>Something else
        </button>
      </div>
      <label className="pest-photo">
        📷 {photos.length ? `${photos.length} photo${photos.length > 1 ? 's' : ''} added (tap to add more)` : 'Add a photo (needed for it to count toward your $50)'}
        <input type="file" accept="image/*" capture="environment" multiple hidden
          onChange={e => setPhotos([...photos, ...Array.from(e.target.files ?? [])].slice(0, 3))} />
      </label>
      <label className="small">{other ? 'What do they want? (required)' : 'Note (optional)'}
        <textarea rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. asked about a dehumidifier, call after 5" />
      </label>
      {err && <p className="warn-text">{err}</p>}
      <button className="primary pest-send" disabled={!canSend || busy} onClick={send}>
        {busy ? 'Sending…' : picked.length ? `Send to the office (${picked.length})` : 'Tap what they asked about'}
      </button>
    </section>
  );
}
