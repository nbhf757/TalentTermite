import { useEffect, useState } from 'react';
import { canSeePestPay } from '../lib/pest';
import { todayET } from '../lib/board';
import PestBoard from './PestBoard';
import PestBonus from '../components/PestBonus';
import PestHome from './PestHome';
import PestLeads from './PestLeads';
import PestPay from './PestPay';

type Tab = 'board' | 'leads' | 'pay' | 'route';

/** Pest tab for admin, managers and office (Nathan 2026-12-15): the full scoreboard, tech leads, and any tech's route. */
export default function PestOffice({ onClose }: { onClose: () => void }) {
  const [tab, setTabRaw] = useState<Tab>(() => (sessionStorage.getItem('talent_pest_tab') as Tab | null) ?? 'board');
  const setTab = (t: Tab) => { setTabRaw(t); sessionStorage.setItem('talent_pest_tab', t); };
  // Leads & pay: Nathan, John and Lindsey only (Nathan 2026-12-18); the server decides.
  const [payOk, setPayOk] = useState(false);
  useEffect(() => { canSeePestPay().then(setPayOk).catch(() => setPayOk(false)); }, []);
  const shown: Tab = tab === 'pay' && !payOk ? 'board' : tab;
  return (
    <>
      <div className="screen" style={{ paddingBottom: 0 }}>
        <div className="row-between">
          <h2>Pest techs</h2>
          <button onClick={onClose}>Back</button>
        </div>
        <div className="chips">
          <button className={shown === 'board' ? 'primary' : ''} onClick={() => setTab('board')}>Scoreboard</button>
          <button className={shown === 'leads' ? 'primary' : ''} onClick={() => setTab('leads')}>Tech leads</button>
          {payOk && <button className={shown === 'pay' ? 'primary' : ''} onClick={() => setTab('pay')}>💵 Leads &amp; pay</button>}
          <button className={shown === 'route' ? 'primary' : ''} onClick={() => setTab('route')}>👀 View as tech</button>
        </div>
      </div>
      {shown === 'board' ? <div className="screen"><PestBoard today={todayET()} /><PestBonus /></div>
        : shown === 'leads' ? <PestLeads />
        : shown === 'pay' ? <PestPay />
        : <>
          <p className="small muted" style={{ margin: '0 16px' }}>This is exactly what the tech sees on their phone. Pick a tech at the top right.</p>
          <PestHome canPick asTech startTech="Dylan Wright" />
        </>}
    </>
  );
}
