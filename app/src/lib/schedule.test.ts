import { describe, expect, it } from 'vitest';
import { byDay, clock, type Appointment } from './schedule';
import { emptyCustomer } from '../screens/CustomerScreen';

const a = (date: string, start: string, id = `${date}${start}`): Appointment => ({
  appointment_id: id, date, start, end: '', time_window: '', status: 'pending', type: 'Foundation inspection', notes: '', customer: emptyCustomer(),
});

describe('schedule', () => {
  it('shows times as a clock', () => {
    expect(clock('08:30:00')).toBe('8:30 AM');
    expect(clock('13:05:00')).toBe('1:05 PM');
    expect(clock('00:00:00')).toBe('12:00 AM');
    expect(clock('')).toBe('');
  });
  it('groups by day in time order with Today and Tomorrow', () => {
    const g = byDay([a('2026-12-11', '09:00:00'), a('2026-12-10', '14:00:00'), a('2026-12-10', '08:00:00'), a('2026-12-12', '10:00:00')], '2026-12-10');
    expect(g.map(d => d.label)).toEqual(['Today', 'Tomorrow', 'Sat, Dec 12']);
    expect(g[0].items.map(x => x.start)).toEqual(['08:00:00', '14:00:00']);
  });
});
