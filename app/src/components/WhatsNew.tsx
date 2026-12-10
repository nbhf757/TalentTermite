import { useState } from 'react';
import { markUpdatesSeen, unseenUpdates } from '../lib/help';

/** What's new: pops up once on this device after each update people would notice. */
export default function WhatsNew({ role }: { role: string }) {
  const [list] = useState(() => unseenUpdates(role));
  const [open, setOpen] = useState(list.length > 0);
  if (!open) return null;
  const close = () => { markUpdatesSeen(); setOpen(false); };
  return (
    <div className="overlay" onClick={close}>
      <div className="sheet" onClick={e => e.stopPropagation()} role="dialog" aria-label="What's new">
        <h2>What's new</h2>
        {list.slice(0, 3).map(u => <section key={u.id} className="help-sec"><h3>{u.date}: {u.title}</h3><p>{u.text}</p></section>)}
        <div className="sheet-actions"><button className="primary" onClick={close}>Got it</button></div>
      </div>
    </div>
  );
}
