import { describe, expect, it } from 'vitest';
import { addRow, bump, hasPlan, planRows, setQty, sheetItems, startRows, summary, toSave, type VisitMaterials } from './crewMaterials';
import { crewLogLow, type MarginJob } from './jobMargin';

const lum = { id: 'lum', name: '2 x 10 x 16 treated lumber', unit: 'each' };
const scr = { id: 'scr', name: 'Structural screws, box of 50', unit: 'box' };
const vb = { id: 'vb', name: '10 mil vapor barrier, 12 x 100 ft roll (1,200 sq ft)', unit: 'roll' };
const job = (p: Partial<VisitMaterials> = {}): VisitMaterials => ({
  items: [
    { item: 'Beam Install', materials: [{ ...lum, planned: 6 }, { ...scr, planned: 2 }] },
    { item: 'Install Vapor Barrier -10 Mil', materials: [{ ...vb, planned: null }] },
    { item: 'Crawlspace - Exclusion', materials: [] },
  ],
  logged: [], other_days: [], catalog: [lum, scr, vb], ...p,
});

describe('startRows', () => {
  it('prefills each planned material with the plan; unsized work starts at 0', () => {
    const rows = startRows(job());
    expect(rows.map(r => [r.item, r.id, r.qty])).toEqual([
      ['Beam Install', 'lum', 6], ['Beam Install', 'scr', 2], ['Install Vapor Barrier -10 Mil', 'vb', 0]]);
  });
  it('takes off what earlier days of the same job logged', () => {
    const rows = startRows(job({ other_days: [{ id: 'lum', qty: 4 }, { id: 'scr', qty: 5 }] }));
    expect(rows.find(r => r.id === 'lum')?.qty).toBe(2);
    expect(rows.find(r => r.id === 'scr')?.qty).toBe(0);
  });
  it('shows what this visit already logged instead of the plan, including extras', () => {
    const rows = startRows(job({ logged: [{ for_item: 'Beam Install', id: 'lum', name: lum.name, unit: 'each', qty: 7 },
      { for_item: 'Crawlspace - Exclusion', id: null, name: 'Hardware cloth', unit: 'roll', qty: 1 }] }));
    expect(rows.find(r => r.id === 'lum')?.qty).toBe(7);
    expect(rows.find(r => r.id === 'scr')?.qty).toBe(0);
    expect(rows.find(r => r.name === 'Hardware cloth')).toMatchObject({ item: 'Crawlspace - Exclusion', qty: 1, id: null });
  });
});

describe('sheet helpers', () => {
  it('lists the job items in order, then anything a log names', () => {
    const d = job({ logged: [{ for_item: null, id: 'scr', name: scr.name, unit: 'box', qty: 1 }] });
    expect(sheetItems(d, startRows(d))).toEqual(['Beam Install', 'Install Vapor Barrier -10 Mil', 'Crawlspace - Exclusion', 'Other work']);
  });
  it('a job with no items still has a place to add materials', () => {
    const d = job({ items: [] });
    expect(sheetItems(d, startRows(d))).toEqual(['Other work']);
    expect(hasPlan(d)).toBe(false);
  });
  it('plan rows are only the planned counts above zero', () => {
    expect(planRows(job()).map(r => [r.id, r.qty])).toEqual([['lum', 6], ['scr', 2]]);
  });
  it('+ / − never go below zero, typed counts round to cents', () => {
    let rows = startRows(job());
    const k = rows[1].key;
    rows = bump(rows, k, -1); rows = bump(rows, k, -1); rows = bump(rows, k, -1);
    expect(rows[1].qty).toBe(0);
    expect(setQty(rows, k, 2.456)[1].qty).toBe(2.46);
    expect(setQty(rows, k, NaN)[1].qty).toBe(0);
  });
  it('adding the same material under the same item adds to its count', () => {
    let rows = startRows(job());
    rows = addRow(rows, 'Beam Install', lum, 2);
    expect(rows.filter(r => r.id === 'lum')).toHaveLength(1);
    expect(rows.find(r => r.id === 'lum')?.qty).toBe(8);
    rows = addRow(rows, 'Crawlspace - Exclusion', { id: null, name: ' Hardware cloth ', unit: 'roll' }, 1);
    expect(rows[rows.length - 1]).toMatchObject({ name: 'Hardware cloth', item: 'Crawlspace - Exclusion', qty: 1 });
  });
  it('saves only counts above zero, and Other work with no item', () => {
    const rows = addRow(startRows(job()), 'Other work', { id: null, name: 'Concrete block', unit: 'each' }, 12);
    expect(toSave(rows)).toEqual([
      { for_item: 'Beam Install', id: 'lum', name: lum.name, unit: 'each', qty: 6 },
      { for_item: 'Beam Install', id: 'scr', name: scr.name, unit: 'box', qty: 2 },
      { for_item: null, id: null, name: 'Concrete block', unit: 'each', qty: 12 }]);
  });
  it('summary is short', () => {
    expect(summary([])).toBe('Nothing used');
    expect(summary([{ for_item: null, id: 'scr', name: scr.name, unit: 'box', qty: 2 }])).toBe('2 Structural screws');
    const four = [1, 2, 3, 4].map(q => ({ for_item: null, id: null, name: `M${q}`, unit: 'each', qty: q }));
    expect(summary(four)).toBe('1 M1, 2 M2, 3 M3 +1 more');
  });
});

describe('crewLogLow', () => {
  const j = (p: Partial<MarginJob>) => ({ revenue: 10000, material_pct: 20, materials_source: 'crew', material_cost: 300, ...p }) as MarginJob;
  it('flags a crew log under half the job-type estimate', () => expect(crewLogLow(j({}))).toBe(true));
  it('not when the log is near the estimate', () => expect(crewLogLow(j({ material_cost: 1500 }))).toBe(false));
  it('only for crew-logged jobs', () => expect(crewLogLow(j({ materials_source: 'app' }))).toBe(false));
});
