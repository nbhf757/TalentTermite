// Copies past-work photos from SharePoint into the app (Nathan 2026-12-10). The office drops photos into the folders
// under FS-Talent General/03. Operations/Proposal Photos for Sales App; each numbered folder is one type of work.
// Runs every 15 minutes from pg_cron (header x-sync-key = app_secrets 'sync_past_work', a table nobody but the server reads). New and changed files are copied to the
// private 'past-work' bucket (photos as 1600 px JPEG via SharePoint's thumbnails, so phone HEIC files work too);
// files removed from SharePoint are removed here. Microsoft Graph app-only with the existing mail app (MS_* secrets),
// which has Sites.Selected with read on the FS-Talent site only.
// Keep FOLDER_KEYS in step with app/src/lib/pastWork.ts (FOLDERS).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const DRIVE = Deno.env.get('PAST_WORK_DRIVE') ?? 'b!JO3GVT63nUWvl-hG-LjdtpSqbGtI8kVBghtN9fv9NbO9QjYfM4FJQp135XMR3CzN';
const ROOT = Deno.env.get('PAST_WORK_FOLDER') ?? '016BDB6G5WYKAYKQXFVZBYIJSXF46BKVWQ'; // Proposal Photos for Sales App
const FOLDER_KEYS: Record<number, string> = { 1: 'encap', 2: 'beam_before', 3: 'beam_after', 4: 'piers', 5: 'dehu', 6: 'drainage', 7: 'fungus', 8: 'videos', 9: 'dehu_stats',
  10: 'vapor_taped', 11: 'vapor_heavy', 12: 'vapor_staked' };
const MAX_COPIES = 20;              // per run; the rest go on the next run
const MAX_VIDEO = 45 * 1024 * 1024; // bytes
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type Item = { id: string; name: string; eTag?: string; lastModifiedDateTime?: string; size?: number; file?: { mimeType?: string }; folder?: unknown };

async function msToken() {
  const tenant = Deno.env.get('MS_TENANT_ID'), id = Deno.env.get('MS_CLIENT_ID'), secret = Deno.env.get('MS_CLIENT_SECRET');
  if (!tenant || !id || !secret) throw new Error('Microsoft app secrets are not set.');
  const r = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: 'POST', body: new URLSearchParams({ client_id: id, client_secret: secret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(`Microsoft sign-in failed: ${String(d.error_description ?? d.error ?? r.status).slice(0, 160)}`);
  return d.access_token as string;
}

async function children(token: string, itemId: string): Promise<Item[]> {
  const out: Item[] = [];
  let url: string | null = `https://graph.microsoft.com/v1.0/drives/${DRIVE}/items/${itemId}/children?$top=200&$select=id,name,eTag,lastModifiedDateTime,size,file,folder`;
  while (url) {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error(`SharePoint list failed (${r.status}): ${(await r.text()).slice(0, 160)}`);
    const d = await r.json() as { value: Item[]; '@odata.nextLink'?: string };
    out.push(...d.value); url = d['@odata.nextLink'] ?? null;
  }
  return out;
}

const kindOf = (it: Item) => {
  const m = it.file?.mimeType ?? '', n = it.name.toLowerCase();
  if (m.startsWith('video/') || /\.(mp4|mov|m4v)$/.test(n)) return 'video' as const;
  if (m.startsWith('image/') || /\.(jpe?g|png|heic|heif|webp|gif)$/.test(n)) return 'image' as const;
  return null;
};

/** Photo as JPEG: SharePoint's 1600 px thumbnail (handles HEIC), else the large thumbnail, else the file itself. */
async function photoBytes(token: string, it: Item): Promise<{ bytes: Uint8Array; type: string }> {
  const auth = { Authorization: `Bearer ${token}` };
  for (const size of ['c1600x1600', 'large']) {
    const r = await fetch(`https://graph.microsoft.com/v1.0/drives/${DRIVE}/items/${it.id}/thumbnails/0/${size}/content`, { headers: auth });
    if (r.ok) return { bytes: new Uint8Array(await r.arrayBuffer()), type: 'image/jpeg' };
  }
  const r = await fetch(`https://graph.microsoft.com/v1.0/drives/${DRIVE}/items/${it.id}/content`, { headers: auth });
  if (!r.ok) throw new Error(`download failed (${r.status})`);
  return { bytes: new Uint8Array(await r.arrayBuffer()), type: it.file?.mimeType || 'image/jpeg' };
}

Deno.serve(async req => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: k } = await db.from('app_secrets').select('value').eq('key', 'sync_past_work').maybeSingle();
  if (!k?.value || req.headers.get('x-sync-key') !== k.value) return json({ error: 'Not allowed' }, 401);
  let added = 0, updated = 0, removed = 0;
  const notes: string[] = [];
  try {
    const token = await msToken();
    const folders = (await children(token, ROOT)).filter(f => f.folder).map(f => ({ f, key: FOLDER_KEYS[Number(/^\s*(\d+)/.exec(f.name)?.[1])] })).filter(x => x.key);
    const { data: rows } = await db.from('past_work_photos').select('id, sp_item_id, sp_etag, storage_path, active');
    const have = new Map((rows ?? []).map(r => [r.sp_item_id as string, r]));
    const seen = new Set<string>();
    let copies = 0;
    for (const { f, key: folderKey } of folders) {
      for (const it of await children(token, f.id)) {
        const kind = kindOf(it);
        if (!kind || it.folder) continue;
        seen.add(it.id);
        const row = have.get(it.id);
        if (row && row.sp_etag === it.eTag && row.active) continue;
        if (copies >= MAX_COPIES) { notes.push('More files waiting; they copy on the next run.'); continue; }
        if (kind === 'video' && (it.size ?? 0) > MAX_VIDEO) { notes.push(`${it.name}: video over 45 MB, skipped.`); continue; }
        try {
          let bytes: Uint8Array, type: string, ext: string;
          if (kind === 'image') { ({ bytes, type } = await photoBytes(token, it)); ext = type === 'image/png' ? 'png' : 'jpg'; }
          else {
            const r = await fetch(`https://graph.microsoft.com/v1.0/drives/${DRIVE}/items/${it.id}/content`, { headers: { Authorization: `Bearer ${token}` } });
            if (!r.ok) throw new Error(`download failed (${r.status})`);
            bytes = new Uint8Array(await r.arrayBuffer()); type = it.file?.mimeType || 'video/mp4'; ext = /\.mov$/i.test(it.name) ? 'mov' : 'mp4';
          }
          const path = `${folderKey}/${it.id}.${ext}`;
          if (row && row.storage_path !== path) await db.storage.from('past-work').remove([row.storage_path]);
          const up = await db.storage.from('past-work').upload(path, bytes, { contentType: type, upsert: true });
          if (up.error) throw new Error(up.error.message);
          const rec = { sp_item_id: it.id, folder_key: folderKey, name: it.name, kind, storage_path: path, sp_etag: it.eTag ?? null,
            sp_modified: it.lastModifiedDateTime ?? null, bytes: bytes.length, active: true, synced_at: new Date().toISOString() };
          const { error } = await db.from('past_work_photos').upsert(rec, { onConflict: 'sp_item_id' });
          if (error) throw new Error(error.message);
          if (row) updated++; else added++;
          copies++;
        } catch (e) { notes.push(`${it.name}: ${(e as Error).message}`); }
      }
    }
    // Gone from SharePoint (or moved out of the numbered folders): take them out of the app.
    for (const r of rows ?? []) {
      if (!r.active || seen.has(r.sp_item_id as string)) continue;
      await db.storage.from('past-work').remove([r.storage_path as string]);
      await db.from('past_work_photos').update({ active: false, synced_at: new Date().toISOString() }).eq('id', r.id);
      removed++;
    }
    await db.from('past_work_sync').insert({ ok: true, added, updated, removed, note: notes.join(' ').slice(0, 1000) || null });
    return json({ ok: true, added, updated, removed, notes });
  } catch (e) {
    const msg = (e as Error).message;
    await db.from('past_work_sync').insert({ ok: false, added, updated, removed, note: msg.slice(0, 1000) });
    return json({ ok: false, error: msg }, 500);
  }
});
