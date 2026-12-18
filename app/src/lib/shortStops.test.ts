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
  it('reads GPS against the limit and says why there is no GPS', () => {
    expect(gpsNote({ gps_min: null }, 15)).toBe('no GPS match');
    expect(gpsNote({ gps_min: 22, gps_status: 'match' }, 15)).toContain('logging issue');
    expect(gpsNote({ gps_min: '6', gps_status: 'match' }, 15)).toContain('short on GPS too');
    expect(gpsNote({ gps_min: null, gps_status: 'not_parked' }, 15)).toContain('not parked here');
    expect(gpsNote({ gps_min: null, gps_status: 'no_data' }, 15)).toContain("can't check");
    expect(gpsNote({ gps_min: null, gps_status: 'no_truck', other_truck: 'F-350', other_min: 20 }, 15)).toContain('F-350 was parked there 20 min');
  });
});
