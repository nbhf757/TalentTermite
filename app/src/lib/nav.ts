// The app's main tabs and who sees each (Nathan 2026-12-10, layout borrowed from Heartwood Stringline).
// On a phone the tabs are a bar at the bottom; past five, the rest go under More.

export type View = 'schedule' | 'proposal' | 'open' | 'board' | 'sales' | 'jobs' | 'closeout' | 'wdis' | 'margin' | 'prices' | 'owners';
export type Tab = { view: View; label: string; icon: string };

const ALL: (Tab & { roles: string[] })[] = [
  { view: 'schedule', label: 'Schedule', icon: '📅', roles: ['admin', 'manager', 'office', 'rep'] },
  { view: 'proposal', label: 'Proposal', icon: '📝', roles: ['admin', 'manager', 'office', 'rep'] },
  { view: 'open', label: 'Open', icon: '📂', roles: ['admin', 'manager', 'office', 'rep'] },
  { view: 'board', label: 'Board', icon: '📊', roles: ['admin', 'manager', 'office'] },
  { view: 'sales', label: 'Sales', icon: '🏆', roles: ['admin', 'manager'] },
  { view: 'jobs', label: 'Jobs', icon: '🔨', roles: ['admin', 'manager', 'office'] },
  { view: 'closeout', label: 'Close out', icon: '✅', roles: ['admin', 'manager', 'office'] },
  { view: 'wdis', label: 'WDIs', icon: '🐜', roles: ['admin', 'manager', 'office'] },
  { view: 'margin', label: 'Margin', icon: '💰', roles: ['admin'] },
  { view: 'prices', label: 'Prices', icon: '💲', roles: ['admin'] },
];
// Owners tab (Nathan 2026-12-14): profit, cash and distributions. Not tied to a role: John is an admin and must not see it.
// Shown only when the database says this login is an owner (public.owners); the data itself is locked the same way.
const OWNERS: Tab = { view: 'owners', label: 'Owners', icon: '🔒' };

/** The tabs this role can use, in order. An unknown role gets the rep's tabs. */
export function tabsFor(role: string, owner = false): Tab[] {
  const r = ALL.some(t => t.roles.includes(role)) ? role : 'rep';
  const tabs = ALL.filter(t => t.roles.includes(r)).map(({ view, label, icon }) => ({ view, label, icon }));
  return owner ? [...tabs, OWNERS] : tabs;
}

/** Phone bottom bar: up to 5 tabs; with more, the first 4 plus More (the rest). */
export function splitForPhone(tabs: Tab[]): { bar: Tab[]; more: Tab[] } {
  return tabs.length <= 5 ? { bar: tabs, more: [] } : { bar: tabs.slice(0, 4), more: tabs.slice(4) };
}

/** Where the app opens: the tab you were on (this browser session), else Schedule for reps and Proposal for everyone else. */
export function startView(role: string, saved: string | null, owner = false): View {
  const tabs = tabsFor(role, owner);
  if (saved && tabs.some(t => t.view === saved)) return saved as View;
  return role === 'rep' ? 'schedule' : 'proposal';
}
