import { useEffect, useState } from 'react';
import ProcessMap from '../components/ProcessMap';
import { loadProcessMap, type MapData } from '../lib/processMap';

/** Process tab (Nathan 2026-12-24): the live process map. Only logins in public.process_map_viewers; the database checks too. */
export default function ProcessMapScreen() {
  const [d, setD] = useState<MapData | null | undefined>(undefined);
  const [err, setErr] = useState('');
  useEffect(() => { loadProcessMap().then(setD).catch(e => setErr((e as Error).message)); }, []);
  if (err) return <p className="warn small">{navigator.onLine ? err : "You're offline. The map loads when you have signal."}</p>;
  if (d === undefined) return <p className="muted">Loading the map…</p>;
  if (d === null) return <p className="muted">No numbers yet. They are worked out every hour during the day.</p>;
  const at = new Date(d.as_of).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return (
    <div className="screen">
      <h2>How work moves through Talent</h2>
      <p className="small muted">Numbers from FieldRoutes, ArcSite, SmarterLaunch and this app, as of {at}. Waits are the middle case, in calendar days.</p>
      <ProcessMap data={d} />
    </div>
  );
}
