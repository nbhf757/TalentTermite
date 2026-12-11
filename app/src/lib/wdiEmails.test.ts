import { describe, expect, it } from 'vitest';
import { hasFindings, pickTemplate, tmrBody } from '../../../supabase/functions/submit-wdi/emails';
import { emptyWdi } from './wdi';

const base = () => { const w = emptyWdi(); Object.assign(w.moisture, { fungi: false, excessive: false, damaged: false, obstructed: false }); return w; };

describe('buyer-side office email (Nathan 2026-12-11)', () => {
  it('clear when nothing needs attention', () => {
    const w = base();
    expect(hasFindings(w.npma, w.moisture)).toBe(false);
    expect(pickTemplate(w.npma, w.moisture, { sentricon: true })).toBe('clear');
  });
  it('findings when treatment is recommended or Talent corrects damage', () => {
    const w = base(); w.npma.recommend = { on: true, text: 'subterranean termites' };
    expect(pickTemplate(w.npma, w.moisture, { sentricon: false })).toBe('proposal');
    expect(pickTemplate(w.npma, w.moisture, { sentricon: true })).toBe('sentricon');
    const m = base(); m.moisture.damaged = true; m.moisture.correction = 'this';
    expect(hasFindings(m.npma, m.moisture)).toBe(true);
    m.moisture.correction = 'not';
    expect(hasFindings(m.npma, m.moisture)).toBe(false);
  });
  it('condo drops the warranty on clear', () => {
    expect(tmrBody('clear', { condo: false, sentricon: false, blocksRepairs: false })).toContain('FREE 1-YEAR Termite Warranty');
    expect(tmrBody('clear', { condo: true, sentricon: false, blocksRepairs: false })).not.toContain('Warranty');
  });
  it('obstruction notice only on findings', () => {
    expect(tmrBody('proposal', { condo: false, sentricon: false, blocksRepairs: true })).toContain('OBSTRUCTION OF REPAIRS');
    expect(tmrBody('clear', { condo: false, sentricon: false, blocksRepairs: true })).not.toContain('OBSTRUCTION');
    const sen = tmrBody('sentricon', { condo: false, sentricon: true, blocksRepairs: false });
    expect(sen).toContain('Sentricon Buyer/Seller Activation form');
    expect(sen).not.toContain('FINDINGS THAT REQUIRE');
    expect(tmrBody('proposal', { condo: false, sentricon: false, blocksRepairs: true })).toContain('prior to repairs being scheduled');
  });
});
