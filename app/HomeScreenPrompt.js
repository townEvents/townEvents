"use client";

import { useState, useEffect } from "react";

// "Add Rutherford Bulletin to your home screen" bar for phones. It shows from
// the second visit on, never on computers, never when the site was opened from
// the home screen, and not again after someone taps Add or the close button.
// Everything it remembers stays on the visitor's phone; nothing is sent.

const DONE_KEY = "rb_home_prompt";
const VISITS_KEY = "rb_visits";
const NEW_VISIT_AFTER_MS = 30 * 60 * 1000; // a reload soon after isn't a new visit

// Android tells the page when it can be added. That can happen before the page
// has finished drawing, so start listening as soon as this file loads.
let installEvent = null;
let onInstallEvent = null;
const isAndroidPhone = () => /Android/.test(navigator.userAgent) && /Mobile/.test(navigator.userAgent);

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    if (!isAndroidPhone()) return; // leave computers and tablets alone
    e.preventDefault(); // we show our own bar instead of the browser's
    installEvent = e;
    if (onInstallEvent) onInstallEvent();
  });
  window.addEventListener("appinstalled", () => remember(DONE_KEY, "done"));
}

function remember(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch (err) {
    // Storage is blocked; nothing to do.
  }
}

// Counts this visit and says which number it is. Returns 0 if the phone won't
// let us remember anything, so we never nag someone on every single load.
function countVisit() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(VISITS_KEY) || "{}");
    const now = Date.now();
    let count = Number(saved.count) || 0;
    if (!saved.last || now - saved.last > NEW_VISIT_AFTER_MS) count += 1;
    window.localStorage.setItem(VISITS_KEY, JSON.stringify({ count, last: now }));
    return count;
  } catch (err) {
    return 0;
  }
}

function openedFromHomeScreen() {
  return window.navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
}

// iPhone browsers that can add to the home screen identify as Safari. The
// built-in browsers inside Facebook, Instagram and similar apps can't.
function canAddOnIPhone() {
  const ua = navigator.userAgent;
  return /iPhone|iPod/.test(ua) && /Safari\//.test(ua) && !/FBAN|FBAV|Instagram|Line\//.test(ua);
}

export default function HomeScreenPrompt() {
  const [mode, setMode] = useState(""); // "" (hidden), "android", "iphone", "iphone-steps"

  useEffect(() => {
    if (openedFromHomeScreen()) {
      remember(DONE_KEY, "done");
      return;
    }
    const visit = countVisit();
    try {
      if (window.localStorage.getItem(DONE_KEY)) return;
    } catch (err) {
      return;
    }
    if (visit < 2) return;

    if (canAddOnIPhone()) {
      setMode("iphone");
      return;
    }
    const showAndroid = () => {
      if (!/FB_IAB|FBAN|FBAV|Instagram|Line\//.test(navigator.userAgent)) setMode("android");
    };
    onInstallEvent = showAndroid;
    if (installEvent) showAndroid();
    return () => {
      onInstallEvent = null;
    };
  }, []);

  if (!mode) return null;

  function close() {
    remember(DONE_KEY, "done");
    setMode("");
  }

  async function add() {
    remember(DONE_KEY, "done");
    if (mode === "iphone") {
      setMode("iphone-steps");
      return;
    }
    const event = installEvent;
    installEvent = null; // the browser only lets it be used once
    setMode("");
    try {
      await event.prompt();
    } catch (err) {
      // The browser declined to show its prompt; nothing else to do.
    }
  }

  return (
    <>
      {/* Room below the footer so the bar never covers its links. */}
      <div aria-hidden="true" style={{ height: 96, background: "#E8DFC4" }} />
      <div
        role="region"
        aria-label="Add to home screen"
        style={{
          position: "fixed",
          left: 10,
          right: 10,
          bottom: "calc(12px + env(safe-area-inset-bottom, 0px))",
          maxWidth: 420,
          margin: "0 auto",
          zIndex: 50,
          display: "flex",
          alignItems: "center",
          gap: 10,
          background: "#FBF7EB",
          color: "#2B2420",
          border: "2px solid #2B2420",
          borderRadius: 12,
          boxShadow: "4px 5px 9px rgba(43,36,32,0.42)",
          padding: "10px 6px 10px 12px",
        }}
      >
        <img src="/icon-192.png" alt="" width={42} height={42} style={{ border: "1.5px solid #2B2420", borderRadius: 10, flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0, fontFamily: "'Special Elite', monospace", fontSize: 15, lineHeight: 1.25 }}>
          {mode === "iphone-steps" ? (
            <span role="status">
              Tap{" "}
              <svg width="14" height="17" viewBox="0 0 14 17" style={{ verticalAlign: "-2px" }} aria-hidden="true">
                <path d="M4 6H2v10h10V6h-2M7 1v10M4 4l3-3 3 3" fill="none" stroke="#2B2420" strokeWidth="1.6" />
              </svg>{" "}
              Share, then “Add to Home Screen”
            </span>
          ) : (
            "Add Rutherford Bulletin to your home screen"
          )}
        </div>
        {mode !== "iphone-steps" && (
          <button
            type="button"
            onClick={add}
            style={{
              cursor: "pointer",
              border: "none",
              borderRadius: 7,
              background: "#3F5443",
              color: "#F4EEDB",
              padding: "8px 16px",
              fontFamily: "'Barlow Condensed', sans-serif",
              fontSize: 15,
              fontWeight: 700,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
            }}
          >
            Add
          </button>
        )}
        <button
          type="button"
          onClick={close}
          aria-label="Close"
          style={{ cursor: "pointer", border: "none", background: "transparent", color: "#6B5D4F", fontSize: 22, lineHeight: 1, padding: "8px 8px", alignSelf: "flex-start", marginTop: -8 }}
        >
          ×
        </button>
      </div>
    </>
  );
}
