// Past-work photos and educational material on the pre-listing report (Nathan 2026-12-11), same as on proposals
// (submit-proposal pastwork.ts and withEducation; keep in step). Never fails the report: anything unreadable is left out.
import { PDFDocument, StandardFonts, rgb } from 'npm:pdf-lib@1.17.1';
import type { createClient } from 'npm:@supabase/supabase-js@2.45.4';

type Db = ReturnType<typeof createClient>;
const PATH = /^[a-z_]{2,20}\/[A-Za-z0-9!_-]{5,80}\.(jpg|png)$/;
const clean = (s: string) => String(s ?? '').replace(/[^\x20-\x7E]/g, '');

/** Valid photos of one 'photo' block: bucket paths only, at most 4. */
export function cleanBlockPhotos(raw: unknown): { path: string; caption: string }[] {
  return (Array.isArray(raw) ? raw : []).filter((p: { path?: string }) => PATH.test(String(p?.path ?? ''))).slice(0, 4)
    .map((p: { path: string; caption?: string }) => ({ path: p.path, caption: clean(p.caption ?? '').slice(0, 70) }));
}

/** Rep photos (Nathan 2026-12-15): the rep's own photos of this home in the private 'rep-photos' bucket, at most 12,
 *  each with the rep's note (up to 200 characters). Keep REP_PATH in step with app/src/lib/repPhotos.ts. */
const REP_PATH = /^rep\/[0-9a-f-]{36}\/\d{10,16}-\d{1,6}\.jpg$/;
export function cleanSeen(raw: unknown): { path: string; caption: string }[] {
  return (Array.isArray(raw) ? raw : []).filter((p: { path?: string }) => REP_PATH.test(String(p?.path ?? ''))).slice(0, 12)
    .map((p: { path: string; caption?: string }) => ({ path: p.path, caption: String(p.caption ?? '').replace(/[\x00-\x1F]/g, ' ').slice(0, 200) }));
}

/** Downloads every photo the blocks use (at most 30 past-work + 12 rep photos). Missing or unreadable photos are left out. */
export async function loadBlockPhotos(db: Db, blocks: { kind: string; photos?: unknown }[]): Promise<Map<string, Uint8Array>> {
  const paths = [...new Set(blocks.filter(b => b.kind === 'photo').flatMap(b => cleanBlockPhotos(b.photos).map(p => p.path)))].slice(0, 30);
  const rep = [...new Set(blocks.filter(b => b.kind === 'seen').flatMap(b => cleanSeen(b.photos).map(p => p.path)))].slice(0, 12);
  const out = new Map<string, Uint8Array>();
  await Promise.all([...paths.map(path => ['past-work', path, path]), ...rep.map(path => ['rep-photos', path.slice(4), path])].map(async ([bucket, key, path]) => {
    try { const { data } = await db.storage.from(bucket).download(key); if (data) out.set(path, new Uint8Array(await data.arrayBuffer())); }
    catch { /* leave it out */ }
  }));
  return out;
}

/** Educational content the inspector ticked: a cover page listing it, then each PDF's pages or each picture on its own page. */
export async function withEducation(db: Db, pdfBytes: Uint8Array, brand: string, ids?: unknown): Promise<Uint8Array> {
  const want = (Array.isArray(ids) ? ids.map(String) : []).filter(x => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 20);
  if (!want.length) return pdfBytes;
  try {
    const { data: rows } = await db.from('edu_content').select('id, title, source, file_path, kind').in('id', want).eq('active', true);
    const items = want.map(id => (rows ?? []).find(r => r.id === id)).filter(Boolean) as { id: string; title: string; source: string; file_path: string; kind: string }[];
    if (!items.length) return pdfBytes;
    const pdf = await PDFDocument.load(pdfBytes);
    const reg = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const W = 612, H = 792, M = 50, ink = rgb(0.17, 0.18, 0.2), muted = rgb(0.45, 0.45, 0.45);
    const cover = pdf.addPage([W, H]);
    let y = H - 80;
    cover.drawText('Educational Resources', { x: M, y, size: 18, font: bold, color: ink }); y -= 22;
    cover.drawText(clean(`Attached by ${brand} to explain the findings. Each comes from the source shown.`).slice(0, 110), { x: M, y, size: 9.5, font: reg, color: muted }); y -= 26;
    const added: string[] = [];
    for (const it of items) {
      try {
        const { data: blob } = await db.storage.from('education').download(it.file_path);
        if (!blob) continue;
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (it.kind === 'pdf') {
          const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
          const pages = await pdf.copyPages(src, src.getPageIndices().slice(0, 30));
          pages.forEach(pg => pdf.addPage(pg));
        } else {
          const img = /\.png$/i.test(it.file_path) ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
          const page = pdf.addPage([W, H]);
          page.drawText(clean(it.title).slice(0, 80), { x: M, y: H - 60, size: 13, font: bold, color: ink });
          if (it.source) page.drawText(clean(`Source: ${it.source}`).slice(0, 100), { x: M, y: H - 76, size: 9, font: reg, color: muted });
          const bw = W - 2 * M, bh = H - 140, sc = Math.min(bw / img.width, bh / img.height, 1.5);
          page.drawImage(img, { x: M + (bw - img.width * sc) / 2, y: H - 90 - img.height * sc, width: img.width * sc, height: img.height * sc });
        }
        added.push(`${clean(it.title)}${it.source ? ` (${clean(it.source)})` : ''}`);
      } catch { /* unreadable file: leave it out */ }
    }
    if (!added.length) return pdfBytes;
    for (const [i, t] of added.entries()) { cover.drawText(`${i + 1}. ${t}`.slice(0, 105), { x: M, y, size: 10.5, font: reg, color: ink }); y -= 16; }
    return await pdf.save();
  } catch { return pdfBytes; }
}
