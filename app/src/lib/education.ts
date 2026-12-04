// Educational content attached to the end of a proposal (Nathan 2026-12-04): third-party documents, pictures and
// graphs that show why a repair matters (Clemson on wood moisture, Dept. of Energy on insulation...). The rep ticks
// which ones to include before the proposal is shown or sent. Items matching the recommended work are suggested.
import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export type EduItem = { id: string; title: string; source: string; topic: string; item_names: string[]; kind: 'pdf' | 'image' };

const KEY = 'talent.edu.v1';
const cached = (): EduItem[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as EduItem[]; } catch { return []; } };

/** Active educational items (cached on the device for offline use). */
export function useEducation(): EduItem[] {
  const [list, setList] = useState<EduItem[]>(cached);
  useEffect(() => {
    let live = true;
    supabase?.from('edu_content').select('id, title, source, topic, item_names, kind').eq('active', true).order('topic').order('sort')
      .then(({ data, error }) => {
        if (!live || error || !data) return;
        setList(data as EduItem[]);
        try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* private mode */ }
      });
    return () => { live = false; };
  }, []);
  return list;
}

/** Items that go with the work on this proposal (matched on price item names). */
export function suggestedEducation(list: EduItem[], itemNames: string[]): Set<string> {
  const names = new Set(itemNames.map(n => n.toLowerCase()));
  return new Set(list.filter(e => e.item_names.some(n => names.has(n.toLowerCase()))).map(e => e.id));
}

/** Ticked ids that still exist, in list order (what goes in the proposal). */
export const chosenEducation = (list: EduItem[], ids: string[] | undefined) => list.filter(e => (ids ?? []).includes(e.id));
