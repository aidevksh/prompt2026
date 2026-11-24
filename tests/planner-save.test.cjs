const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const today = "2026-11-28";
const tomorrow = "2026-11-29";
const now = { date: today, time: "09:00" };
const initial = { version: 1, itinerary: [], expenses: [], trip: {}, lang: "ja" };

function tab(storage = new Map(), locks) {
  const state = JSON.parse(storage.get("trip") || JSON.stringify(initial));
  const browser = vm.createContext({
    state, initial, crypto: require("node:crypto").webcrypto,
    places: { sema: [null, null, null, 0] },
    directory: { sema: { names: ["서울시립미술관 서소문본관", "Seoul Museum of Art"] } },
    localePacks: {}, koreaClock: () => now, storageKey: "trip",
    localStorage: { getItem: (key) => storage.get(key) ?? null },
    navigator: { locks }, location: { protocol: "https:" },
    persist() { storage.set("trip", JSON.stringify(state)); return true; },
  });
  for (const file of ["locales/ja.js", "scripts/views.js", "scripts/planner-engine.js", "scripts/planner-save.js"]) {
    const source = readFileSync(path.join(__dirname, "../docs/majung", file), "utf8");
    vm.runInContext(source, browser, { filename: file });
  }
  return {
    browser, state, storage,
    context: (dates = [today], replan = false) => browser.plannerSaveContext(dates, now, replan, ""),
    label: vm.runInContext("nameOf", browser),
  };
}

function day(date, id = "sema", time = "10:00", end = "11:00") {
  return { date, stops: [{ id, time, end }] };
}

test("기본 장소명은 화면 언어를 따르고 저장 ID와 교체 자격을 유지한다", () => {
  const app = tab();
  const ctx = app.context();
  const draft = { days: [day(today)] };
  assert.ok(app.browser.plannerSaveDraft(draft, ctx).ok);
  const [row] = app.state.itinerary;
  assert.equal(app.label(row), app.browser.localePacks.ja["Seoul Museum of Art"]);
  const reloaded = tab(app.storage);
  reloaded.state.lang = "ko";
  const [restored] = reloaded.state.itinerary;
  assert.equal(restored.id, row.id);
  assert.equal(restored.place, "sema");
  assert.equal(reloaded.label(restored), "서울시립미술관 서소문본관");
  Object.assign(restored, reloaded.browser.plannerEditedName(restored, reloaded.label(restored)));
  assert.deepEqual(Array.from(reloaded.context([today], true).replaceIds), [row.id]);
  assert.ok(app.browser.plannerSaveDraft(draft, ctx).ok);
  assert.equal(app.state.itinerary.length, 1);
});

test("기존 일본어 기본명만 복원하고 사용자가 편집한 이름과 근거 없는 이름은 보존한다", () => {
  const legacyName = "ソウル市立美術館";
  const legacy = { id: "saved", place: "sema", name: legacyName, date: today, time: "10:00",
    end: "11:00", cost: 0, source: "majung-planner" };
  legacy.plannerOriginal = JSON.stringify(["sema", today, "10:00", "11:00", legacyName, 0]);
  const app = tab(new Map([["trip", JSON.stringify({ ...initial, itinerary: [legacy] })]]));
  const [row] = app.state.itinerary;
  assert.equal(app.label(row), app.browser.localePacks.ja["Seoul Museum of Art"]);
  app.state.lang = "ko";
  assert.equal(app.label(row), "서울시립미술관 서소문본관");
  assert.equal(row.name, legacyName);
  assert.equal(app.label({ ...row, time: "12:00" }), "서울시립미술관 서소문본관");
  assert.equal(app.label({ ...row, name: "친구와 전시" }), "친구와 전시");
  assert.equal(app.label({ ...row, plannerOriginal: "invalid" }), legacyName);
  assert.equal(app.label({ ...row, source: undefined }), legacyName);
  assert.equal(app.label({ ...row, place: "retired" }), legacyName);
  // An explicit rename may even equal the old stored translation.
  Object.assign(row, app.browser.plannerEditedName(row, legacyName));
  assert.equal(app.label(row), legacyName);
  assert.equal(app.context([today], true).replaceIds.length, 0);
});

test("부분 재계획은 빈 날짜와 수동 예약을 보존하며 실패한 저장은 다시 적용할 수 있다", () => {
  const app = tab();
  const dates = [today, tomorrow];
  const booking = { id: "dinner", date: today, time: "18:00", name: "내 예약", locked: true };
  app.state.itinerary.push(booking);
  const original = { days: [day(today), day(tomorrow, "jejuMuseum")] };
  assert.ok(app.browser.plannerSaveDraft(original, app.context(dates)).ok);
  const before = app.state.itinerary;
  const jeju = before.find((row) => row.place === "jejuMuseum");
  assert.equal(jeju.name, "국립제주박물관");
  assert.equal(jeju.costKnown, false);
  const ctx = app.context(dates, true);
  const draft = { days: [day(today, "busanMuseum"), { date: tomorrow, stops: [] }] };
  assert.equal(app.browser.plannerSaveDraft({ days: [] }, ctx).ok, false);
  const persist = app.browser.persist;
  app.browser.persist = () => false;
  assert.equal(app.browser.plannerSaveDraft(draft, ctx).ok, false);
  assert.equal(app.state.itinerary, before);
  app.browser.persist = persist;
  assert.ok(app.browser.plannerSaveDraft(draft, ctx).ok);
  assert.ok(app.browser.plannerSaveDraft(draft, ctx).ok);
  assert.equal(app.state.itinerary.length, 3);
  assert.ok(app.state.itinerary.includes(booking));
  assert.ok(app.state.itinerary.includes(jeju));
});

test("두 탭이 같은 이전 일정에서 동시에 저장하면 먼저 저장한 일정을 보존한다", async () => {
  const storage = new Map();
  let busy = false;
  const locks = { async request(key, options, run) {
    assert.equal(key, "trip");
    assert.equal(options.ifAvailable, true);
    if (busy) return run(null);
    busy = true;
    try { return await Promise.resolve().then(() => run({ name: key })); }
    finally { busy = false; }
  } };
  const first = tab(storage, locks);
  const second = tab(storage, locks);
  const results = await Promise.all([
    first.browser.plannerCommitDraft({ days: [day(today)] }, first.context()),
    second.browser.plannerCommitDraft({ days: [day(today, "jejuMuseum")] }, second.context()),
  ]);
  assert.deepEqual(results.map((result) => result.ok), [true, false]);
  assert.deepEqual(JSON.parse(storage.get("trip")).itinerary.map((r) => r.place), ["sema"]);
});

test("다른 탭에 새로 저장한 예약은 이전 미리보기로 덮어쓰지 않는다", () => {
  const first = tab();
  const ctx = first.context();
  const second = tab(first.storage);
  const dinner = { id: "dinner", name: "저녁 예약", date: today, time: "18:00", locked: true };
  second.state.itinerary.push(dinner);
  second.browser.persist();
  assert.equal(first.browser.plannerSaveDraft({ days: [day(today)] }, ctx).ok, false);
  assert.deepEqual(JSON.parse(first.storage.get("trip")).itinerary, [dinner]);
});
