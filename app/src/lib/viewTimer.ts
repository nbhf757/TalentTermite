// How long the customer keeps the signing page on screen (Nathan 2026-12-18). Counts only while the tab is visible,
// reports every 15 seconds and when the page is hidden or closed. The server keeps the largest number per open.

export const PING_EVERY_MS = 15_000;

/** Seconds on screen: finished visible stretches plus the current one. */
export function onScreenSeconds(doneMs: number, visibleSince: number | null, now: number) {
  return Math.round((doneMs + (visibleSince != null ? now - visibleSince : 0)) / 1000);
}

/** Runs once at the first tap, scroll wheel or key press: proof a person is there. Returns a stop function.
 *  Not 'scroll': a script can cause that by itself. */
export function onFirstTouch(run: () => void, win: Window = window) {
  const events = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const;
  const stop = () => events.forEach(e => win.removeEventListener(e, go));
  const go = () => { stop(); run(); };
  events.forEach(e => win.addEventListener(e, go, { passive: true }));
  return stop;
}

/** Starts timing (from `from`, when the page came up, if given); returns a stop function. `send(seconds, final)` should use keepalive when final is true. */
export function startViewTimer(send: (seconds: number, final: boolean) => void, doc: Document = document, win: Window = window, from?: number) {
  let done = 0;
  let since: number | null = doc.visibilityState === 'visible' ? from ?? Date.now() : null;
  let last = -1;
  const report = (final: boolean) => {
    const s = onScreenSeconds(done, since, Date.now());
    if (s !== last) { last = s; send(s, final); }
  };
  const onVis = () => {
    if (doc.visibilityState === 'visible') { if (since == null) since = Date.now(); }
    else { if (since != null) { done += Date.now() - since; since = null; } report(true); }
  };
  const onHide = () => report(true);
  doc.addEventListener('visibilitychange', onVis);
  win.addEventListener('pagehide', onHide);
  const t = win.setInterval(() => { if (since != null) report(false); }, PING_EVERY_MS);
  return () => { win.clearInterval(t); doc.removeEventListener('visibilitychange', onVis); win.removeEventListener('pagehide', onHide); report(true); };
}

/** Sends a heartbeat to submit-proposal. keepalive lets it finish while the tab closes. */
export function pingView(token: string, viewId: string, seconds: number, final: boolean) {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !key) return;
  fetch(`${url}/functions/v1/submit-proposal`, {
    method: 'POST', keepalive: final,
    headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
    body: JSON.stringify({ action: 'ping', token, view_id: viewId, seconds }),
  }).catch(() => { /* best effort */ });
}
