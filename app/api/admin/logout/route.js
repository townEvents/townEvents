import { adminJson, clearedCookie, sameOriginRequest } from "../../../../lib/adminAuth";

// Signs out this device by clearing the session cookie.
export async function POST(request) {
  if (!sameOriginRequest(request)) return adminJson({ error: "Request blocked." }, 403);
  return adminJson({ success: true }, 200, { "Set-Cookie": clearedCookie() });
}
