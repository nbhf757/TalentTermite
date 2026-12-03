import { afterEach, describe, expect, it, vi } from 'vitest';
import { findThread } from '../../../supabase/functions/submit-wdi/thread';

const days = (n: number) => new Date(Date.now() - n * 86400_000).toISOString();
const msg = (id: string, subject: string, ago: number, to: string[] = [], extra = {}) => ({
  id, subject, conversationId: 'c' + id, receivedDateTime: days(ago), bodyPreview: '', isDraft: false,
  from: { emailAddress: { address: 'office@talenttermite.com' } }, toRecipients: to.map(address => ({ emailAddress: { address } })), ...extra,
});
const mock = (value: unknown[]) => {
  const f = vi.fn<(url: string) => Promise<Response>>(async () => new Response(JSON.stringify({ value }), { status: 200 }));
  vi.stubGlobal('fetch', f);
  return f;
};
afterEach(() => vi.unstubAllGlobals());

describe('finds the office@ confirmation thread for the WDI draft', () => {
  it('searches the house number and street name, prefers the agent, skips other houses and old mail', async () => {
    const f = mock([
      msg('a', 'Appointment confirmation - 123 Oak Ridge Rd', 2, ['someone@x.com']),
      msg('b', 'WDI appointment confirmed: 123 Oak Ridge Rd', 5, ['Agent@Realty.com']),
      msg('c', 'Confirmation 1234 Oak Ridge Rd', 1, ['agent@realty.com']),
      msg('d', '123 Oak Ridge Rd', 200, ['agent@realty.com']),
      msg('e', 'RE: 123 Oak Ridge Rd', 0, ['agent@realty.com'], { isDraft: true }),
    ]);
    const m = await findThread('t', 'office@talenttermite.com', '123 Oak Ridge Rd', ['agent@realty.com']);
    expect(m?.id).toBe('b');
    expect(decodeURIComponent(String(f.mock.calls[0][0]))).toContain('$search="123 Oak"');
  });

  it('newest match when no agent is on it; directions skipped', async () => {
    mock([msg('a', 'Confirmed 12 N Main St', 9), msg('b', 'Confirmed 12 N. Main St', 3)]);
    expect((await findThread('t', 'o@x', '12 N Main St', []))?.id).toBe('b');
  });

  it('nothing to search without a house number, or no match', async () => {
    const f = mock([msg('a', 'Lot 4 Oak Ridge', 1)]);
    expect(await findThread('t', 'o@x', 'Lot 4 Oak Ridge', [])).toBeNull();
    expect(f).not.toHaveBeenCalled();
    mock([msg('a', 'Something else', 1)]);
    expect(await findThread('t', 'o@x', '9 Elm St', [])).toBeNull();
  });
});
