import { describe, expect, it } from 'vitest';
import { digestEmail, gpsNote } from '../../../supabase/functions/short-stops-digest/email';

describe('short-stop digest email', () => {
  it('groups by person, shows FR and GPS minutes, and signs it', () => {
    const m = digestEmail('2026-12-14', 15, [
      { tech: 'Corey Mallard', crew: 'Pest', customer: 'Smith', address: '1 Main St', type_name: 'Mosquito', time_in: '2026-12-14T13:05:00', fr_min: '9', gps_min: '17' },
      { tech: 'Corey Mallard', crew: 'Pest', customer: 'Jones', address: '2 Main St', type_name: 'Talent Plus', time_in: '2026-12-14T09:40:00', fr_min: '6', gps_min: '7' },
      { tech: 'Cody Weagly', crew: 'WDI', customer: 'Lee', address: '3 Oak', type_name: 'Annual Inspection', time_in: null, fr_min: 1, gps_min: null },
    ]);
    expect(m.subject).toBe('3 stops under 15 min today (Monday, Dec 14)');
    expect(m.html).toContain('Corey Mallard');
    expect(m.html).toContain('1:05 PM');
    expect(m.html).toContain('1 was short on truck GPS too');
    expect(m.html.indexOf('Corey Mallard')).toBeLessThan(m.html.indexOf('Cody Weagly'));
    expect(m.html).toContain('Sent by Claude for Nathan');
  });
  it('reads GPS against the limit', () => {
    expect(gpsNote(null, 15)).toBe('no GPS match');
    expect(gpsNote(22, 15)).toContain('logging issue');
    expect(gpsNote(6, 15)).toContain('short on GPS too');
  });
});
