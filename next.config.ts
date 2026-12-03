import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      // The free e-book downloads straight away instead of opening in the browser (menu item, 3 December 2026).
      {
        source: "/ebook/:file*",
        headers: [
          { key: "Content-Disposition", value: "attachment" },
          { key: "X-Robots-Tag", value: "noindex" },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/js/script.js",
        destination: "https://plausible.io/js/script.outbound-links.file-downloads.js",
      },
      {
        source: "/api/event",
        destination: "https://plausible.io/api/event",
      },
      // Serve the standalone QuickScan (public/quiz.html) on the clean /quickscan
      // URL. The URL stays /quickscan (rewrite, not redirect) so it doesn't loop
      // with the /quiz.html → /quickscan redirect below.
      {
        source: "/quickscan",
        destination: "/quiz.html",
      },
    ];
  },
  async redirects() {
    return [
      // The cold email domains (mentalroutine.org, mentalroutine.net, mentalroutines.com, with and
      // without www) send every path to the main site (28 November 2026). They are attached to this
      // Vercel project; their mail stays at Google Workspace (MX at TransIP).
      ...["mentalroutine.org", "mentalroutine.net", "mentalroutines.com"].flatMap((domain) =>
        [domain, `www.${domain}`].map((host) => ({
          source: "/:path*",
          has: [{ type: "host" as const, value: host }],
          destination: "https://www.mentalroutine.com/:path*",
          permanent: true,
        })),
      ),
      // Old QuickScan URL → clean URL.
      { source: "/quiz.html", destination: "/quickscan", permanent: true },
      // The QuickScan only starts from "Sound familiar?" on the homepage, where the golfer
      // ticks the entry narratives they recognise (?route=P1,E2). A visit without a route
      // (old links, bio links, the old QuickScan landing) goes there first; lang carries over.
      // Not permanent: browsers must not cache it in case the landing comes back.
      {
        source: "/quickscan",
        missing: [{ type: "query", key: "route" }],
        has: [{ type: "query", key: "lang", value: "(?<lang>en|nl|de|fr|es)" }],
        destination: "/?lang=:lang#recognise",
        permanent: false,
      },
      {
        source: "/quickscan",
        missing: [{ type: "query", key: "route" }],
        destination: "/#recognise",
        permanent: false,
      },
      // Dutch alias for the sample reports page (query string carries over).
      { source: "/voorbeelden", destination: "/samples", permanent: true },
      // Dutch alias for the Terms and Conditions (query string carries over).
      { source: "/voorwaarden", destination: "/terms", permanent: true },
      // The old single sample profile (Sep 2026 template) is superseded by /samples.
      { source: "/reports/sample-standard.html", destination: "/samples?report=profile", permanent: true },
      { source: "/reports/sample-training-report.html", destination: "/samples?report=training", permanent: true },
      // Mastery is no longer a product; the old explainer page → the assessment.
      { source: "/assessment-mastery.html", destination: "/assessment", permanent: true },
      // The old Foundation subsite is superseded by the /assessment page.
      { source: "/assessment-foundation.html", destination: "/assessment", permanent: true },
      // The old Standard explainer page is still linked from older social videos (17 Nov 2026).
      { source: "/assessment-standard.html", destination: "/assessment", permanent: true },
    ];
  },
};

export default nextConfig;
