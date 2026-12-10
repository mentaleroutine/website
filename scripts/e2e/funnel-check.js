// Funnel regression check for www.mentalroutine.com (homepage → QuickScan hole 1-9 → 19th hole (narratives) → result →
// /assessment). Runs in a real headless browser (Playwright/Chromium). Calls to the portal are
// BLOCKED, so nothing is written to the production database. See README.md in this folder.
//
//   BASE=http://localhost:3123 node funnel-check.js        (local `npx next dev -p 3123`)
//   BASE=https://www.mentalroutine.com node funnel-check.js (live site)
const { chromium } = require("playwright");
const BASE = (process.env.BASE || "http://localhost:3123").replace(/\/$/, "");

let failures = 0;
function check(name, cond, detail = "") {
  console.log(`${cond ? "OK  " : "FAIL"} ${name}${detail ? "  — " + detail : ""}`);
  if (!cond) failures++;
}

async function newPage(browser, locale = "en-US") {
  const ctx = await browser.newContext({ locale, viewport: { width: 1280, height: 900 } });
  // The cookie notice has its own test (cookie-check.js): here the choice is already made, so it stays closed.
  await ctx.addInitScript(() => { try { localStorage.setItem("mr_cookie_consent", JSON.stringify({ choice: "denied", date: "2026-11-15T00:00:00.000Z" })); } catch {} });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Block analytics + the portal; capture Plausible events in window.__ev instead.
  await page.route(/portal\.mentalroutine\.com|\/js\/script\.js|clarity\.ms|\/api\/event/, (r) => r.abort());
  await page.addInitScript(() => {
    window.__ev = [];
    window.plausible = (e, o) => window.__ev.push([e, o && o.props, o]);
  });
  return { ctx, page, errors };
}
const events = (page, name) => page.evaluate((n) => window.__ev.filter((e) => e[0] === n), name);
// Hole 1 (intake) + holes 2-9, stops on the 19th hole (narratives, since 9 Dec 2026).
async function playToTee(page) {
  for (let i = 0; i < 12; i++) {
    if (await page.locator(".tee-page").count()) return true;
    const radio = page.locator('input[name="intake-geslacht"]').first();
    if (await radio.count()) await radio.check();
    if (await page.locator("#intake-jaar").count()) await page.selectOption("#intake-jaar", { index: 30 });
    const hcp = page.locator("#intake-hcp");
    if (await hcp.count()) { await hcp.fill("18"); await hcp.dispatchEvent("input"); await hcp.dispatchEvent("change"); }
    for (const item of await page.locator(".quiz-q-item").all()) {
      const btns = item.locator(".scale-btn");
      if (await btns.count()) await btns.nth(4).click();
    }
    const next = page.locator("#quiz-next-btn");
    if (await next.isEnabled()) await next.click(); else return false;
    await page.waitForTimeout(300);
  }
  return (await page.locator(".tee-page").count()) === 1;
}
const inView = (page, sel) =>
  page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; }, sel);

(async () => {
  const browser = await chromium.launch();

  // 1. Homepage (dec 2026): no "Sound familiar?" block any more; every CTA goes straight to the QuickScan
  {
    const { ctx, page, errors } = await newPage(browser);
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    const h1 = (await page.locator("h1").first().innerText()).replace(/\s+/g, " ");
    check("hero shows P1.1 hook", h1.includes("scorecard still tell a different story"), h1);
    check("no recognition block on the homepage", (await page.locator("#recognise").count()) === 0);
    check("hero CTA → /quickscan", (await page.locator("#hero a", { hasText: "Take the free QuickScan" }).getAttribute("href")) === "/quickscan?start=1&lang=en");
    check("navbar CTA → /quickscan", (await page.locator("header a", { hasText: "Free QuickScan" }).first().getAttribute("href")) === "/quickscan?start=1&lang=en");
    check("footer QuickScan link → /quickscan", (await page.locator("footer nav a").first().getAttribute("href")) === "/quickscan?start=1&lang=en");
    await page.locator("#hero a", { hasText: "Take the free QuickScan" }).click();
    await page.waitForURL(/\/quickscan/);
    await page.waitForTimeout(800);
    check("desktop: full explanation on hole 1", (await page.locator(".quiz-intro").innerText()).includes("Over 9 holes you answer short statements"));
    check("hero CTA opens hole 1 (no tee screen first)", (await page.locator("#intake-jaar").count()) === 1 && (await page.locator(".tee-page").count()) === 0);
    check("hole 1 says it is the MentalRoutine QuickScan", (await page.locator("h1.tee-brand").textContent()) === "The free MentalRoutine QuickScan");
    check("no page errors (homepage)", errors.length === 0, errors.join(" | "));
    await page.goto(BASE + "/?route=P4.2", { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    const h1b = (await page.locator("h1").first().innerText()).replace(/\s+/g, " ");
    check("ad route swaps hero hook", h1b.includes("You can hit the shot in practice"), h1b);
    check("ad route travels to the QuickScan", (await page.locator("#hero a", { hasText: "Take the free QuickScan" }).getAttribute("href")) === "/quickscan?start=1&lang=en&route=P4.2");
    await page.goto(BASE + "/methodology", { waitUntil: "networkidle" });
    check("methodology CTA → /quickscan", (await page.locator("a", { hasText: "Take the free QuickScan" }).last().getAttribute("href")) === "/quickscan?start=1&lang=en");
    await ctx.close();
  }

  // 2. 19th hole (after hole 9, before the score; since 9 Dec 2026): at least one tick, button always in sight on a
  //    phone, ticks → entry_route; an ad route is pre-ticked; back to hole 9 keeps the ticks; then the score
  {
    const { ctx, page, errors } = await newPage(browser, "en-GB");
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto(BASE + "/quickscan?route=P4.2", { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    check("starts on hole 1, no back button there", (await page.locator("#intake-jaar").count()) === 1 && !(await page.locator("#quiz-back-btn").isVisible()));
    const qs = await events(page, "quiz_start");
    check("quiz_start once, non-interactive (page open is no engagement)", qs.length === 1 && qs[0][2].interactive === false);
    await page.mouse.wheel(0, 400); await page.waitForTimeout(200);
    check("no quiz_first_tap from scrolling", (await events(page, "quiz_first_tap")).length === 0);
    check("19th hole reached after hole 9", await playToTee(page));
    const ft = await events(page, "quiz_first_tap");
    check("quiz_first_tap once, on hole 1, with the route", ft.length === 1 && ft[0][1].hole === "1" && ft[0][1].route === "P4.2", JSON.stringify(ft.map((e) => e[1])));
    check("19th hole: title + progress label", (await page.locator("#quiz-progress-label").textContent()) === "The 19th hole");
    check("no score yet before the 19th hole", (await events(page, "quiz_complete")).length === 0);
    const holes = (await events(page, "quiz_hole")).map((e) => e[1].hole).join(",");
    check("quiz_hole for every finished hole, numbered as on screen", holes === "1,2,3,4,5,6,7,8,9", holes);
    check("ad route pre-ticks P4 on the 19th hole", await page.getByRole("checkbox", { name: "I can't reproduce my best golf consistently." }).isChecked());
    await page.getByRole("checkbox", { name: "I can't reproduce my best golf consistently." }).uncheck();
    const btn = page.locator("#tee-next");
    check("button disabled and says why", (await btn.isDisabled()) && (await btn.textContent()) === "Tick at least one", await btn.textContent());
    check("phone: button visible without scrolling", await inView(page, "#tee-next"));
    check("phone: first statement visible without scrolling", await inView(page, ".tee-item"));
    await page.getByText("I can't shake off a bad shot.").click();
    check("one tick is enough", await btn.isEnabled() && (await btn.textContent()) === "See my score →");
    await page.getByText("I want to improve, but I still want golf to be fun.").scrollIntoViewIfNeeded();
    check("phone: button still visible after scrolling down", await inView(page, "#tee-next"));
    await page.getByText("I want to improve, but I still want golf to be fun.").click();
    await page.getByRole("checkbox", { name: "I can't reproduce my best golf consistently." }).check();
    check("counter shows 3 ticked", (await page.locator("#tee-count").innerText()) === "3 ticked");
    check("narrative_click per tick", (await events(page, "narrative_click")).length === 3);
    await page.locator("#tee-back").click();
    await page.waitForTimeout(300);
    check("back from the 19th hole → hole 9", /Hole 9/.test(await page.locator("#quiz-progress-label").textContent()) && (await page.locator(".quiz-q-item").count()) === 5);
    await page.locator("#quiz-next-btn").click();
    await page.waitForTimeout(300);
    check("forward again keeps the ticks", (await page.locator(".tee-item input:checked").count()) === 3);
    await btn.click();
    await page.waitForTimeout(1500);
    check("then the score", await page.locator("#phase-results").isVisible());
    const td = await events(page, "quiz_tee_done");
    check("route = ticks in order, ad keeps its sub-route", td[0] && td[0][1].route === "E1,D4,P4.2", JSON.stringify(td));
    const qc = await events(page, "quiz_complete");
    check("quiz_complete after the 19th hole, with the route", qc.length === 1 && qc[0][1].route === "E1,D4,P4.2", JSON.stringify(qc));
    check("no page errors (19th hole)", errors.length === 0, errors.join(" | "));
    await ctx.close();
  }

  // 3. /quickscan without a route (the ad landing): hole 1 with the brand line and the short explanation; on a
  //    phone the page is never wider than the screen (the 1-10 scale used to stick out); 19th hole: nothing ticked
  for (const [lang, loc] of [["nl", "nl-NL"], ["en", "en-GB"]]) {
    const { ctx, page } = await newPage(browser, loc);
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto(BASE + "/quickscan?utm_source=facebook", { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    check(`[${lang}] /quickscan stays on /quickscan and opens hole 1`, page.url().includes("/quickscan") && (await page.locator("#intake-jaar").count()) === 1, page.url());
    check(`[${lang}] brand line on hole 1`, (await page.locator("h1.tee-brand").textContent()) === (lang === "nl" ? "De gratis MentalRoutine QuickScan" : "The free MentalRoutine QuickScan"));
    const intro = await page.locator(".quiz-intro").innerText();
    check(`[${lang}] phone: short explanation on hole 1 (2 sentences)`, lang === "nl"
      ? intro === "Welkom bij de MentalRoutine QuickScan. Beantwoord de vragen en zie binnen 5 minuten je uitslag op je scherm."
      : intro === "Welcome to the MentalRoutine QuickScan. Answer the questions and see your result on screen within 5 minutes.", intro);
    check(`[${lang}] phone: first question visible without scrolling`, await inView(page, ".quiz-q-item"));
    const w1 = await page.evaluate(() => [window.innerWidth, document.documentElement.scrollWidth]);
    check(`[${lang}] phone: hole 1 fits the screen`, w1[1] <= w1[0], w1.join(" / "));
    await page.locator('input[name="intake-geslacht"]').first().check();
    await page.selectOption("#intake-jaar", { index: 30 });
    const hcp = page.locator("#intake-hcp"); await hcp.fill("18"); await hcp.dispatchEvent("input"); await hcp.dispatchEvent("change");
    await page.locator("#quiz-next-btn").click(); await page.waitForTimeout(500);
    const breed = await page.evaluate(() => [window.innerWidth, document.documentElement.scrollWidth]);
    check(`[${lang}] phone: hole 2 fits the screen (no sideways scroll)`, breed[1] <= breed[0], breed.join(" / "));
    check(`[${lang}] 19th hole reached`, await playToTee(page));
    check(`[${lang}] instruction above the list`, (await page.locator(".tee-instr").innerText()).includes(lang === "nl" ? "minstens één" : "at least one"));
    check(`[${lang}] 12 statements, none ticked`, (await page.locator(".tee-item input").count()) === 12 && (await page.locator(".tee-item input:checked").count()) === 0);
    const teeW = await page.evaluate(() => [window.innerWidth, document.documentElement.scrollWidth]);
    check(`[${lang}] phone: 19th hole fits the screen`, teeW[1] <= teeW[0], teeW.join(" / "));
    await ctx.close();
  }

  // 4. Language detection: ?lang > remembered choice > browser language > EN
  for (const [loc, expect] of [["nl-NL", "Hoe het werkt"], ["de-DE", "So funktioniert's"], ["fr-FR", "Comment ça marche"], ["es-ES", "Cómo funciona"], ["it-IT", "How it works"]]) {
    const { ctx, page } = await newPage(browser, loc);
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    check(`browser ${loc} → right language`, (await page.locator("header").innerText()).includes(expect));
    await ctx.close();
  }

  // 5. Full QuickScan play-through (NL + EN): result screen promises + bands + no share buttons
  for (const lang of ["nl", "en"]) {
    const { ctx, page, errors } = await newPage(browser, lang === "nl" ? "nl-NL" : "en-US");
    await page.goto(`${BASE}/quickscan?start=1&lang=${lang}&route=P1,E2`, { waitUntil: "networkidle" });
    for (let i = 0; i < 15; i++) {
      if (await page.locator("#phase-results").isVisible()) break;
      if (await page.locator(".tee-page").count()) { await page.locator(".tee-item").first().click(); await page.locator("#tee-next").click(); await page.waitForTimeout(300); continue; }
      const radio = page.locator('input[name="intake-geslacht"]').first();
      if (await radio.count()) await radio.check();
      if (await page.locator("#intake-jaar").count()) await page.selectOption("#intake-jaar", { index: 30 });
      const hcp = page.locator("#intake-hcp");
      if (await hcp.count()) { await hcp.fill("18"); await hcp.dispatchEvent("input"); await hcp.dispatchEvent("change"); }
      for (const item of await page.locator(".quiz-q-item").all()) {
        const btns = item.locator(".scale-btn");
        const n = await btns.count();
        if (n) await btns.nth(Math.floor(Math.random() * n)).click();
      }
      const next = page.locator("#quiz-next-btn");
      if (await next.isEnabled()) await next.click(); else break;
      await page.waitForTimeout(350);
    }
    await page.waitForTimeout(2500);
    check(`[${lang}] result screen reached`, await page.locator("#phase-results").isVisible());
    const bands = await page.locator(".donut-niveau").allInnerTexts();
    const okBands = lang === "nl" ? /^(GROEIPUNT|WERKGEBIED|STERKTE)$/i : /^(GROWTH AREA|WORKING AREA|STRENGTH)$/i;
    check(`[${lang}] phase badges use portal bands`, bands.length === 3 && bands.every((b) => okBands.test(b.trim())), bands.join(","));
    const steps = await page.locator(".domain-bar-name").allInnerTexts();
    check(`[${lang}] only strongest step + biggest growth opportunity named, the other 6 locked`, steps.length === 3 && /6/.test(steps[2]), steps.join(","));
    check(`[${lang}] no print button`, (await page.locator(".result-print-btn, [onclick*='print']").count()) === 0);
    check(`[${lang}] hero button goes to the form`, (await page.locator(".result-hero-cta").getAttribute("href")) === "#optin-h2");
    check(`[${lang}] PDF preview block hidden`, !(await page.locator(".pdf-preview-section").isVisible()));
    check(`[${lang}] no share buttons`, (await page.locator(".share-buttons, .thanks-share").count()) === 0);
    check(`[${lang}] no sample training report in "what you get"`, (await page.locator('a[href*="sample-training-report"]').count()) === 0);
    const checklist = (await page.locator("#optin-checklist").innerText()).toLowerCase();
    check(`[${lang}] no "exercises tailored to your handicap" promise`, !/oefeningen op maat|exercises tailored/.test(checklist));
    check(`[${lang}] offer: report, e-book, code until 31 March 2027, tips by email`, lang === "nl"
      ? /11 pagina/.test(checklist) && /e-book/.test(checklist) && /31 maart 2027/.test(checklist) && /afmelden/.test(checklist)
      : /11-page/.test(checklist) && /e-book/.test(checklist) && /31 march 2027/.test(checklist) && /unsubscribe/.test(checklist), checklist);
    check(`[${lang}] e-book button on the thank-you screen`, (await page.locator("#optin-ebook").getAttribute("href")) === `/api/ebook?lang=${lang}&source=quickscan`);
    check(`[${lang}] "already convinced" → /assessment?lang=${lang}`, (await page.locator("#optin-buy-escape").getAttribute("href")) === `/assessment?lang=${lang}`);
    check(`[${lang}] sample link → /samples (QuickScan, new tab)`, (await page.locator("#optin-sample-link").getAttribute("href")) === `/samples?report=quickscan&source=quiz&lang=${lang}` && (await page.locator("#optin-sample-link").getAttribute("target")) === "_blank");
    check(`[${lang}] no page errors (QuickScan)`, errors.length === 0, errors.join(" | "));
    await ctx.close();
  }

  // 6. Quiet ways into /assessment: link below the FAQ + footer menu; page shows QUICKSCAN10
  {
    const { ctx, page } = await newPage(browser, "nl-NL");
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    check("FAQ link → /assessment?lang=nl", (await page.locator("#faq a", { hasText: "MentalRoutine Assessment" }).getAttribute("href")) === "/assessment?lang=nl");
    check("footer link → /assessment?lang=nl", (await page.locator("footer nav a", { hasText: "Het volledige assessment" }).getAttribute("href")) === "/assessment?lang=nl");
    await page.goto(BASE + "/assessment?lang=nl", { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    const h1 = (await page.locator("h1").first().innerText()).replace(/\s+/g, " ");
    check("/assessment headline (no overclaim)", h1.includes("Je hele mentale spel, stap voor stap"), h1);
    check("/assessment mentions QUICKSCAN10", (await page.content()).includes("QUICKSCAN10"));
    await ctx.close();
  }

  // 7. Sample reports: three golfers × QuickScan / profile / training, NL or EN reports, old URLs redirect
  {
    const { ctx, page, errors } = await newPage(browser, "nl-NL");
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    check("homepage sample link → /samples", (await page.locator("#hero a", { hasText: "voorbeeldrapporten" }).getAttribute("href")) === "/samples?lang=nl&source=home");
    await page.goto(BASE + "/assessment?lang=nl", { waitUntil: "networkidle" });
    const prev = page.locator("a", { hasText: "Bekijk voorbeeldrapporten" });
    check("/assessment preview → /samples in a new tab", (await prev.getAttribute("href")) === "/samples?report=profile&source=assessment" && (await prev.getAttribute("target")) === "_blank");
    await page.goto(BASE + "/voorbeelden?lang=nl&golfer=sam&report=quickscan", { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    check("/voorbeelden → /samples (query kept)", page.url().includes("/samples?") && page.url().includes("golfer=sam"), page.url());
    const imgs = () => page.locator("#viewer img").evaluateAll((els) => els.map((e) => e.getAttribute("src")));
    let src = await imgs();
    check("deep link shows Sam's NL QuickScan (11 pages)", src.length === 11 && src[0] === "/samples/sam/quickscan-nl/p01.webp", src[0]);
    const first = await page.evaluate(() => fetch("/samples/sam/quickscan-nl/p01.webp").then((r) => r.status + " " + r.headers.get("content-type")));
    check("page image is served", first === "200 image/webp", first);
    await page.getByRole("tab", { name: /Chris/ }).click();
    src = await imgs();
    check("switching golfer keeps the report", src[0] === "/samples/chris/quickscan-nl/p01.webp", src[0]);
    check("…and updates the url", page.url().includes("golfer=chris") && page.url().includes("report=quickscan"));
    const views = await events(page, "sample_view");
    check("sample_view events (deep link + pick)", views.length === 2 && views[1][1].golfer === "chris", JSON.stringify(views));
    await page.getByRole("tab", { name: /Trainingsrapport/ }).click();
    const viewer = await page.locator("#viewer").innerText();
    check("missing sample shows 'coming soon', no broken images", (await imgs()).length > 0 || viewer.includes("binnenkort"), viewer.slice(0, 80));
    await page.goto(BASE + "/samples?lang=de&golfer=alex&report=training", { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    src = await imgs();
    check("DE visitor gets the EN reports", src[0] === "/reports/training-samples/alex/p01.webp", src[0]);
    check("…with a language note", (await page.content()).includes("auf Englisch"));
    await page.goto(BASE + "/reports/sample-standard.html", { waitUntil: "networkidle" });
    check("old sample profile URL → /samples", page.url().includes("/samples?report=profile"), page.url());
    check("no page errors (samples)", errors.length === 0, errors.join(" | "));
    await ctx.close();
  }

  // 8. /pro-program: NL + EN via the site language (10-11-2026); LinkedIn optional; intro price + date on the page
  for (const [q, expectH1, expectLinkedIn, expectPrice] of [
    ["?lang=nl", "Een tweede lesaanbod", "optioneel", "31 maart 2027"],
    ["?lang=en", "A Second Revenue Stream", "optional", "31 March 2027"],
    ["?lang=de", "A Second Revenue Stream", "optional", "31 March 2027"],   // other languages → English
  ]) {
    const { ctx, page, errors } = await newPage(browser, "en-US");
    await page.goto(BASE + "/pro-program" + q, { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    const h1 = (await page.locator("h1").first().innerText()).replace(/\s+/g, " ");
    check(`pro-program ${q} h1`, h1.includes(expectH1), h1);
    const body = await page.locator("main").innerText();
    check(`pro-program ${q} LinkedIn optional`, body.includes(expectLinkedIn));
    check(`pro-program ${q} intro price + date`, body.includes("$199") && body.includes("$299") && body.includes(expectPrice));
    check(`pro-program ${q} LinkedIn not required`, (await page.locator("#pro-form input[type=url]").getAttribute("required")) === null);
    check(`pro-program ${q} no page errors`, errors.length === 0, errors.join(" | "));
    await ctx.close();
  }
  // …and the NL/EN switch in the hero changes the page and is remembered without ?lang
  {
    const { ctx, page } = await newPage(browser, "en-US");
    await page.goto(BASE + "/pro-program?lang=en", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "NL", exact: true }).click();
    await page.waitForTimeout(400);
    check("pro-program switch EN→NL", (await page.locator("h1").first().innerText()).includes("Een tweede lesaanbod"));
    await page.goto(BASE + "/pro-program", { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    check("pro-program switch remembered", (await page.locator("h1").first().innerText()).includes("Een tweede lesaanbod"));
    await ctx.close();
  }

  await browser.close();
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : "\nALL CHECKS PASSED");
  process.exit(failures ? 1 : 0);
})();
