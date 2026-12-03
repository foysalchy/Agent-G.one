import type { Page } from "playwright-core";
import { launch } from "./qa";

// Business search by reading Google Maps in an ordinary headless browser (no paid API).
// Deliberately slow and small. It never tries to get around a CAPTCHA or "unusual traffic" page: it stops.

export type Place = { name: string; rating: number | null; reviews: number | null; website: string; phone: string; address: string; mapsUrl: string };

const MAX_RESULTS = 15;
const MAX_PER_DAY = 40;
const PAUSE_MS = 1500;
const BLOCK_MS = 6 * 3600_000;

type State = { queue: Promise<unknown>; stamps: number[]; blockedUntil: number };
const g = globalThis as unknown as { mapsScrape?: State };
const state = (g.mapsScrape ??= { queue: Promise.resolve(), stamps: [], blockedUntil: 0 });

class Blocked extends Error {}

async function guard(page: Page) {
  const url = page.url();
  const asked = /\/sorry\/|recaptcha/i.test(url) || (await page.locator('iframe[src*="recaptcha"], #captcha-form').count()) > 0;
  if (asked) throw new Blocked("Google Maps asked for a human check, so the search stopped. Try again in a few hours.");
}

async function open(page: Page, url: string) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
  // cookie question shown in some countries: choose the private answer
  if (/consent\.google\./.test(page.url())) await page.getByRole("button", { name: /reject all/i }).first().click({ timeout: 10_000 });
  await guard(page);
}

async function readPlace(page: Page): Promise<Place | null> {
  const loaded = await page.waitForSelector("h1.DUwDvf, button[data-item-id]", { timeout: 12_000 }).then(() => true).catch(() => false);
  if (!loaded) return null;
  await page.waitForSelector("button[data-item-id], a[data-item-id]", { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(500);
  const raw = await page.evaluate(() => {
    const main = [...document.querySelectorAll('div[role="main"]')].find((m) => m.querySelector("h1.DUwDvf")) ?? document;
    const attr = (sel: string, a: string) => main.querySelector(sel)?.getAttribute(a) ?? "";
    return {
      name: main.querySelector("h1")?.textContent?.trim() ?? "",
      rating: (main.querySelector("div.F7nice") as HTMLElement | null)?.innerText ?? "",
      website: attr('a[data-item-id="authority"]', "href"),
      phone: attr('button[data-item-id^="phone:tel:"]', "data-item-id").replace("phone:tel:", ""),
      address: attr('button[data-item-id="address"]', "aria-label").replace(/^[^:]*:\s*/, ""),
      details: main.querySelectorAll("[data-item-id]").length,
    };
  });
  // without the detail rows we cannot honestly say a business has no website
  if (!raw.name || !raw.details) return null;
  const m = raw.rating.replace(/\n/g, " ").match(/(\d[.,]\d)\D*([\d.,]+)?/);
  return {
    name: raw.name,
    rating: m ? Number(m[1].replace(",", ".")) : null,
    reviews: m?.[2] ? Number(m[2].replace(/\D/g, "")) : null,
    website: raw.website,
    phone: raw.phone,
    address: raw.address.trim(),
    mapsUrl: page.url().split("/data=")[0],
  };
}

async function search(query: string, limit: number): Promise<Place[]> {
  const browser = await launch();
  const deadline = Date.now() + 150_000;
  try {
    const context = await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await page.route("**/*", (r) => (["image", "media", "font"].includes(r.request().resourceType()) ? r.abort() : r.continue()));
    await open(page, `https://www.google.com/maps/search/${encodeURIComponent(query)}?hl=en`);
    await page.waitForSelector('a.hfpxzc, h1.DUwDvf', { timeout: 20_000 }).catch(() => {});
    await guard(page);

    // one exact match opens straight on its own page
    if (!(await page.locator("a.hfpxzc").count())) {
      const one = await readPlace(page);
      if (one) return [one];
      if (/couldn.t find|no results/i.test(await page.locator("body").innerText())) return [];
      throw new Error("Google Maps did not show a result list (its page layout may have changed)");
    }
    for (let i = 0; i < 4 && (await page.locator("a.hfpxzc").count()) < limit; i++) {
      await page.locator('div[role="feed"]').evaluate((e) => e.scrollBy(0, 2000)).catch(() => {});
      await page.waitForTimeout(PAUSE_MS);
    }
    const links = (await page.locator("a.hfpxzc").evaluateAll((els) => els.map((e) => (e as HTMLAnchorElement).href))).slice(0, limit);
    const out: Place[] = [];
    for (const link of links) {
      if (Date.now() > deadline) break;
      await page.waitForTimeout(PAUSE_MS);
      try {
        await open(page, link);
        const place = await readPlace(page);
        if (place) out.push(place);
      } catch (e) {
        if (e instanceof Blocked) {
          state.blockedUntil = Date.now() + BLOCK_MS;
          if (out.length) break;
          throw e;
        }
      }
    }
    if (links.length && !out.length) throw new Error("The businesses were listed but their details could not be read (the page layout may have changed)");
    return out;
  } catch (e) {
    if (e instanceof Blocked) state.blockedUntil = Date.now() + BLOCK_MS;
    throw e;
  } finally {
    await browser.close().catch(() => {});
  }
}

/** One search at a time for the whole server, with a daily ceiling. */
export function mapsSearch(query: string, limit = 10): Promise<Place[]> {
  const job = state.queue.then(async () => {
    const q = query.trim().slice(0, 200);
    if (!q) throw new Error("Say what to search, e.g. 'dentist in Dhaka'");
    if (Date.now() < state.blockedUntil) throw new Error("Google Maps is paused after a human check. Try again later.");
    state.stamps = state.stamps.filter((t) => Date.now() - t < 86_400_000);
    if (state.stamps.length >= MAX_PER_DAY) throw new Error(`Daily Google Maps limit reached (${MAX_PER_DAY} searches)`);
    state.stamps.push(Date.now());
    return search(q, Math.min(Math.max(limit, 1), MAX_RESULTS));
  });
  state.queue = job.catch(() => {});
  return job;
}
