import { getSupabaseAdmin } from "../../../../lib/supabaseAdmin";
import { adminJson, guardAdmin, readJsonBody } from "../../../../lib/adminAuth";
import { cleanEventFields, isUuid, tidyLink } from "../../../../lib/adminEvent";
import { todayStrEastern } from "../../../../lib/dates";

// "Approve" button: publishes one submission to the live events table using the
// values currently in the page's edit boxes (so cleanup and hand edits both
// count), one listing per date, then removes the submission. Every field is checked again here; the
// page's own checks are only a convenience.
//
// The submission is first "claimed" (marked accepted) in one step, so a
// double-tap or two open tabs can't publish the same event twice. If the
// publish step fails, the claim is released so it can be tried again.

export async function POST(request) {
  const blocked = await guardAdmin(request, { changesData: true });
  if (blocked) return blocked;

  const body = await readJsonBody(request, 20000);
  if (!body || !isUuid(body.id)) return adminJson({ error: "Invalid request." }, 400);

  const cleaned = cleanEventFields(body, todayStrEastern());
  if (!cleaned.ok) return adminJson({ error: cleaned.error }, 400);
  const f = cleaned.value;

  let supabaseAdmin;
  try {
    supabaseAdmin = getSupabaseAdmin();
  } catch (err) {
    return adminJson({ error: "The database isn't available right now." }, 500);
  }

  const { data: claimed, error: claimError } = await supabaseAdmin
    .from("event_submissions")
    .update({ status: "accepted" })
    .eq("id", body.id)
    .eq("status", "new")
    .select("id, url");
  if (claimError) return adminJson({ error: "Couldn't update that submission." }, 500);
  if (!claimed || claimed.length === 0) return adminJson({ error: "That submission was already handled." }, 404);

  // One listing per date, added in a single insert so it's all or nothing.
  const sourceUrl = tidyLink(claimed[0].url);
  const rows = f.dates.map(({ date, time }) => ({
    title: f.title,
    description: f.description,
    date,
    time,
    town: f.town,
    location: f.location,
    category: f.category,
    status: "approved",
    source: "manual",
    source_url: sourceUrl,
  }));
  const { error: insertError } = await supabaseAdmin.from("events").insert(rows);
  if (insertError) {
    await supabaseAdmin.from("event_submissions").update({ status: "new" }).eq("id", body.id);
    console.error("Admin approve failed:", insertError.message);
    return adminJson({ error: "Couldn't add the event to the calendar. Nothing was changed; try again." }, 500);
  }

  const { error: deleteError } = await supabaseAdmin.from("event_submissions").delete().eq("id", body.id);
  if (deleteError) {
    // The event is live; only the tidy-up failed.
    console.error("Admin approve: couldn't delete the accepted submission:", deleteError.message);
    return adminJson({ success: true, warning: "The event is live, but the submission row couldn't be removed." });
  }

  return adminJson({ success: true });
}
