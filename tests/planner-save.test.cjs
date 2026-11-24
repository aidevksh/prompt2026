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

test("Wi-Fi HTTP에서도 저장 항목마다 다른 ID를 만든다", () => {
  const { browser } = tab();
  const webCrypto = require("node:crypto").webcrypto;
  browser.crypto = { getRandomValues: bytes => webCrypto.getRandomValues(bytes) };
  const ids = Array.from({ length: 2 }, () => browser.newRecordId());
  for (const id of ids) assert.match(id, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.notEqual(ids[0], ids[1]);
});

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

test("다른 탭에서 고친 연결 교통비는 지난 초안을 다시 눌러도 보존한다", () => {
  const booking = { id: "train", name: "KTX", date: today, time: "17:10", locked: true };
  const expense = { id: "fare", name: "KTX 운임", item: booking.id, cost: 23000 };
  const storage = new Map([["trip", JSON.stringify({ ...initial, itinerary: [booking], expenses: [expense] })]]);
  const first = tab(storage), second = tab(storage);
  const ctx = first.context(), draft = { days: [day(today)] };
  second.state.expenses[0].cost = 35000;
  second.browser.persist();
  const edited = storage.get("trip");
  for (let click = 0; click < 2; click++) {
    assert.equal(first.browser.plannerSaveDraft(draft, ctx).ok, false);
    assert.equal(storage.get("trip"), edited);
  }
  const fresh = tab(storage);
  assert.ok(fresh.browser.plannerSaveDraft(draft, fresh.context()).ok);
  const saved = JSON.parse(storage.get("trip"));
  assert.deepEqual(saved.expenses, [{ ...expense, cost: 35000 }]);
  assert.deepEqual(saved.itinerary.filter(row => row.locked), [booking]);
});

function afternoonTab() {
  const { browser, state } = tab();
  Object.assign(browser, { URLSearchParams, systemLanguage: () => "ko", screens: {}, document: { addEventListener() {} } });
  for (const file of ["catalog", "routes", "discovery", "planner-ui", "itinerary", "dialogue"]) {
    vm.runInContext(readFileSync(path.join(__dirname, "../docs/majung/scripts", file + ".js"), "utf8"), browser, { filename: file });
  }
  browser.koreaClock = () => ({ date: today, time: "13:00" });
  state.lang = "ko";
  state.trip = { hotel: "명동역 호텔" };
  const walk = { id: "a", name: "서울숲 산책", date: today, time: "14:00", locked: false, cost: 4000 };
  const dinner = { id: "b", name: "성수 저녁 약속", date: today, time: "18:00", locked: true, cost: 123400 };
  state.itinerary.push(walk, dinner);
  return { browser, state, walk, dinner };
}

test("말한 여행 기간과 방문을 함께 저장하고 실패하면 예시 날짜로 되돌린다", () => {
  const { browser, state, storage } = tab();
  state.trip = { sampleDates: true, arrival: "2026-12-04", departure: "2026-12-07", hotel: "명동역 호텔" };
  const trip = state.trip;
  const dates = [today, tomorrow];
  const context = browser.plannerSaveContext(dates, now, false, "", { start: today, end: tomorrow });
  assert.equal(context.saveTripDates, true);
  assert.equal(browser.plannerSaveDraft({ days: [day(today)] }, context).ok, false);
  const draft = { days: [day(today), { date: tomorrow, stops: [] }] };
  const persist = browser.persist;
  browser.persist = () => false;
  assert.equal(browser.plannerSaveDraft(draft, context).ok, false);
  assert.equal(state.trip, trip);
  assert.equal(state.itinerary.length, 0);
  browser.persist = persist;
  assert.equal(browser.plannerSaveDraft(draft, context).ok, true);
  assert.equal(browser.plannerSaveDraft(draft, context).ok, true);
  const restored = tab(storage).state;
  assert.deepEqual(restored.trip, { arrival: today, departure: tomorrow, hotel: "명동역 호텔" });
  assert.equal(restored.itinerary.length, 1);
});

test("첫날·예시 도착일부터의 요청과 이미 정한 여행은 방문만 저장한다", () => {
  const { browser, state } = tab();
  const dates = [today, tomorrow];
  const stated = { start: today, end: tomorrow };
  for (const [sample, range, request, replan, scenario] of [
    [true, [today], { start: today, end: today }, false, ""],
    [true, dates, { ...stated, fromArrival: true }, false, ""],
    [true, dates, undefined, false, ""],
    [true, dates, stated, true, "reported-rain"],
    [true, dates, stated, false, "rain"],
    [false, dates, stated, false, ""],
  ]) {
    state.trip = { sampleDates: sample, arrival: "2026-12-04", departure: "2026-12-07" };
    state.itinerary = [];
    const trip = state.trip;
    const ctx = browser.plannerSaveContext(range, now, replan, scenario, request);
    assert.equal(ctx.saveTripDates, false);
    browser.persist();
    assert.equal(browser.plannerSaveDraft({ days: ctx.dates.map(date => day(date)) }, ctx).ok, true);
    assert.equal(state.trip, trip);
  }
});

test("직접 고른 오후 행만 바꾸고 취소와 저장 실패 때에는 원래 행을 유지한다", () => {
  const { browser, state, walk, dinner } = afternoonTab();
  const original = structuredClone(state.itinerary);
  const preview = browser.manualIndoorPreview(walk);
  assert.deepEqual([preview.target.id, preview.place, preview.end, preview.anchor.id], ["a", "sema", "15:00", "b"]);
  assert.deepEqual(state.itinerary, original);
  browser.itineraryRequest("원래대로 둘래", preview);
  browser.applyAfternoon(preview);
  assert.deepEqual(state.itinerary, original);

  const second = browser.manualIndoorPreview(walk);
  const persist = browser.persist;
  browser.persist = () => false;
  browser.applyAfternoon(second);
  assert.deepEqual(state.itinerary, original);
  browser.persist = persist;
  browser.applyAfternoon(second);
  browser.applyAfternoon(second);
  assert.deepEqual(state.itinerary.map(s => [s.id, s.time, s.end, s.place]), [
    ["a", "14:00", "15:00", "sema"], ["b", "18:00", undefined, undefined],
  ]);
  assert.deepEqual(dinner, original[1]);
});

test("잠금·경과·연결 지출·이동 시간이 부족한 제안은 적용하지 않는다", () => {
  for (const change of [
    app => { app.walk.locked = true; },
    app => { app.browser.koreaClock = () => ({ date: today, time: "14:01" }); },
    app => { app.state.expenses.push({ item: "a", cost: 2000 }); },
    app => { app.dinner.time = "15:10"; },
    app => { app.state.stepfree = true; },
    app => { app.state.itinerary.push({ ...app.walk, id: "same-name" }); },
  ]) {
    const app = afternoonTab();
    const preview = app.browser.manualIndoorPreview(app.walk);
    change(app);
    const expected = structuredClone(app.state.itinerary);
    assert.equal(app.browser.applyAfternoon(preview).kind, "itinerary-day");
    assert.deepEqual(app.state.itinerary, expected);
    assert.equal(preview.saved, undefined);
  }
});

test("서울 밖에는 서울 대안을 내지 않고 당일 휴관 후보도 제외한다", async () => {
  const { browser, state, walk } = afternoonTab();
  assert.equal(browser.manualIndoorPreview(walk, ["sema", "history"]).place, "national");
  walk.name = "해운대 산책";
  state.trip.hotel = "해운대 호텔";
  let checked = 0, reply;
  browser.plannerVenueEvidence = async () => { checked++; };
  browser.postChatReply = value => { reply = value; };
  await browser.pickIndoorAlternative({ chooseManual: true, rows: [walk] }, walk.id);
  assert.equal(checked, 0);
  assert.equal(reply.kind, "itinerary-day");
  assert.match(reply.text, /서울 일정/);
  walk.name = "서울숲 산책";
  assert.equal(browser.manualIndoorPreview(walk).kind, "itinerary-day");
});

test("일본어로 표시한 취소와 적용 버튼도 고른 행에만 동작한다", () => {
  const { browser, state, walk } = afternoonTab();
  state.lang = "ja";
  const labels = browser.localePacks.ja;
  const preview = browser.manualIndoorPreview(walk);
  browser.itineraryRequest(labels["Keep my plan"], preview);
  assert.equal(preview.dismissed, true);
  assert.equal(walk.place, undefined);
  browser.itineraryRequest(labels["Use it"], browser.manualIndoorPreview(walk));
  assert.equal(state.itinerary[0].place, "sema");
  assert.equal(state.itinerary[1].locked, true);
});

test("다른 탭에서 18시 약속을 수정하면 채팅의 예전 변경안도 저장을 멈춘다", () => {
  const { browser, state, walk } = afternoonTab();
  const preview = browser.manualIndoorPreview(walk);
  const modified = structuredClone(state);
  modified.itinerary[1].time = "17:30";
  browser.localStorage.getItem = () => JSON.stringify(modified);
  browser.persist = () => assert.fail("이전 탭에서 저장을 시도했어요");
  assert.equal(browser.answerItinerary("그걸로 해", preview).ok, false);
  assert.equal(walk.place, undefined);
});

test("서울 비 재계획은 같은 날의 부산 방문·다른 날짜·교통 예약·끝난 방문을 보존한다", () => {
  const { browser, state } = afternoonTab();
  const generated = (id, place, date, time, end) => {
    const row = { id, place, date, time, end, cost: 0, source: "majung-planner" };
    row.plannerOriginal = browser.plannerSavedFields(row);
    return row;
  };
  const change = generated("afternoon", "palace", today, "15:00", "16:05");
  const protectedRows = [
    generated("finished", "deok", today, "10:00", "10:50"),
    generated("busan", "busanHistory", today, "16:20", "17:15"),
    generated("later", "deok", tomorrow, "09:40", "10:30"),
    { id: "train", name: "KTX", date: today, time: "18:00", locked: true, cost: 23000 },
  ];
  state.itinerary = [...protectedRows, change];
  const before = structuredClone(protectedRows);
  const ctx = browser.plannerSaveContext([today, tomorrow], browser.koreaClock(), true, "reported-rain", null, { city: "seoul" });
  assert.deepEqual(Array.from(ctx.dates), [today]);
  assert.deepEqual(Array.from(ctx.replaceIds), [change.id]);
  assert.deepEqual(structuredClone(ctx.anchors), before);
  for (const bad of [day(tomorrow, "sema", "15:00", "16:00"), day(today, "busanMuseum", "15:00", "16:00")])
    assert.equal(browser.plannerSaveDraft({ days: [bad] }, ctx).ok, false);
  const draft = { days: [day(today, "sema", "14:00", "15:00")] };
  assert.equal(browser.plannerSaveDraft(draft, ctx).ok, true);
  assert.equal(browser.plannerSaveDraft(draft, ctx).ok, true);
  assert.deepEqual(structuredClone(state.itinerary.filter(row => row.place !== "sema")), before);
  assert.equal(state.itinerary.filter(row => row.place === "sema").length, 1);
});

test("당일만 다시 짜도 같은 여행의 다른 날에 저장한 박물관은 반복하지 않는다", () => {
  const { browser, state } = afternoonTab();
  state.trip = { arrival: "2026-11-27", departure: tomorrow };
  state.itinerary = [{ id: "art", date: "2026-11-27", time: "10:00", place: "sema" }];
  const ctx = browser.plannerSaveContext([today], now, true, "reported-rain", null, { city: "seoul" });
  const input = { city: "seoul", dates: ctx.dates, itineraryDates: ctx.itineraryDates, now,
    trip: state.trip, anchors: ctx.anchors, companion: "any", pace: "easy", interests: ["art"],
    conditions: { city: "seoul", rain: true, weatherDate: today, closedIds: [] }, order: ["sema"] };
  const ids = plan => Array.from(plan.days[0].stops, stop => stop.id);
  assert.ok(ids(browser.planPreview({ ...input, itineraryDates: [today] })).includes("sema"));
  const visits = ids(browser.planPreview(input));
  assert.ok(visits.length);
  assert.equal(visits.includes("sema"), false);
});

test("자정을 지나면 새 미리보기가 필요하고 일반 프로필에서 과거 시연을 저장하지 않는다", () => {
  const { browser, state } = tab();
  const previewTime = { date: today, time: "23:59" };
  const dates = [tomorrow];
  const draft = { days: [day(tomorrow)] };
  browser.koreaClock = () => previewTime;
  const ctx = browser.plannerSaveContext(dates, previewTime, false, "", null, { liveClock: true });
  browser.koreaClock = () => ({ date: tomorrow, time: "00:01" });
  assert.equal(browser.plannerSaveDraft(draft, ctx).refresh, true);
  const demo = browser.plannerSaveContext([today], now, true, "rain", null, { liveClock: true });
  assert.equal(browser.plannerSaveDraft({ days: [day(today)] }, demo).ok, false);
  assert.equal(state.itinerary.length, 0);
  const refreshed = browser.plannerSaveContext(dates, browser.koreaClock(), false, "");
  assert.equal(browser.plannerSaveDraft(draft, refreshed).ok, true);
  assert.equal(browser.plannerSaveDraft(draft, refreshed).ok, true);
  assert.equal(state.itinerary.length, 1);
});
