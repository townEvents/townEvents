import { getSupabaseAdmin } from "../../../../lib/supabaseAdmin";
import { adminJson, getAdminPassword, hmacHex, makeSessionToken, passwordMatches, readJsonBody, sameOriginRequest, sessionCookie } from "../../../../lib/adminAuth";

// Sign in to the private /admin page. Wrong guesses are logged (as a one-way
// hash of the visitor's address, never the address itself) and the page locks
// itself for 15 minutes after too many: 5 misses from one address, or 40 from
// anywhere. A wrong guess also costs a short pause, so guessing is slow even
// before a lockout.

const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_IP = 5;
const MAX_TOTAL = 40;

export async function POST(request) {
  if (!sameOriginRequest(request)) return adminJson({ error: "Request blocked." }, 403);

  const password = getAdminPassword();
  if (!password) return adminJson({ error: "Admin sign-in isn't set up yet." }, 503);

  const body = await readJsonBody(request, 2000);
  if (!body) return adminJson({ error: "Invalid request." }, 400);

  let supabaseAdmin;
  try {
    supabaseAdmin = getSupabaseAdmin();
  } catch (err) {
    return adminJson({ error: "Sign-in is temporarily unavailable." }, 503);
  }

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const ipHash = (await hmacHex("rb-admin-ip", ip)).slice(0, 32);
  const since = new Date(Date.now() - WINDOW_MS).toISOString();

  const [byIp, total] = await Promise.all([
    supabaseAdmin.from("admin_login_failures").select("id", { count: "exact", head: true }).eq("ip_hash", ipHash).gte("created_at", since),
    supabaseAdmin.from("admin_login_failures").select("id", { count: "exact", head: true }).gte("created_at", since),
  ]);
  // If the lockout log can't be read, refuse rather than allow unlimited guesses.
  if (byIp.error || total.error) return adminJson({ error: "Sign-in is temporarily unavailable." }, 503);
  if ((byIp.count || 0) >= MAX_PER_IP || (total.count || 0) >= MAX_TOTAL) {
    return adminJson({ error: "Too many tries. Please wait 15 minutes and try again." }, 429);
  }

  const ok = await passwordMatches(body.password, password);
  if (!ok) {
    await supabaseAdmin.from("admin_login_failures").insert({ ip_hash: ipHash });
    // Tidy up: failures older than a day are of no use.
    await supabaseAdmin.from("admin_login_failures").delete().lt("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
    await new Promise((resolve) => setTimeout(resolve, 700));
    return adminJson({ error: "That password isn't right." }, 401);
  }

  const token = await makeSessionToken(password);
  return adminJson({ success: true }, 200, { "Set-Cookie": sessionCookie(token) });
}
