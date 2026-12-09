import { describe, expect, it } from 'vitest';
import { newDraft, queueDraft, readQueue, statusText, unqueue, unseenCount, type FeedbackRow } from './feedback';

const mem = (limit = Infinity) => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { if (v.length > limit) throw new Error('quota'); m.set(k, v); },
  };
};

describe('feedback', () => {
  it('labels every status, unknown falls back to Received', () => {
    expect(statusText('shipped').label).toBe('Done, in the app');
    expect(statusText('needs_nathan').label).toBe('Waiting on Nathan');
    expect(statusText('???').label).toBe('Received');
  });

  it('builds a note with screen, proposal and device context', () => {
    const d = newDraft('  Move the discount box up  ', 'Work', '1042', null);
    expect(d.message).toBe('Move the discount box up');
    expect(d.screen).toBe('Work');
    expect(d.proposal_ref).toBe('1042');
    expect(d.client_ref).toMatch(/^[0-9a-f-]{36}$/);
    expect(d.context).toHaveProperty('build');
  });

  it('queues offline notes once each, keeps at most 5, and removes sent ones', () => {
    const s = mem();
    const notes = Array.from({ length: 7 }, (_, i) => newDraft(`note ${i}`, 'Work', null, null));
    for (const n of notes) queueDraft(n, s);
    queueDraft(notes[6], s);
    const q = readQueue(s);
    expect(q.map(x => x.message)).toEqual(['note 2', 'note 3', 'note 4', 'note 5', 'note 6']);
    unqueue(notes[3].client_ref, s);
    expect(readQueue(s)).toHaveLength(4);
  });

  it('drops screenshots before dropping a note when storage is full', () => {
    const s = mem(600);
    const big = newDraft('with picture', 'Drawing', null, 'data:image/jpeg;base64,' + 'A'.repeat(800));
    const q = queueDraft(big, s);
    expect(q[0].message).toBe('with picture');
    expect(readQueue(s)[0].screenshot).toBeNull();
  });

  it('counts shipped notes since the rep last looked', () => {
    const rows: Pick<FeedbackRow, 'status' | 'shipped_at' | 'created_at'>[] = [
      { status: 'shipped', shipped_at: '2026-12-06T10:00:00Z', created_at: '2026-12-05T10:00:00Z' },
      { status: 'shipped', shipped_at: '2026-12-01T10:00:00Z', created_at: '2026-12-01T09:00:00Z' },
      { status: 'received', shipped_at: null, created_at: '2026-12-06T11:00:00Z' },
    ];
    expect(unseenCount(rows, '2026-12-04T00:00:00Z')).toBe(1);
    expect(unseenCount(rows, null)).toBe(0);
  });
});
