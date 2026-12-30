// Line icons for the main tabs (Charcoal Pro look, Nathan picked Dec 16 2026). Replaces the emoji in the tab bar.
import { BookOpen, Bug, CalendarDays, House, CircleDollarSign, CircleHelp, FilePenLine, FolderOpen, Gauge, Handshake, LayoutDashboard, Lock, LogOut, Wrench, Menu, Phone, Plus, Search, Tag, Target, Trophy, Workflow, type LucideIcon } from 'lucide-react';
import type { View } from '../lib/nav';

const BY_VIEW: Record<View, LucideIcon> = {
  schedule: CalendarDays, proposal: FilePenLine, open: FolderOpen, board: LayoutDashboard, crew: Target, sales: Trophy,
  pest: Bug, wdis: House, margin: CircleDollarSign, prices: Tag, owners: Lock, service: Wrench, home: Gauge, agents: Handshake, map: Workflow, calls: Phone,
};
const OTHER = { more: Menu, search: Search, help: CircleHelp, education: BookOpen, new: Plus, signout: LogOut, prices: Tag } as const;

export default function NavIcon({ view, size = 18 }: { view: View | keyof typeof OTHER; size?: number }) {
  const I = (BY_VIEW as Record<string, LucideIcon>)[view] ?? OTHER[view as keyof typeof OTHER];
  return I ? <I size={size} strokeWidth={2} aria-hidden="true" className="nav-ic" /> : null;
}
