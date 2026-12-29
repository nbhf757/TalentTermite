// Nightly callback causes (Nathan 2026-12-24, AI idea #7). Reads the FieldRoutes notes on each finished return visit, plus
// CompanyCam photos from the days around it, and suggests why we had to go back. Writes callback_suggestions ONLY:
// callback_tags (what the crew game and the crew bonus count) changes when a person taps Accept on the Service tab.
//
// Called by pg_cron with x-sync-key. Never from the app.
//   {}                          -> sort finished return visits from the last 14 days that have no cause and no suggestion
//   { from: 'YYYY-MM-DD' }      -> same, further back
//   { ids: [...], dry: true }   -> sort these and return the answers without saving anything (used for testing)
// Secrets: ANTHROPIC_API_KEY, COMPANYCAM_TOKEN (photos are skipped without it).
import Anthropic from 'npm:@anthropic-ai/sdk@1.6.0';
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { findProject, importUrls, photoNote, type Photo, type Project } from './match.ts';
import { checkSuggestion, needsSort, noteKey, promptText, SCHEMA, spread, SYSTEM, toCallback, type Example, type Suggestion, type Visit } from './rules.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const CC = 'https://api.companycam.com/v2';
const DAYS_BACK = 14, MAX_PER_RUN = 12, AT_ONCE = 3, PHOTOS_EACH_SIDE = 4;

type Row = { appointment_id: string; day: string; type_name: string; customer_id: string | null; address: string | null; city?: string | null; raw: Record<string, unknown> | null };
type Img = { label: string; url: string };

const nyDay = (ms: number) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

async function cc(token: string, path: string): Promise<unknown> {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(`${CC}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    if (r.status === 429) { await new Promise(res => setTimeout(res, 1000 * (i + 1))); continue; }
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`CompanyCam ${r.status}`);
    return r.json();
  }
  throw new Error('CompanyCam is busy');
}

/** Up to 4 photos from the day the visit was booked until the visit, and up to 4 from the visit itself. */
async function photosFor(token: string, r: Row): Promise<Img[]> {
  if (!r.address) return [];
  const p = await findProject(async q => ((await cc(token, `/projects?query=${encodeURIComponent(q)}&per_page=25`)) as Project[] | null) ?? [], r.address, r.city ?? null);
  if (!p) return [];
  const booked = String(r.raw?.dateAdded ?? '').slice(0, 10);
  const from = /^20\d\d-/.test(booked) && booked <= r.day ? addDays(booked, -1) : addDays(r.day, -7);
  const ms = (x: Photo) => typeof x.captured_at === 'number' ? x.captured_at * 1000 : Date.parse(String(x.captured_at)) || 0;
  const all: Photo[] = [];
  for (let page = 1; page <= 5; page++) {
    const batch = (await cc(token, `/projects/${p.id}/photos?per_page=100&page=${page}`)) as Photo[] | null;
    if (!batch?.length) break;
    all.push(...batch.filter(x => !x.internal));
    if (batch.length < 100 || batch.some(x => nyDay(ms(x)) < from)) break; // newest first
  }
  all.sort((a, b) => ms(a) - ms(b));
  const before = all.filter(x => { const d = nyDay(ms(x)); return d >= from && d < r.day; });
  const during = all.filter(x => nyDay(ms(x)) === r.day);
  // Links, not downloads: eight photos per visit ran the function out of memory. 800px is plenty to see a gap or debris.
  return [...spread(before, PHOTOS_EACH_SIDE).map(x => ['before the return visit', x] as const), ...spread(during, PHOTOS_EACH_SIDE).map(x => ['on the return visit', x] as const)]
    .flatMap(([kind, x]) => {
      const src = importUrls(x)[0];
      if (!src) return [];
      const note = photoNote(x);
      return [{ label: `Photo taken ${nyDay(ms(x))}, ${kind}${note ? `. Note on it: ${note}` : ''}`, url: src.replace(/([?&]d=)\d+x\d+/, '$1800x800') }];
    });
}

async function sortOne(ai: Anthropic, text: string, photos: Img[]): Promise<{ s: Suggestion; usage: unknown; model: string }> {
  // deno-lint-ignore no-explicit-any
  const res: any = await ai.beta.messages.create({
    model: 'claude-opus-5-6',
    max_tokens: 8000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content: [
      ...photos.flatMap(p => [{ type: 'text', text: p.label }, { type: 'image', source: { type: 'url', url: p.url } }]),
      { type: 'text', text },
    ] }],
  // deno-lint-ignore no-explicit-any
  } as any);
  if (res.stop_reason !== 'end_turn') throw new Error(`stopped: ${res.stop_reason}`);
  // deno-lint-ignore no-explicit-any
  const s = checkSuggestion(JSON.parse((res.content as any[]).filter(b => b.type === 'text').map(b => b.text).join('')));
  if (!s) throw new Error('answer did not match the list');
  return { s, usage: res.usage, model: res.model };
}

Deno.serve(async req => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: key } = await db.from('app_secrets').select('value').eq('key', 'gps_sync').maybeSingle();
  if (!key?.value || req.headers.get('x-sync-key') !== key.value) return json({ error: 'Not allowed' }, 401);
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) return json({ error: 'ANTHROPIC_API_KEY is not set' }, 503);
  try {
    const b = await req.json().catch(() => ({})) as { ids?: string[]; from?: string; dry?: boolean; no_photos?: boolean };
    const dry = b.dry === true;
    const cols = 'appointment_id, day, type_name, customer_id, address, raw';
    let rows: Row[];
    if (b.ids?.length) {
      const ids = b.ids.map(String).slice(0, MAX_PER_RUN);
      const a = await db.from('sched_appts').select(`${cols}, city`).in('appointment_id', ids);
      const g = await db.from('gps_fr_appts').select(cols).in('appointment_id', ids); // visits before the schedule copy starts
      if (a.error || g.error) throw new Error((a.error ?? g.error)!.message);
      const have = new Set((a.data ?? []).map(x => x.appointment_id));
      rows = [...(a.data ?? []), ...(g.data ?? []).filter(x => !have.has(x.appointment_id))] as Row[];
    } else {
      const from = /^\d{4}-\d\d-\d\d$/.test(b.from ?? '') ? b.from! : addDays(nyDay(Date.now()), -DAYS_BACK);
      const a = await db.from('sched_appts').select(`${cols}, city`).ilike('type_name', 'Reservice%').eq('status', 1).gte('day', from).order('day').limit(1000);
      if (a.error) throw new Error(a.error.message);
      rows = (a.data ?? []) as Row[];
    }

    const { data: tags, error: te } = await db.from('callback_tags').select('appointment_id, cause, note, tagged_at').not('cause', 'is', null).order('tagged_at', { ascending: false }).limit(1000);
    if (te) throw new Error(te.message);
    const todo: { r: Row; key: string }[] = [];
    if (dry) for (const r of rows) todo.push({ r, key: '' });
    else {
      const sg = await db.from('callback_suggestions').select('appointment_id, note_key').in('appointment_id', rows.map(r => r.appointment_id));
      if (sg.error) throw new Error(sg.error.message);
      const had = new Map((sg.data ?? []).map(s => [s.appointment_id as string, s as { note_key: string | null }]));
      const tagged = new Set((tags ?? []).map(t => t.appointment_id as string));
      for (const r of rows) { const k = await noteKey(toCallback(r)); if (needsSort(r.appointment_id, k, tagged, had)) todo.push({ r, key: k }); }
    }
    const batch = todo.slice(0, MAX_PER_RUN);

    // Ian's own calls teach it: his 25 latest causes with the notes they were on.
    const exIds = (tags ?? []).slice(0, 26).map(t => t.appointment_id as string);
    const exRows = new Map<string, Row>();
    if (exIds.length) for (const t of ['sched_appts', 'gps_fr_appts']) {
      const { data } = await db.from(t).select(cols).in('appointment_id', exIds);
      for (const x of (data ?? []) as Row[]) if (!exRows.has(x.appointment_id)) exRows.set(x.appointment_id, x);
    }
    const examplesFor = (id: string): Example[] => (tags ?? []).slice(0, 26).filter(t => t.appointment_id !== id && exRows.has(t.appointment_id)).slice(0, 25)
      .map(t => { const c = toCallback(exRows.get(t.appointment_id)!); return { type: c.type, notes: c.why || c.techNotes || c.officeNotes, cause: t.cause, note: t.note ?? '' }; });

    const ai = new Anthropic({ apiKey });
    const ccToken = Deno.env.get('COMPANYCAM_TOKEN');
    const done: unknown[] = [], failed: { id: string; error: string }[] = [];
    const work = async ({ r, key: k }: { r: Row; key: string }) => {
      try {
        const before = new Map<string, Visit>();
        if (r.customer_id) for (const t of ['sched_appts', 'gps_fr_appts']) {
          const { data } = await db.from(t).select(cols).eq('customer_id', r.customer_id).eq('status', 1).lt('day', r.day).gte('day', addDays(r.day, -365)).order('day', { ascending: false }).limit(5);
          for (const x of (data ?? []) as Row[]) if (!before.has(x.appointment_id)) {
            const c = toCallback(x);
            before.set(x.appointment_id, { day: x.day, type: x.type_name, notes: [c.why, c.techNotes, c.officeNotes].filter(Boolean).join(' / ') });
          }
        }
        const visits = [...before.values()].sort((x, y) => (x.day < y.day ? 1 : -1)).slice(0, 5);
        let photos: Img[] = [], photoError: string | undefined;
        if (ccToken && !b.no_photos) try { photos = await photosFor(ccToken, r); } catch (e) { photoError = (e as Error).message; } // notes alone still work
        const text = promptText(toCallback(r), visits, examplesFor(r.appointment_id));
        const { s, usage, model } = await sortOne(ai, text, photos).catch(e => {
          if (!photos.length || !(e instanceof Anthropic.BadRequestError)) throw e;
          photoError = (e as Error).message.slice(0, 200); photos = []; // a photo link the AI couldn't open: sort from the notes
          return sortOne(ai, text, photos);
        });
        if (!dry) {
          const { error } = await db.from('callback_suggestions').upsert({ appointment_id: r.appointment_id, ...s, photos: photos.length, note_key: k, suggested_by: 'Claude nightly', suggested_at: new Date().toISOString() });
          if (error) throw new Error(error.message);
        }
        done.push({ id: r.appointment_id, ...s, photos: photos.length, photoError, usage, model });
      } catch (e) { failed.push({ id: r.appointment_id, error: (e as Error).message.slice(0, 300) }); }
    };
    const queue = [...batch];
    await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (let x = queue.shift(); x; x = queue.shift()) await work(x); }));
    console.log(JSON.stringify({ event: 'callback-causes', dry, sorted: done.length, failed, left: todo.length - batch.length }));
    return json({ dry, sorted: done.length, failed, left: todo.length - batch.length, results: done }, failed.length && !done.length ? 502 : 200);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
