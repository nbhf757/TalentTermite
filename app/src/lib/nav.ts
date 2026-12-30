// The app's main tabs and who sees each (Nathan 2026-12-10, layout borrowed from Heartwood Stringline).
// Jobs and Close out tabs removed (Nathan 2026-12-14): Board covers sold jobs and close-out lives in FieldRoutes.
// On a phone the tabs are a bar at the bottom; past five, the rest go under More.

export type View = 'schedule' | 'proposal' | 'open' | 'board' | 'sales' | 'wdis' | 'margin' | 'prices' | 'owners' | 'crew' | 'pest' | 'service' | 'home' | 'agents' | 'map' | 'calls';
export type Tab = { view: View; label: string; icon: string };

const ALL: (Tab & { roles: string[] })[] = [
  { view: 'schedule', label: 'Schedule', icon: '📅', roles: ['admin', 'manager', 'office', 'rep'] },
  { view: 'proposal', label: 'Proposal', icon: '📝', roles: ['admin', 'manager', 'office', 'rep'] },
  // Office, managers and admins find open proposals under Sales (Nathan 2026-12-14); reps keep their own Open tab.
  { view: 'open', label: 'Open', icon: '📂', roles: ['rep'] },
  // Reps get the crew calendar with names only, no $ (John Tessier feedback 2026-12-28).
  { view: 'board', label: 'Board', icon: '📊', roles: ['admin', 'manager', 'office', 'rep'] },
  { view: 'crew', label: 'Crews', icon: '🎯', roles: ['admin', 'manager', 'office', 'crew'] },
  { view: 'sales', label: 'Sales', icon: '🏆', roles: ['admin', 'manager', 'office'] },
  // Pest techs (Nathan 2026-12-15): full scoreboard, tech leads, any tech's day. Pest techs themselves get one page (App.tsx).
  { view: 'pest', label: 'Pest', icon: '🪲', roles: ['admin', 'manager', 'office'] },
  { view: 'wdis', label: 'WDIs', icon: '🐜', roles: ['admin', 'manager', 'office'] },
  { view: 'margin', label: 'Margin', icon: '💰', roles: ['admin'] },
  { view: 'prices', label: 'Prices', icon: '💲', roles: ['admin'] },
];
// Owners tab (Nathan 2026-12-14): profit, cash and distributions. Not tied to a role: John is an admin and must not see it.
// Shown only when the database says this login is an owner (public.owners); the data itself is locked the same way.
const PRICES: Tab = { view: 'prices', label: 'Prices', icon: '💲' };
const OWNERS: Tab = { view: 'owners', label: 'Owners', icon: '🔒' };
// Service tab (Nathan 2026-12-15, for Ian Shiner): out the door and on time, callback causes, materials used.
// Admins and managers always; anyone else listed in public.service_managers (Ian is an office login). Ian gets it first.
const SERVICE: Tab = { view: 'service', label: 'Service', icon: '🛠️' };
// Home (Nathan 2026-12-16): today's booked revenue, goal dial with pace, sold-not-installed gas tank. Only logins listed in
// public.home_users (Nathan for now) get it, first, and the app opens on it.
const HOME: Tab = { view: 'home', label: 'Home', icon: '⛽' };
// My agents (Nathan 2026-12-18): a rep who also works real estate agents (public.agent_reps, e.g. Jared) keeps his agent list
// as a tab beside the rep tabs. An 'agent' login still gets the agent page alone (App.tsx).
const AGENTS: Tab = { view: 'agents', label: 'My agents', icon: '🤝' };
// Process map (Nathan 2026-12-24, after Heartwood's VSM): where leads and jobs wait, by step. Not tied to a role (Nathan 2026-12-25):
// only logins listed in public.process_map_viewers (John, Lindsey, Nathan, Hunter, Jonathan) get it, after WDIs.
const MAP: Tab = { view: 'map', label: 'Process', icon: '🗺️' };

// Calls (Nathan 2026-12-29): who to call today, for reps, managers and admins once sched_settings call_list is on. A rep's app opens on it.
const CALLS: Tab = { view: 'calls', label: 'Calls', icon: '📞' };

/** Who this login is beyond its role: a crew lead (crew_leads table, e.g. Kyle, who is also a rep) and/or an owner (public.owners). */
// serviceFirst (service_managers.start_here): Service is the first tab and start view (Ian). Off = Service after Crews,
// like admins (Lindsey, Nathan 2026-12-16). Defaults to on.
export type Extra = { crewLead?: boolean; owner?: boolean; priceEditor?: boolean; serviceManager?: boolean; serviceFirst?: boolean; home?: boolean; agentRep?: boolean; processMap?: boolean; callList?: boolean };

/** The tabs this role can use, in order. An unknown role gets the rep's tabs.
 *  A crew lead gets "My crew" first (crew game, Nathan 2026-12-14); an owner gets Owners last. */
export function tabsFor(role: string, extra: Extra = {}): Tab[] {
  const { crewLead = false, owner = false, priceEditor = false, serviceManager = false, serviceFirst = true } = extra;
  const r = ALL.some(t => t.roles.includes(role)) ? role : 'rep';
  let tabs = ALL.filter(t => t.roles.includes(r)).map(({ view, label, icon }) => ({ view, label, icon }));
  const crew = tabs.find(t => t.view === 'crew');
  if (crew && (r === 'crew' || crewLead) && !['admin', 'manager', 'office'].includes(r)) crew.label = 'My crew';
  if (crewLead && !crew) tabs = [{ view: 'crew', label: 'My crew', icon: '🎯' }, ...tabs];
  // Price book editors beyond admins (public.price_editors, e.g. Lindsey; Nathan 2026-12-14).
  if (priceEditor && !tabs.some(t => t.view === 'prices')) tabs = [...tabs, PRICES];
  if (['admin', 'manager'].includes(r) || (serviceManager && !serviceFirst)) {
    const i = tabs.findIndex(t => t.view === 'crew');
    tabs = [...tabs.slice(0, i + 1), SERVICE, ...tabs.slice(i + 1)];
  } else if (serviceManager) tabs = [SERVICE, ...tabs];
  if (extra.agentRep && r === 'rep') tabs = [...tabs, AGENTS];
  if (extra.processMap) {
    const i = tabs.findIndex(t => t.view === 'wdis');
    tabs = i < 0 ? [...tabs, MAP] : [...tabs.slice(0, i + 1), MAP, ...tabs.slice(i + 1)];
  }
  if (extra.callList) tabs = [CALLS, ...tabs];
  if (extra.home) tabs = [HOME, ...tabs];
  return owner ? [...tabs, OWNERS] : tabs;
}

/** Prices (the price book) and Educational material open from buttons in the top right, not the tab bar (Nathan 2026-12-14). */
export const barTabs = (tabs: Tab[]) => tabs.filter(t => t.view !== 'prices');

/** Phone bottom bar: up to 5 tabs; with more, the first 4 plus More (the rest). */
export function splitForPhone(tabs: Tab[]): { bar: Tab[]; more: Tab[] } {
  return tabs.length <= 5 ? { bar: tabs, more: [] } : { bar: tabs.slice(0, 4), more: tabs.slice(4) };
}

/** Where the app opens: the tab you were on (this browser session), else Schedule for reps and Proposal for everyone else. */
export function startView(role: string, saved: string | null, extra: Extra = {}): View {
  const tabs = tabsFor(role, extra);
  if (saved && tabs.some(t => t.view === saved)) return saved as View;
  if (role === 'crew') return 'crew';
  if (extra.home) return 'home';
  if (extra.serviceManager && extra.serviceFirst !== false && !['admin', 'manager'].includes(role)) return 'service';
  if (role === 'pest') return 'pest';
  if (role === 'rep' && extra.callList) return 'calls';
  return role === 'rep' ? 'schedule' : 'proposal';
}
