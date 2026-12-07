// Event pages keep a sticky "Get tickets" bar on screen once the title
// block's button has gone up under the fixed header, and drop it while the
// checkout (#book) is in view. It is wired only for events that can still be
// bought, and leads with the same "From …" price as Before You Go.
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

function extractFunction(name) {
  const start = html.search(new RegExp(`function\\s+${name}\\s*\\(`));
  assert.ok(start >= 0, `${name} must exist in event.html`);
  const open = html.indexOf("{", html.indexOf(")", start));
  let depth = 0;
  for (let i = open; i < html.length; i += 1) {
    if (html[i] === "{") depth += 1;
    if (html[i] === "}") {
      depth -= 1;
      if (depth === 0) return html.slice(start, i + 1);
    }
  }
  throw new Error(`${name} not closed`);
}

function el(id, text = "", ...classNames) {
  const attrs = new Map();
  const classes = new Set(classNames);
  return {
    id,
    hidden: false,
    textContent: text,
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

function setup({ withObserver = true, headerH = 84, meta = ["Thu, Dec 31"], price = "From XCG 350" } = {}) {
  const nodes = Object.fromEntries(
    ["evStickyCta", "evActions", "book", "evStickySub", "evStickyTitle", "evTitle", "evMeta"].map((id) => [id, el(id)])
  );
  nodes.evTitle.textContent = "  New Year's Eve at Cascada Rooftop ";
  nodes.evMeta.children = meta.map((m) => (typeof m === "string" ? el("", m) : m));
  nodes.evStickyCta.setAttribute("inert", "");
  const header = { height: headerH, getBoundingClientRect() { return { height: this.height }; } };
  const observers = new Map();
  const made = [];
  const listeners = {};
  const doc = {
    getElementById: (id) => nodes[id] || null,
    querySelector: (sel) => (sel === ".header" ? header : null),
    body: el("body"),
  };
  const win = { addEventListener: (type, fn) => { listeners[type] = fn; } };
  if (withObserver) {
    win.IntersectionObserver = class {
      constructor(cb, options) { this.cb = cb; this.options = options; this.disconnected = false; made.push(this); }
      observe(target) { observers.set(target.id, this); }
      disconnect() { this.disconnected = true; }
    };
  }
  const ctx = { doc, win, price, result: null };
  vm.runInNewContext(stickySource() + "\nresult = setupStickyCta(doc, win, price);", ctx);
  // rootBounds.top is where the observer's area starts: under the header.
  const fire = (id, isIntersecting, top) => {
    const o = observers.get(id);
    o.cb([{ isIntersecting, boundingClientRect: { top }, rootBounds: { top: header.height } }]);
  };
  return { nodes, fire, doc, header, made, observers, listeners, result: ctx.result };
}

const shown = (nodes) => nodes.evStickyCta.classList.contains("show");

test("the bar stays down while the title block button is on screen", () => {
  const { nodes, fire, doc, result } = setup();
  assert.equal(result, true);
  assert.ok(doc.body.classList.contains("has-sticky-cta"));
  fire("evActions", true, 300);
  assert.equal(shown(nodes), false);
  assert.equal(nodes.evStickyCta.getAttribute("aria-hidden"), "true");
  assert.ok(nodes.evStickyCta.hasAttribute("inert"));
});

test("the bar comes up once the button is under the header, with the page title, price and date", () => {
  const { nodes, fire } = setup();
  // Still inside the viewport (top 40 > 0) but above the 84px header line.
  fire("evActions", false, 40);
  assert.equal(shown(nodes), true);
  assert.equal(nodes.evStickyTitle.textContent, "New Year's Eve at Cascada Rooftop");
  assert.equal(nodes.evStickySub.textContent, "From XCG 350 · Thu, Dec 31");
  assert.equal(nodes.evStickyCta.getAttribute("aria-hidden"), "false");
  assert.equal(nodes.evStickyCta.hasAttribute("inert"), false);
});

test("the button's observer starts under the fixed header, and the checkout's leaves a fifth of the screen", () => {
  const { observers } = setup({ headerH: 128 });
  assert.equal(observers.get("evActions").options.rootMargin, "-128px 0px 0px 0px");
  assert.equal(observers.get("book").options.rootMargin, "-128px 0px -20% 0px");
});

test("a phone turned across the header's breakpoint re-aims the observers", () => {
  const { header, made, listeners, observers } = setup({ headerH: 84 });
  assert.equal(made.length, 2);
  listeners.resize();
  assert.equal(made.length, 2, "same header height: nothing to redo");
  header.height = 128;
  listeners.resize();
  assert.equal(made.length, 4);
  assert.ok(made[0].disconnected && made[1].disconnected);
  assert.equal(observers.get("evActions").options.rootMargin, "-128px 0px 0px 0px");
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

test("the date line is read when the bar shows, so page edits made after load apply", () => {
  const { nodes, fire } = setup();
  nodes.evTitle.textContent = "NYE at Cascada";
  nodes.evMeta.children = [el("", "Wednesday, December 31")];
  fire("evActions", false, -120);
  assert.equal(nodes.evStickyTitle.textContent, "NYE at Cascada");
  assert.equal(nodes.evStickySub.textContent, "From XCG 350 · Wednesday, December 31");
});

test("a tour's authored meta gives its first line; separators, emptied items, editor buttons and prices are skipped", () => {
  const emptied = el("", "Daily");
  emptied.hidden = true;
  const { nodes, fire } = setup({
    price: "From $95",
    meta: [el("", "✎", "otra-admin-edit-btn"), emptied, el("", "·", "dot"), el("", "FROM $95"), el("", "Fri & Sat"), el("", "90 min")],
  });
  fire("evActions", false, -120);
  assert.equal(nodes.evStickySub.textContent, "From $95 · Fri & Sat");
});

test("with no price and no meta the second line is simply empty", () => {
  const { nodes, fire } = setup({ price: "", meta: [] });
  fire("evActions", false, -120);
  assert.equal(shown(nodes), true);
  assert.equal(nodes.evStickySub.textContent, "");
});

test("without IntersectionObserver nothing is wired", () => {
  const { nodes, result, doc } = setup({ withObserver: false });
  assert.equal(result, false);
  assert.equal(shown(nodes), false);
  assert.equal(doc.body.classList.contains("has-sticky-cta"), false);
});

// fromPrice, shared with Before You Go
const priceCtx = vm.createContext({});
vm.runInContext(`${extractFunction("fromPrice")}; this.fromPrice = fromPrice;`, priceCtx);
const CURRENCY = { USD: "$" };
const cur = (code) => CURRENCY[code] || (code ? code + " " : "$");
const money = (n) => String(Number(n) || 0);
const from = (tickets, isPast = false) => priceCtx.fromPrice(tickets, isPast, cur, money);

test("year-round tours, whose tickets carry no sale field, still get a price (Clearboat 6194)", () => {
  assert.equal(from([{ price: "120.00", currency: "USD" }, { price: "95.00", currency: "USD" }]), "From $95");
});

test("the price quotes what is on sale now, then tiers still to open, never ended ones", () => {
  assert.equal(from([
    { price: "350", currency: "XCG", sale: "ended" },
    { price: "400", currency: "XCG", sale: "on_sale" },
    { price: "380", currency: "XCG", sale: "upcoming" },
  ]), "From XCG 400");
  assert.equal(from([{ price: "35", currency: "XCG", sale: "ended" }, { price: "55", currency: "XCG", sale: "upcoming" }]), "From XCG 55");
  assert.equal(from([{ price: "35", currency: "XCG", sale: "ended" }]), "");
  assert.equal(from([{ price: "35", currency: "XCG", sale: "ended" }], true), "From XCG 35", "a past page keeps its record");
  assert.equal(from([]), "");
  assert.equal(from(undefined), "");
});

test("the amount keeps its own ticket's currency when an event sells in two", () => {
  assert.equal(from([
    { price: "35", currency: "XCG", sale: "on_sale" },
    { price: "20", currency: "USD", sale: "on_sale" },
  ]), "From $20");
});

test("the bar lives outside <main> and is only wired while tickets can be bought, priced like Before You Go", () => {
  const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
  assert.ok(!main.includes('id="evStickyCta"'), "outside <main>, so main > section:nth-of-type edit keys never shift");
  assert.match(html, /<div class="ev-sticky-cta" id="evStickyCta" aria-hidden="true" inert>/);
  assert.match(html, /<a class="btn-metal" href="#book">Get tickets<\/a>/);
  const call = html.indexOf("setupStickyCta(document, window,");
  assert.ok(call > 0, "event.html calls setupStickyCta");
  const before = html.slice(html.lastIndexOf("if (isPast) {", call), call);
  assert.match(before, /\} else \{/, "only in the not-past branch");
  assert.match(before, /if \(sale !== "upcoming" && sale !== "ended"\)/, "not before sales open, not after they end");
  assert.match(html, /setupStickyCta\(document, window, fromPrice\(hasTickets \? ev\.tickets : \[\], false, cur, money\)\)/);
  assert.match(html, /const from = fromPrice\(hasTickets \? ev\.tickets : \[\], isPast, cur, money\);/);
});
