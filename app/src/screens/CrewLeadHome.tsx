import { useState } from 'react';
import CrewGameScreen from './CrewGameScreen';
import CrewToday from './CrewToday';

/** A crew lead lands on the simple day view (Nathan 2026-12-15); the full scoreboard is one tap away. */
export default function CrewLeadHome() {
  const [full, setFull] = useState(false);
  if (!full) return <CrewToday onFull={() => setFull(true)} />;
  return <>
    <button className="link small" onClick={() => setFull(false)}>← Back to today</button>
    <CrewGameScreen />
  </>;
}
