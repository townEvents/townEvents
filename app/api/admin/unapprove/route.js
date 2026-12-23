import { getSupabaseAdmin } from "../../../../lib/supabaseAdmin";
import { adminJson, guardAdmin, readJsonBody } from "../../../../lib/adminAuth";
import { isEventId, submissionFromEvents, MAX_DATES } from "../../../../lib/adminEvent";

// "Undo approval": takes the listing(s) from one approval off the calendar and
// puts a submission back in the waiting list, so it can be fixed or rejected.
// Only events added by hand in the last 14 days can be undone this way.
//
// The submission is put back first and the events removed second; if removing
// fails, the restored submission is deleted again, so nothing is ever listed
// twice or lost.
const MAX_AGE_DAYS = 14;

export async function POST(request) {
  const blocked = await guardAdmin(request, { changesData: true });
  if (blocked) return blocked;

  const body = await readJsonBody(request, 4000);
  const ids = body && Array.isArray(body.ids) ? body.ids : null;
  if (!ids || ids.length === 0 || ids.length > MAX_DATES || !ids.every(isEventId) || new Set(ids.map(String)).size !== ids.length) {
    return adminJson({ error: "Invalid request." }, 400);
  }

  let supabaseAdmin;
  try {
    supabaseAdmin = getSupabaseAdmin();
  } catch (err) {
    return adminJson({ error: "The database isn't available right now." }, 500);
  }

  const since = new Date(Date.now() - MAX_AGE_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { data: events, error: readError } = await supabaseAdmin
    .from("events")
    .select("id, title, description, date, time, town, location, source_url")
    .in("id", ids)
    .eq("source", "manual")
    .gte("created_at", since);
  if (readError) return adminJson({ error: "Couldn't look that event up." }, 500);
  if (!events || events.length !== ids.length) {
    return adminJson({ error: "That event is already gone, or it's too old to undo here." }, 404);
  }

  const restored = submissionFromEvents(events);
  if (!restored) return adminJson({ error: "Couldn't read that event." }, 500);

  const { data: inserted, error: insertError } = await supabaseAdmin.from("event_submissions").insert(restored.row).select("id");
  if (insertError || !inserted || inserted.length === 0) {
    console.error("Admin undo approval: couldn't restore the submission:", insertError && insertError.message);
    return adminJson({ error: "Couldn't put it back in the waiting list. Nothing was changed." }, 500);
  }

  const { error: deleteError } = await supabaseAdmin.from("events").delete().in("id", ids);
  if (deleteError) {
    await supabaseAdmin.from("event_submissions").delete().eq("id", inserted[0].id);
    console.error("Admin undo approval: couldn't remove the events:", deleteError.message);
    return adminJson({ error: "Couldn't take it off the calendar. Nothing was changed; try again." }, 500);
  }

  return adminJson({ success: true, title: restored.row.title, otherDates: restored.otherDates });
}
