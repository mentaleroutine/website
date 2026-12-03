import { NextResponse } from "next/server";

// Free e-book (3 December 2026, Berend): the menu item "Gratis e-book / Free e-book" links here.
// Dutch gets the Dutch PDF, every other language the English one. Each download is counted in the
// portal (activity_events, event_type "ebook_download"; admin page "E-book-downloads") and the browser
// is then sent on to the PDF, which next.config.ts serves as an attachment (direct download, no page).
// The menu also sends the Plausible event "ebook_download" (props lang, source).
const FILES = {
  nl: "/ebook/Mentale_Routine_voor_Golf.pdf",
  en: "/ebook/Mental_Routine_for_Golf.pdf",
} as const;

// Link previews and crawlers are not downloads.
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|slack|discord|linkedin|embedly|headless|python|curl|wget/i;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const lang = url.searchParams.get("lang") === "nl" ? "nl" : "en";
  const source = (url.searchParams.get("source") ?? "nav").replace(/[^a-z0-9_-]/gi, "").slice(0, 30) || "nav";
  const ua = req.headers.get("user-agent") ?? "";

  const portal = process.env.PORTAL_API_URL;
  const secret = process.env.PRO_APPLICATION_SECRET;
  if (portal && secret && ua && !BOT.test(ua)) {
    try {
      // Short timeout: the download never waits long for the counter.
      const r = await fetch(`${portal.replace(/\/$/, "")}/api/public/ebook-download`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Pro-Application-Key": secret },
        body: JSON.stringify({ lang, source }),
        signal: AbortSignal.timeout(1500),
      });
      if (!r.ok) console.warn(`[ebook] portal counter: status ${r.status}`);
    } catch (err) {
      console.warn("[ebook] portal counter unreachable", err);
    }
  }

  const res = NextResponse.redirect(new URL(FILES[lang], url), 302);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("X-Robots-Tag", "noindex");
  return res;
}
