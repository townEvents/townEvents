import { getSupabaseAdmin } from "../../../../lib/supabaseAdmin";
import { adminJson, guardAdmin } from "../../../../lib/adminAuth";

// The events added by hand in the last 7 days, newest first, for the "Recently
// approved" list on /admin (where "Undo approval" lives). Listings that came in
// together (one submission approved for several dates) are grouped as one line.
const DAYS = 7;

export async function GET(request) {
  const blocked = await guardAdmin(request, { changesData: false });
  if (blocked) return blocked;

  let supabaseAdmin;
  try {
    supabaseAdmin = getSupabaseAdmin();
  } catch (err) {
    return adminJson({ error: "The database isn't available right now." }, 500);
  }

  const since = new Date(Date.now() - DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { data: rows, error } = await supabaseAdmin
    .from("events")
    .select("id, created_at, title, date, time, town, location")
    .eq("source", "manual")
    .eq("status", "approved")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(80);
  if (error) return adminJson({ error: "Couldn't load the recently approved events." }, 500);

  const groups = [];
  const byKey = new Map();
  for (const r of rows || []) {
    const key = `${r.created_at}|${r.title}`;
    let g = byKey.get(key);
    if (!g) {
      g = { ids: [], title: r.title, town: r.town, location: r.location, created_at: r.created_at, dates: [] };
      byKey.set(key, g);
      groups.push(g);
    }
    g.ids.push(r.id);
    g.dates.push({ date: r.date, time: r.time || "" });
  }
  for (const g of groups) g.dates.sort((a, b) => String(a.date).localeCompare(String(b.date)));

  return adminJson({ recent: groups.slice(0, 30) });
}
