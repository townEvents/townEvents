// Sign-in for the private /admin page. One shared password, checked on the
// server. A correct password earns a signed session cookie (HttpOnly, so page
// scripts can't read it; Secure; SameSite=Strict, so other sites can't trigger
// requests with it). Nothing is stored server-side: the cookie carries an
// expiry time and a signature, and the signature is made with a key built from
// the password plus the server's secret database key. Changing the password
// therefore signs every device out at once.
//
// Uses the Web Crypto API (available in both the server and browsers) so the
// same code can be tested anywhere.

export const COOKIE_NAME = "rb_admin";
export const SESSION_SECONDS = 14 * 24 * 60 * 60;
const MIN_PASSWORD_LENGTH = 8;

const encoder = new TextEncoder();

// ADMIN_PASSWORD is the password for this page. Until it's set, the existing
// quick-add passcode works too. Anything shorter than 8 characters is refused,
// so a missing or trivial value can never open the page.
export function getAdminPassword() {
  const p = process.env.ADMIN_PASSWORD || process.env.QUICK_ADD_SECRET || "";
  return p.length >= MIN_PASSWORD_LENGTH ? p : "";
}

function signingKey(password) {
  return `${password}|${process.env.SUPABASE_SECRET_KEY || ""}`;
}

function toHex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hmacHex(key, message) {
  const cryptoKey = await globalThis.crypto.subtle.importKey("raw", encoder.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await globalThis.crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(message)));
}

// Compares two equal-purpose hex strings without stopping at the first
// difference, so timing can't leak how much of a guess was right.
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function passwordMatches(input, expected) {
  if (typeof input !== "string" || input.length > 200 || !expected) return false;
  const [a, b] = await Promise.all([hmacHex("rb-admin-compare", input), hmacHex("rb-admin-compare", expected)]);
  return safeEqual(a, b);
}

export async function makeSessionToken(password, nowMs = Date.now()) {
  const exp = Math.floor(nowMs / 1000) + SESSION_SECONDS;
  const sig = await hmacHex(signingKey(password), `admin-session.${exp}`);
  return `${exp}.${sig}`;
}

export async function sessionTokenValid(password, token, nowMs = Date.now()) {
  if (typeof token !== "string" || !password) return false;
  const m = token.match(/^(\d{1,12})\.([0-9a-f]{64})$/);
  if (!m) return false;
  const exp = Number(m[1]);
  if (exp <= Math.floor(nowMs / 1000)) return false;
  const expected = await hmacHex(signingKey(password), `admin-session.${exp}`);
  return safeEqual(expected, m[2]);
}

function readCookie(request, name) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i === -1) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return "";
}

// True when the request carries a valid, unexpired admin session cookie.
export async function isAdmin(request) {
  const password = getAdminPassword();
  if (!password) return false;
  return sessionTokenValid(password, readCookie(request, COOKIE_NAME));
}

// Extra guard for requests that change things: they must come from this same
// site (the browser's Origin header), never from another website's page.
export function sameOriginRequest(request) {
  const host = request.headers.get("host");
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      return new URL(origin).host === host;
    } catch (err) {
      return false;
    }
  }
  return request.headers.get("sec-fetch-site") === "same-origin";
}

export function sessionCookie(token) {
  return `${COOKIE_NAME}=${token}; Path=/api/admin; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Strict`;
}

export function clearedCookie() {
  return `${COOKIE_NAME}=; Path=/api/admin; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;
}

// Every admin response is private and must never be cached anywhere.
export function adminJson(body, status = 200, extraHeaders = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...extraHeaders } });
}

// Reads a small JSON body, refusing anything oversized or malformed.
export async function readJsonBody(request, maxChars = 20000) {
  try {
    const text = await request.text();
    if (text.length > maxChars) return null;
    const body = JSON.parse(text);
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch (err) {
    return null;
  }
}

// Shared gate for every admin API route except sign-in. Returns a Response to
// send back if the request isn't allowed, or null if it may proceed.
export async function guardAdmin(request, { changesData }) {
  if (changesData && !sameOriginRequest(request)) return adminJson({ error: "Request blocked." }, 403);
  if (!(await isAdmin(request))) return adminJson({ error: "Please sign in." }, 401);
  return null;
}
