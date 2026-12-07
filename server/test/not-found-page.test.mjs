import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { onRequestGet as getSlug } from "../../functions/[slug].js";
import { createAssets } from "../assets.js";

// otratickets.com answers every missing address with 404.html (status 404):
// the same look as the storefront, buttons into the live rows, and event
// cards, so an old or mistyped event link still leads somewhere.

const page = readFileSync(new URL("../../404.html", import.meta.url), "utf8");
const home = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const DIST = new URL("../../dist/", import.meta.url).pathname;
const assets = createAssets(DIST, new URL("../../_headers", import.meta.url).pathname);

test("404.html stays out of search and off the ad pixel", () => {
  assert.match(page, /<meta name="robots" content="noindex" \/>/);
  assert.equal(/meta-pixel|fbq\(|api\/meta-pageview/.test(page), false);
  assert.equal(/rel="canonical"/.test(page), false);
});

test("404.html loads every asset from the site root, so it works at any depth", () => {
  const refs = [...page.matchAll(/(?:src|href|srcset)="([^"]+)"/g)].map((m) => m[1]);
  const urls = [...page.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]);
  for (const ref of [...refs, ...urls]) {
    for (const part of ref.split(",")) {
      const value = part.trim().split(/\s+/)[0];
      if (!value || /^(?:https?:|mailto:|#)/.test(value)) continue;
      assert.ok(value.startsWith("/"), `relative path breaks on /a/b/c: ${value}`);
    }
  }
});

test("404.html offers the storefront rows as buttons, and the feed rows exist", () => {
  assert.match(page, /class="btn-metal" href="\/#rows">Browse all events</);
  const feedLib = readFileSync(new URL("../../functions/_lib/homepage-feed.js", import.meta.url), "utf8");
  const buttons = [...page.matchAll(/href="\/#([a-z-]+)" data-row="([a-z-]+)"/g)];
  assert.deepEqual(buttons.map((m) => m[2]), ["this-week", "tours-adventures", "upcoming"]);
  for (const [, hash, row] of buttons) {
    assert.equal(hash, row);
    assert.match(feedLib, new RegExp(`id: "${row}"`), `feed has no row ${row}`);
  }
});

test("headings on 404.html never end with a full stop", () => {
  const headings = [...page.matchAll(/<h[12][^>]*>([^<]*)<\/h[12]>/g)].map((m) => m[1].trim());
  const scripted = [...page.matchAll(/title = "([^"]+)"/g)].map((m) => m[1]);
  assert.ok(headings.length >= 2);
  for (const h of [...headings, ...scripted]) assert.equal(/\.$/.test(h), false, h);
});

test("the home page scrolls a /#row-id link to that row once rows load", () => {
  assert.match(home, /if \(row\.id\) sec\.dataset\.rowId = String\(row\.id\);/);
  assert.match(home, /el\.dataset\.rowId === want/);
  assert.match(home, /\.row\[data-row-id\] \{ scroll-margin-top:/);
});

test("the build copies 404.html into dist", () => {
  const build = readFileSync(new URL("../../scripts/build-pages.mjs", import.meta.url), "utf8");
  assert.match(build, /"404\.html",/);
});

test("a missing path gets the 404 page with status 404 and no-store", { skip: !existsSync(DIST + "404.html") && "run npm run build first" }, async () => {
  for (const path of ["/definitely-not-here.xyz", "/a/b/c", "/uploads/nope-nope.webp", "/..%2f..%2fetc%2fpasswd"]) {
    const res = await assets.fetch(new Request("https://otratickets.com" + path));
    assert.equal(res.status, 404, path);
    assert.match(res.headers.get("content-type"), /text\/html/, path);
    assert.equal(res.headers.get("cache-control"), "no-store", path);
    assert.match(await res.text(), /<h1>Page not found<\/h1>/, path);
  }
});

test("existing files are unaffected", { skip: !existsSync(DIST + "404.html") && "run npm run build first" }, async () => {
  const res = await assets.fetch(new Request("https://otratickets.com/"));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "public, max-age=0, must-revalidate");
});

function slugContext(slug, assetsFetch) {
  return {
    request: new Request(`https://otratickets.com/${slug}`),
    params: { slug },
    env: { ASSETS: { fetch: assetsFetch } },
    getHomepageEvents: async () => Response.json({ events: [{ id: "1", slug: "some-live-event", title: "Live" }], rows: [] }),
    findUnlistedEvent: async () => null,
  };
}

test("an unknown event slug answers with the 404 page, status 404, no-store", async () => {
  const asked = [];
  const response = await getSlug(slugContext("old-event-from-last-year", async (input) => {
    const url = new URL(input.url || input);
    asked.push(url.pathname);
    return new Response("<h1>Page not found</h1>", { status: 200 });
  }));
  assert.equal(response.status, 404);
  assert.match(response.headers.get("content-type"), /text\/html/);
  assert.match(response.headers.get("cache-control") || "", /no-store/);
  assert.equal(await response.text(), "<h1>Page not found</h1>");
  assert.deepEqual(asked, ["/404"]);
});

test("if the 404 page cannot be read, the slug still answers a plain 404", async () => {
  for (const failing of [
    async () => new Response("missing", { status: 404 }),
    async () => { throw new Error("disk gone"); },
  ]) {
    const response = await getSlug(slugContext("old-event-from-last-year", failing));
    assert.equal(response.status, 404);
    assert.equal(await response.text(), "Not found");
  }
});
