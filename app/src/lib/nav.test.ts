import { describe, expect, it } from 'vitest';
import { splitForPhone, startView, tabsFor } from './nav';

describe('nav', () => {
  it('gives reps Schedule, Proposal and Open only', () => {
    expect(tabsFor('rep').map(t => t.view)).toEqual(['schedule', 'proposal', 'open']);
  });
  it('gives admins every tab, Prices last', () => {
    expect(tabsFor('admin').map(t => t.view)).toEqual(['schedule', 'proposal', 'open', 'board', 'sales', 'jobs', 'closeout', 'wdis', 'margin', 'prices']);
  });
  it('keeps prices from the office', () => {
    expect(tabsFor('office').some(t => t.view === 'prices')).toBe(false);
  });
  it('adds Owners last only for owners, never by role', () => {
    expect(tabsFor('admin').some(t => t.view === 'owners')).toBe(false);
    expect(tabsFor('admin', true).map(t => t.view).slice(-1)[0]).toBe('owners');
    expect(startView('admin', 'owners')).toBe('proposal');
    expect(startView('admin', 'owners', true)).toBe('owners');
  });
  it('treats an unknown role as a rep', () => {
    expect(tabsFor('')).toEqual(tabsFor('rep'));
  });
  it('puts tabs past five under More', () => {
    const s = splitForPhone(tabsFor('admin'));
    expect(s.bar.map(t => t.view)).toEqual(['schedule', 'proposal', 'open', 'board']);
    expect(s.more.map(t => t.view)).toEqual(['sales', 'jobs', 'closeout', 'wdis', 'margin', 'prices']);
    expect(splitForPhone(tabsFor('rep')).more).toEqual([]);
  });
  it('opens reps on Schedule, others on Proposal, and keeps a saved tab they can use', () => {
    expect(startView('rep', null)).toBe('schedule');
    expect(startView('admin', null)).toBe('proposal');
    expect(startView('admin', 'jobs')).toBe('jobs');
    expect(startView('rep', 'prices')).toBe('schedule');
  });
});
