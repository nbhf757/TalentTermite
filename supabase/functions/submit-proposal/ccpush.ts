// The drawing goes to the home's CompanyCam job as a photo (Nathan 2026-12-21: "save the drawing ... so we can add it to
// CoCam for the crews and also label if need be"). Same address rule as submit-wdi, crew-photos and cc-property-photos:
// the CompanyCam job has the same house number and street name; a matching city breaks ties. When there is no job for
// the address yet, the picture waits in cc_drawing_queue and the hourly retry adds it once the job shows up (we never
// make CompanyCam jobs). Crews and office can draw on it and add notes with CompanyCam's own photo markup.
// Kept in two copies: supabase/functions/cc-drawing/push.ts and submit-proposal/ccpush.ts (same file).
// deno-lint-ignore-file no-explicit-any
const API = 'https://api.companycam.com/v2';
export const DRAWING_TAG = 'Drawing';
/** Hourly retries for about two weeks, then the picture stops waiting. */
export const MAX_TRIES = 336;

type Db = any;
export type Project = { id: string | number; name?: string | null; project_url?: string; address?: { street_address_1?: string; city?: string } };
export type Push = {
  bucket: string; path: string; address: string; city: string | null; caption: string;
  projectId?: string | null; proposalId?: string | null; userId?: string | null;
};
export type PushResult = { sent: true; project: { id: string; name: string; url: string | null } } | { held: true; note: string };

async function cc(token: string, path: string, init?: RequestInit): Promise<{ status: number; body: any }> {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(init?.body ? { 'Content-Type': 'application/json' } : {}) } });
    if (r.status === 429) { await new Promise(res => setTimeout(res, 1000 * (i + 1))); continue; }
    const text = await r.text();
    let body: any = null; try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    return { status: r.status, body };
  }
  throw new Error('CompanyCam is busy. Try again in a minute.');
}

const words = (s: string) => s.toLowerCase().replace(/[^\w\s]/g, ' ').split(/\s+/).filter(Boolean);

export async function findProject(search: (q: string) => Promise<Project[]>, street: string, city: string | null): Promise<Project | null> {
  const w = words(street.split(',')[0] ?? '');
  const name = w.slice(1).find(x => x.length >= 3);
  if (!name || !/^\d+[a-z]?$/.test(w[0] ?? '')) return null;
  const hits = (await search(`${w[0]} ${name}`)).filter(p => {
    const pw = words(p.address?.street_address_1 || p.name || '');
    return pw[0] === w[0] && pw.includes(name);
  });
  const c = (city ?? street.split(',')[1] ?? '').trim().toLowerCase();
  return hits.find(p => c && (p.address?.city ?? '').trim().toLowerCase() === c) ?? hits[0] ?? null;
}

async function projectFor(token: string, x: Pick<Push, 'projectId' | 'address' | 'city'>): Promise<Project | null> {
  if (x.projectId && /^\d{1,15}$/.test(String(x.projectId))) {
    const r = await cc(token, `/projects/${encodeURIComponent(String(x.projectId))}`);
    if (r.status === 200 && r.body?.id) return r.body as Project;
  }
  const search = async (q: string) => {
    const r = await cc(token, `/projects?query=${encodeURIComponent(q)}&per_page=25`);
    if (r.status !== 200) throw new Error(`CompanyCam ${r.status}`);
    return (r.body ?? []) as Project[];
  };
  return x.address ? findProject(search, x.address, x.city) : null;
}

/** Adds the picture to the job. CompanyCam fetches it from a signed link, so the link must outlive its download queue. */
async function addPhoto(db: Db, token: string, p: Project, x: Push): Promise<string> {
  const { data: signed, error } = await db.storage.from(x.bucket).createSignedUrl(x.path, 60 * 60 * 24 * 3);
  if (error || !signed?.signedUrl) throw new Error(`Drawing picture not found (${error?.message ?? 'no link'})`);
  const photo = { uri: signed.signedUrl, captured_at: Math.floor(Date.now() / 1000), tags: [DRAWING_TAG], description: x.caption };
  let r = await cc(token, `/projects/${encodeURIComponent(String(p.id))}/photos`, { method: 'POST', body: JSON.stringify({ photo }) });
  if (r.status >= 400 && r.status < 500) { // older API shapes: send the bare photo, then the caption on its own
    const { uri, captured_at } = photo;
    r = await cc(token, `/projects/${encodeURIComponent(String(p.id))}/photos`, { method: 'POST', body: JSON.stringify({ photo: { uri, captured_at } }) });
    const id = r.body?.id;
    if (id) await cc(token, `/photos/${id}/descriptions`, { method: 'POST', body: JSON.stringify({ description: { text: x.caption } }) }).catch(() => null);
  }
  if (r.status >= 300 || !r.body?.id) throw new Error(`CompanyCam didn't take the picture (${r.status})`);
  return String(r.body.id);
}

const out = (p: Project) => ({ id: String(p.id), name: p.name ?? '', url: p.project_url ?? null });

/** Send now, or hold it (queue row) when CompanyCam has no job for the address yet. Every send is logged in the queue. */
export async function pushDrawing(db: Db, token: string, x: Push): Promise<PushResult> {
  const p = await projectFor(token, x);
  const row = { proposal_id: x.proposalId ?? null, bucket: x.bucket, path: x.path, address: x.address, city: x.city, caption: x.caption, created_by: x.userId ?? null };
  if (!p) {
    await db.from('cc_drawing_queue').insert({ ...row, tries: 1, last_try: new Date().toISOString(), last_error: 'no CompanyCam job for this address yet' });
    return { held: true, note: 'No CompanyCam job for this address yet. The drawing will be added as soon as one is made.' };
  }
  const photoId = await addPhoto(db, token, p, x);
  await db.from('cc_drawing_queue').insert({ ...row, tries: 1, last_try: new Date().toISOString(), sent_at: new Date().toISOString(), cc_project_id: String(p.id), cc_photo_id: photoId });
  return { sent: true, project: out(p) };
}

/** Hourly: try the held pictures again. */
export async function retryHeld(db: Db, token: string): Promise<{ tried: number; sent: number }> {
  const { data } = await db.from('cc_drawing_queue').select('id, bucket, path, address, city, caption, tries')
    .is('sent_at', null).lt('tries', MAX_TRIES).order('created_at').limit(40);
  let sent = 0;
  for (const q of (data ?? []) as (Push & { id: string; tries: number })[]) {
    const now = new Date().toISOString();
    try {
      const p = await projectFor(token, q);
      if (!p) { await db.from('cc_drawing_queue').update({ tries: q.tries + 1, last_try: now }).eq('id', q.id); continue; }
      const photoId = await addPhoto(db, token, p, q);
      await db.from('cc_drawing_queue').update({ tries: q.tries + 1, last_try: now, sent_at: now, cc_project_id: String(p.id), cc_photo_id: photoId, last_error: null }).eq('id', q.id);
      sent++;
    } catch (e) {
      await db.from('cc_drawing_queue').update({ tries: q.tries + 1, last_try: now, last_error: (e as Error).message.slice(0, 300) }).eq('id', q.id);
    }
  }
  return { tried: data?.length ?? 0, sent };
}
