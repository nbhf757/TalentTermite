// Finds the office@ appointment-confirmation thread for a property, so the WDI report draft can be a reply on it.
const graphUrl = (from: string, path: string) => `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(from)}${path}`;

export const lc = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

export type Found = { id: string; subject: string; conversationId: string; receivedDateTime: string; bodyPreview: string; isDraft: boolean;
  from?: { emailAddress?: { address?: string } }; toRecipients?: { emailAddress?: { address?: string } }[]; ccRecipients?: { emailAddress?: { address?: string } }[] };

/** Finds the office@ appointment-confirmation thread for this property (Nathan 2026-12-03: confirmations go out from
 *  office@). Searches the mailbox for the house number + street name in the last 120 days, keeps messages whose subject
 *  or preview names that address, and prefers ones that include the agent. Returns the newest match, or null. */
export async function findThread(token: string, from: string, street: string, agentEmails: string[]): Promise<Found | null> {
  const words = street.replace(/[^\w\s]/g, ' ').split(/\s+/).filter(Boolean);
  const name = words.slice(1).find(w => w.length >= 3);          // skip N/S/E/W, so "12 N Main St" searches "12 Main"
  if (!name || !/^\d+[a-z]?$/i.test(words[0])) return null;     // need a house number and a street name
  const key = `${words[0]} ${name}`;
  const url = graphUrl(from, `/messages?$search="${encodeURIComponent(key)}"&$top=50&$select=id,subject,conversationId,receivedDateTime,bodyPreview,isDraft,from,toRecipients,ccRecipients`);
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) { console.error('thread search', r.status, (await r.text().catch(() => '')).slice(0, 200)); return null; }
  const d = await r.json() as { value?: Found[] };
  const since = Date.now() - 120 * 86400_000;
  const re = new RegExp(`\\b${words[0]}\\s+(\\w{1,2}\\.?\\s+)?${name}\\b`, 'i');
  const agents = new Set(agentEmails.map(lc).filter(Boolean));
  const people = (m: Found) => [m.from, ...(m.toRecipients ?? []), ...(m.ccRecipients ?? [])].map(x => lc(x?.emailAddress?.address));
  const hits = (d.value ?? [])
    .filter(m => !m.isDraft && Date.parse(m.receivedDateTime) >= since && (re.test(m.subject ?? '') || re.test(m.bodyPreview ?? '')))
    .map(m => ({ m, agent: people(m).some(a => agents.has(a)) }))
    .sort((a, b) => Number(b.agent) - Number(a.agent) || Date.parse(b.m.receivedDateTime) - Date.parse(a.m.receivedDateTime));
  return hits[0]?.m ?? null;
}

