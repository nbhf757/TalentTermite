// Tap a wall, type its length on big keys (Nathan 2026-12-21, from the research: magicplan's typed lengths stay put, and
// the iPad's own keyboard covers half the drawing). Feet, then "in" for inches. A typed length is locked 🔒: moving
// corners in Edit shape keeps it. Tap the lock to free it.
import { useState } from 'react';

/** "12" -> 12; "12 6" (feet, inches) -> 12.5; "12.25" -> 12.25. Null when empty or zero. */
export function padValue(ft: string, inch: string): number | null {
  const f = parseFloat(ft || '0'), i = parseFloat(inch || '0');
  if (!Number.isFinite(f) || !Number.isFinite(i)) return null;
  const v = Math.round((f + i / 12) * 100) / 100;
  return v > 0 ? v : null;
}

/** 12.5 -> 12' 6" */
export function feetInches(v: number): string {
  const f = Math.floor(v + 1e-9), i = Math.round((v - f) * 12 * 10) / 10;
  return i >= 12 ? `${f + 1}'` : i ? `${f}' ${i}"` : `${f}'`;
}

export default function LengthPad({ label, value, locked, onSet, onLock, onDelete, onDone }: {
  label: string; value: number; locked: boolean;
  onSet: (ft: number) => void; onLock: (locked: boolean) => void; onDelete?: () => void; onDone: () => void;
}) {
  const [ft, setFt] = useState(''), [inch, setInch] = useState(''), [inInches, setInInches] = useState(false);
  const typed = padValue(ft, inch);
  const key = (k: string) => {
    if (k === '⌫') { if (inInches && inch) setInch(inch.slice(0, -1)); else if (inInches) setInInches(false); else setFt(ft.slice(0, -1)); return; }
    if (k === 'in') { setInInches(true); return; }
    if (inInches) { if (k !== '.' && inch.length < 2) setInch(inch + k); return; }
    if (k === '.' && ft.includes('.')) return;
    if (ft.replace('.', '').length < 4) setFt(ft + k);
  };
  const save = () => { if (typed) onSet(typed); onDone(); };
  return (
    <div className="lpad" role="group" aria-label={`${label} length`}>
      <div className="lpad-top">
        <span className="small">{label}: {feetInches(value)}</span>
        <button className={locked ? 'opt active' : 'opt'} aria-pressed={locked} onClick={() => onLock(!locked)} title="A locked length stays the same when you move corners">{locked ? '🔒 Locked' : '🔓 Lock'}</button>
      </div>
      <div className="lpad-show" aria-live="polite">{ft || inch ? <>{ft || '0'}'{inInches || inch ? ` ${inch || ''}"` : ''}</> : <span className="muted">Type the length</span>}</div>
      <div className="lpad-keys">
        {['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', '⌫'].map(k => <button key={k} onClick={() => key(k)}>{k}</button>)}
        <button onClick={() => key('in')} className={inInches ? 'active' : undefined}>in</button>
        <button className="primary" onClick={save}>{typed ? `Set ${feetInches(typed)}` : 'Done'}</button>
        {onDelete && <button onClick={onDelete}>Delete wall</button>}
      </div>
    </div>
  );
}
