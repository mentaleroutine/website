/**
 * Cookie consent (decision of the client, 15-11-2026): Microsoft Clarity (and, once META_PIXEL_ID is set, the Meta
 * Pixel) is only loaded after the visitor has chosen "Accept" in the cookie notice (components/cookie-consent.tsx). Plausible runs without cookies and needs
 * no consent.
 *
 * The choice is kept in localStorage (NOT in a cookie): key `mr_cookie_consent`, value
 * `{"choice":"granted"|"denied","date":"<ISO date>"}`. No choice = Clarity is not loaded.
 * public/quiz.html (the standalone QuickScan) reads the same key before it loads Clarity.
 */
export const CONSENT_KEY = "mr_cookie_consent";
export const OPEN_EVENT = "mr:cookie-settings";          // dispatched by the "Cookie settings" links
export const CLARITY_ID = "w8rr4hfxpz";
// Meta Pixel (3 December 2026, Berend: retargeting for Facebook/Instagram ads). Loaded under the same consent as
// Clarity. Empty = switched off: nothing of Meta loads and the notice does not mention it. Setting an ID raises the
// consent version, so visitors who accepted before (Clarity only) are asked again.
export const META_PIXEL_ID = "1527146412668823";
export const CONSENT_VERSION = META_PIXEL_ID ? 2 : 1;

export type ConsentChoice = "granted" | "denied";

export function readConsent(): ConsentChoice | null {
  try {
    const raw = localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { choice?: unknown; v?: unknown };
    if (v.choice === "denied") return "denied";
    // A "yes" given before the Meta Pixel was added covered Clarity only: ask again.
    if (v.choice === "granted") return (Number(v.v) || 1) >= CONSENT_VERSION ? "granted" : null;
    return null;
  } catch {
    return null;
  }
}

export function writeConsent(choice: ConsentChoice): void {
  try {
    localStorage.setItem(CONSENT_KEY, JSON.stringify({ choice, v: CONSENT_VERSION, date: new Date().toISOString() }));
  } catch { /* private mode: the notice simply returns on the next visit */ }
}

type ClarityWindow = Window & { clarity?: ((...args: unknown[]) => void) & { q?: unknown[] } };

/** Adds the Clarity tag once. Only ever called after consent. */
export function loadClarity(): void {
  const w = window as ClarityWindow;
  if (document.getElementById("mr-clarity")) return;
  w.clarity = w.clarity || Object.assign(function (...args: unknown[]) { (w.clarity!.q = w.clarity!.q || []).push(args); }, {});
  const t = document.createElement("script");
  t.id = "mr-clarity";
  t.async = true;
  t.src = `https://www.clarity.ms/tag/${CLARITY_ID}`;
  document.head.appendChild(t);
}

const CLARITY_COOKIES = ["_clck", "_clsk", "CLID", "ANONCHK", "MR", "MUID", "SM"];

/**
 * Withdrawn consent: tell a running Clarity to stop and drop its cookies, and expire the Clarity cookies we can reach
 * (our own domain). Cookies on clarity.ms / bing.com belong to Microsoft and cannot be removed from here.
 * Clarity is not loaded again on the next page load.
 */
export function removeClarity(): void {
  try { (window as ClarityWindow).clarity?.("consent", false); } catch { /* not loaded */ }
  const host = window.location.hostname;
  const parts = host.split(".");
  const domains = new Set<string>(["", host, `.${host}`]);
  if (parts.length >= 2) domains.add(`.${parts.slice(-2).join(".")}`);
  for (const name of CLARITY_COOKIES) {
    for (const d of domains) {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${d ? `; domain=${d}` : ""}`;
    }
  }
}

// ── Meta Pixel ────────────────────────────────────────────────────────────────────────────────────────────────────
type Fbq = ((...args: unknown[]) => void) & { callMethod?: (...a: unknown[]) => void; queue?: unknown[]; push?: unknown; loaded?: boolean; version?: string };
type MetaWindow = Window & { fbq?: Fbq; _fbq?: Fbq };

/** Adds the Meta Pixel once and counts the first page view. Only ever called after consent. */
export function loadMetaPixel(): void {
  if (!META_PIXEL_ID || document.getElementById("mr-meta-pixel")) return;
  const w = window as MetaWindow;
  if (!w.fbq) {
    const n: Fbq = function (...args: unknown[]) {
      if (n.callMethod) n.callMethod(...args); else n.queue!.push(args);
    } as Fbq;
    n.push = n; n.loaded = true; n.version = "2.0"; n.queue = [];
    w.fbq = n; if (!w._fbq) w._fbq = n;
  }
  const t = document.createElement("script");
  t.id = "mr-meta-pixel";
  t.async = true;
  t.src = "https://connect.facebook.net/en_US/fbevents.js";
  document.head.appendChild(t);
  w.fbq!("init", META_PIXEL_ID);
  w.fbq!("track", "PageView");
}

/** A Meta event, only when the pixel is loaded (so only with consent). Standard events (Lead, PageView) or custom. */
export function metaTrack(name: string, params?: Record<string, string>, custom = true): void {
  const w = window as MetaWindow;
  if (!META_PIXEL_ID || !w.fbq || !document.getElementById("mr-meta-pixel")) return;
  w.fbq(custom ? "trackCustom" : "track", name, params ?? {});
}

/** Withdrawn consent: tell the pixel to stop and expire its cookies on our domain. */
export function removeMetaPixel(): void {
  try { (window as MetaWindow).fbq?.("consent", "revoke"); } catch { /* not loaded */ }
  const host = window.location.hostname;
  const parts = host.split(".");
  const domains = new Set<string>(["", host, `.${host}`]);
  if (parts.length >= 2) domains.add(`.${parts.slice(-2).join(".")}`);
  for (const name of ["_fbp", "_fbc"]) {
    for (const d of domains) {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${d ? `; domain=${d}` : ""}`;
    }
  }
}
