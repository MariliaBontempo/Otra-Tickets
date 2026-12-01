// Event pages keep a sticky "Get tickets" bar on screen once the title
// block's button has scrolled away, and drop it while the checkout (#book)
// is in view. It is wired only for events that can still be bought.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync(new URL("../../event.html", import.meta.url), "utf8");

function stickySource() {
  const match = html.match(/\/\/ sticky-cta:start([\s\S]*?)\/\/ sticky-cta:end/);
  assert.ok(match, "event.html keeps setupStickyCta between its sticky-cta markers");
  return match[1];
}

function el(id) {
  const attrs = new Map();
  const classes = new Set();
  return {
    id,
    textContent: "",
    classList: {
      add: (c) => classes.add(c),
      toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
      contains: (c) => classes.has(c),
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    removeAttribute: (k) => attrs.delete(k),
    hasAttribute: (k) => attrs.has(k),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
  };
}

function setup({ withObserver = true } = {}) {
  const nodes = Object.fromEntries(
    ["evStickyCta", "evActions", "book", "evStickySub", "evStickyTitle", "evTitle"].map((id) => [id, el(id)])
  );
  nodes.evTitle.textContent = "  New Year's Eve at Cascada Rooftop ";
  nodes.evStickyCta.setAttribute("inert", "");
  const observers = new Map();
  const doc = { getElementById: (id) => nodes[id] || null, body: el("body") };
  const win = {};
  if (withObserver) {
    win.IntersectionObserver = class {
      constructor(cb) { this.cb = cb; }
      observe(target) { observers.set(target.id, this.cb); }
    };
  }
  const ctx = { doc, win, result: null };
  vm.runInNewContext(stickySource() + "\nresult = setupStickyCta(doc, win, 'Thu, Dec 31 · From XCG 400');", ctx);
  const fire = (id, isIntersecting, top) =>
    observers.get(id)([{ isIntersecting, boundingClientRect: { top } }]);
  return { nodes, fire, doc, result: ctx.result };
}

const shown = (nodes) => nodes.evStickyCta.classList.contains("show");

test("the bar stays down while the title block button is on screen", () => {
  const { nodes, fire, doc, result } = setup();
  assert.equal(result, true);
  assert.equal(nodes.evStickySub.textContent, "Thu, Dec 31 · From XCG 400");
  assert.ok(doc.body.classList.contains("has-sticky-cta"));
  fire("evActions", true, 300);
  assert.equal(shown(nodes), false);
  assert.equal(nodes.evStickyCta.getAttribute("aria-hidden"), "true");
  assert.ok(nodes.evStickyCta.hasAttribute("inert"));
});

test("the bar comes up once the button scrolls above the viewport, with the page title", () => {
  const { nodes, fire } = setup();
  fire("evActions", false, -120);
  assert.equal(shown(nodes), true);
  assert.equal(nodes.evStickyTitle.textContent, "New Year's Eve at Cascada Rooftop");
  assert.equal(nodes.evStickyCta.getAttribute("aria-hidden"), "false");
  assert.equal(nodes.evStickyCta.hasAttribute("inert"), false);
});

test("the bar never shows for a button that is below the viewport", () => {
  const { nodes, fire } = setup();
  fire("evActions", false, 2400);
  assert.equal(shown(nodes), false);
});

test("the bar goes down while the checkout is on screen and comes back above it", () => {
  const { nodes, fire } = setup();
  fire("evActions", false, -120);
  fire("book", true, 200);
  assert.equal(shown(nodes), false);
  fire("book", false, 900);
  assert.equal(shown(nodes), true);
});

test("without IntersectionObserver nothing is wired", () => {
  const { nodes, result, doc } = setup({ withObserver: false });
  assert.equal(result, false);
  assert.equal(shown(nodes), false);
  assert.equal(doc.body.classList.contains("has-sticky-cta"), false);
});

test("the bar lives outside <main> and is only wired while tickets can be bought", () => {
  const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
  assert.ok(!main.includes('id="evStickyCta"'), "outside <main>, so main > section:nth-of-type edit keys never shift");
  assert.match(html, /<div class="ev-sticky-cta" id="evStickyCta" aria-hidden="true" inert>/);
  assert.match(html, /<a class="btn-metal" href="#book">Get tickets<\/a>/);
  const call = html.indexOf("setupStickyCta(document, window,");
  assert.ok(call > 0, "event.html calls setupStickyCta");
  const before = html.slice(html.lastIndexOf("if (isPast) {", call), call);
  assert.match(before, /\} else \{/, "only in the not-past branch");
  assert.match(before, /if \(sale !== "upcoming" && sale !== "ended"\)/, "not before sales open, not after they end");
});
