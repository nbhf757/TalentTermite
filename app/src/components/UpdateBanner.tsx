import { useEffect, useState } from 'react';
import { updateAvailable } from '../lib/update';

/** Shows "New version ready" when the live site has a newer build than this tab. Checks on open, when the tab comes back
 *  into view (phones restore sleeping tabs without reloading), and every 15 minutes. Reload is the user's tap, so a
 *  half-filled proposal is never thrown away. */
export default function UpdateBanner() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    const check = () => { if (document.visibilityState === 'visible') updateAvailable().then(u => { if (alive && u) setReady(true); }); };
    check();
    document.addEventListener('visibilitychange', check);
    const t = window.setInterval(check, 15 * 60 * 1000);
    return () => { alive = false; document.removeEventListener('visibilitychange', check); window.clearInterval(t); };
  }, []);
  if (!ready) return null;
  return (
    <div className="update-banner" role="status">
      <span>A new version of the app is ready.</span>
      <button className="primary" onClick={() => location.reload()}>Reload</button>
    </div>
  );
}
