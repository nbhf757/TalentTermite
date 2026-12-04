// The drawing as the customer sees it in the proposal (Nathan 2026-12-04): outline, wall lengths, numbered marks
// and a short legend. Same data the PDF draws (CrewMap from lib/crewMarks).
import { fitBox } from '../lib/footprint';
import { wallLabels, type CrewMap } from '../lib/crewMarks';

export default function PlanPreview({ map }: { map: CrewMap }) {
  const box = fitBox([...map.sections.flatMap(s => s.pts), ...map.marks.flatMap(m => m.pts)]);
  const fs = box.span / 26, sw = box.span / 150, r = box.span / 40;
  return (
    <div className="plan-preview">
      <svg viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} className="footprint" role="img" aria-label="Foundation drawing">
        {map.sections.map((s, i) => (
          <g key={i} className={s.extra ? 'fp-extra' : ''}>
            {s.pts.length > 3 && <polygon points={s.pts.map(p => `${p.x},${p.y}`).join(' ')} className="fp-fill" />}
            <polyline points={s.pts.map(p => `${p.x},${p.y}`).join(' ')} fill="none" className="fp-wall" strokeWidth={sw} />
            {wallLabels(s.pts).map((l, k) => <text key={k} x={l.x} y={l.y} dy={-fs / 3} fontSize={fs * 0.85} textAnchor="middle" className="fp-label">{l.text}</text>)}
            {s.label && s.pts.length > 3 && (() => {
              const cx = s.pts.reduce((t, p) => t + p.x, 0) / s.pts.length, cy = s.pts.reduce((t, p) => t + p.y, 0) / s.pts.length;
              return <text x={cx} y={cy} fontSize={fs * 0.8} textAnchor="middle" className="fp-name">{s.label}</text>;
            })()}
          </g>
        ))}
        {map.marks.map(m => (
          <g key={m.n}>
            {m.pts.length > 1 && <polyline points={m.pts.map(q => `${q.x},${q.y}`).join(' ')} fill="none" stroke={m.color} strokeWidth={sw * 1.6} strokeDasharray={`${sw * 4} ${sw * 2}`} />}
            <circle cx={m.pts[0].x} cy={m.pts[0].y} r={r} fill={m.color} stroke="#fff" strokeWidth={sw / 2} />
            <text x={m.pts[0].x} y={m.pts[0].y} fontSize={r * 1.2} textAnchor="middle" dominantBaseline="central" fill="#fff" fontWeight={700}>{m.n}</text>
          </g>
        ))}
      </svg>
      {map.marks.length > 0 && (
        <ol className="plan-legend small">
          {map.marks.map(m => <li key={m.n}><span className="mark-dot" style={{ background: m.color }} /> {m.n}. {m.label}{m.note ? `: ${m.note}` : ''}</li>)}
        </ol>
      )}
    </div>
  );
}
