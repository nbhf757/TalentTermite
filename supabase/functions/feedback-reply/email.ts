// "Your suggestion was heard" emails (Nathan 2026-12-16): when someone leaves feedback in the app they hear back quickly,
// then again when it is being worked on, shipped, or not done, like Heartwood Fence's Stringline replies.
// Plain builders so they can be tested. The rep-facing words come from feedback.response, which the triage writes as
// "What we did: ..." in plain language (one or two short paragraphs, no jargon).
export type Stage = 'heard' | 'working' | 'shipped' | 'declined';

/** Which email a feedback status earns. received = heard; in_progress / needs_nathan = working. */
export function stageFor(status: string): Stage | null {
  return status === 'received' ? 'heard' : status === 'in_progress' || status === 'needs_nathan' ? 'working'
    : status === 'shipped' ? 'shipped' : status === 'declined' ? 'declined' : null;
}
const ORDER: Stage[] = ['heard', 'working', 'shipped', 'declined'];

/** Send when the stage is new and moves forward (a shipped note never gets a "we're on it" email afterwards).
 *  Working, shipped and declined wait until the triage has written the rep-facing response. Old notes are left alone. */
export function shouldSend(r: { status: string; notified_status: string | null; response: string | null; created_at: string }, now = new Date()): Stage | null {
  const st = stageFor(r.status);
  if (!st) return null;
  const last = (r.notified_status ?? null) as Stage | null;
  if (last === st) return null;
  if (last && ORDER.indexOf(st) <= ORDER.indexOf(last)) return null;
  if (st !== 'heard' && !(r.response ?? '').trim()) return null;
  if (now.getTime() - new Date(r.created_at).getTime() > 45 * 86400000) return null;
  return st;
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const paras = (s: string) => s.trim().split(/\n\s*\n/).map(p => `<p style="margin:0 0 16px">${esc(p.trim()).replace(/\n/g, '<br>')}</p>`).join('');
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

const SUBJECT: Record<Stage, string> = {
  heard: 'We got your suggestion',
  working: "We're working on your suggestion",
  shipped: 'Your suggestion is live in the app',
  declined: 'About your suggestion',
};

export function feedbackEmail(a: { stage: Stage; firstName: string; message: string; response: string | null; screen: string | null; logoUrl: string; appUrl: string }) {
  const note = clip(a.message.trim().replace(/\s+/g, ' '), 400);
  const where = a.screen ? ` on the ${esc(a.screen)} screen` : '';
  const resp = (a.response ?? '').trim();
  const body: Record<Stage, string> = {
    heard: `<p style="margin:0 0 16px">Thanks for your note${where}:</p>` + quoteBox(note) +
      `<p style="margin:0 0 16px">It's in the list and gets looked at within a day. You'll get another email when it's being worked on or done.</p>`,
    working: `<p style="margin:0 0 16px">You asked${where}:</p>` + quoteBox(note) + paras(resp),
    shipped: `<p style="margin:0 0 16px">You asked${where}:</p>` + quoteBox(note) + paras(resp) +
      `<p style="margin:0 0 16px">If you don't see it yet, close the app and open it again to load the update.</p>`,
    declined: `<p style="margin:0 0 16px">You asked${where}:</p>` + quoteBox(note) + paras(resp),
  };
  const html = `<div style="background:#f3f4f6;padding:24px 12px;font-family:Inter,Segoe UI,Arial,sans-serif;color:#1f2226">
  <div style="max-width:600px;margin:0 auto;background:#fff;border-radius:12px;border-top:6px solid #8dc03f;padding:28px 28px 20px">
    <div style="text-align:center;margin-bottom:18px"><img src="${esc(a.logoUrl)}" alt="Talent" width="64" height="64" style="display:inline-block"><div style="font-weight:800;letter-spacing:1px;color:#2b2f33;margin-top:6px">TALENT</div></div>
    <p style="margin:0 0 16px;font-size:16px">Hi ${esc(a.firstName || 'there')},</p>
    <div style="font-size:16px;line-height:1.5">${body[a.stage]}
      <p style="margin:0 0 16px">Thanks for flagging it. Spot anything else? Tap <strong>Feedback</strong> in the <a href="${esc(a.appUrl)}" style="color:#4d7c0f">app</a>.</p>
      <p style="margin:0 0 4px">Nathan</p>
    </div>
    <p style="color:#6b7280;font-size:12px;margin:18px 0 0">Sent by Claude for Nathan</p>
  </div></div>`;
  return { subject: SUBJECT[a.stage], html };
}

function quoteBox(s: string) {
  return `<div style="margin:0 0 16px;padding:10px 14px;background:#f6f8f3;border-left:4px solid #8dc03f;border-radius:6px;color:#374151">“${esc(s)}”</div>`;
}
