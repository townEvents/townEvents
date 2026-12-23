"use client";

import { useState, useEffect, useCallback } from "react";
import { CATEGORIES, CORE_TOWNS, MAX_DATES } from "../../lib/adminEvent";

// Private page for reviewing the events people submit, from a phone or a
// computer. Everything is checked again on the server; the checks here are
// only for convenience. Nothing on this page is shown until the server accepts
// the sign-in cookie.

const C = { cream: "#EDE4CC", ink: "#2B2420", red: "#9A3324", green: "#3F5443", card: "#FBF7EB", tan: "#C9B98A", muted: "#5A5040", gold: "#C68E17" };

const inputStyle = {
  width: "100%",
  padding: "11px 12px",
  border: `1.5px solid ${C.tan}`,
  borderRadius: 3,
  background: "#FFFDF6",
  fontFamily: "'Source Serif 4', Georgia, serif",
  fontSize: 16, // 16px keeps phones from zooming in when a box is tapped
  color: C.ink,
};

const labelStyle = {
  display: "block",
  fontSize: 12,
  fontFamily: "'Barlow Condensed', sans-serif",
  textTransform: "uppercase",
  letterSpacing: "0.06em",
  color: C.muted,
  marginBottom: 4,
};

function buttonStyle(kind, disabled) {
  const base = {
    border: "1.5px solid " + C.ink,
    borderRadius: 3,
    padding: "13px 14px",
    fontFamily: "'Barlow Condensed', sans-serif",
    textTransform: "uppercase",
    letterSpacing: "0.06em",
    fontSize: 16,
    fontWeight: 600,
    cursor: disabled ? "default" : "pointer",
    opacity: disabled ? 0.55 : 1,
    width: "100%",
  };
  if (kind === "approve") return { ...base, background: C.green, color: "#F4EEDB", borderColor: C.green };
  if (kind === "reject") return { ...base, background: "transparent", color: C.red, borderColor: C.red };
  if (kind === "cleanup") return { ...base, background: "#F4EEDB", color: C.green, borderColor: C.green };
  return { ...base, background: C.red, color: "#F4EEDB", borderColor: C.red };
}

async function callApi(path, options) {
  try {
    const res = await fetch(path, { credentials: "same-origin", cache: "no-store", ...options });
    let data = {};
    try {
      data = await res.json();
    } catch (err) {
      data = {};
    }
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    return { ok: false, status: 0, data: { error: "Couldn't reach the server. Check your connection and try again." } };
  }
}

function postJson(path, payload) {
  return callApi(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
}

function formatEventDate(dateStr) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

function formatSubmitted(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function Field({ label, children }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <label style={labelStyle}>{label}</label>
      {children}
    </div>
  );
}

function LoginForm({ onSignedIn }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(ev) {
    ev.preventDefault();
    setBusy(true);
    setError("");
    const r = await postJson("/api/admin/login", { password });
    setBusy(false);
    if (!r.ok) {
      setError(r.data.error || "Couldn't sign in.");
      return;
    }
    setPassword("");
    onSignedIn();
  }

  return (
    <form onSubmit={handleSubmit} style={{ background: C.card, border: `1.5px solid ${C.ink}`, borderRadius: 4, padding: 22, boxShadow: "3px 3px 0 rgba(43,36,32,0.2)" }}>
      <Field label="Password">
        <input
          type="password"
          autoComplete="current-password"
          required
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          style={inputStyle}
        />
      </Field>
      {error && <p style={{ color: C.red, fontSize: 14, margin: "0 0 12px" }}>{error}</p>}
      <button type="submit" disabled={busy} style={buttonStyle("primary", busy)}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

function SubmissionCard({ sub, onDone, onSignedOut }) {
  const initial = {
    title: sub.title || "",
    description: sub.description || "",
    date: sub.event_date || "",
    time: sub.event_time || "",
    town: sub.town_guess || "Rutherford",
    location: sub.location || "",
    category: "Other",
    extra_dates: [], // other dates for the same event, each { date, time }
  };
  const [form, setForm] = useState(initial);
  const [before, setBefore] = useState(null); // the form as it was before Clean up, for Undo
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(""); // "", "cleanup", "approve" or "reject"
  const [error, setError] = useState("");

  function setField(name, value) {
    setForm((f) => ({ ...f, [name]: value }));
  }

  function addDate() {
    setForm((f) => ({ ...f, extra_dates: [...f.extra_dates, { date: "", time: f.time }] }));
  }

  function setExtraDate(index, name, value) {
    setForm((f) => ({ ...f, extra_dates: f.extra_dates.map((x, i) => (i === index ? { ...x, [name]: value } : x)) }));
  }

  function removeDate(index) {
    setForm((f) => ({ ...f, extra_dates: f.extra_dates.filter((_, i) => i !== index) }));
  }

  const dateCount = form.extra_dates.length + 1;

  async function handleCleanup() {
    setBusy("cleanup");
    setError("");
    const r = await postJson("/api/admin/cleanup", { id: sub.id });
    setBusy("");
    if (r.status === 401) return onSignedOut();
    if (!r.ok) return setError(r.data.error || "Cleanup didn't work.");
    setBefore(form);
    // If cleanup finds no extra dates, keep any that were added by hand.
    setForm((f) => {
      const next = { ...f, ...r.data.fields };
      if (!next.extra_dates || next.extra_dates.length === 0) next.extra_dates = f.extra_dates;
      return next;
    });
    setNotes(r.data.notes || "Cleaned up. Look it over, then approve.");
  }

  function handleUndo() {
    if (before) setForm(before);
    setBefore(null);
    setNotes("");
  }

  async function handleApprove() {
    setBusy("approve");
    setError("");
    const r = await postJson("/api/admin/approve", { id: sub.id, ...form });
    if (r.status === 401) {
      setBusy("");
      return onSignedOut();
    }
    if (!r.ok) {
      setBusy("");
      return setError(r.data.error || "Couldn't approve that one.");
    }
    onDone(sub.id, `Approved: ${form.title}` + (dateCount > 1 ? `, on ${dateCount} dates` : "") + (r.data.warning ? ` (${r.data.warning})` : ""));
  }

  async function handleReject() {
    if (!window.confirm("Reject this submission and delete it? This can't be undone.")) return;
    setBusy("reject");
    setError("");
    const r = await postJson("/api/admin/reject", { id: sub.id });
    if (r.status === 401) {
      setBusy("");
      return onSignedOut();
    }
    if (!r.ok) {
      setBusy("");
      return setError(r.data.error || "Couldn't reject that one.");
    }
    onDone(sub.id, `Rejected and deleted: ${sub.title}`);
  }

  const contact = [sub.contact_name, sub.contact_email, sub.contact_phone].filter(Boolean).join(" · ");
  const linkOk = typeof sub.url === "string" && /^https?:\/\//i.test(sub.url);
  const working = busy !== "";

  return (
    <div style={{ background: C.card, border: `1.5px solid ${C.ink}`, borderRadius: 4, padding: 18, marginBottom: 18, boxShadow: "3px 3px 0 rgba(43,36,32,0.2)" }}>
      <div style={{ fontSize: 12.5, color: C.muted, marginBottom: 10 }}>Submitted {formatSubmitted(sub.created_at)}</div>

      {sub.possible_duplicates && sub.possible_duplicates.length > 0 && (
        <div style={{ background: "#F6E3E0", border: `1.5px solid ${C.red}`, borderRadius: 3, padding: "9px 11px", fontSize: 14, marginBottom: 12 }}>
          <strong>Might already be on the calendar</strong> that day:
          {sub.possible_duplicates.map((d, i) => (
            <div key={i}>
              {d.title} ({d.town})
            </div>
          ))}
        </div>
      )}

      <details style={{ marginBottom: 12, fontSize: 14, background: "#F1EAD3", borderRadius: 3, padding: "8px 11px" }}>
        <summary style={{ cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif", textTransform: "uppercase", letterSpacing: "0.06em", fontSize: 13.5, color: C.muted }}>
          As submitted
        </summary>
        <div style={{ marginTop: 8, lineHeight: 1.45 }}>
          <div>
            <strong>{sub.title}</strong>
          </div>
          <div>
            {formatEventDate(sub.event_date)} · {sub.event_time || "no time given"}
          </div>
          <div>{sub.location}</div>
          {sub.description && <div style={{ marginTop: 6, whiteSpace: "pre-wrap" }}>{sub.description}</div>}
          {contact && <div style={{ marginTop: 6, color: C.muted }}>From: {contact}</div>}
        </div>
      </details>

      {linkOk && (
        <p style={{ margin: "0 0 14px", fontSize: 14.5 }}>
          <a href={sub.url} target="_blank" rel="noopener noreferrer" style={{ color: C.red, fontWeight: 600 }}>
            Open the original post ↗
          </a>
        </p>
      )}

      <Field label="Title">
        <input value={form.title} maxLength={120} onChange={(e) => setField("title", e.target.value)} style={inputStyle} />
      </Field>

      <div style={{ display: "flex", gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Field label="Date">
            <input type="date" value={form.date} onChange={(e) => setField("date", e.target.value)} style={inputStyle} />
          </Field>
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Field label="Time">
            <input placeholder="7:00 PM" value={form.time} maxLength={30} onChange={(e) => setField("time", e.target.value)} style={inputStyle} />
          </Field>
        </div>
      </div>

      {form.extra_dates.map((x, i) => (
        <div key={i} style={{ display: "flex", gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Field label={`Date ${i + 2}`}>
              <input type="date" aria-label={`Date ${i + 2}`} value={x.date} onChange={(e) => setExtraDate(i, "date", e.target.value)} style={inputStyle} />
            </Field>
          </div>
          <div style={{ flex: 1, minWidth: 0, marginBottom: 12 }}>
            {/* Not a <label>: a label around the Remove button would press it when "Time" is tapped. */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <span style={labelStyle}>Time</span>
              <button
                type="button"
                onClick={() => removeDate(i)}
                aria-label={`Remove date ${i + 2}`}
                style={{ background: "none", border: "none", padding: 0, color: C.red, fontSize: 12.5, fontWeight: 600, lineHeight: 1, textDecoration: "underline", cursor: "pointer" }}
              >
                Remove
              </button>
            </div>
            <input placeholder="7:00 PM" aria-label={`Time for date ${i + 2}`} value={x.time} maxLength={30} onChange={(e) => setExtraDate(i, "time", e.target.value)} style={inputStyle} />
          </div>
        </div>
      ))}

      {dateCount < MAX_DATES && (
        <p style={{ margin: "-2px 0 14px" }}>
          <button type="button" onClick={addDate} style={{ background: "none", border: "none", padding: 0, color: C.green, fontWeight: 600, textDecoration: "underline", cursor: "pointer", fontSize: 14.5 }}>
            + Add another date
          </button>
        </p>
      )}

      <Field label="Town">
        <input list="admin-towns" value={form.town} maxLength={60} onChange={(e) => setField("town", e.target.value)} style={inputStyle} />
      </Field>

      <Field label="Location">
        <input value={form.location} maxLength={160} onChange={(e) => setField("location", e.target.value)} style={inputStyle} />
      </Field>

      <Field label="Category">
        <select value={form.category} onChange={(e) => setField("category", e.target.value)} style={inputStyle}>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </Field>

      <Field label={`Description (${form.description.length}/1000)`}>
        <textarea rows={5} value={form.description} maxLength={1000} onChange={(e) => setField("description", e.target.value)} style={{ ...inputStyle, resize: "vertical" }} />
      </Field>

      {notes && (
        <div style={{ background: "#F6EBC8", border: `1.5px solid ${C.gold}`, borderRadius: 3, padding: "9px 11px", fontSize: 14, marginBottom: 12 }}>
          {notes}
          {before && (
            <div style={{ marginTop: 6 }}>
              <button type="button" onClick={handleUndo} style={{ background: "none", border: "none", padding: 0, color: C.red, fontWeight: 600, textDecoration: "underline", cursor: "pointer", fontSize: 14 }}>
                Undo cleanup
              </button>
            </div>
          )}
        </div>
      )}

      {error && <p style={{ color: C.red, fontSize: 14.5, margin: "0 0 12px" }}>{error}</p>}

      <div style={{ marginBottom: 10 }}>
        <button type="button" onClick={handleCleanup} disabled={working} style={buttonStyle("cleanup", working)}>
          {busy === "cleanup" ? "Cleaning up…" : "Clean up"}
        </button>
      </div>
      <div style={{ display: "flex", gap: 10 }}>
        <button type="button" onClick={handleApprove} disabled={working} style={buttonStyle("approve", working)}>
          {busy === "approve" ? "Approving…" : dateCount > 1 ? `Approve ${dateCount} events` : "Approve"}
        </button>
        <button type="button" onClick={handleReject} disabled={working} style={buttonStyle("reject", working)}>
          {busy === "reject" ? "Deleting…" : "Reject"}
        </button>
      </div>
    </div>
  );
}

function formatShortDate(dateStr) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

// Events approved in the last week, each with an "Undo approval" button that
// takes it off the calendar and puts it back in the waiting list.
function RecentlyApproved({ items, onUndone, onSignedOut }) {
  const [busyKey, setBusyKey] = useState("");
  const [error, setError] = useState("");

  if (!items || items.length === 0) return null;

  async function handleUndo(item) {
    const key = item.ids.join(",");
    const what = item.dates.length > 1 ? `all ${item.dates.length} dates of "${item.title}"` : `"${item.title}"`;
    if (!window.confirm(`Take ${what} off the calendar and put it back in the waiting list?`)) return;
    setBusyKey(key);
    setError("");
    const r = await postJson("/api/admin/unapprove", { ids: item.ids });
    setBusyKey("");
    if (r.status === 401) return onSignedOut();
    if (!r.ok) return setError(r.data.error || "Couldn't undo that one.");
    const extra = r.data.otherDates && r.data.otherDates.length > 0 ? ` It had ${r.data.otherDates.length + 1} dates; only the first (${formatShortDate(item.dates[0].date)}) is in the waiting list.` : "";
    onUndone(`Taken off the calendar and put back in the waiting list: ${r.data.title || item.title}.${extra}`);
  }

  return (
    <div style={{ marginTop: 34 }}>
      <strong style={{ fontFamily: "'Barlow Condensed', sans-serif", textTransform: "uppercase", letterSpacing: "0.06em", fontSize: 15 }}>Recently approved</strong>
      <p style={{ fontSize: 13.5, color: C.muted, margin: "4px 0 12px" }}>
        From the last 7 days. Approved something by mistake? Undo takes it off the calendar and puts it back in the waiting list, where you can fix it or reject it.
      </p>
      {error && <p style={{ color: C.red, fontSize: 14.5, margin: "0 0 10px" }}>{error}</p>}
      {items.map((item) => {
        const key = item.ids.join(",");
        const busy = busyKey === key;
        const first = item.dates[0];
        return (
          <div key={key} style={{ background: C.card, border: `1.5px solid ${C.tan}`, borderRadius: 4, padding: "12px 14px", marginBottom: 10 }}>
            <div style={{ fontWeight: 600 }}>{item.title}</div>
            <div style={{ fontSize: 13.5, color: C.muted, margin: "2px 0 8px" }}>
              {formatShortDate(first.date)}
              {first.time ? ` · ${first.time}` : ""}
              {item.dates.length > 1 ? ` · +${item.dates.length - 1} more date${item.dates.length > 2 ? "s" : ""}` : ""}
              {item.town ? ` · ${item.town}` : ""}
              <br />
              Approved {formatSubmitted(item.created_at)}
            </div>
            <button type="button" onClick={() => handleUndo(item)} disabled={busyKey !== ""} style={{ ...buttonStyle("reject", busyKey !== ""), padding: "9px 12px", fontSize: 15 }}>
              {busy ? "Undoing…" : "Undo approval"}
            </button>
          </div>
        );
      })}
    </div>
  );
}

export default function AdminPage() {
  const [phase, setPhase] = useState("loading"); // "loading", "login" or "ready"
  const [subs, setSubs] = useState([]);
  const [recent, setRecent] = useState([]);
  const [banner, setBanner] = useState("");
  const [loadError, setLoadError] = useState("");

  // The recently-approved list is a convenience: if it can't load, the page still works.
  const loadRecent = useCallback(async () => {
    const r = await callApi("/api/admin/recent");
    setRecent(r.ok && Array.isArray(r.data.recent) ? r.data.recent : []);
  }, []);

  const load = useCallback(async () => {
    setLoadError("");
    const r = await callApi("/api/admin/submissions");
    if (r.status === 401) {
      setPhase("login");
      return;
    }
    if (!r.ok) {
      setLoadError(r.data.error || "Couldn't load the submissions.");
      setPhase("ready");
      return;
    }
    setSubs(r.data.submissions || []);
    setPhase("ready");
    loadRecent();
  }, [loadRecent]);

  useEffect(() => {
    load();
  }, [load]);

  function handleDone(id, message) {
    setSubs((list) => list.filter((s) => s.id !== id));
    setBanner(message);
    loadRecent();
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleUndone(message) {
    setBanner(message);
    load();
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleSignedOut() {
    setSubs([]);
    setRecent([]);
    setPhase("login");
  }

  async function handleLogout() {
    await postJson("/api/admin/logout", {});
    handleSignedOut();
  }

  return (
    <div style={{ minHeight: "100vh", background: C.cream, color: C.ink, fontFamily: "'Source Serif 4', Georgia, serif", padding: "28px 16px 60px" }}>
      <style>{`* { box-sizing: border-box; }`}</style>
      <datalist id="admin-towns">
        {CORE_TOWNS.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>

      <div style={{ maxWidth: 520, margin: "0 auto" }}>
        <h1 style={{ fontFamily: "'Special Elite', monospace", fontSize: 26, margin: "0 0 4px" }}>Review submissions</h1>
        <p style={{ fontSize: 14, color: C.muted, marginTop: 0, marginBottom: 20 }}>Private. Events people have sent in, waiting for your OK.</p>

        {phase === "loading" && <p>Loading…</p>}

        {phase === "login" && <LoginForm onSignedIn={load} />}

        {phase === "ready" && (
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, gap: 10 }}>
              <strong style={{ fontFamily: "'Barlow Condensed', sans-serif", textTransform: "uppercase", letterSpacing: "0.06em", fontSize: 15 }}>
                {subs.length === 0 ? "Nothing waiting" : `${subs.length} waiting`}
              </strong>
              <span>
                <button type="button" onClick={load} style={{ background: "none", border: "none", color: C.red, fontWeight: 600, cursor: "pointer", fontSize: 15, marginRight: 14 }}>
                  Refresh
                </button>
                <button type="button" onClick={handleLogout} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 15 }}>
                  Sign out
                </button>
              </span>
            </div>

            {banner && (
              <div style={{ background: "#E2EBDD", border: `1.5px solid ${C.green}`, borderRadius: 3, padding: "10px 12px", fontSize: 14.5, marginBottom: 16 }}>{banner}</div>
            )}
            {loadError && <p style={{ color: C.red, fontSize: 14.5 }}>{loadError}</p>}

            {subs.map((s) => (
              <SubmissionCard key={s.id} sub={s} onDone={handleDone} onSignedOut={handleSignedOut} />
            ))}

            <RecentlyApproved items={recent} onUndone={handleUndone} onSignedOut={handleSignedOut} />
          </div>
        )}
      </div>
    </div>
  );
}
