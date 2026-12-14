// New-version check (Nathan 2026-12-14: a phone tab kept running a days-old build, so new tabs never showed up).
// The app has no service worker; a browser that restores a sleeping tab just keeps the old JavaScript. We re-read
// index.html now and then, and when its main script differs from the one running, offer a reload.

/** The main bundle path in an index.html, e.g. "/assets/index-BWWkMsl2.js". */
export function bundleIn(html: string): string | null {
  const m = html.match(/<script[^>]+src="([^"]*\/assets\/index-[^"]+\.js)"/);
  return m ? m[1] : null;
}

/** The bundle this page is running (null in dev, where there is no hashed bundle). */
export function runningBundle(): string | null {
  const s = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]');
  return s ? new URL(s.src, location.href).pathname : null;
}

/** True when the server has a different build than the one running. Errors (offline) count as no update. */
export async function updateAvailable(): Promise<boolean> {
  const mine = runningBundle();
  if (!mine) return false;
  try {
    const r = await fetch('/index.html', { cache: 'no-store' });
    if (!r.ok) return false;
    const theirs = bundleIn(await r.text());
    return !!theirs && new URL(theirs, location.href).pathname !== mine;
  } catch { return false; }
}
