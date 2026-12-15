import { useState } from 'react';
import CrewGameScreen from './CrewGameScreen';
import CrewScoreboard from './CrewScoreboard';

/** A crew lead lands on the scoreboard (Nathan 2026-12-15, layout C); the full scoreboard is one tap away. */
export default function CrewLeadHome() {
  const [full, setFull] = useState(false);
  if (!full) return <CrewScoreboard onFull={() => setFull(true)} />;
  return <>
    <button className="link small" onClick={() => setFull(false)}>← Back to today</button>
    <CrewGameScreen />
  </>;
}
