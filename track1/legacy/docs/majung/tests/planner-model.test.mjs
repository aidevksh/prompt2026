// Planner model client checks with the real catalog, hours and engine scripts.
// Run from docs/majung: node --test tests/planner-model.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const scripts = new URL("../scripts/", import.meta.url);

function app({ protocol = "http:", answer } = {}) {
  const calls = [];
  const ctx = {
    console, setTimeout, clearTimeout, AbortController, AbortSignal, URLSearchParams, Intl, structuredClone, Response,
    location: { protocol, search: "" }, state: { lang: "ko", stepfree: false, saved: [], itinerary: [] },
    ui: {}, screens: {}, document: { addEventListener() {} },
    fetch: async (url, options = {}) => {
      const body = JSON.parse(options.body);
      calls.push(body);
      const order = answer ? answer(body) : body.candidates.map((place) => place.id).reverse();
      return new Response(JSON.stringify({ order }));
    },
  };
  vm.createContext(ctx);
  vm.runInContext("const t = (ko) => ko; function systemLanguage() { return 'ko'; }", ctx);
  for (const file of ["catalog.js", "routes.js", "discovery.js", "planner-engine.js", "planner-model.js"])
    vm.runInContext(fs.readFileSync(new URL(file, scripts), "utf8"), ctx, { filename: file });
  return { ctx, calls, run: (code) => vm.runInContext(code, ctx) };
}

const trip = (patch = {}) => ({
  dates: ["2026-11-27", "2026-11-28", "2026-11-29"], now: { date: "2026-11-27", time: "09:00" },
  companion: "any", pace: "easy", interests: [], anchors: [], stepfree: false,
  trip: { arrival: "2026-11-27", departure: "2026-11-29", hotel: "명동" },
  conditions: { rain: null, closedIds: [], sample: false }, ...patch,
});
const ids = (body) => body.candidates.map((place) => place.id).sort();

test("static file preview keeps the rules without a request", async () => {
  const { ctx, calls } = app({ protocol: "file:" });
  assert.equal(await ctx.plannerOrder(trip()), null);
  assert.equal(calls.length, 0);
});

test("each city sends only its own known IDs; unsupported cities send nothing", async () => {
  const seoul = app();
  await seoul.ctx.plannerOrder(trip());
  assert.deepEqual(ids(seoul.calls[0]), ["chang", "deok", "history", "market", "national", "palace", "sema"]);
  for (const [city, prefix] of [["부산", "busan"], ["jeju", "jeju"]]) {
    const regional = app({ answer: () => ["palace", "busanBeach", "jejuMuseum", "busanMuseum", "jejuMok"] });
    const order = await regional.ctx.plannerOrder(trip({ city }));
    assert.ok(ids(regional.calls[0]).length >= 4 && ids(regional.calls[0]).every((id) => id.startsWith(prefix)));
    assert.ok(order.length && order.every((id) => id.startsWith(prefix)), city + " " + order);
  }
  const other = app();
  assert.equal(await other.ctx.plannerOrder(trip({ city: "gangneung" })), null);
  assert.equal(other.calls.length, 0);
});

test("a closure on one day does not remove the place for the rest of the trip", async () => {
  const closedToday = app();
  await closedToday.ctx.plannerOrder(trip({
    conditions: { rain: null, closedIds: ["deok"], closureDate: "2026-11-27", sample: true } }));
  assert.ok(ids(closedToday.calls[0]).includes("deok"));
  const closedOnlyDay = app();
  await closedOnlyDay.ctx.plannerOrder(trip({ dates: ["2026-11-27"],
    conditions: { rain: null, closedIds: ["deok"], closureDate: "2026-11-27", sample: true } }));
  assert.ok(!ids(closedOnlyDay.calls[0]).includes("deok"));
});

test("rain on one day of a trip is sent as one rainy day, not a rainy trip", async () => {
  const partial = app();
  await partial.ctx.plannerOrder(trip({
    conditions: { rain: true, closedIds: [], sample: false, rainSource: "forecast", weatherDate: "2026-11-28" } }));
  assert.equal(partial.calls[0].rain, null);
  assert.equal(partial.calls[0].rainDays, 1);
  assert.ok(ids(partial.calls[0]).includes("palace"), "outdoor places stay available for dry days");
  const wholeDay = app();
  await wholeDay.ctx.plannerOrder(trip({ dates: ["2026-11-28"], now: { date: "2026-11-28", time: "09:00" },
    conditions: { rain: true, closedIds: [], sample: false, rainSource: "forecast", weatherDate: "2026-11-28" } }));
  assert.equal(wholeDay.calls[0].rain, true);
  assert.equal(wholeDay.calls[0].rainDays, 1);
  const otherCity = app();
  await otherCity.ctx.plannerOrder(trip({ city: "busan", dates: ["2026-11-28"],
    conditions: { rain: true, closedIds: [], city: "seoul", weatherDate: "2026-11-28" } }));
  assert.equal(otherCity.calls[0].rainDays, 0, "Seoul weather must not mark a Busan day as rainy");
});

test("rapid taps send one request for the latest choice", async () => {
  const { ctx, calls } = app({ answer: (body) => [body.companion === "kids" ? "national" : "palace"] });
  const taps = ["solo", "couple", "friends", "parents", "kids"].map((companion) =>
    ctx.plannerOrder(trip({ companion })));
  const results = await Promise.all(taps);
  assert.deepEqual(results.slice(0, 4), [null, null, null, null]);
  assert.deepEqual([...results[4]], ["national"]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].companion, "kids");
});

test("unknown, repeated or malformed model IDs never reach the engine", async () => {
  const { ctx } = app({ answer: () => ["lotteWorld", "sema", "sema", 3, "busanBeach", "history"] });
  assert.deepEqual([...await ctx.plannerOrder(trip())], ["sema", "history"]);
  const empty = app({ answer: () => [] });
  assert.equal(await empty.ctx.plannerOrder(trip()), null);
});
