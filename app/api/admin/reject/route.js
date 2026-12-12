import { getSupabaseAdmin } from "../../../../lib/supabaseAdmin";
import { adminJson, guardAdmin, readJsonBody } from "../../../../lib/adminAuth";
import { isUuid } from "../../../../lib/adminEvent";

// Rejecting a submission deletes it. (The page asks for confirmation first.)
export async function POST(request) {
  const blocked = await guardAdmin(request, { changesData: true });
  if (blocked) return blocked;

  const body = await readJsonBody(request, 2000);
  if (!body || !isUuid(body.id)) return adminJson({ error: "Invalid request." }, 400);

  let supabaseAdmin;
  try {
    supabaseAdmin = getSupabaseAdmin();
  } catch (err) {
    return adminJson({ error: "The database isn't available right now." }, 500);
  }

  const { data, error } = await supabaseAdmin.from("event_submissions").delete().eq("id", body.id).eq("status", "new").select("id");
  if (error) return adminJson({ error: "Couldn't delete that submission." }, 500);
  if (!data || data.length === 0) return adminJson({ error: "That submission was already handled." }, 404);

  return adminJson({ success: true });
}
