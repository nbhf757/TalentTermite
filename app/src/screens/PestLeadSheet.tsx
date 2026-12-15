import { useState } from 'react';
import { FINDINGS, SPOTS, findingsFor, sendLead, type Spot, type Stop } from '../lib/pest';

/**
 * "I saw something" (Nathan 2026-12-15): pick where you looked, tap what you saw, add a photo, send. Prompts list what to
 * look for at the crawl door and attic hatch, so the tech doesn't have to remember. Nothing here is required except one
 * thing seen; doing nothing at a stop is fine. The office gets an email with the photos.
 */
export default function PestLeadSheet({ stop, onClose, onSent, preview }: {
  stop?: Stop; onClose: () => void; onSent: (msg: string) => void; preview?: { spots?: Spot[]; picked?: string[] };
}) {
  const [spots, setSpots] = useState<Spot[]>(preview?.spots ?? ['crawl']);
  const [picked, setPicked] = useState<string[]>(preview?.picked ?? []);
  const [note, setNote] = useState('');
  const [customer, setCustomer] = useState('');
  const [address, setAddress] = useState('');
  const [photos, setPhotos] = useState<File[]>([]);
  const [homeowner, setHomeowner] = useState<'told' | 'not_home' | undefined>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter(y => y !== x) : [...xs, x]);
  const other = picked.includes('other');
  const canSend = picked.length > 0 && (!other || note.trim().length > 0) && (!!stop || address.trim().length > 0);

  const send = async () => {
    setBusy(true); setErr('');
    try {
      const r = await sendLead({ stop, customer, address, spots, findings: picked.filter(k => k === 'other' || FINDINGS.some(f => f.key === k)), note, photos, homeowner });
      const noPhoto = photos.length ? '' : ' No photo, so it won\'t count toward your $50.';
      onSent((r.emailed ? 'Sent to the office. Thanks for the lead!' : `Saved. The office will see it in the app${r.note ? ` (email: ${r.note})` : ''}.`) + noPhoto);
    } catch (e) {
      setErr(navigator.onLine ? (e as Error).message : "You're offline. Try again when you have signal.");
    } finally { setBusy(false); }
  };

  return (
    <div className="screen pest-sheet">
      <button className="link" onClick={onClose}>← Back</button>
      <h2 style={{ marginBottom: 2 }}>I saw something</h2>
      {stop ? <p className="muted" style={{ marginTop: 0 }}><strong>{stop.customer}</strong><br />{stop.address}</p> : (
        <div className="form-grid" style={{ marginBottom: 8 }}>
          <label>Customer name<input value={customer} onChange={e => setCustomer(e.target.value)} /></label>
          <label>Address<input value={address} onChange={e => setAddress(e.target.value)} placeholder="Required" /></label>
        </div>
      )}

      <div className="pest-spots">
        {SPOTS.map(s => (
          <button key={s.key} className={spots.includes(s.key) ? 'primary' : ''} onClick={() => setSpots(toggle(spots, s.key))}>
            <span className="pest-spot-icon">{s.icon}</span> {s.label}
          </button>
        ))}
      </div>

      {spots.map(sp => {
        const s = SPOTS.find(x => x.key === sp)!;
        return (
          <section key={sp} className="card pest-look">
            <p className="small muted" style={{ margin: '8px 0' }}>{s.tip} Tap anything you see:</p>
            <div className="pest-findings">
              {findingsFor(sp).map(f => (
                <button key={f.key} className={`pest-finding${picked.includes(f.key) ? ' on' : ''}`} onClick={() => setPicked(toggle(picked, f.key))}>
                  <span className="pest-box">{picked.includes(f.key) ? '✓' : ''}</span>{f.label}
                </button>
              ))}
            </div>
          </section>
        );
      })}
      <button className={`pest-finding${other ? ' on' : ''}`} onClick={() => setPicked(toggle(picked, 'other'))}>
        <span className="pest-box">{other ? '✓' : ''}</span>Something else
      </button>

      <label className="pest-photo">
        📷 {photos.length ? `${photos.length} photo${photos.length > 1 ? 's' : ''} added (tap to add more)` : 'Add a photo (needed for it to count toward your $50)'}
        <input type="file" accept="image/*" capture="environment" multiple hidden
          onChange={e => setPhotos([...photos, ...Array.from(e.target.files ?? [])].slice(0, 3))} />
      </label>
      <div className="pest-homeowner small">
        <span>Homeowner know about it? <span className="muted">(optional)</span></span>
        <div className="pest-spots">
          {([['told', 'Yes, I told them'], ['not_home', 'Not home']] as const).map(([k, label]) => (
            <button key={k} className={homeowner === k ? 'primary' : ''} onClick={() => setHomeowner(homeowner === k ? undefined : k)}>{label}</button>
          ))}
        </div>
      </div>
      <label className="small">{other ? 'What did you see? (required)' : 'Note (optional)'}
        <textarea rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. water under the back half, homeowner asked about it" />
      </label>

      {err && <p className="warn-text">{err}</p>}
      <button className="primary pest-send" disabled={!canSend || busy} onClick={send}>
        {busy ? 'Sending…' : picked.length ? `Send to the office (${picked.length})` : 'Tap what you saw'}
      </button>
    </div>
  );
}
