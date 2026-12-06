// Saves a rep's feedback note from the app (Nathan 2026-12-06) and opens a GitHub issue for it, so the triage run can
// sort it and fix or escalate it. Requires a signed-in Talent user. Sending the same client_ref again returns the saved note.
// Request:  { client_ref, message, screen, proposal_ref?, context?, screenshot?: 'data:image/jpeg;base64,...' }
// Response: { id, status, issue_number?, issue_note? }
// GitHub: secret GITHUB_TOKEN (fine-grained token on the repo: Issues read/write + Contents read/write) and optional
// GITHUB_REPO (default nbhf757/talenttermite). Without the token the note is still saved and the triage run opens the
// issue later. Screenshots go on branch 'feedback-assets' (never built or deployed) so the issue can show them.
// No customer names or addresses go into the issue: only the proposal number.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const MAX_SHOT = 1_500_000; // bytes after decoding
const ASSETS = 'feedback-assets';

type Payload = { client_ref: string; message: string; screen: string; proposal_ref?: string | null; context?: Record<string, unknown>; screenshot?: string | null };

function decodeShot(dataUrl: string | null | undefined): { bytes: Uint8Array; type: string; ext: string; b64: string } | null {
  const m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl ?? '');
  if (!m) return null;
  const bytes = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0));
  if (bytes.length > MAX_SHOT) return null;
  return { bytes, type: m[1], ext: m[1] === 'image/png' ? 'png' : 'jpg', b64: m[2] };
}

const clip = (s: unknown, n: number) => String(s ?? '').slice(0, n);
const quote = (s: string) => s.split('\n').map(l => `> ${l}`).join('\n');

async function gh(path: string, init: RequestInit = {}) {
  const token = Deno.env.get('GITHUB_TOKEN');
  const repo = Deno.env.get('GITHUB_REPO') ?? 'nbhf757/talenttermite';
  return fetch(`https://api.github.com/repos/${repo}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'talent-feedback', ...(init.headers ?? {}) },
  });
}

/** Puts the screenshot on the feedback-assets branch (creating it from main the first time). Returns a link GitHub renders for repo members. */
async function pushShot(id: string, shot: { ext: string; b64: string }): Promise<string | null> {
  const repo = Deno.env.get('GITHUB_REPO') ?? 'nbhf757/talenttermite';
  let ref = await gh(`/git/ref/heads/${ASSETS}`);
  if (ref.status === 404) {
    const main = await gh('/git/ref/heads/main');
    if (!main.ok) return null;
    const sha = (await main.json()).object.sha;
    ref = await gh('/git/refs', { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${ASSETS}`, sha }) });
    if (!ref.ok && ref.status !== 422) return null;
  }
  const path = `feedback/${id}.${shot.ext}`;
  const put = await gh(`/contents/${path}`, { method: 'PUT', body: JSON.stringify({ message: `Feedback screenshot ${id}`, content: shot.b64, branch: ASSETS }) });
  if (!put.ok && put.status !== 422) { console.error('screenshot push', put.status, (await put.text()).slice(0, 200)); return null; }
  return `https://github.com/${repo}/blob/${ASSETS}/${path}?raw=true`;
}

async function openIssue(row: Record<string, unknown>, shotUrl: string | null) {
  const msg = String(row.message);
  const firstLine = msg.split('\n')[0].trim();
  const title = `[Feedback] ${row.screen ? `${row.screen}: ` : ''}${firstLine.length > 70 ? firstLine.slice(0, 67) + '...' : firstLine}`;
  const ctx = (row.context ?? {}) as Record<string, unknown>;
  const body = [
    quote(msg),
    '',
    '| | |', '|---|---|',
    `| From | ${row.user_name || 'Unknown'} (${row.user_role || 'no role'}) |`,
    `| Screen | ${row.screen || '?'} |`,
    `| Proposal | ${row.proposal_ref || 'none'} |`,
    `| App build | ${clip(ctx.build, 40) || '?'} |`,
    `| Device | ${clip(ctx.device, 120) || '?'} |`,
    `| Screen size | ${clip(ctx.viewport, 20) || '?'} |`,
    `| Feedback id | \`${row.id}\` |`,
    '',
    shotUrl ? `![Screenshot](${shotUrl})` : '_No screenshot._',
    '',
    '<!-- feedback-id: ' + row.id + ' -->',
    '_Sent from the Feedback button in the Talent app. Triage: bug / tweak ship on their own; feature and pricing/permissions need Nathan._',
  ].join('\n');
  const r = await gh('/issues', { method: 'POST', body: JSON.stringify({ title, body, labels: ['feedback', 'from-app'] }) });
  if (!r.ok) throw new Error(`GitHub ${r.status}: ${(await r.text()).slice(0, 160)}`);
  const d = await r.json();
  return { number: d.number as number, url: d.html_url as string };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: u } = await db.auth.getUser(jwt);
  if (!u?.user) return json({ error: 'Sign in again to send feedback.' }, 401);
  const { data: me } = await db.from('profiles').select('id, full_name, active, role').eq('id', u.user.id).maybeSingle();
  if (!me?.active) return json({ error: 'Your login is not set up as a Talent user yet. Ask Nathan or John.' }, 403);

  let p: Payload;
  try { p = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
  if (!/^[0-9a-f-]{36}$/i.test(p.client_ref ?? '')) return json({ error: 'Missing client_ref' }, 400);
  const message = clip(p.message, 4000).trim();
  if (!message) return json({ error: 'Type or say what you want changed.' }, 400);

  const { data: dup } = await db.from('feedback').select('id, status, github_issue_number').eq('client_ref', p.client_ref).maybeSingle();
  if (dup) return json({ id: dup.id, status: dup.status, issue_number: dup.github_issue_number });

  const shot = decodeShot(p.screenshot);
  const context = { ...(p.context ?? {}), email: u.user.email };
  const { data: row, error } = await db.from('feedback').insert({
    client_ref: p.client_ref, user_id: me.id, user_name: me.full_name ?? '', user_role: me.role ?? '',
    message, screen: clip(p.screen, 60), proposal_ref: p.proposal_ref ? clip(p.proposal_ref, 60) : null, context,
  }).select('*').single();
  if (error || !row) { console.error('insert', error); return json({ error: 'Could not save your note. Try again.' }, 500); }

  if (shot) {
    const path = `${me.id}/${row.id}.${shot.ext}`;
    const up = await db.storage.from('feedback').upload(path, shot.bytes, { contentType: shot.type, upsert: true });
    if (up.error) console.error('screenshot upload', up.error.message);
    else { await db.from('feedback').update({ screenshot_path: path }).eq('id', row.id); row.screenshot_path = path; }
  }

  let issue: { number: number; url: string } | null = null;
  let issueNote: string | undefined;
  if (Deno.env.get('GITHUB_TOKEN')) {
    try {
      const shotUrl = shot ? await pushShot(row.id, shot).catch(e => { console.error('shot', e); return null; }) : null;
      issue = await openIssue(row, shotUrl);
      await db.from('feedback').update({ github_issue_number: issue.number, github_issue_url: issue.url }).eq('id', row.id);
    } catch (e) { issueNote = (e as Error).message; console.error('issue', issueNote); }
  } else issueNote = 'GitHub not connected yet; the triage run will pick this up.';

  return json({ id: row.id, status: row.status, issue_number: issue?.number, issue_note: issueNote });
});
