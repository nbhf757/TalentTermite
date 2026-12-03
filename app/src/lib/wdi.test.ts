import { describe, expect, it } from 'vitest';
import { defaultBucket, emptyWdi, listingFindings, readingsFromAnswers, readingsText, wdiProblems, wdiSteps, type Wdi } from './wdi';

const cust = { last_name: 'Seller', address: '1 Main St' };
const ready = (): Wdi => {
  const w = emptyWdi();
  Object.assign(w, { on: true, kind: 'buyer', orderedBy: 'buyer', license: '179608', sig: 'data:image/png;base64,AAAA' });
  w.npma.visible = false; w.npma.noAction.on = true;
  Object.assign(w.moisture, { fungi: false, excessive: false, damaged: false, obstructed: false });
  return w;
};

describe('wdiSteps', () => {
  it('buyer side is forms only', () => expect(wdiSteps('buyer')).toEqual(['Customer', 'NPMA-33', 'Moisture', 'Report']));
  it('pre-listing adds the 27-point and pricing', () => expect(wdiSteps('prelisting')).toEqual(['Customer', 'Drawing', 'Inspection', 'NPMA-33', 'Moisture', 'Work', 'Report']));
});

describe('wdiProblems', () => {
  it('passes a complete clean inspection', () => expect(wdiProblems(ready(), cust)).toEqual([]));
  it('needs a reason for a fee other than $110', () => {
    const w = ready(); w.fee = '90';
    expect(wdiProblems(w, cust)).toEqual(['Say why the fee is not $110 (for example Corry discount).']);
    w.feeNote = 'Corry discount'; expect(wdiProblems(w, cust)).toEqual([]);
  });
  it('box B needs what was seen, and no-action needs an explanation', () => {
    const w = ready(); w.npma.visible = true;
    const p = wdiProblems(w, cust);
    expect(p).toContain('NPMA-33 Section II: check what was seen under B (1, 2 or 3).');
    expect(p).toContain('NPMA-33 Section III: explain why no action is recommended when box B is checked.');
  });
  it('needs the signature and license', () => {
    const w = ready(); w.sig = null; w.license = '';
    expect(wdiProblems(w, cust)).toEqual(['Enter your inspector license number.', 'Sign as the inspector.']);
  });
  it('obstructed areas need comments', () => {
    const w = ready(); w.moisture.obstructed = true;
    expect(wdiProblems(w, cust)).toEqual(['Moisture form: describe the obstructed areas under comments.']);
  });
});

describe('listingFindings', () => {
  it('sorts findings into the three sections', () => {
    const w = ready(); w.kind = 'prelisting';
    w.npma.visible = true; w.npma.evidence = { on: true, text: 'Shelter tubes, back left corner' };
    w.moisture.fungi = true; w.moisture.readingHigh = '18';
    w.listing.hvac = 'Duct sweating\n';
    const f = listingFindings(w, {
      crawl_standing_water: { value: 'Yes', note: 'Under the kitchen' }, crawl_vapor_barrier: { value: 'Needs Attention' },
      attic_rodents: { value: 'Yes' }, ext_gutters_clear: { value: 'No' },
    });
    expect(f.must).toEqual([
      'Evidence of wood destroying insects: Shelter tubes, back left corner',
      'Wood destroying fungi below the first floor',
      'Standing water in the crawl space: Under the kitchen',
    ]);
    expect(f.borderline).toEqual(['Wood moisture readings up to 18%, close to the 20% level', 'Vapor barrier needs attention']);
    expect(f.home).toEqual(['Signs of rodents (rodents)', 'Gutters are full of debris', 'Possible HVAC issue: Duct sweating']);
  });
  it('readings under 16% are not borderline', () => {
    const w = ready(); w.moisture.readingHigh = '14';
    expect(listingFindings(w, {}).borderline).toEqual([]);
  });
});

describe('moisture readings', () => {
  it('takes the range from the 27-point', () => expect(readingsFromAnswers({ crawl_moisture_fr: { value: '13.7' }, crawl_moisture_fl: { value: 'N/A' }, crawl_moisture_rr: { value: '16.8' } })).toEqual({ low: '13.7', high: '16.8' }));
  it('writes the comments line', () => {
    const w = ready(); w.moisture.readingLow = '13.7'; w.moisture.readingHigh = '16.8';
    expect(readingsText(w.moisture)).toBe('Moisture readings range from 13.7% to 16.8%.');
  });
});

describe('defaultBucket', () => {
  it('termite and wood repair must be fixed; moisture is borderline; the rest is home-inspector', () => {
    expect(defaultBucket({ section: 'pest', name: 'Termidor HE Termite Treatment' })).toBe('must');
    expect(defaultBucket({ section: 'foundation', name: 'Floor Joist' })).toBe('must');
    expect(defaultBucket({ section: 'moisture', name: 'Dehumidifier (with electrician)' })).toBe('borderline');
    expect(defaultBucket({ section: 'moisture', name: 'Screen Crawl Vents' })).toBe('home');
    expect(defaultBucket({ section: 'recurring', name: 'Talent Plus' })).toBe('home');
  });
});
