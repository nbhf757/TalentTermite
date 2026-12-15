// Past-work photos (Nathan 2026-12-10): photos from jobs like this one, from the SharePoint folders synced into the
// 'past-work' bucket by sync-past-work. Nathan wants them next to the work they go with, picked by the rep: the app puts a
// 'photo' block (up to 4) under the item (app/src/lib/pastWork.ts pickedForItem) and index.ts draws it with the bytes
// loaded here. withPastWork (a separate "Our past work" section) is kept only for proposals saved that way. Never fails the proposal.
import { PDFDocument, StandardFonts, rgb, type PDFImage } from 'npm:pdf-lib@1.17.1';
import type { createClient } from 'npm:@supabase/supabase-js@2.45.4';

type Db = ReturnType<typeof createClient>;
export type PastWork = { group: string; title: string; photos: { path: string; caption: string }[] }[];

const PATH = /^[a-z_]{2,20}\/[A-Za-z0-9!_-]{5,80}\.(jpg|png)$/;
const clean = (s: string) => String(s ?? '').replace(/[^\x20-\x7E]/g, '').slice(0, 80);

/** Valid groups from an untrusted payload: at most 7 groups of 4 photos, bucket paths only. */
export function cleanPastWork(raw: unknown): PastWork {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 7).map(g => ({
    group: clean(g?.group), title: clean(g?.title),
    photos: (Array.isArray(g?.photos) ? g.photos : []).filter((p: { path?: string }) => PATH.test(String(p?.path ?? ''))).slice(0, 4)
      .map((p: { path: string; caption?: string }) => ({ path: p.path, caption: clean(p.caption ?? '').slice(0, 70) })),
  })).filter(g => g.photos.length);
}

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

export async function withPastWork(db: Db, pdfBytes: Uint8Array, brand: string, raw: unknown): Promise<Uint8Array> {
  const groups = cleanPastWork(raw);
  if (!groups.length) return pdfBytes;
  try {
    const pdf = await PDFDocument.load(pdfBytes);
    const reg = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const W = 612, H = 792, M = 50, CW = W - 2 * M, GAP = 12, ink = rgb(0.2, 0.2, 0.2), muted = rgb(0.4, 0.42, 0.44), green = rgb(0.553, 0.753, 0.247);
    let page = pdf.addPage([W, H]), y = H - M, added = 0;
    const newPage = () => { page = pdf.addPage([W, H]); page.drawRectangle({ x: 0, y: H - 8, width: W, height: 8, color: green }); y = H - M; };
    page.drawRectangle({ x: 0, y: H - 8, width: W, height: 8, color: green });
    page.drawText('OUR PAST WORK', { x: M, y: y - 14, size: 16, font: bold, color: ink }); y -= 22;
    page.drawText(clean(`Photos from ${brand} jobs like yours.`), { x: M, y: y - 10, size: 9.5, font: reg, color: muted }); y -= 24;
    for (const g of groups) {
      const imgs: { img: PDFImage; caption: string }[] = [];
      for (const p of g.photos) {
        try {
          const { data } = await db.storage.from('past-work').download(p.path);
          if (!data) continue;
          const bytes = new Uint8Array(await data.arrayBuffer());
          imgs.push({ img: p.path.endsWith('.png') ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes), caption: p.caption });
        } catch { /* unreadable photo: leave it out */ }
      }
      if (!imgs.length) continue;
      const cellW = (CW - GAP) / 2, cellH = cellW * 0.75, rows = Math.ceil(imgs.length / 2);
      if (y - 30 - Math.min(rows, 1) * (cellH + 18) < M + 20) newPage();
      page.drawText(clean(g.title), { x: M, y: y - 12, size: 11.5, font: bold, color: ink }); y -= 18;
      page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1.2, color: green }); y -= 8;
      for (let i = 0; i < imgs.length; i += 2) {
        if (y - cellH - 16 < M + 20) newPage();
        for (const [j, it] of imgs.slice(i, i + 2).entries()) {
          const s = Math.min(cellW / it.img.width, cellH / it.img.height), w = it.img.width * s, h = it.img.height * s;
          const x = M + j * (cellW + GAP);
          page.drawImage(it.img, { x: x + (cellW - w) / 2, y: y - cellH + (cellH - h) / 2, width: w, height: h });
          if (it.caption) {
            let cap = it.caption, sz = 9;
            while (reg.widthOfTextAtSize(cap, sz) > cellW && sz > 7) sz -= 0.5;
            while (reg.widthOfTextAtSize(cap, sz) > cellW && cap.length > 4) cap = cap.replace(/\.\.\.$/, '').slice(0, -1).trimEnd() + '...';
            page.drawText(cap, { x: x + cellW / 2 - reg.widthOfTextAtSize(cap, sz) / 2, y: y - cellH - 12, size: sz, font: reg, color: muted });
          }
          added++;
        }
        y -= cellH + 20;
      }
      y -= 6;
    }
    return added ? await pdf.save() : pdfBytes;
  } catch (e) { console.error('past work', (e as Error).message); return pdfBytes; }
}
