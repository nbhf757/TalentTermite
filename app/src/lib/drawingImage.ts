// The drawing as a picture for CompanyCam (Nathan 2026-12-21: "save the drawing ... so we can add it to CoCam for the
// crews and also label if need be"). The same plan the customer sees (PlanPreview: outline, lengths, numbered marks,
// text) is drawn on a canvas with a title on top and the mark list underneath, saved as a JPEG in the rep's own
// rep-photos folder, and sent to the home's CompanyCam job (edge function cc-drawing). Signed proposals send theirs
// from the server (submit-proposal keeps the picture and sends it once signed).
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import PlanPreview from '../components/PlanPreview';
import type { CrewMap } from './crewMarks';
import { supabase } from './supabase';
import { newId } from './repPhotos';

export const IMG_W = 1600;
const PAD = 40, TITLE = 44, LINE = 34;
const STYLE_PROPS = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'stroke-opacity',
  'opacity', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'dominant-baseline', 'paint-order', 'visibility', 'display'];

/** The list under the plan: numbered marks first, then notes on unnumbered marks, then the counts. */
export function legendLines(map: CrewMap): { text: string; color: string }[] {
  const out = map.marks.filter(m => m.n).map(m => ({ text: `${m.n}. ${m.label}${m.note ? `: ${m.note}` : ''}`, color: m.color }));
  out.push(...map.marks.filter(m => !m.n && m.shape !== 'text' && m.note).map(m => ({ text: `${m.label}: ${m.note}`, color: m.color })));
  if (map.counts?.length) out.push({ text: `On this drawing: ${map.counts.join(', ')}`, color: '#111827' });
  return out;
}

/** Long lines wrap at word breaks to fit the picture. */
export function wrap(text: string, fits: (s: string) => boolean): string[] {
  const out: string[] = []; let line = '';
  for (const w of text.split(/\s+/)) {
    const next = line ? `${line} ${w}` : w;
    if (line && !fits(next)) { out.push(line); line = w; } else line = next;
  }
  if (line) out.push(line);
  return out;
}

/** The plan as an SVG string with the app's styles written into it (an <img> can't see the page's CSS). */
function planSvg(map: CrewMap): { svg: string; w: number; h: number } {
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${IMG_W}px;`;
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    flushSync(() => root.render(createElement(PlanPreview, { map })));
    const el = host.querySelector('svg');
    if (!el) throw new Error('No drawing to save.');
    const copy = el.cloneNode(true) as SVGSVGElement;
    const src = [el, ...el.querySelectorAll('*')], dst = [copy, ...copy.querySelectorAll('*')];
    src.forEach((n, i) => {
      const cs = getComputedStyle(n), d = dst[i] as SVGElement;
      d.setAttribute('style', STYLE_PROPS.map(k => `${k}:${cs.getPropertyValue(k)}`).filter(x => !x.endsWith(':')).join(';'));
      d.removeAttribute('class');
    });
    const vb = el.viewBox.baseVal, w = IMG_W - PAD * 2, h = Math.round(Math.min(w * (vb.height / vb.width || 1), 1400));
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    copy.setAttribute('width', String(w)); copy.setAttribute('height', String(h));
    copy.setAttribute('style', 'background:#ffffff');
    return { svg: new XMLSerializer().serializeToString(copy), w, h };
  } finally { root.unmount(); host.remove(); }
}

const loadImage = (url: string) => new Promise<HTMLImageElement>((ok, bad) => {
  const im = new Image(); im.onload = () => ok(im); im.onerror = () => bad(new Error("Couldn't draw the picture.")); im.src = url;
});

/** Title on top, the plan, the mark list under it. JPEG, 1600 px wide. */
export async function drawingJpeg(map: CrewMap, title: string): Promise<Blob> {
  const plan = planSvg(map);
  const ctx0 = document.createElement('canvas').getContext('2d')!;
  ctx0.font = '26px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
  const fits = (s: string) => ctx0.measureText(s).width <= IMG_W - PAD * 2 - 30;
  const legend = legendLines(map).flatMap(l => wrap(l.text, fits).map((t, i) => ({ text: t, color: l.color, first: i === 0 })));
  const H = PAD + TITLE + 16 + plan.h + (legend.length ? 24 + legend.length * LINE : 0) + PAD;
  const c = document.createElement('canvas'); c.width = IMG_W; c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, IMG_W, H);
  g.fillStyle = '#111827'; g.font = 'bold 34px system-ui, -apple-system, Segoe UI, Arial, sans-serif'; g.textBaseline = 'top';
  g.fillText(title, PAD, PAD, IMG_W - PAD * 2);
  const url = URL.createObjectURL(new Blob([plan.svg], { type: 'image/svg+xml' }));
  try { g.drawImage(await loadImage(url), PAD, PAD + TITLE + 16, plan.w, plan.h); } finally { URL.revokeObjectURL(url); }
  let y = PAD + TITLE + 16 + plan.h + 24;
  g.font = '26px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
  for (const l of legend) {
    if (l.first) { g.fillStyle = l.color; g.beginPath(); g.arc(PAD + 10, y + 14, 9, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#111827'; g.fillText(l.text, PAD + 30, y); y += LINE;
  }
  return new Promise((ok, bad) => c.toBlob(b => b ? ok(b) : bad(new Error("Couldn't save the picture.")), 'image/jpeg', 0.88));
}

/** Uploads the picture to the rep's own folder. Returns '<user id>/<ms>-<n>.jpg'. */
export async function uploadDrawing(blob: Blob): Promise<string> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) throw new Error('Sign in again.');
  const path = `${u.user.id}/${newId()}.jpg`;
  const { error } = await supabase.storage.from('rep-photos').upload(path, blob, { contentType: 'image/jpeg' });
  if (error) throw new Error(error.message);
  return path;
}

export type CcSend = { sent: true; project: { id: string; name: string; url: string | null } } | { held: true; note: string };

export const drawingTitle = (customer: { first_name?: string; last_name?: string; address?: string; city?: string }, rep: string, when = new Date()) =>
  [`Drawing - ${[customer.first_name, customer.last_name].filter(Boolean).join(' ').trim() || 'customer'}`, customer.address?.trim(),
    rep.trim(), when.toLocaleDateString('en-US')].filter(Boolean).join(' - ');

/** "Send to CompanyCam" on the Drawing step: picture, upload, and on to the home's CompanyCam job. */
export async function sendToCompanyCam(map: CrewMap, title: string, address: string, city: string): Promise<CcSend> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  if (typeof navigator !== 'undefined' && !navigator.onLine) throw new Error('No signal. Send it to CompanyCam when you are back online.');
  if (!address.trim()) throw new Error('Add the customer\'s address first, so the drawing goes to the right CompanyCam job.');
  const path = await uploadDrawing(await drawingJpeg(map, title));
  const { data, error } = await supabase.functions.invoke('cc-drawing', { body: { action: 'send', path, address, city, caption: title } });
  const msg = (data as { error?: string } | null)?.error;
  if (msg) throw new Error(msg);
  if (error) throw new Error(error.message);
  return data as CcSend;
}

/** For a proposal being sent: the picture uploaded, or null (never stops the send). */
export async function drawingForProposal(map: CrewMap | null, title: string): Promise<string | null> {
  if (!map) return null;
  try { return await uploadDrawing(await drawingJpeg(map, title)); } catch { return null; }
}
