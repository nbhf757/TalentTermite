import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clean, latestVisit, POINTS, PROMPT, readUrls, TESTERS as SERVER_TESTERS } from '../../../supabase/functions/photo-inspection/read';
import { ALL_POINTS, optionsFor, type Answers } from './inspection';
import { checkFor, conflicts, homeKey, isTester, openConflicts, takeAnswer, TESTERS, type PhotoCheck } from './photoInspection';

const shot = (id: string) => ({ id, thumb: `t${id}`, web: `w${id}` });
const check = (p: Partial<PhotoCheck>): PhotoCheck => ({ address: homeKey('8 Oak St', 'Norfolk'), at: '', project: { id: '1', name: '8 Oak St', url: null }, day: '2026-12-18', taken: 3, read: 3, answers: [], meters: [], look: [], ...p });
const draft = (key: string, value: string) => ({ key, value, sure: true, why: 'Seen.', photos: [shot('1')] });
const label = (k: string) => k;

describe('what photos may answer', () => {
  it('uses only the form\'s own keys and answers, and never termites, smell, ventilation or moisture', () => {
    for (const [k, p] of Object.entries(POINTS)) {
      const pt = ALL_POINTS.find(x => x.key === k)!;
      for (const o of p.options) expect(optionsFor(pt)).toContain(o);
      expect(k).not.toMatch(/termite|musty|ventilation|moisture/);
      expect(PROMPT).toContain(k);
    }
  });
  it('drops answers that are unknown, not allowed, repeated, or have no real photo', () => {
    const r = clean({
      answers: [
        { key: 'crawl_damaged_wood', value: 'Yes', sure: true, why: 'Rot', photos: [2, 2, 9] },
        { key: 'crawl_damaged_wood', value: 'No', sure: true, why: '', photos: [1] },
        { key: 'crawl_termites', value: 'Yes', sure: true, why: '', photos: [1] },
        { key: 'crawl_fungus', value: 'Good', sure: true, why: '', photos: [1] },
        { key: 'crawl_rodents', value: 'Yes', sure: true, why: '', photos: [0, 7] },
        { key: 'constructor', value: 'Yes', sure: true, why: '', photos: [1] },
      ],
      meters: [{ value: 19.2, photo: 1 }, { value: 250, photo: 1 }, { value: 12, photo: 5 }],
      look: [{ kind: 'termites', what: 'Mud tube', photos: [2] }, { kind: 'other', what: 'x', photos: [] }],
    }, [shot('a'), shot('b')]);
    expect(r.answers.map(a => [a.key, a.value, a.photos.map(p => p.id)])).toEqual([['crawl_damaged_wood', 'Yes', ['b']]]);
    expect(r.meters).toEqual([{ value: 19.2, photo: shot('a') }]);
    expect(r.look.map(l => l.what)).toEqual(['Mud tube']);
    expect(clean(null, [])).toEqual({ answers: [], meters: [], look: [] });
  });
  it('reads only the latest visit, by Virginia day, oldest first', () => {
    const at = (id: string, iso: string) => ({ id, captured_at: Date.parse(iso) / 1000 });
    const v = latestVisit([at('old', '2024-10-01T15:00:00Z'), at('eve', '2026-12-19T03:00:00Z'), at('noon', '2026-12-18T17:00:00Z')]);
    expect(v.day).toBe('2026-12-18');
    expect(v.photos.map(p => p.id)).toEqual(['noon', 'eve']);
    expect(latestVisit([]).photos).toEqual([]);
  });
  it('asks CompanyCam for 1000px, then falls back to the web size', () => {
    expect(readUrls({ id: 1, captured_at: 1, uris: [{ type: 'original', uri: 'https://x/a.jpeg?d=4032x4032' }, { type: 'web', uri: 'https://x/a.jpeg?d=400x400' }] }))
      .toEqual(['https://x/a.jpeg?d=1000x1000', 'https://x/a.jpeg?d=400x400']);
  });
  it('matches addresses exactly like the CompanyCam picker', () => {
    const f = (d: string) => readFileSync(new URL(`../../../supabase/functions/${d}/match.ts`, import.meta.url), 'utf8');
    expect(f('photo-inspection')).toBe(f('cc-property-photos'));
  });
});

describe('who has it while it is tested', () => {
  it('is John Tessier and Tyler Jackson only, the same on the server', () => {
    expect(SERVER_TESTERS).toEqual(TESTERS);
    expect(['Tyler@TalentTermite.com', 'johntessier@talenttermite.com'].every(isTester)).toBe(true);
    expect(['nathan@talenttermite.com', 'ricky@talenttermite.com', '', undefined].some(isTester)).toBe(false);
  });
});

describe('photos and form disagree', () => {
  const run = (c: PhotoCheck, a: Answers) => conflicts(c, a, label).map(x => x.id);
  it('warns when photos show a problem the form does not (the Gramel St joist)', () => {
    expect(run(check({ answers: [draft('crawl_damaged_wood', 'Yes')] }), { crawl_damaged_wood: { value: 'No' } })).toEqual(['crawl_damaged_wood:No']);
    expect(run(check({ answers: [draft('crawl_vapor_barrier', 'Needs Attention')] }), {})).toEqual(['crawl_vapor_barrier:']);
  });
  it('stays quiet when they agree, when the rep found more, and on encapsulated', () => {
    const c = check({ answers: [draft('crawl_fungus', 'Yes'), draft('crawl_standing_water', 'No'), draft('crawl_vapor_barrier', 'Good'), draft('crawl_encapsulated', 'No')] });
    expect(run(c, { crawl_fungus: { value: 'Yes' }, crawl_standing_water: { value: 'Yes' }, crawl_vapor_barrier: { value: 'Needs Attention' }, crawl_encapsulated: { value: 'Yes' } })).toEqual([]);
  });
  it('checks meter photos against the readings', () => {
    const c = check({ meters: [{ value: 14.3, photo: shot('1') }, { value: 19.2, photo: shot('2') }] });
    expect(run(c, {})).toEqual(['moisture:']);
    expect(run(c, { crawl_moisture_fr: { value: '14.3' } })).toEqual(['moisture:14.3']);
    expect(run(c, { crawl_moisture_fr: { value: '19.2' } })).toEqual([]);
    expect(run(check({ meters: [{ value: 14.3, photo: shot('1') }] }), { crawl_moisture_fr: { value: '15' } })).toEqual([]);
  });
  it('possible termite signs ask until the rep marks termites', () => {
    const c = check({ look: [{ kind: 'termites', what: 'Mud tube', photos: [shot('5')] }] });
    expect(run(c, { crawl_termites: { value: 'No' } })).toEqual(['look:termites:5']);
    expect(run(c, { crawl_termites: { value: 'Yes' } })).toEqual([]);
  });
  it('a confirmed item stays quiet until the answer changes', () => {
    const c = check({ answers: [draft('crawl_rodents', 'Yes')], ok: ['crawl_rodents:No'] });
    expect(openConflicts(c, conflicts(c, { crawl_rodents: { value: 'No' } }, label))).toEqual([]);
    expect(openConflicts(c, conflicts(c, { crawl_rodents: { value: 'N/A' } }, label))).toHaveLength(1);
  });
  it('a check for another home is ignored', () => {
    expect(checkFor(check({}), '8 oak st', ' norfolk')).toBeUndefined();
    expect(checkFor(check({}), '8 Oak St', 'Norfolk')).toBeDefined();
    expect(checkFor(check({}), '9 Oak St', 'Norfolk')).toBeUndefined();
  });
  it('taking an answer keeps the rep\'s note, and starts one for a finding', () => {
    expect(takeAnswer({}, draft('crawl_fungus', 'Yes')).crawl_fungus).toEqual({ value: 'Yes', note: 'Seen.' });
    expect(takeAnswer({ crawl_fungus: { value: 'No', note: 'Mine' } }, draft('crawl_fungus', 'Yes')).crawl_fungus.note).toBe('Mine');
    expect(takeAnswer({}, draft('crawl_standing_water', 'No')).crawl_standing_water.note).toBeUndefined();
  });
});
