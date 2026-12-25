import { describe, expect, it } from 'vitest';
import { arrivalGrade, asManager, dayGrade, leftGrade, callbackStats, clock, doorRows, materialLogging, materialTotals, ranges, repeatIssues, todayStatus, weekdays, type ServiceData } from './service';

const base: ServiceData = {
  from: '2026-12-14', to: '2026-12-16', today: '2026-12-16', admin: false, materials_since: '2026-12-16',
  rules: { ontime_target: '08:30', ontime_grace: 15, late_after_window_min: 0 }, gps_synced: null,
  doors: [
    { day: '2026-12-14', who: 'Vanguard', kind: 'crew', appts: 5, left_at: '07:59', first_arrive: '08:25', has_gps: true },
    { day: '2026-12-15', who: 'Vanguard', kind: 'crew', appts: 7, left_at: '08:11', first_arrive: '08:55', has_gps: true },
    { day: '2026-12-16', who: 'Vanguard', kind: 'crew', appts: 5, left_at: '08:05', has_gps: true },
    { day: '2026-12-14', who: 'Dylan Wright', kind: 'pest', appts: 12, left_at: '07:30', first_arrive: '08:40', has_gps: true },
    { day: '2026-12-16', who: 'Dylan Wright', kind: 'pest', appts: 12, has_gps: false },
  ],
  windows: [], late: [],
  callbacks: [
    { id: '1', day: '2026-12-14', type: 'Reservice- Service Quality Assurance', ran_by: 'Vanguard', owner: 'Damage Control', cause: 'Workmanship: missed or incomplete work' },
    { id: '2', day: '2026-12-15', type: 'Reservice- Moisture', ran_by: 'Damage Control', owner: 'Damage Control' },
    { id: '3', day: '2026-12-15', type: 'Reservice- Pest', ran_by: 'Pest' },
  ],
  jobs_done: { Vanguard: 6, 'Damage Control': 4, Pest: 50 },
  materials: {
    by_crew: [{ crew: 'Vanguard', done: 4, logged: 3 }, { crew: 'Damage Control', done: 0, logged: 0 }],
    unlogged: [],
    used: [
      { crew: 'Vanguard', material: '6 mil vapor barrier', unit: 'roll', qty: 3, uncosted: false, visits: 1, planned: 2 },
      { crew: 'Damage Control', material: '6 mil vapor barrier', unit: 'roll', qty: 1, uncosted: false, visits: 1, planned: 1 },
      { crew: 'Damage Control', material: 'Fungicide jug', unit: 'ea', qty: 2, uncosted: true, visits: 1 },
    ],
    planned_only: [{ crew: 'Vanguard', material: 'Tape', unit: 'roll', planned: 2 }],
  },
};

describe('service view', () => {
  it('formats clock times', () => {
    expect(clock('08:30')).toBe('8:30a');
    expect(clock('13:05')).toBe('1:05p');
    expect(clock(undefined)).toBe('–');
  });
  it('grades first-job arrival against the target and grace', () => {
    expect(arrivalGrade('08:30', '08:30', 15)).toBe('ok');
    expect(arrivalGrade('08:45', '08:30', 15)).toBe('close');
    expect(arrivalGrade('08:46', '08:30', 15)).toBe('late');
    expect(arrivalGrade(undefined, '08:30', 15)).toBe('none');
  });
  it('lists weekdays only', () => {
    expect(weekdays('2026-12-11', '2026-12-15')).toEqual(['2026-12-11', '2026-12-14', '2026-12-15']);
  });
  it('builds one row per crew/tech, crews first, with on-time and average drive', () => {
    const rows = doorRows(base);
    expect(rows.map(r => r.who)).toEqual(['Vanguard', 'Dylan Wright']);
    const v = rows[0];
    expect(v.graded).toBe(2);
    expect(v.onTime).toBe(1);
    expect(v.avgDrive).toBe(35); // (26 + 44) / 2
    expect(rows[1].onTime).toBe(0);
  });
  it("shows today's status: rolling when the truck left but isn't at a job yet", () => {
    const t = todayStatus(base);
    expect(t.find(x => x.who === 'Vanguard')?.state).toBe('rolling');
    expect(t.find(x => x.who === 'Dylan Wright')?.state).toBe('waiting');
  });
  it('counts callbacks by cause and original crew, per 100 jobs split crew vs pest', () => {
    const s = callbackStats(base);
    expect(s.total).toBe(3);
    expect(s.untagged).toBe(2);
    expect(s.byCause[0]).toEqual(['Needs a cause', 2]);
    expect(s.byOwner).toContainEqual(['Damage Control', 2]);
    expect(s.byOwner).toContainEqual(['Pest techs', 1]);
    expect(s.crew).toEqual({ callbacks: 2, jobs: 10, per100: 20 });
    expect(s.pest.per100).toBe(2);
  });
  it('rolls up material logging and used vs planned, typed-in items first', () => {
    expect(materialLogging(base)).toEqual({ done: 4, logged: 3, pct: 75 });
    const t = materialTotals(base);
    expect(t[0].material).toBe('Fungicide jug');
    const vb = t.find(x => x.material === '6 mil vapor barrier')!;
    expect(vb.qty).toBe(4);
    expect(vb.planned).toBe(3);
    expect(vb.diff).toBe(1);
    expect(t.find(x => x.material === 'Tape')?.diff).toBe(-2);
  });
  it('makes this week / last week / 30 day ranges', () => {
    const r = ranges('2026-12-16');
    expect(r.week).toMatchObject({ from: '2026-12-14', to: '2026-12-16' });
    expect(r.last).toMatchObject({ from: '2026-12-07', to: '2026-12-11' });
    expect(r.d30.from).toBe('2026-11-17');
  });
});

describe('suggested causes', () => {
  it('counts untagged callbacks by suggestion and lists high-confidence ones to accept', () => {
    const d = { ...base, callbacks: [
      ...base.callbacks,
      { id: '4', day: '2026-12-15', type: 'Reservice- QA', ran_by: 'Damage Control', suggested: 'Workmanship: missed or incomplete work', suggested_conf: 'high' as const },
      { id: '5', day: '2026-12-15', type: 'Reservice- QA', ran_by: 'Damage Control', suggested: 'Pest pressure, not our miss', suggested_conf: 'low' as const },
      { id: '6', day: '2026-12-15', type: 'Reservice- QA', ran_by: 'Damage Control', cause: 'Other', suggested: 'Other', suggested_conf: 'high' as const },
    ] };
    const s = callbackStats(d);
    expect(s.bySuggested).toEqual([['Workmanship', 1], ['Pest pressure', 1]]);
    expect(s.toAccept.map(c => c.id)).toEqual(['4']);
  });
  it('offers a 90 day range', () => {
    expect(ranges('2026-12-15').d90.from).toBe('2026-09-17');
  });
});

describe('what keeps coming back (Nathan 2026-12-24)', () => {
  it('counts the same repair twice or more, by original crew, only for causes that are ours', () => {
    const W = 'Workmanship: missed or incomplete work';
    const cb = (id: string, x: Partial<ServiceData['callbacks'][number]>) => ({ id, day: '2026-12-15', type: 'Reservice- QA', ran_by: 'Vanguard', owner: 'Vanguard', issue: 'Vapor barrier', ...x });
    const r = repeatIssues({ ...base, callbacks: [
      cb('1', { suggested: W }), cb('2', { cause: W, suggested: 'Other' }), cb('3', { suggested: W, owner: 'Damage Control' }),
      cb('4', { suggested: W, cause: 'Other' }),                          // Ian said it wasn't ours: out
      cb('5', { suggested: 'Pest pressure, not our miss' }),
      cb('6', { suggested: W, issue: 'Crawl door' }),                      // only once
      cb('7', { suggested: W, issue: 'Something else' }), cb('8', { suggested: W, issue: 'Something else' }),
    ] });
    expect(r).toEqual([{ issue: 'Vapor barrier', total: 3, confirmed: 1, crews: [['Vanguard', 2], ['Damage Control', 1]] }]);
  });
});

describe('out by 8:00 + first job by 9:00 (Nathan 2026-12-16)', () => {
  const r = { ontime_target: '09:00', ontime_grace: 0, late_after_window_min: 0, leave_by: '08:00' };
  it('grades crews on both checks and pest techs on arrival only', () => {
    expect(dayGrade({ kind: 'crew', left_at: '07:58', first_arrive: '08:50' }, r)).toBe('ok');
    expect(dayGrade({ kind: 'crew', left_at: '08:10', first_arrive: '08:55' }, r)).toBe('close');
    expect(dayGrade({ kind: 'crew', left_at: '07:50', first_arrive: '09:10' }, r)).toBe('close');
    expect(dayGrade({ kind: 'crew', left_at: '08:12', first_arrive: '09:20' }, r)).toBe('late');
    expect(dayGrade({ kind: 'crew', first_arrive: '08:40' }, r)).toBe('ok');
    expect(dayGrade({ kind: 'pest', left_at: '08:30', first_arrive: '08:58' }, r)).toBe('ok');
    expect(dayGrade({ kind: 'crew', left_at: '07:50' }, r)).toBe('none');
    expect(leftGrade({ kind: 'crew', left_at: '08:01' }, r)).toBe(false);
    expect(leftGrade({ kind: 'pest', left_at: '08:30' }, r)).toBeNull();
  });
});

describe('see it as Ian', () => {
  it('drops admin and material costs, keeps everything else', () => {
    const d = { ...base, admin: true, materials: { ...base.materials, used: [{ crew: 'Vanguard', material: 'Block', unit: 'ea', qty: 4, cost: 12, uncosted: false, visits: 1 }] } } as ServiceData;
    const v = asManager(d);
    expect(v.admin).toBe(false);
    expect(v.materials.used[0].cost).toBeUndefined();
    expect(v.materials.used[0].qty).toBe(4);
    expect(v.callbacks).toBe(d.callbacks);
  });
});
