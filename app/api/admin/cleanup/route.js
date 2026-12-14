import Anthropic from "@anthropic-ai/sdk";
import { getSupabaseAdmin } from "../../../../lib/supabaseAdmin";
import { adminJson, guardAdmin, readJsonBody } from "../../../../lib/adminAuth";
import { CLEANUP_SYSTEM_PROMPT, buildSuggestion, findDuplicates, isUuid, parseCleanupJson } from "../../../../lib/adminEvent";
import { todayStrEastern } from "../../../../lib/dates";

// "Clean up" button: asks Claude for a tidied version of one submission and
// returns it for the owner to review. It never saves anything. The text sent to
// Claude is read from the database by id (not taken from the browser), Claude
// has no tools and can only return text, and every field of its answer is
// checked again here before it is shown.

export const maxDuration = 30;

export async function POST(request) {
  const blocked = await guardAdmin(request, { changesData: true });
  if (blocked) return blocked;

  const body = await readJsonBody(request, 2000);
  if (!body || !isUuid(body.id)) return adminJson({ error: "Invalid request." }, 400);

  if (!process.env.ANTHROPIC_API_KEY) return adminJson({ error: "The cleanup helper isn't set up (missing ANTHROPIC_API_KEY)." }, 503);

  let supabaseAdmin;
  try {
    supabaseAdmin = getSupabaseAdmin();
  } catch (err) {
    return adminJson({ error: "The database isn't available right now." }, 500);
  }

  const { data: original, error } = await supabaseAdmin
    .from("event_submissions")
    .select("id, title, event_date, event_time, location, description, url")
    .eq("id", body.id)
    .eq("status", "new")
    .maybeSingle();
  if (error) return adminJson({ error: "Couldn't load that submission." }, 500);
  if (!original) return adminJson({ error: "That submission was already handled." }, 404);

  const today = todayStrEastern();
  const submitted = {
    title: original.title,
    date: original.event_date,
    time: original.event_time || "",
    location: original.location,
    description: original.description,
    link: original.url,
  };

  let text;
  try {
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const response = await anthropic.messages.create({
      model: "claude-sonnet-5",
      max_tokens: 1200,
      thinking: { type: "disabled" },
      system: CLEANUP_SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: `Today's date is ${today}.\n\nThe submitted listing, as JSON:\n${JSON.stringify(submitted)}\n\nReturn the cleaned-up listing as the JSON object described.`,
        },
      ],
    });
    text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
  } catch (err) {
    console.error("Admin cleanup failed:", err.message);
    return adminJson({ error: "The cleanup helper didn't answer. Try again in a moment." }, 502);
  }

  const parsed = parseCleanupJson(text);
  if (!parsed) return adminJson({ error: "The cleanup helper's answer couldn't be read. Try again." }, 502);

  const suggestion = buildSuggestion(parsed, original, today);

  // The "might already be on the calendar" warning on the card only covers the
  // submitted date, so check any extra dates here. A failed lookup just means
  // no warning.
  const extraDates = suggestion.fields.extra_dates.map((x) => x.date);
  if (extraDates.length) {
    const { data: events } = await supabaseAdmin.from("events").select("title, date").in("date", extraDates);
    const matches = extraDates.flatMap((date) => findDuplicates(suggestion.fields.title, date, events));
    if (matches.length) {
      const list = matches.map((e) => `${e.title} (${e.date})`).join("; ");
      suggestion.notes = `${suggestion.notes ? suggestion.notes + " " : ""}Might already be on the calendar: ${list}.`;
    }
  }

  return adminJson(suggestion);
}
