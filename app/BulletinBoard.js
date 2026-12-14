"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { supabase } from "../lib/supabaseClient";
import { todayStrEastern, addDaysToDateStr, daysBetween } from "../lib/dates";
import { cleanScanCode } from "../lib/scanCodes";

const CATS = {
  Music: "#9A3324",
  Market: "#C68E17",
  "Kids & Family": "#4A6C8C",
  "Meeting / Civic": "#3F5443",
  "Sports & Rec": "#B5651D",
  "Arts & Culture": "#6B4E71",
  Other: "#6B5D4F",
};

function hashRotation(id) {
  let h = 0;
  const s = String(id);
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 1000;
  return (h % 60) / 10 - 3; // -3..3 deg
}

function formatHeaderDate(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
}

// today: Eastern-pinned YYYY-MM-DD string, so "today" always means today
// in Rutherford, regardless of the visitor's own device timezone.
function inRange(dateStr, range, today) {
  if (range === "today") return dateStr === today;
  if (range === "week") {
    const diff = daysBetween(today, dateStr);
    return diff >= 0 && diff <= 7;
  }
  if (range === "month") {
    const [ty, tm] = today.split("-");
    const [ey, em] = dateStr.split("-");
    return ty === ey && tm === em && daysBetween(today, dateStr) >= 0;
  }
  return daysBetween(today, dateStr) >= 0;
}

// Local sites worth a visit, shown as cards behind the "Rutherford Resources" button.
// To add or change one, edit this list - nothing else needs touching.
const PARTNERS = [
  {
    name: "Rutherford Public Library",
    description: "Programs, story times, author talks and community events for all ages.",
    url: "https://rutherfordlibrary.org/events/",
  },
  {
    name: "Rutherford Borough Calendar",
    description: "The borough's official calendar of meetings, events and notices.",
    url: "https://www.rutherfordboronj.com/resident/calendar",
  },
  {
    name: "District Calendars",
    description: "Rutherford Public Schools calendars: school days, holidays and events.",
    url: "https://www.rutherfordschools.org/districtcalendars/",
  },
  {
    name: "Rec Desk Calendar",
    description: "Rutherford's community calendar of recreation programs and events.",
    url: "https://rutherfordnj.recdesk.com/Community/Calendar",
  },
  {
    name: "Williams Center",
    description: "Shows, concerts and community events at the Williams Center for the Arts.",
    url: "https://www.williamscenter.co/events/",
  },
  {
    name: "Rutherford Police Department",
    description: "Contact information and updates from the Rutherford Police Department.",
    url: "https://www.rutherfordboronj.com/departments/police",
    phones: [
      { label: "Phone", display: "201-939-6000", tel: "+12019396000" },
      { label: "Emergency", display: "911", tel: "911" },
    ],
  },
];

// The town buttons that are always shown, in this order.
const CORE_TOWNS = ["Rutherford", "East Rutherford", "Carlstadt", "Lyndhurst", "North Arlington", "Wallington", "Secaucus", "MetLife Stadium"];

// Most MetLife events are stored under the town "East Rutherford" with the
// stadium as the location, so that button matches on either.
function matchesChip(e, chip) {
  if (chip === "MetLife Stadium") return e.town === "MetLife Stadium" || /metlife/i.test(e.location || "");
  return e.town === chip;
}

function isValidEmail(v) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
}

export default function Bulletin() {
  const today = todayStrEastern();

  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [search, setSearch] = useState("");
  const [activeTowns, setActiveTowns] = useState(new Set());
  const [range, setRange] = useState("week");
  const [showPartners, setShowPartners] = useState(false); // partner cards replace the event list

  const [email, setEmail] = useState("");
  const [subStatus, setSubStatus] = useState(""); // "", "success", "duplicate", "error", "invalid"
  const [signedUpEmail, setSignedUpEmail] = useState(""); // shown back to the visitor so a typo is easy to spot

  const turnstileContainerRef = useRef(null);
  const turnstileWidgetIdRef = useRef(null);
  const turnstileTokenRef = useRef("");

  // Flyer links look like /?sc=business0007. Count the visit once, remember
  // the code in memory only (so a signup on this page can be credited to it),
  // then tidy it off the address bar so a reload isn't counted twice. Only an
  // exact business0001-business9999 code is used; anything else is ignored.
  const scCodeRef = useRef(null);
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (!params.has("sc")) return;
      const code = cleanScanCode(params.get("sc"));
      params.delete("sc");
      const rest = params.toString();
      window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash);
      if (!code) return;
      scCodeRef.current = code;
      fetch("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
        keepalive: true,
      }).catch(() => {});
    } catch (err) {
      // Counting is best-effort and must never get in the way of the page.
    }
  }, []);

  // Load Cloudflare Turnstile once, then render an invisible widget that
  // verifies real visitors with no click or puzzle for legitimate people -
  // it only challenges something that looks bot-like, and even then it's
  // a quick automatic check, not a "select all the traffic lights" style
  // interaction.
  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) return;

    function renderWidget() {
      if (!window.turnstile || !turnstileContainerRef.current || turnstileWidgetIdRef.current) return;
      turnstileWidgetIdRef.current = window.turnstile.render(turnstileContainerRef.current, {
        sitekey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
        action: "newsletter_signup",
        appearance: "interaction-only",
        callback: (token) => {
          turnstileTokenRef.current = token;
        },
      });
    }

    if (window.turnstile) {
      renderWidget();
    } else {
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
      script.async = true;
      script.onload = renderWidget;
      document.body.appendChild(script);
    }
  }, []);

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase
        .from("events")
        .select("*")
        .in("status", ["approved", "cancelled"])
        .order("date", { ascending: true });
      if (error) {
        setLoadError(true);
      } else {
        setEvents(data || []);
      }
      setLoading(false);
    })();
  }, []);

  // Other towns, shown only while they have an upcoming event (so the button
  // disappears on its own once the event has passed).
  const extraTowns = useMemo(
    () =>
      [...new Set(events.filter((e) => e.date >= today).map((e) => e.town))]
        .filter((t) => t && !CORE_TOWNS.includes(t))
        .sort(),
    [events, today]
  );

  const filtered = useMemo(() => {
    return events
      .filter((e) => {
        if (activeTowns.size > 0 && ![...activeTowns].some((chip) => matchesChip(e, chip))) return false;
        if (range === "all") {
          if (daysBetween(today, e.date) < 0) return false;
        } else if (!inRange(e.date, range, today)) return false;
        if (search.trim()) {
          const q = search.toLowerCase();
          const hay = `${e.title} ${e.description || ""} ${e.location || ""} ${e.town}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
  }, [events, activeTowns, range, search, today]);

  const grouped = useMemo(() => {
    const map = new Map();
    filtered.forEach((e) => {
      if (!map.has(e.date)) map.set(e.date, []);
      map.get(e.date).push(e);
    });
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [filtered]);

  function toggleTown(t) {
    setShowPartners(false); // picking a town goes back to the events
    setActiveTowns((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });
  }

  async function handleSubscribe(ev) {
    ev.preventDefault();
    if (!isValidEmail(email)) {
      setSubStatus("invalid");
      return;
    }
    try {
      const res = await fetch("/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), turnstileToken: turnstileTokenRef.current, sc: scCodeRef.current }),
      });
      const data = await res.json();

      // Get a fresh token ready for the next attempt - each token can
      // only be used once.
      if (window.turnstile && turnstileWidgetIdRef.current) {
        window.turnstile.reset(turnstileWidgetIdRef.current);
        turnstileTokenRef.current = "";
      }

      if (!res.ok) {
        setSubStatus(data.error === "invalid" ? "invalid" : "error");
        return;
      }
      if (data.duplicate) {
        setSubStatus("duplicate");
        return;
      }
      setSignedUpEmail(email.trim().toLowerCase());
      setSubStatus("success");
      setEmail("");
    } catch (err) {
      setSubStatus("error");
    }
  }

  return (
    <div style={{ minHeight: "100vh", background: "#EDE4CC", color: "#2B2420", fontFamily: "'Source Serif 4', Georgia, serif" }}>
      <style>{`
        .be-label { font-family: 'Barlow Condensed', sans-serif; text-transform: uppercase; letter-spacing: 0.08em; }
        .be-btn { cursor: pointer; border: none; font-family: 'Barlow Condensed', sans-serif; text-transform: uppercase; letter-spacing: 0.06em; }
        .be-btn:disabled, fieldset:disabled input { cursor: default; }
        .be-btn:focus-visible, .be-chip:focus-visible, input:focus-visible { outline: 2px solid #9A3324; outline-offset: 2px; }
        @media (prefers-reduced-motion: no-preference) {
          .be-card { transition: transform 0.15s ease; }
          .be-card:hover { transform: translateY(-2px) rotate(0deg) !important; }
        }
        .be-signup { width: 75%; margin: 0 auto 20px; }
        @media (max-width: 640px) { .be-signup { width: 100%; } }
      `}</style>

      <header style={{ borderBottom: "3px double #2B2420", padding: "28px 20px 18px", background: "#E8DFC4" }}>
        <div style={{ maxWidth: 960, margin: "0 auto" }}>
          <div className="be-label" style={{ fontSize: 12, color: "#9A3324", marginBottom: 4 }}>
            Rutherford · East Rutherford · Carlstadt · Lyndhurst · North Arlington · Wallington
          </div>
          <h1 style={{ fontFamily: "'Special Elite', monospace", fontSize: "clamp(28px, 5vw, 44px)", margin: 0, lineHeight: 1.05 }}>
            Rutherford Bulletin
          </h1>
          <p style={{ margin: "6px 0 0", fontSize: 15, color: "#5A5040" }}>
            What's happening around town.
          </p>
        </div>
      </header>

      <main style={{ maxWidth: 960, margin: "0 auto", padding: "24px 20px 60px" }}>
        <section
          className="be-signup"
          style={{
            background: "#E8DFC4",
            border: "2px solid #2B2420",
            borderRadius: 10,
            padding: "10px 14px 8px",
            boxShadow: "4px 5px 7px rgba(43,36,32,0.38)",
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 14px" }}>
            <h2 style={{ fontFamily: "'Special Elite', monospace", fontWeight: 400, fontSize: 18, margin: 0 }}>Get the Monday roundup</h2>
            <form onSubmit={handleSubscribe} style={{ display: "flex", gap: 8, flex: "1 1 280px" }}>
              <input
                type="email"
                aria-label="Your email address"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setSubStatus("");
                }}
                style={{ flex: 1, minWidth: 0, padding: "7px 10px", border: "2px solid #2B2420", borderRadius: 7, background: "#FBF7EB", fontFamily: "'Source Serif 4', serif", fontSize: 14 }}
              />
              <button type="submit" className="be-btn" style={{ background: "#3F5443", color: "#F4EEDB", padding: "7px 18px", borderRadius: 7, fontSize: 15, fontWeight: 700, whiteSpace: "nowrap" }}>
                Sign me up
              </button>
            </form>
          </div>
          {/* Stays empty unless Cloudflare needs the visitor to confirm they're human. */}
          <div ref={turnstileContainerRef}></div>
          <ul style={{ display: "flex", flexWrap: "wrap", gap: "0 16px", listStyle: "none", margin: "7px 0 0", padding: 0, fontSize: 13 }}>
            {["Free, always", "One email a week, nothing else", "Unsubscribe in one click"].map((t) => (
              <li key={t}>
                <span aria-hidden="true" style={{ color: "#3F5443", fontWeight: 700, marginRight: 4 }}>
                  ✓
                </span>
                {t}
              </li>
            ))}
          </ul>
          <p style={{ fontSize: 10.5, color: "#8A7E68", margin: "2px 0 0" }}>
            Weekly event summaries may include sponsored content.
          </p>
          {subStatus === "success" && (
            <div style={{ marginTop: 8, fontSize: 13, color: "#3F5443" }} role="status">
              <p style={{ margin: 0 }}>You're on the list — welcome!</p>
              <p style={{ margin: "6px 0 0", color: "#2B2420" }}>
                You signed up with the following email address:{" "}
                <strong style={{ overflowWrap: "anywhere" }}>{signedUpEmail}</strong>
              </p>
              <p style={{ margin: "4px 0 0", color: "#5A5040" }}>Doesn't look right? Just sign up again with the correct address.</p>
            </div>
          )}
          {subStatus === "duplicate" && <p style={{ margin: "8px 0 0", fontSize: 13, color: "#5A5040" }}>That email's already signed up.</p>}
          {subStatus === "invalid" && <p style={{ margin: "8px 0 0", fontSize: 13, color: "#9A3324" }}>That doesn't look like a valid email.</p>}
          {subStatus === "error" && <p style={{ margin: "8px 0 0", fontSize: 13, color: "#9A3324" }}>Something went wrong — try again in a moment.</p>}
        </section>

        {loadError && !showPartners && (
          <div style={{ background: "#F3D9D9", border: "1px solid #9A3324", padding: "10px 14px", borderRadius: 3, marginBottom: 16, fontSize: 14 }}>
            Couldn't load events right now. Check back in a bit.
          </div>
        )}

        {/* Greyed out and disabled (not removed) in the resources view, so the page doesn't jump. */}
        <fieldset disabled={showPartners} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, opacity: showPartners ? 0.4 : 1 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 18, alignItems: "center" }}>
          <input
            type="text"
            placeholder="Search notices…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: "1 1 200px", padding: "10px 12px", border: "1.5px solid #2B2420", borderRadius: 3, background: "#FBF7EB", fontFamily: "'Source Serif 4', serif", fontSize: 15 }}
          />
        </div>

        <div className="be-label" style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
          {["today", "week", "month", "all"].map((r) => (
            <button
              key={r}
              className="be-btn"
              onClick={() => setRange(r)}
              style={{
                padding: "6px 14px",
                fontSize: 13,
                borderRadius: 20,
                background: range === r ? "#3F5443" : "#FBF7EB",
                color: range === r ? "#F4EEDB" : "#2B2420",
                border: "1.5px solid #3F5443",
              }}
            >
              {r === "today" ? "Today" : r === "week" ? "This Week" : r === "month" ? "This Month" : "All Upcoming"}
            </button>
          ))}
        </div>
        </fieldset>

        {(
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 24 }}>
            {/* The core towns are always shown (gold). Any other town only appears
                (purple) while it has an upcoming event. */}
            {[...CORE_TOWNS.map((t) => ({ name: t, extra: false })), ...extraTowns.map((t) => ({ name: t, extra: true }))].map(({ name: t, extra }) => (
              <button
                key={t}
                className="be-chip be-label"
                onClick={() => toggleTown(t)}
                style={{
                  padding: "6px 12px",
                  fontSize: 12.5,
                  borderRadius: 3,
                  cursor: "pointer",
                  border: `1.5px solid ${extra ? "#6B4E71" : "#C68E17"}`,
                  background: activeTowns.has(t) ? (extra ? "#6B4E71" : "#C68E17") : "transparent",
                  color: activeTowns.has(t) ? (extra ? "#F4EEDB" : "#2B2420") : extra ? "#6B4E71" : "#8A6A12",
                  fontWeight: 600,
                }}
              >
                {t}
              </button>
            ))}
            {PARTNERS.length > 0 && (
              <button
                className="be-chip be-label"
                onClick={() => setShowPartners((v) => !v)}
                aria-pressed={showPartners}
                style={{
                  padding: "6px 12px",
                  fontSize: 12.5,
                  borderRadius: 3,
                  cursor: "pointer",
                  border: "1.5px solid #9A3324",
                  background: showPartners ? "#9A3324" : "transparent",
                  color: showPartners ? "#F4EEDB" : "#9A3324",
                  fontWeight: 600,
                }}
              >
                Rutherford Resources
              </button>
            )}
          </div>
        )}

        {showPartners && (
          <section style={{ marginBottom: 30 }}>
            <h2
              style={{
                fontFamily: "'Barlow Condensed', sans-serif",
                fontSize: 15,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                color: "#9A3324",
                borderBottom: "1.5px solid #B8A576",
                paddingBottom: 6,
                marginBottom: 6,
              }}
            >
              Rutherford resources
            </h2>
            <p style={{ fontSize: 13.5, color: "#5A5040", margin: "0 0 14px", lineHeight: 1.4 }}>
              Good places to find even more happening around town.
            </p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 18 }}>
              {PARTNERS.map((p) => (
                <div
                  key={p.url}
                  className="be-card"
                  style={{
                    background: "#FBF7EB",
                    border: "1.5px solid #2B2420",
                    borderRadius: 3,
                    padding: "14px 16px",
                    boxShadow: "3px 3px 0 rgba(43,36,32,0.2)",
                    color: "#2B2420",
                  }}
                >
                  <div style={{ fontFamily: "'Special Elite', monospace", fontSize: 17, marginBottom: 6 }}>{p.name}</div>
                  <p style={{ fontSize: 13.5, color: "#5A5040", margin: "0 0 10px", lineHeight: 1.4 }}>{p.description}</p>
                  {p.phones && (
                    <p style={{ fontSize: 14, margin: "0 0 10px", lineHeight: 1.6 }}>
                      {p.phones.map((ph) => (
                        <span key={ph.label} style={{ display: "block" }}>
                          {ph.label}:{" "}
                          <a href={`tel:${ph.tel}`} style={{ color: "#2B2420", fontWeight: 600 }}>
                            {ph.display}
                          </a>
                        </span>
                      ))}
                    </p>
                  )}
                  <a
                    href={p.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="be-label"
                    style={{ fontSize: 12.5, color: "#9A3324", fontWeight: 600, textDecoration: "none" }}
                  >
                    Visit site ↗
                  </a>
                </div>
              ))}
            </div>
          </section>
        )}

        {!showPartners && loading && <p style={{ color: "#6B5D4F" }}>Loading the board…</p>}

        {!showPartners && !loading &&
          (grouped.length === 0 ? (
            <div style={{ textAlign: "center", padding: "50px 20px", border: "2px dashed #B8A576", borderRadius: 4 }}>
              <p style={{ fontSize: 17, marginBottom: 4 }}>Nothing posted for this stretch yet.</p>
              <p style={{ fontSize: 14, color: "#6B5D4F", margin: 0 }}>Check back soon, or try a different date range.</p>
            </div>
          ) : (
            grouped.map(([date, evts]) => (
              <section key={date} style={{ marginBottom: 30 }}>
                <h2
                  style={{
                    fontFamily: "'Barlow Condensed', sans-serif",
                    fontSize: 15,
                    letterSpacing: "0.08em",
                    textTransform: "uppercase",
                    color: "#9A3324",
                    borderBottom: "1.5px solid #B8A576",
                    paddingBottom: 6,
                    marginBottom: 14,
                  }}
                >
                  {formatHeaderDate(date)}
                </h2>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 18 }}>
                  {evts.map((e) => (
                    <EventCard key={e.id} e={e} />
                  ))}
                </div>
              </section>
            ))
          ))}
      </main>

      <footer style={{ borderTop: "1.5px solid #B8A576", padding: "18px 20px 28px", background: "#E8DFC4" }}>
        <div style={{ maxWidth: 920, margin: "0 auto", fontSize: 12, color: "#6B5D4F", lineHeight: 1.5, textAlign: "center" }}>
          <p style={{ margin: "0 0 6px" }}>
            Event information on this site is gathered from public sources and may not always be accurate or up to date. Please confirm details with the organizer before you go.
          </p>
          <p style={{ margin: 0 }}>
            <Link href="/submit" style={{ color: "#6B5D4F" }}>
              Submit an event
            </Link>
            {" · "}
            <Link href="/contact" style={{ color: "#6B5D4F" }}>
              Contact
            </Link>
            {" · "}
            <Link href="/privacy" style={{ color: "#6B5D4F" }}>
              Privacy Policy
            </Link>
          </p>
        </div>
      </footer>
    </div>
  );
}

function wasEdited(e) {
  if (!e.updated_at || !e.created_at) return false;
  // A little slack so the initial insert itself doesn't count as an edit.
  return new Date(e.updated_at).getTime() - new Date(e.created_at).getTime() > 60000;
}

function formatShortDate(dateLike) {
  const d = new Date(dateLike);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function EventCard({ e }) {
  const rot = hashRotation(e.id);
  const color = CATS[e.category] || CATS.Other;
  const cancelled = e.status === "cancelled";
  const edited = wasEdited(e);
  return (
    <div
      className="be-card"
      style={{
        background: "#FBF7EB",
        border: "1px solid #D8CBA0",
        borderRadius: 2,
        padding: "18px 16px 14px",
        position: "relative",
        boxShadow: "3px 4px 6px rgba(43,36,32,0.15)",
        transform: `rotate(${rot}deg)`,
        opacity: cancelled ? 0.72 : 1,
      }}
    >
      <span
        style={{
          position: "absolute",
          top: -8,
          left: "50%",
          transform: "translateX(-50%)",
          width: 14,
          height: 14,
          borderRadius: "50%",
          background: cancelled ? "radial-gradient(circle at 35% 30%, #9a9a9a, #5a5a5a)" : "radial-gradient(circle at 35% 30%, #E8896F, #9A3324)",
          boxShadow: "0 2px 3px rgba(0,0,0,0.4)",
        }}
      />

      {cancelled && (
        <div
          style={{
            position: "absolute",
            top: 10,
            right: -6,
            background: "#9A3324",
            color: "#F4EEDB",
            fontFamily: "'Barlow Condensed', sans-serif",
            fontSize: 10.5,
            fontWeight: 700,
            letterSpacing: "0.08em",
            padding: "3px 10px",
            transform: "rotate(6deg)",
            boxShadow: "1px 2px 3px rgba(0,0,0,0.3)",
            display: "flex",
            alignItems: "center",
            gap: 4,
          }}
        >
          ✕ CANCELLED
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: color, flexShrink: 0 }} />
        <span className="be-label" style={{ fontSize: 11, color, fontWeight: 700 }}>
          {e.category}
        </span>
      </div>
      <h3 style={{ fontSize: 17, margin: "0 0 4px", lineHeight: 1.25, textDecoration: cancelled ? "line-through" : "none", textDecorationColor: "#9A3324" }}>
        {e.title}
      </h3>
      <p className="be-label" style={{ fontSize: 12.5, color: "#5A5040", margin: "0 0 8px", letterSpacing: "0.03em" }}>
        {e.time ? `${e.time} · ` : ""}
        {e.town}
        {e.location ? ` · ${e.location}` : ""}
      </p>
      {e.description && (
        <p style={{ fontSize: 14, margin: 0, color: "#3A332B", lineHeight: 1.4 }}>{e.description}</p>
      )}
      {edited && !cancelled && (
        <p
          className="be-label"
          style={{ fontSize: 10.5, color: "#8A7E68", margin: "8px 0 0", letterSpacing: "0.03em" }}
        >
          ✎ updated {formatShortDate(e.updated_at)}
        </p>
      )}
      {e.source_url && (
        <p
          className="be-label"
          style={{ fontSize: 10.5, margin: "8px 0 0", letterSpacing: "0.03em" }}
        >
          <a href={e.source_url} target="_blank" rel="noopener noreferrer" style={{ color: "#8A7E68" }}>
            Source
          </a>
        </p>
      )}
    </div>
  );
}
