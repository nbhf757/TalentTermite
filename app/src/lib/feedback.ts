// Rep feedback (Nathan 2026-12-06): the Feedback button on every screen sends a note + screenshot to the office
// (Edge Function submit-feedback). Notes that can't be sent (no signal) wait on the device and go when back online.
import { supabase } from './supabase';

export type FeedbackStatus = 'received' | 'in_progress' | 'shipped' | 'needs_nathan' | 'declined';
export type FeedbackRow = {
  id: string; created_at: string; message: string; screen: string; proposal_ref: string | null;
  status: FeedbackStatus; category: string | null; response: string | null; user_name: string; shipped_at: string | null;
};
export type FeedbackDraft = {
  client_ref: string; message: string; screen: string; proposal_ref: string | null;
  context: Record<string, unknown>; screenshot: string | null;
};

/** What the rep sees for each status. */
export const STATUS_TEXT: Record<FeedbackStatus, { label: string; tone: 'muted' | 'busy' | 'good' | 'warn' }> = {
  received: { label: 'Received', tone: 'muted' },
  in_progress: { label: 'Working on it', tone: 'busy' },
  shipped: { label: 'Done, in the app', tone: 'good' },
  needs_nathan: { label: 'Waiting on Nathan', tone: 'warn' },
  declined: { label: 'Not changing', tone: 'muted' },
};
export const statusText = (s: string) => STATUS_TEXT[s as FeedbackStatus] ?? STATUS_TEXT.received;

declare const __APP_BUILD__: string;
const build = () => (typeof __APP_BUILD__ === 'string' ? __APP_BUILD__ : 'dev');

export function newDraft(message: string, screen: string, proposalRef: string | null, screenshot: string | null): FeedbackDraft {
  return {
    client_ref: crypto.randomUUID(), message: message.trim(), screen, proposal_ref: proposalRef, screenshot,
    context: {
      build: build(),
      device: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      viewport: typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : '',
      online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    },
  };
}

// ---- waiting notes (offline) ----
const QUEUE_KEY = 'talent_feedback_queue';
const MAX_QUEUE = 5;
export function readQueue(store: Pick<Storage, 'getItem'> = localStorage): FeedbackDraft[] {
  try { const v = JSON.parse(store.getItem(QUEUE_KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
/** Adds a note to the waiting list. Oldest screenshots are dropped first if the device runs short of space. */
export function queueDraft(d: FeedbackDraft, store: Pick<Storage, 'getItem' | 'setItem'> = localStorage): FeedbackDraft[] {
  let q = [...readQueue(store).filter(x => x.client_ref !== d.client_ref), d].slice(-MAX_QUEUE);
  for (let i = 0; i <= q.length; i++) {
    try { store.setItem(QUEUE_KEY, JSON.stringify(q)); return q; } catch {
      q = q.map((x, j) => (j === i ? { ...x, screenshot: null } : x));
    }
  }
  return q;
}
export function unqueue(clientRef: string, store: Pick<Storage, 'getItem' | 'setItem'> = localStorage) {
  store.setItem(QUEUE_KEY, JSON.stringify(readQueue(store).filter(x => x.client_ref !== clientRef)));
}

export async function sendFeedback(d: FeedbackDraft): Promise<{ id: string; status: FeedbackStatus; issue_number?: number }> {
  if (!supabase) throw new Error('The app is not connected to the office.');
  const { data, error } = await supabase.functions.invoke('submit-feedback', { body: d });
  if (error) {
    let msg = error.message;
    try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) msg = b.error; } catch { /* keep message */ }
    throw new Error(msg);
  }
  return data;
}

/** Sends any notes that were waiting for signal. Returns how many went. */
export async function flushQueue(): Promise<number> {
  let sent = 0;
  for (const d of readQueue()) {
    try { await sendFeedback(d); unqueue(d.client_ref); sent++; } catch { break; }
  }
  return sent;
}

export async function myFeedback(limit = 30): Promise<FeedbackRow[]> {
  if (!supabase) return [];
  const { data } = await supabase.from('feedback')
    .select('id, created_at, message, screen, proposal_ref, status, category, response, user_name, shipped_at')
    .order('created_at', { ascending: false }).limit(limit);
  return (data ?? []) as FeedbackRow[];
}

/** Count of notes with news the rep hasn't opened yet (shipped/declined/needs Nathan since they last looked). */
export function unseenCount(rows: Pick<FeedbackRow, 'status' | 'shipped_at' | 'created_at'>[], lastSeen: string | null): number {
  if (!lastSeen) return 0;
  return rows.filter(r => r.status === 'shipped' && (r.shipped_at ?? r.created_at) > lastSeen).length;
}
