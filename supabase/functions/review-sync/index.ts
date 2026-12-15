// Nightly Google review pull (Nathan 2026-12-15): both Google Business Profile locations through Windsor.ai's API
// (secret WINDSOR_API_KEY; a Windsor plan is needed past the 30-day trial window), then review_match() credits each
// 4-5 star review to a crew or pest tech. Called by pg_cron with header x-sync-key = app_secrets.review_sync.
// Body (optional): { days: 7 } how far back to re-read. Deployed with verify_jwt = false (the key check is the auth).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const STARS: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

Deno.serve(async req => {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: sec } = await db.from('app_secrets').select('value').eq('key', 'review_sync').maybeSingle();
  if (!sec?.value || req.headers.get('x-sync-key') !== sec.value) return new Response('forbidden', { status: 403 });
  const key = Deno.env.get('WINDSOR_API_KEY');
  if (!key) return new Response(JSON.stringify({ error: 'WINDSOR_API_KEY not set' }), { status: 503 });
  const { days = 7 } = await req.json().catch(() => ({})) as { days?: number };

  const q = new URLSearchParams({ api_key: key, date_preset: `last_${Math.min(29, Math.max(1, days))}dT`,
    fields: 'location_title,review_id,review_create_time,review_reviewer,review_star_rating,review_comment' });
  const r = await fetch(`https://connectors.windsor.ai/google_my_business?${q}`);
  if (!r.ok) return new Response(JSON.stringify({ error: `Windsor ${r.status}` }), { status: 502 });
  const rows = ((await r.json())?.data ?? []) as Record<string, string | null>[];
  const up = rows.filter(x => x.review_id && x.review_create_time).map(x => ({
    review_id: x.review_id, location: x.location_title, created_at: x.review_create_time, reviewer: x.review_reviewer,
    stars: STARS[x.review_star_rating ?? ''] ?? null, comment: x.review_comment, synced_at: new Date().toISOString() }));
  if (up.length) { const e = (await db.from('gbp_reviews').upsert(up)).error; if (e) return new Response(JSON.stringify({ error: e.message }), { status: 500 }); }
  const m = await db.rpc('review_match');
  return new Response(JSON.stringify({ reviews: up.length, credited: m.data ?? null, error: m.error?.message }), { headers: { 'Content-Type': 'application/json' } });
});
