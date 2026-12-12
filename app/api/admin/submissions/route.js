import { getSupabaseAdmin } from "../../../../lib/supabaseAdmin";
import { adminJson, guardAdmin } from "../../../../lib/adminAuth";
import { findDuplicates, guessTown } from "../../../../lib/adminEvent";

// The waiting submissions for the /admin page, oldest first, each with a
// pre-filled town guess and any events already on the calendar that look like
// the same thing.
export async function GET(request) {
  const blocked = await guardAdmin(request, { changesData: false });
  if (blocked) return blocked;

  let supabaseAdmin;
  try {
    supabaseAdmin = getSupabaseAdmin();
  } catch (err) {
    return adminJson({ error: "The database isn't available right now." }, 500);
  }

  const { data: rows, error } = await supabaseAdmin
    .from("event_submissions")
    .select("id, created_at, title, event_date, event_time, location, description, url, contact_name, contact_email, contact_phone")
    .eq("status", "new")
    .order("created_at", { ascending: true })
    .limit(100);
  if (error) return adminJson({ error: "Couldn't load the submissions." }, 500);

  const dates = [...new Set((rows || []).map((r) => r.event_date))];
  let sameDay = [];
  if (dates.length > 0) {
    const { data: events } = await supabaseAdmin.from("events").select("title, town, date").in("date", dates);
    sameDay = events || [];
  }

  const submissions = (rows || []).map((r) => ({
    ...r,
    town_guess: guessTown(r.location, r.description),
    possible_duplicates: findDuplicates(r.title, r.event_date, sameDay).map((e) => ({ title: e.title, town: e.town, date: e.date })),
  }));

  return adminJson({ submissions });
}
