import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { askReview, reviewText, smsHref, type ReviewLink } from '../lib/reviews';

/**
 * "⭐ Ask for a Google review" (Nathan 2026-12-15). Makes a tracked link for this job, then shows a QR code the customer
 * scans right there, and a Text button that opens a message to the customer's phone (from FieldRoutes). When the review
 * shows up on Google it's credited to whoever asked.
 */
export default function ReviewAsk({ appointmentId, from, preview }: { appointmentId: string; from: string; preview?: ReviewLink }) {
  const [open, setOpen] = useState(!!preview);
  const [r, setR] = useState<ReviewLink | null>(preview ?? null);
  const [qr, setQr] = useState('');
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (r) QRCode.toDataURL(r.link, { margin: 1, width: 360 }).then(setQr).catch(() => setQr('')); }, [r]);

  const go = () => {
    setOpen(true); setErr('');
    if (!r) askReview(appointmentId).then(setR).catch(e => setErr((e as Error).message));
  };
  if (!open) return <button className="review-ask-btn" onClick={go}>⭐ Ask for a Google review</button>;
  return (
    <div className="review-ask">
      <div className="row-between"><b>⭐ Ask for a Google review</b><button className="link small" onClick={() => setOpen(false)}>Close</button></div>
      {err && <p className="warn-text small">{err}</p>}
      {!r && !err && <p className="small muted">Making your link…</p>}
      {r && <>
        <p className="small" style={{ margin: '4px 0' }}>Show this to the customer to scan with their phone camera:</p>
        {qr && <img className="review-qr" src={qr} alt="QR code for the review link" />}
        <a className="primary review-text" href={smsHref(r.phone, reviewText(r.first, r.link, from))}>📱 Text it{r.first ? ` to ${r.first}` : ''}</a>
        {!r.phone && <p className="small muted">No phone on file in FieldRoutes. Type their number in the text.</p>}
        <button className="link small" onClick={() => { navigator.clipboard?.writeText(r.link).then(() => setCopied(true)); }}>{copied ? 'Link copied ✓' : 'Copy link'}</button>
        <p className="small muted" style={{ marginBottom: 0 }}>A 4-5 star review from this customer counts for you: shout-out on the board and bonus points.</p>
      </>}
    </div>
  );
}
