import { describe, expect, it } from 'vitest';
import { barTabs, splitForPhone, startView, tabsFor } from './nav';

describe('nav', () => {
  it('gives reps Schedule, Proposal, Open and the crew Board', () => {
    expect(tabsFor('rep').map(t => t.view)).toEqual(['schedule', 'proposal', 'open', 'board']);
    expect(tabsFor('rep', { agentRep: true }).map(t => t.view)).toEqual(['schedule', 'proposal', 'open', 'board', 'agents']);
    expect(tabsFor('office', { agentRep: true }).some(t => t.view === 'agents')).toBe(false);
  });
  it('opens a rep on Calls once the call list is on (Nathan 2026-12-29)', () => {
    expect(tabsFor('rep', { callList: true }).map(t => t.view)).toEqual(['calls', 'schedule', 'proposal', 'open', 'board']);
    expect(startView('rep', null, { callList: true })).toBe('calls');
    expect(startView('rep', null)).toBe('schedule');
    expect(tabsFor('admin', { callList: true, home: true }).slice(0, 2).map(t => t.view)).toEqual(['home', 'calls']);
  });
  it('gives admins every tab, Prices last', () => {
    expect(tabsFor('admin').map(t => t.view)).toEqual(['schedule', 'proposal', 'board', 'crew', 'service', 'sales', 'pest', 'wdis', 'margin', 'prices']);
  });
  it('gives the process map only to listed logins, after WDIs (Nathan 2026-12-25)', () => {
    for (const r of ['admin', 'manager', 'office', 'rep']) expect(tabsFor(r).some(t => t.view === 'map')).toBe(false);
    for (const r of ['admin', 'manager', 'office']) {
      const v = tabsFor(r, { processMap: true }).map(t => t.view);
      expect(v[v.indexOf('wdis') + 1]).toBe('map');
    }
    expect(startView('admin', 'map')).toBe('proposal');
    expect(startView('office', 'map', { processMap: true })).toBe('map');
  });
  it('shows the office the Sales tab (Nathan, for Lindsey)', () => {
    expect(tabsFor('office').some(t => t.view === 'sales')).toBe(true);
  });
  it('moves Open under Sales for everyone but reps', () => {
    expect(tabsFor('office').some(t => t.view === 'open')).toBe(false);
    expect(tabsFor('manager').some(t => t.view === 'open')).toBe(false);
  });
  it('keeps prices from the office', () => {
    expect(tabsFor('office').some(t => t.view === 'prices')).toBe(false);
  });
  it('adds Owners last only for owners, never by role', () => {
    expect(tabsFor('admin').some(t => t.view === 'owners')).toBe(false);
    expect(tabsFor('admin', { owner: true }).map(t => t.view).slice(-1)[0]).toBe('owners');
    expect(startView('admin', 'owners')).toBe('proposal');
    expect(startView('admin', 'owners', { owner: true })).toBe('owners');
  });
  it('keeps Prices out of the tab bar (it has its own top-right button)', () => {
    expect(barTabs(tabsFor('admin')).some(t => t.view === 'prices')).toBe(false);
    expect(barTabs(tabsFor('admin')).map(t => t.view)).toEqual(['schedule', 'proposal', 'board', 'crew', 'service', 'sales', 'pest', 'wdis', 'margin']);
  });
  it('treats an unknown role as a rep', () => {
    expect(tabsFor('')).toEqual(tabsFor('rep'));
  });
  it('puts tabs past five under More', () => {
    const s = splitForPhone(tabsFor('admin'));
    expect(s.bar.map(t => t.view)).toEqual(['schedule', 'proposal', 'board', 'crew']);
    expect(s.more.map(t => t.view)).toEqual(['service', 'sales', 'pest', 'wdis', 'margin', 'prices']);
    expect(splitForPhone(tabsFor('rep')).more).toEqual([]);
  });
  it('gives the home screen first and opens on it only for home users (Nathan 2026-12-16)', () => {
    expect(tabsFor('admin', { home: true, owner: true })[0].view).toBe('home');
    expect(tabsFor('admin', { owner: true }).some(t => t.view === 'home')).toBe(false);
    expect(startView('admin', null, { home: true })).toBe('home');
    expect(startView('admin', null)).toBe('proposal');
    expect(startView('admin', 'home')).toBe('proposal');
  });
  it('opens reps on Schedule, others on Proposal, and keeps a saved tab they can use', () => {
    expect(startView('rep', null)).toBe('schedule');
    expect(startView('admin', null)).toBe('proposal');
    expect(startView('admin', 'wdis')).toBe('wdis');
    expect(startView('admin', 'jobs')).toBe('proposal');
    expect(startView('office', 'open')).toBe('proposal');
    expect(startView('rep', 'prices')).toBe('schedule');
  });
  it('gives crew leads My crew (first for a rep who also leads a crew) and crew logins My crew + Close out', () => {
    expect(tabsFor('rep', { crewLead: true }).map(t => `${t.view}:${t.label}`)).toEqual(['crew:My crew', 'schedule:Schedule', 'proposal:Proposal', 'open:Open', 'board:Board']);
    expect(tabsFor('crew').map(t => `${t.view}:${t.label}`)).toEqual(['crew:My crew']);
    expect(tabsFor('admin').find(t => t.view === 'crew')?.label).toBe('Crews');
    expect(startView('crew', null)).toBe('crew');
  });
});

describe('price editors', () => {
  it('gives an office price editor the Prices tab, and only admins get it by role', () => {
    expect(tabsFor('office').some(t => t.view === 'prices')).toBe(false);
    expect(tabsFor('office', { priceEditor: true }).some(t => t.view === 'prices')).toBe(true);
    expect(tabsFor('admin', { priceEditor: true }).filter(t => t.view === 'prices')).toHaveLength(1);
    expect(tabsFor('crew').some(t => t.view === 'prices')).toBe(false);
  });
});

describe('service tab', () => {
  it('puts Service right after Crews for admins and managers', () => {
    const v = tabsFor('admin').map(t => t.view);
    expect(v.indexOf('service')).toBe(v.indexOf('crew') + 1);
    expect(tabsFor('manager').some(t => t.view === 'service')).toBe(true);
  });
  it('gives an office login Service only when listed as a service manager, first, and opens there', () => {
    expect(tabsFor('office').some(t => t.view === 'service')).toBe(false);
    expect(tabsFor('office', { serviceManager: true })[0].view).toBe('service');
    expect(startView('office', null, { serviceManager: true })).toBe('service');
    expect(startView('office', null)).toBe('proposal');
  });
  it('puts Service after Crews and keeps the usual start for a service manager without start_here (Lindsey)', () => {
    const v = tabsFor('office', { serviceManager: true, serviceFirst: false }).map(t => t.view);
    expect(v.indexOf('service')).toBe(v.indexOf('crew') + 1);
    expect(startView('office', null, { serviceManager: true, serviceFirst: false })).toBe('proposal');
  });
});
