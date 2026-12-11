import { describe, expect, it } from 'vitest';
import { autoStage, bomOf, blockers, checksFor, daysInStage, nextStage } from './jobBoard';

const all = { financing: true, deposit: true, permit: true, materials: true };
const none = { financing: false, deposit: false, permit: false, materials: false };

describe('job board', () => {
  it('lists only the checks a job needs', () => {
    expect(checksFor(none)).toEqual([]);
    expect(checksFor({ ...none, materials: true })).toEqual(['materials_ordered', 'materials_received']);
    expect(checksFor(all)).toHaveLength(5);
  });
  it('reports blockers until every needed check is done', () => {
    expect(blockers(all, { financing: true })).toEqual(['Deposit received', 'Permit in hand', 'Materials ordered', 'Materials received']);
    expect(blockers({ ...none, deposit: true }, { deposit: true })).toEqual([]);
  });
  it('will not schedule a job that is not ready', () => {
    expect(nextStage({ stage: 'ready', scheduled_date: null }, all, {}).stage).toBeNull();
    expect(nextStage({ stage: 'ready', scheduled_date: null }, none, {}).stage).toBe('scheduled');
  });
  it('needs a date before in progress, and close-out moves to closed', () => {
    expect(nextStage({ stage: 'scheduled', scheduled_date: null }, none, {}).why).toMatch(/date/);
    expect(nextStage({ stage: 'scheduled', scheduled_date: '2026-12-20' }, none, {}).stage).toBe('in_progress');
    expect(nextStage({ stage: 'in_progress', scheduled_date: '2026-12-20' }, none, {}).stage).toBeNull();
    expect(nextStage({ stage: 'closed', scheduled_date: '2026-12-20' }, none, {}).stage).toBe('costed');
    expect(nextStage({ stage: 'costed', scheduled_date: null }, none, {}).stage).toBeNull();
  });
  it('moves forward automatically but never back', () => {
    expect(autoStage('sold', { ...none, materials: true }, { materials_ordered: true })).toBe('materials');
    expect(autoStage('materials', { ...none, materials: true }, { materials_ordered: true, materials_received: true })).toBe('ready');
    expect(autoStage('scheduled', all, {})).toBe('scheduled');
    expect(autoStage('sold', none, {})).toBe('ready');
  });
  it('counts whole days in the current stage', () => {
    expect(daysInStage({ stage: 'sold', stage_times: { sold: '2026-12-01T12:00:00Z' } }, new Date('2026-12-04T13:00:00Z'))).toBe(3);
    expect(daysInStage({ stage: 'ready', stage_times: {} })).toBeNull();
  });
});

describe('bomOf', () => {
  it('reads the saved materials list and drops empty rows', () => {
    const b = bomOf({ rows: [{ material: 'Seam tape', unit: 'roll', order: 1, need: 0.84, for_items: ['Vapor Barrier (10 mil), taped seams'], supplier: 'Walder', draft: true, cost: 20 },
      { material: 'Nothing', unit: 'each', order: 0 }], no_recipe: [], est_cost: 20, has_draft: true });
    expect(b?.rows).toHaveLength(1);
    expect(b?.rows[0]).toMatchObject({ material: 'Seam tape', order: 1, draft: true, cost: 20 });
    expect(b?.has_draft).toBe(true);
  });
  it('is undefined when there is no list', () => {
    expect(bomOf(null)).toBeUndefined();
    expect(bomOf({ rows: [], no_recipe: [] })).toBeUndefined();
  });
});
