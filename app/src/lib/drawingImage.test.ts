import { describe, expect, it } from 'vitest';
import { drawingTitle, legendLines, wrap } from './drawingImage';
import type { CrewMap } from './crewMarks';

describe('drawing picture for CompanyCam', () => {
  it('titles it with customer, address, rep and date', () => {
    expect(drawingTitle({ first_name: 'Nina', last_name: 'DeWalt', address: '14 Channing Ave' }, 'Tyler Jackson', new Date(2026, 11, 21)))
      .toBe('Drawing - Nina DeWalt - 14 Channing Ave - Tyler Jackson - 12/21/2026');
    expect(drawingTitle({}, '', new Date(2026, 11, 21))).toBe('Drawing - customer - 12/21/2026');
  });
  it('lists numbered marks, then notes, then counts', () => {
    const map = { sections: [], counts: ['3 piers'], marks: [
      { n: 1, kind: 'damage', label: 'Damage', color: '#f00', shape: 'pin', letter: '', pts: [], note: 'sill rot', section: '' },
      { n: 0, kind: 'beam', label: 'Beam', color: '#00f', shape: 'line', letter: '', pts: [], note: 'sistered', section: '' },
      { n: 0, kind: 'text', label: '', color: '#000', shape: 'text', letter: '', pts: [], note: 'just text', section: '' },
    ] } as unknown as CrewMap;
    expect(legendLines(map).map(l => l.text)).toEqual(['1. Damage: sill rot', 'Beam: sistered', 'On this drawing: 3 piers']);
  });
  it('wraps long lines at spaces', () => {
    expect(wrap('aa bb cc dd', s => s.length <= 5)).toEqual(['aa bb', 'cc dd']);
  });
});
