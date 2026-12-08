// Mobile load speed of the QuickScan (8 Dec 2026): 5 loads with Google's "average phone" settings
// (1.6 Mbit/s, 150 ms latency, CPU x4). Analytics, Facebook and the portal are blocked, so nothing is counted.
//   node speed-check.js https://www.mentalroutine.com/quickscan
const { chromium, devices } = require("playwright");
const URL = process.argv[2] || "https://www.mentalroutine.com/quickscan", RUNS = 5;
(async () => {
  const b = await chromium.launch();
  const rows = [];
  for (let i = 0; i < RUNS; i++) {
    const ctx = await b.newContext({ ...devices["Moto G4"] || devices["Pixel 5"], locale: "nl-NL" });
    await ctx.addInitScript(() => {
      localStorage.setItem("mr_cookie_consent", JSON.stringify({ choice: "denied", date: "2026-12-08T00:00:00.000Z" }));
      window.__lcp = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
      window.__cls = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
    });
    const p = await ctx.newPage();
    const blocked = [];
    await p.route(/portal\.mentalroutine\.com|\/js\/script\.js|plausible|clarity\.ms|\/api\/event|facebook|fbevents/, r => { blocked.push(r.request().url()); r.abort(); });
    const cdp = await ctx.newCDPSession(p);
    await cdp.send("Network.enable");
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    let bytes = 0; const res = [];
    cdp.on("Network.loadingFinished", e => { bytes += e.encodedDataLength; });
    cdp.on("Network.responseReceived", e => res.push([e.response.url, e.type]));
    const t0 = Date.now();
    await p.goto(URL, { waitUntil: "load", timeout: 120000 });
    const loadMs = Date.now() - t0;
    await p.waitForSelector(".tee-item", { timeout: 60000 });
    const teeMs = Date.now() - t0;
    await p.waitForTimeout(1500);
    const m = await p.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0];
      const fcp = performance.getEntriesByName("first-contentful-paint")[0];
      return { ttfb: nav.responseStart, fcp: fcp ? fcp.startTime : null, lcp: window.__lcp, dcl: nav.domContentLoadedEventEnd, cls: window.__cls, html: nav.encodedBodySize };
    });
    rows.push({ ...m, loadMs, teeMs, kb: Math.round(bytes / 1024), n: res.length });
    if (i === 0) { console.log("bestanden:"); const seen = {}; res.forEach(([u, t]) => { const k = t; seen[k] = (seen[k] || 0) + 1; }); console.log(JSON.stringify(seen), "geblokkeerd:", blocked.length); console.log("HTML gecomprimeerd KB:", Math.round(m.html / 1024)); }
    await ctx.close();
  }
  const med = k => { const v = rows.map(r => r[k]).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
  for (const k of ["ttfb", "fcp", "lcp", "dcl", "loadMs", "teeMs", "kb", "n"]) console.log(k, "mediaan:", Math.round(med(k)), " alle:", rows.map(r => Math.round(r[k])).join(","));
  console.log("cls mediaan:", med("cls").toFixed(3));
  await b.close();
})();
