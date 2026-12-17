import { useState } from 'react';
import { todayET } from '../lib/board';
import PestBoard from './PestBoard';
import PestBonus from '../components/PestBonus';
import PestHome from './PestHome';
import PestLeads from './PestLeads';

type Tab = 'board' | 'leads' | 'route';

/** Pest tab for admin, managers and office (Nathan 2026-12-15): the full scoreboard, tech leads, and any tech's route. */
export default function PestOffice({ onClose }: { onClose: () => void }) {
  const [tab, setTabRaw] = useState<Tab>(() => (sessionStorage.getItem('talent_pest_tab') as Tab | null) ?? 'board');
  const setTab = (t: Tab) => { setTabRaw(t); sessionStorage.setItem('talent_pest_tab', t); };
  return (
    <>
      <div className="screen" style={{ paddingBottom: 0 }}>
        <div className="row-between">
          <h2>Pest techs</h2>
          <button onClick={onClose}>Back</button>
        </div>
        <div className="chips">
          <button className={tab === 'board' ? 'primary' : ''} onClick={() => setTab('board')}>Scoreboard</button>
          <button className={tab === 'leads' ? 'primary' : ''} onClick={() => setTab('leads')}>Tech leads</button>
          <button className={tab === 'route' ? 'primary' : ''} onClick={() => setTab('route')}>👀 View as tech</button>
        </div>
      </div>
      {tab === 'board' ? <div className="screen"><PestBoard today={todayET()} /><PestBonus /></div>
        : tab === 'leads' ? <PestLeads />
        : <>
          <p className="small muted" style={{ margin: '0 16px' }}>This is exactly what the tech sees on their phone. Pick a tech at the top right.</p>
          <PestHome canPick asTech startTech="Dylan Wright" />
        </>}
    </>
  );
}
