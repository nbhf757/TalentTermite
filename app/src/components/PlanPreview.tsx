// The drawing as the customer sees it in the proposal (Nathan 2026-12-04): outline, wall lengths, numbered marks
// and a short legend. Same data the PDF draws (CrewMap from lib/crewMarks).
import { fitBox } from '../lib/footprint';
import { crowdedLines, labelLayout, textExtent, TEXT_FT, type CrewMap } from '../lib/crewMarks';
import { DrawnText, GridScale, MarkIcon } from './PlanEditor';

export default function PlanPreview({ map }: { map: CrewMap }) {
  const texts = map.marks.filter(m => m.shape === 'text');
  const box = fitBox([...map.sections.flatMap(s => s.pts), ...map.marks.flatMap(m => m.pts), ...texts.map(m => textExtent({ ...m, textFt: m.size }).corner)]);
  const fs = box.span / 26, sw = box.span / 150, r = box.span / 40;
  const dims = labelLayout(map.sections.map(s => ({ pts: s.pts, size: fs * 0.85, name: s.label, nameSize: fs * 0.8 })));
  return (
    <div className="plan-preview">
      <svg viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} className="footprint" role="img" aria-label="Foundation drawing">
        <defs>
          <pattern id="pv-hatch" width={sw * 6} height={sw * 6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2={sw * 6} stroke="#9ca3af" strokeWidth={sw} />
          </pattern>
        </defs>
        <GridScale box={box} sw={sw} fs={fs} />
        {map.sections.map((s, i) => (
          <g key={i} className={s.extra ? 'fp-extra' : ''}>
            {s.pts.length > 3 && <polygon points={s.pts.map(p => `${p.x},${p.y}`).join(' ')} className="fp-fill" />}
            <polyline points={s.pts.map(p => `${p.x},${p.y}`).join(' ')} fill="none" className="fp-wall" strokeWidth={sw} />
            {dims[i].map((l, k) => <g key={k}>{l.leader && <line x1={l.leader.x1} y1={l.leader.y1} x2={l.leader.x2} y2={l.leader.y2} className="fp-leader" strokeWidth={sw * 0.6} />}
              <text x={l.x} y={l.y} fontSize={l.h} textAnchor="middle" dominantBaseline="central" className="fp-label">{l.text}</text></g>)}
            {s.label && s.pts.length > 3 && (() => {
              const cx = s.pts.reduce((t, p) => t + p.x, 0) / s.pts.length, cy = s.pts.reduce((t, p) => t + p.y, 0) / s.pts.length;
              return <text x={cx} y={cy} fontSize={fs * 0.8} textAnchor="middle" className="fp-name">{s.label}</text>;
            })()}
          </g>
        ))}
        {map.marks.filter(m => m.shape === 'area' && m.pts.length >= 2).map((m, i) => {
          const [a, b] = m.pts, x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
          return <rect key={`a${i}`} x={x} y={y} width={w} height={h} fill="url(#pv-hatch)" stroke="#6b7280" strokeWidth={sw} strokeDasharray={`${sw * 3} ${sw * 2}`} />;
        })}
        {texts.map((m, i) => <DrawnText key={`t${i}`} x={m.pts[0].x} y={m.pts[0].y} text={m.note} ft={m.size ?? TEXT_FT} />)}
        {(() => { const pl = map.marks.filter(m => m.shape !== 'area' && m.shape !== 'text'), cw = crowdedLines(pl.map(m => ({ kind: m.kind, pts: m.shape === 'line' ? m.pts : [] }))); return pl.map((m, i) => (
          <g key={i}>
            {m.pts.length > 1 && <polyline points={m.pts.map(q => `${q.x},${q.y}`).join(' ')} fill="none" stroke={m.color}
              strokeWidth={sw * (m.kind === 'beam' ? 3 : m.kind === 'damaged_lumber' ? 2.4 : 1.6)} strokeDasharray={m.kind === 'beam' ? undefined : `${sw * 4} ${sw * 2}`} strokeLinecap="round" />}
            {m.shape === 'line' ? <>{!cw[i].crowded && <circle cx={m.pts[0].x} cy={m.pts[0].y} r={r * 0.5} fill={m.color} />}
              {m.n ? <text x={m.pts[0].x + r * 0.8} y={m.pts[0].y - r * 0.7} fontSize={r * 1.1} fill={m.color} fontWeight={700}>{m.n}</text> : null}</>
              : <MarkIcon kind={m.kind} x={m.pts[0].x} y={m.pts[0].y} r={r * (m.scale ?? 1)} n={m.n || undefined} sw={sw * (m.scale ?? 1)} />}
          </g>
        )); })()}
      </svg>
      {map.marks.some(m => m.n) && (
        <ol className="plan-legend small">
          {map.marks.filter(m => m.n).map(m => <li key={m.n}><span className="mark-dot" style={{ background: m.color }} /> {m.n}. {m.label}{m.note ? `: ${m.note}` : ''}</li>)}
        </ol>
      )}
      {map.marks.some(m => !m.n && m.shape !== 'text' && m.note) && (
        <ul className="plan-legend small">
          {map.marks.filter(m => !m.n && m.shape !== 'text' && m.note).map((m, i) => <li key={i}><span className="mark-dot" style={{ background: m.color }} /> {m.label}: {m.note}</li>)}
        </ul>
      )}
      {map.counts && map.counts.length > 0 && <p className="small"><strong>On this drawing:</strong> {map.counts.join(', ')}</p>}
    </div>
  );
}
