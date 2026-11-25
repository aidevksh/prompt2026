const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

function loadApp() {
  const saved = new Map();
  const events = {};
  const nodes = { shell: {} };
  const storage = { getItem: (key) => saved.get(key), setItem: (key, value) => saved.set(key, value) };
  const context = vm.createContext({
    assert, nodes, structuredClone, URL, URLSearchParams, AbortController, AbortSignal, crypto: webcrypto,
    setTimeout, clearTimeout, fetch() {}, FormData: class { constructor(form) { return new Map(Object.entries(form.values)); } },
    location: { hash: "", protocol: "http:" },
    localStorage: storage, sessionStorage: storage,
    systemLanguage: () => "ko", languageCodes: ["ko", "en"], localePacks: {},
    nativeName: (code) => code, dateLabel: (date) => date,
    koreaClock: () => ({ date: "2026-12-10", time: "09:30" }),
    community() {}, review() {},
    window: { addEventListener() {}, scrollTo() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) },
    document: {
      getElementById: (id) => nodes[id] || (id === "chat-status" ? {} : null),
      documentElement: { dataset: {} },
      querySelector: (selector) => selector.startsWith("meta") ? {} : null,
      addEventListener: (event, listener) => (events[event] ||= []).push(listener),
    },
  });
  context.history = { state: null, replaceState: (_state, _title, url) => { context.location.hash = url; } };
  for (const filename of ["catalog", "views", "transit", "records", "routes", "conditions", "journey-demo", "itinerary", "planner-save", "planner-ui", "app", "vision", "menu"]) {
    const source = readFileSync(join(__dirname, "..", "scripts", filename + ".js"), "utf8");
    vm.runInContext(source, context, { filename: filename + ".js" });
  }
  const run = (source) => vm.runInContext(source, context);
  run("render = () => {}; notify = () => {}; closeDialog = () => {};");
  return { run, context, events };
}

function clickSample(events, selector, dataset) {
  const target = { closest: (query) => query === selector ? { dataset } : null };
  for (const listener of events.click) listener({ target });
}

test("menu-verified price and quantity carry into the current order", () => {
  const { run } = loadApp();
  run(String.raw`
    state.lastMenu = { original: "매운갈비찜 (3-4인)", price: 42000, quantity: 1, language: "ko" };
    ui.menuOrder = true;
    nodes["order-quantity"] = { valueAsNumber: 2, reportValidity: () => true };
    nodes["order-price"] = { value: "41000", valueAsNumber: 41000, reportValidity: () => true };
    recordOrderItem();
    assert.equal(state.orderItems[0].quantity, 2);
    assert.equal(state.orderItems[0].unitPrice, 41000);
    assert.match(ui.customPhrase, /두 개 주세요/);
    assert.match(koreanOrderSpeech(ui.customPhrase), /세 명에서 네 명이 먹는 양으로 두 개/);
  `);
});

test("an English menu keeps the printed serving amount on the card and speaks it in Korean", () => {
  const { context, run } = loadApp();
  const spoken = [];
  const koreanVoice = { lang: "ko-KR" };
  context.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  context.window.speechSynthesis = context.speechSynthesis = {
    getVoices: () => [{ lang: "en-US" }, koreanVoice], cancel() {}, speak: (utterance) => spoken.push(utterance),
  };
  run(String.raw`
    const original = "매운갈비찜 （３－４ 인 분）";
    state.menuLanguage = "en";
    menuScan.result = { language: menuLanguage(), items: [{ original, korean: original,
      translated: "Spicy Braised Ribs (Serves 3–4)", price: 42000 }] };
    assert.match(menuFeedback(), /lang="en"[\s\S]*Choose a dish to order[\s\S]*Spicy Braised Ribs/);
    dispatch("menu-item/0");
    readRoute();
    nodes["order-quantity"] = { valueAsNumber: 2, reportValidity: () => true };
    dispatch("speak");
    assert.equal(ui.customPhrase, original + " 두 개 주세요.");
    assert.match(showcard(), /매운갈비찜 （３－４ 인 분） 두 개 주세요\./);
    assert.equal(koreanOrderSpeech("갈비찜 (3〜4인) 한 개 주세요."), "갈비찜, 세 명에서 네 명이 먹는 양으로 한 개 주세요.");
    assert.equal(koreanOrderSpeech("단체용 (120-30인)"), "단체용 (120-30인)");
  `);
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0].lang, "ko-KR");
  assert.equal(spoken[0].voice, koreanVoice);
  assert.equal(spoken[0].text, "매운갈비찜, 세 명에서 네 명이 먹는 양으로 두 개 주세요.");
});

test("receipt matching uses a unique printed menu name and discards that name if the order is corrected", () => {
  const { run } = loadApp();
  run(String.raw`
    menuScan.result = { language: "en", items: [{ original: "Seafood Pancake", korean: "해물파전",
      translated: "Korean seafood fritter", price: 22000 }] };
    dispatch("menu-item/0");
    readRoute();
    nodes["order-quantity"] = { valueAsNumber: 1, reportValidity: () => true };
    nodes["order-price"] = { value: "22000", valueAsNumber: 22000, reportValidity: () => true };
    recordOrderItem();
    assert.equal(state.orderItems[0].printedName, "Seafood Pancake");
    startReceiptReview({ merchant: "테스트 식당", total: 22000,
      items: [{ name: "Seafood Pancake", quantity: 1, unitPrice: 22000, amount: 22000 }] });
    const draft = getReceiptDraft();
    assert.equal(receiptComparison(draft).rows[0].status, "matches");
    assert.equal(receiptComparison(draft).unmatched.length, 0);
    draft.receipt.orders.push({ ...draft.receipt.orders[0], name: "해산물전", id: "other" });
    assert.equal(receiptComparison(draft).unmatched.length, 1);
    const order = draft.receipt.orders[0];
    draft.receipt.items[0].orderId = order.id;
    assert.equal(receiptComparison(draft).rows[0].status, "matches");
    ui.receipt = draft;
    const corrected = readReceiptDraft({ values: { "receipt-orders-0-name": "김치전" } });
    assert.equal(corrected.receipt.orders[0].printedName, undefined);
    menuScan.result = { language: "en", items: [{ original: "House Seafood Pancake", korean: "해물파전",
      translated: "House seafood fritter", price: 22000 }] };
    dispatch("menu-item/0");
    readRoute();
    recordOrderItem();
    assert.equal(state.orderItems.length, 2);
    assert.equal(state.orderItems[1].printedName, "House Seafood Pancake");
  `);
});

test("receipt may omit a serving-size suffix only when one order matches", () => {
  const { run } = loadApp();
  run(String.raw`
    state.orderItems = [{ id: "size-one", name: "매운갈비찜 (3–4인)", quantity: 2, unitPrice: 41000 }];
    startReceiptReview({ merchant: "테스트 식당", total: 82000,
      items: [{ name: "매운갈비찜", quantity: 2, unitPrice: 41000, amount: 82000 }] });
    const draft = getReceiptDraft();
    assert.equal(receiptComparison(draft).rows[0].status, "matches");
    draft.receipt.orders.push({ id: "size-two", name: "매운갈비찜 (4인)", quantity: 1, unitPrice: 44000 });
    assert.equal(receiptComparison(draft).unmatched.length, 1);
    draft.receipt.items[0].orderId = "size-one";
    assert.equal(receiptComparison(draft).rows[0].status, "matches");
    draft.receipt.items[0].orderId = "";
    draft.receipt.items[0].name = "매운갈비찜 (2인)";
    assert.equal(receiptComparison(draft).unmatched.length, 1);
  `);
});

test("the receipt summary flags line arithmetic even when the total matches and updates as the line is corrected", () => {
  const { run, context, events } = loadApp();
  context.editReceipt = (target) => events.input.forEach((listener) => listener({ target }));
  run(String.raw`
    const receiptValues = { name: "테스트 식당", cost: "11000", "receipt-items-0-name": "비빔밥",
      "receipt-items-0-quantity": "2", "receipt-items-0-unitPrice": "6000", "receipt-items-0-amount": "11000" };
    startReceiptReview({ merchant: receiptValues.name, total: 11000,
      items: [{ name: "비빔밥", quantity: 2, unitPrice: 6000, amount: 11000 }] });
    readRoute();
    const check = { innerHTML: receiptCheckContent(ui.receipt),
      querySelector: (selector) => selector === "details" ? { open: false } : null };
    const summary = /<p class="ma-receipt-summary">([\s\S]*?)<\/p>/;
    assert.match(check.innerHTML.match(summary)[1], /비교할 주문 기록 없음/);
    assert.match(check.innerHTML.match(summary)[1], /영수증 자체 합계 일치/);
    assert.match(check.innerHTML.match(summary)[1], /품목 계산 차이 1건/);
    assert.match(check.innerHTML, /ma-receipt-staff/);
    const formElement = { values: receiptValues,
      querySelector: (selector) => selector === "[data-receipt-check]" ? check : null };
    receiptValues["receipt-items-0-unitPrice"] = "5500";
    editReceipt({ closest: (selector) => selector === 'form[data-form="expense"]' ? formElement : null });
    assert.match(check.innerHTML.match(summary)[1], /영수증 자체 합계 일치/);
    assert.doesNotMatch(check.innerHTML, /품목 계산 차이|ma-receipt-staff/);
    assert.equal(getReceiptDraft().receipt.items[0].unitPrice, 5500);
  `);
});

test("saving a receipt cannot clear an order changed since the photo review began", () => {
  const { run } = loadApp();
  run(String.raw`
    state.orderItems = [{ id: "order", name: "비빔밥", quantity: 1, unitPrice: 11000 }];
    startReceiptReview({ merchant: "테스트 식당", total: 11000 });
    readRoute();
    assert.match(expense(), /receipt-finish-order/);
    state.orderItems[0].quantity = 2;
    assert.doesNotMatch(expense(), /receipt-finish-order/);
    const receiptForm = { dataset: { form: "expense" }, reportValidity: () => true, querySelector: () => ({}),
      values: { name: "테스트 식당", cost: "11000", item: "", "receipt-finish-order": "yes" } };
    submitForm(receiptForm);
    assert.equal(state.expenses[0].cost, 11000);
    assert.equal(state.orderItems[0].quantity, 2);
  `);
});

test("weather follows the selected route and drops stale results after a stop changes", () => {
  const { run } = loadApp();
  run(String.raw`
    const stop = { id: "museum-demo", place: "museum", date: "2026-12-11", time: "15:00", name: "" };
    state.itinerary = [stop];
    route("transit", { stop: stop.id });
    readRoute();
    assert.equal(currentTransitQuery().time, "15:00");
    Object.assign(transitLookup, { stop: stop.id, stopVersion: stopVersion(stop), checkedAt: Date.now(),
      result: { routes: [{ departure: "2026-12-11T14:02+09:00", arrival: "2026-12-11T14:45+09:00",
        origin: [37.55, 126.97], destination: [37.52, 126.98] }] } });
    assert.equal(weatherTarget("departure").at, "2026-12-11T14:02");
    assert.equal(weatherTarget("arrival").at, "2026-12-11T14:45");
    transitLookup.checkedAt = Date.now() - 301000;
    assert.equal(activeTransitRoute(), null);
    transitLookup.checkedAt = Date.now();
    stop.time = "16:00";
    assert.equal(activeTransitRoute(), null);
    assert.equal(weatherTarget("departure"), null);
    assert.equal(weatherTarget("arrival").at, "2026-12-11T16:00");
  `);
});

test("editing route inputs refreshes the map link and suppresses old route details", () => {
  const { run, context, events } = loadApp();
  const link = {};
  const results = {};
  const panel = { querySelector: (selector) => selector.includes("directions") ? link : results };
  context.inputEvent = { target: { closest: () => ({
    closest: () => panel, values: { from: "서울역", to: "국립중앙박물관", buffer: "15", date: "", time: "" },
  }) }};
  run('ui.page = "transit"; ui.transitCompare = true;');
  // This is the first input handler registered by transit.js.
  events.input[0](context.inputEvent);
  assert.equal(new URL(link.href).searchParams.get("destination"), "국립중앙박물관");
  assert.equal(results.hidden, true);
});

test("changing docent language reuses the displayable original and omits the image", async () => {
  const { run, context } = loadApp();
  const requests = [];
  context.readGuide = (_url, options) => {
    const body = JSON.parse(options.body);
    requests.push(body);
    return Promise.resolve({ ok: true, json: async () => ({
      status: "partial", language: body.lang, explanation: "Test guide",
      sourceLanguage: "ko", sourceText: "백자 달항아리", needsRetake: true,
    }) });
  };
  await run(String.raw`
    (async () => {
      imageProvider = "codex";
      docentScan.photo = "blob:test";
      photoJpeg = async () => "test-image";
      fetch = readGuide;
      state.docentLanguage = "en";
      await readDocentPhoto();
      state.docentLanguage = "ko";
      await readDocentPhoto();
    })()
  `);
  assert.equal(requests[0].image, "test-image");
  assert.deepEqual(requests[1], {
    sourceText: "백자 달항아리", needsRetake: true, lang: "ko", provider: "codex",
  });
});

test("photo encoding retains the requested resolution and retries when upload size is exceeded", async () => {
  const { run, context } = loadApp();
  const qualities = [];
  const canvas = {
    getContext: () => ({ fillRect() {}, drawImage() {} }),
    toDataURL(_type, quality) {
      qualities.push(quality);
      const data = quality === 0.9 ? "A".repeat(5_400_000) : "ZmFrZQ==";
      return "data:image/jpeg;base64," + data;
    },
  };
  context.Image = class {
    naturalWidth = 1200;
    naturalHeight = 3600;
    async decode() {}
  };
  context.document.createElement = () => canvas;
  assert.equal(await run('photoJpeg("blob:receipt", 2048)'), "ZmFrZQ==");
  assert.equal(canvas.height, 2048);
  assert.equal(canvas.width, 683);
  assert.deepEqual(qualities, [0.9, 0.75]);
});

test("photo tools link to all three scanners and mark the active screen", () => {
  const { run } = loadApp();
  run(String.raw`
    for (const [page, action, label] of [["menu", "scan/menu", "Menu"],
      ["receipt", "scan/receipt", "Receipt"], ["docent", "go/docent", "Exhibit guide"]]) {
      const html = imageNavigation(page, "en");
      assert.match(html, /aria-label="Photo tools"/);
      assert.equal(html.match(/aria-current="page"/g).length, 1);
      assert.ok(html.includes('data-action="' + action + '" aria-current="page"'));
      assert.ok(html.includes(label));
    }
  `);
});

test("malformed photo results can be retried without accepting a menu, receipt or exhibit guide", async () => {
  const { run } = loadApp();
  await run(String.raw`
    (async () => {
      photoJpeg = async () => "test-image";
      imageProvider = "codex";
      menuScan.photo = "blob:menu";
      fetch = async () => ({ ok: true, json: async () => ({ items: [null] }) });
      await readMenuPhoto();
      assert.equal(menuScan.result, null);
      assert.equal(menuScan.error, "model");
      receiptScan.photo = "blob:receipt";
      fetch = async () => ({ ok: true, json: async () => ({
        status: "readable", items: [{ name: "Test" }], adjustments: [null],
      }) });
      await readReceiptPhoto();
      assert.equal(receiptScan.error, "model");
      assert.equal(getReceiptDraft(), undefined);
      docentScan.photo = "blob:docent";
      fetch = async () => ({ ok: true, json: async () => ({ status: "readable", explanation: {} }) });
      await readDocentPhoto();
      assert.equal(docentScan.error, "model");
      assert.equal(docentScan.source, null);
    })()
  `);
});

test("malformed transit results use the unavailable state", async () => {
  const { run } = loadApp();
  await run(String.raw`
    (async () => {
      for (const routes of [[], [{ minutes: 22 }], [{ minutes: 22, rides: [null] }]]) {
        fetch = async () => ({ ok: true, json: async () => ({ status: "ok", routes }) });
        await submitTransit({ from: "서울역", to: "경복궁", date: "", time: "", buffer: "15" });
        assert.equal(transitLookup.result.status, "unavailable");
        assert.equal(transitLookup.request, null);
      }
    })()
  `);
});

test("the default transit tab retains the six mode guides and Google Maps handoff", () => {
  const { run } = loadApp();
  run(String.raw`
    fetch = () => { throw new Error("the transport guide should not automatically look up routes"); };
    state.itinerary = [{ id: "next", date: "2026-12-10", time: "11:00", name: "경복궁" }];
    route("transit");
    readRoute();
    assert.equal(ui.travelStopId, "");
    assert.equal([...transportView().matchAll(/data-action="mode\/[0-5]"/g)].length, 6);
    assert.match(transportView(), /#transit\?compare=1/);
    dispatch("mode/2");
    submitForm({ dataset: { form: "transit" }, values: { from: "서울역", to: "경복궁" }, reportValidity: () => true });
    assert.match(transportView(), /travelmode=driving/);
  `);
});

test("transit details show boarding, intermediate stop counts, and exact map pins", () => {
  const { run } = loadApp();
  run(String.raw`
    const rides = [
      { vehicle: "SUBWAY", line: "4호선", headsign: "오이도", from: "서울역", to: "이촌역", stopCount: 4,
        fromLocation: [37.555, 126.9707], toLocation: [37.5223, 126.9735], boardAt: "2026-12-10T09:13:00+09:00" },
      { vehicle: "BUS", line: "400", from: "이촌역", to: "박물관", stopCount: 1, fromLocation: [999, 126.97] },
      { vehicle: "BUS", line: "502", from: "박물관", to: "용산역" },
    ];
    const details = transitRouteDetail({ rides, fareKrw: null });
    assert.match(details, /승차[\s\S]*서울역[\s\S]*중간 정차 · 3곳[\s\S]*하차[\s\S]*이촌역/);
    assert.match(details, /오이도 · 방면/);
    assert.match(details, /datetime="2026-12-10T09:13:00\+09:00"/);
    assert.match(details, /query=37\.555%2C126\.9707/);
    assert.match(details, /query=37\.5223%2C126\.9735/);
    assert.match(details, /aria-label="승차 · 서울역 · 지도에서 보기"/);
    assert.match(details, /중간 정차 없음/);
    assert.equal([...details.matchAll(/ma-transit-stop-count/g)].length, 2);
    assert.equal([...details.matchAll(/maps\/search/g)].length, 2);
  `);
});

test("transit details list verified intermediate stops in journey order for each ride", () => {
  const { run } = loadApp();
  run(String.raw`
    const subway = { vehicle: "SUBWAY", line: "4호선", from: "서울역", to: "이촌역", stopCount: 4,
      stopSource: "seoul_subway", intermediateStops: [
        { name: "숙대입구", englishName: "Sookmyung Women's University" }, { name: "삼각지" }, { name: "신용산" },
      ] };
    const bus = { vehicle: "BUS", line: "400", from: "이촌역", to: "국립중앙박물관", stopCount: 2,
      stopSource: "seoul_bus", intermediateStops: [{ name: "용산가족공원" }] };
    const details = transitRouteDetail({ rides: [subway, bus], fareKrw: null });
    assert.match(details, /서울역[\s\S]*숙대입구[\s\S]*삼각지[\s\S]*신용산[\s\S]*이촌역[\s\S]*용산가족공원[\s\S]*국립중앙박물관/);
    assert.match(details, /data\.go\.kr\/data\/15098251/);
    assert.match(details, /data\.seoul\.go\.kr\/dataList\/OA-1095/);
    assert.doesNotMatch(details, /Sookmyung/);

    state.lang = "en";
    assert.match(transitRideDetail(subway), /lang="en" dir="auto">Sookmyung Women&#39;s University/);
    const countOnly = transitRideDetail({ ...bus, stopCount: 3 });
    assert.match(countOnly, /Stops in between · 2/);
    assert.doesNotMatch(countOnly, /용산가족공원|ma-transit-stop-credit/);
  `);
});

test("the home mobility shortcut opens the route finder with a GPS origin control", () => {
  const { run } = loadApp();
  run(String.raw`
    location.hash = "#home";
    readRoute();
    dispatch("travel-transit");
    readRoute();
    assert.equal(location.hash, "#transit?compare=1");
    assert.equal(ui.transitCompare, true);
    assert.match(transportView(), /data-action="transit-location"/);
  `);
});

test("first-time route search leads with destination and honors arrival mode when using GPS", async () => {
  const { run } = loadApp();
  await run(String.raw`
    (async () => {
      state.lang = "en";
      route("transit", { manual: 1 });
      readRoute();
      const first = transportView();
      assert.match(first, /Destination[\s\S]*Use my location as origin[\s\S]*Choose a station, airport or your hotel[\s\S]*Try a travel example/);
      assert.match(first, /name="from" type="text" value=""/);
      assert.match(first, /data-transit-schedule hidden disabled/);
      const results = [{ minutes: 10, walkMinutes: 4, transfers: 0, fareKrw: 1450,
        rides: [{ vehicle: "SUBWAY", line: "4", from: "Seoul Station", fromKorean: "서울역", to: "Ichon" }],
        steps: [{ mode: "walk", minutes: 3, instruction: "Walk north" }, { mode: "ride", rideIndex: 0 }, { mode: "walk", minutes: 1 }]
      }, { minutes: 18, walkMinutes: 1, transfers: 1, fareKrw: 1600, rides: [] }];
      const requests = [];
      fetch = async (_url, options) => {
        requests.push(JSON.parse(options.body));
        return { ok: true, json: async () => ({ status: "ok", routes: results }) };
      };
      const query = { from: "37.55500,126.97000", to: "이촌역", date: "2026-12-10", time: "11:00", useCurrentLocation: true };
      const lookup = submitTransit({ ...query, when: "arrive" });
      assert.match(transportView(), /ma-transit-query" inert[\s\S]*Use my location as origin[\s\S]*Finding routes/);
      await lookup;
      assert.equal(requests[0].arrival, "2026-12-10T11:00");
      assert.match(transitResults(), /Fastest[\s\S]*Least walking/);
      assert.match(transitRouteDetail(results[0]), /Before boarding[\s\S]*Walk north[\s\S]*Seoul Station[\s\S]*서울역[\s\S]*After getting off/);
      assert.match(transitRouteDetail(results[0]), /href="#card"[^>]*>[\s\S]*How to pay before boarding/);
      await submitTransit({ ...query, when: "now" });
      assert.equal(requests[1].arrival, "");
    })()
  `);
});

test("the itinerary comparison routes from the prior stop to the next itinerary item", async () => {
  const { run } = loadApp();
  await run(String.raw`
    (async () => {
      state.trip.hotel = "서울 호텔";
      state.itinerary = [
        { id: "next", date: "2026-12-10", time: "11:00", name: "경복궁" },
        { id: "same-day", date: "2026-12-10", time: "08:50", name: "서울역" },
        { id: "previous-day", date: "2026-12-09", time: "22:00", name: "광장시장" },
      ];
      const requests = [];
      fetch = async (_url, options) => {
        requests.push(JSON.parse(options.body));
        return { ok: true, json: async () => ({ status: "ok", routes: [{ minutes: 25, transfers: 1,
          walkMinutes: 4, fareKrw: null, rides: [{vehicle: "SUBWAY", line: "4호선"}, {vehicle: "BUS", line: "171"}] }] }) };
      };
      route("transit", { compare: 1 });
      readRoute();
      await new Promise((resolve) => setTimeout(resolve, 0));
      assert.equal(ui.travelStopId, "next");
      assert.equal(requests[0].from, "서울역");
      assert.equal(requests[0].to, "경복궁");
      assert.equal(requests[0].arrival, "2026-12-10T11:00");
      assert.match(transportView(), /지하철 → 버스/);
      assert.doesNotMatch(transportView(), /data-action="mode\//);
      state.itinerary[1].name = "시청";
      assert.equal(activeTransitRoute(), null);
      assert.equal(currentTransitQuery().from, "시청");
      route("transit", { manual: 1 });
      readRoute();
      assert.equal(ui.travelStopId, "");
      assert.equal(requests.length, 1);
    })()
  `);
});

test("trip weather preserves a manually entered destination when returning to routes", async () => {
  const { run, context } = loadApp();
  context.navigator = { geolocation: { getCurrentPosition: (success) =>
    success({ coords: { latitude: 37.55, longitude: 126.97, accuracy: 50 } }) } };
  await run(String.raw`
    (async () => {
      state.trip.hotel = "서울 호텔";
      state.itinerary = [{ id: "next", date: "2026-12-10", time: "11:00", name: "경복궁" }];
      const journeys = [];
      fetch = async (url, options) => {
        if (url === "/api/transit") journeys.push(JSON.parse(options.body).to);
        return { ok: true, json: async () => ({ status: url === "/api/transit" ? "unconfigured" : "unavailable" }) };
      };
      route("transit", { compare: 1, manual: 1 });
      readRoute();
      await submitTransit({ from: "서울역", to: "국립중앙박물관", date: "", time: "", buffer: "15" });
      dispatch("travel-weather");
      readRoute();
      assert.match(location.hash, /manual=1/);
      dispatch("weather-location");
      readRoute();
      assert.match(location.hash, /manual=1/);
      dispatch("weatherperiod/arrival");
      readRoute();
      assert.match(weatherPage(), /data-action="travel-transit"/);
      dispatch("travel-transit");
      readRoute();
      assert.equal(ui.travelStopId, "");
      assert.equal(currentTransitQuery().to, "국립중앙박물관");
      assert.deepEqual(journeys, ["국립중앙박물관"]);
    })()
  `);
});

test("current location routes the same itinerary destination for departure now", async () => {
  const { run, context } = loadApp();
  context.navigator = { geolocation: { getCurrentPosition: (success) =>
    success({ coords: { latitude: 37.551234, longitude: 126.972345, accuracy: 30 } }) } };
  context.Event = class {};
  await run(String.raw`
    (async () => {
      const stop = { id: "next", date: "2026-12-10", time: "11:00", name: "경복궁" };
      state.itinerary = [stop];
      ui.page = "transit";
      ui.transitCompare = true;
      ui.travelStopId = stop.id;
      const values = { from: "이전 출발지", to: stop.name, date: stop.date, time: stop.time, buffer: "15" };
      const field = { get value() { return values.from; }, set value(value) { values.from = value; }, dispatchEvent() {} };
      shell.querySelector = () => ({ values, querySelector: () => field, reportValidity: () => true });
      let request;
      fetch = async (_url, options) => {
        request = JSON.parse(options.body);
        return { ok: true, json: async () => ({ status: "ok", routes: [{ minutes: 100, fareKrw: null,
          departure: "2026-12-10T09:30:00+09:00", arrival: "2026-12-10T11:10:00+09:00", rides: [] }] }) };
      };
      locateTransitOrigin();
      await new Promise((resolve) => setTimeout(resolve, 0));
      assert.equal(request.from, "37.55123,126.97235");
      assert.equal(request.to, stop.name);
      assert.equal(request.arrival, "");
      assert.equal(ui.travelStopId, stop.id);
      assert.equal(currentTransitQuery().time, "11:00");
      assert.match(transitResults(), /늦게 도착할 수 있어요/);
      assert.doesNotMatch(JSON.stringify(state), /37\.55123/);
    })()
  `);
});

test("default city weather and trip weather open separate forecast views", async () => {
  const { run } = loadApp();
  await run(String.raw`
    (async () => {
      const requests = [];
      fetch = async (url) => {
        requests.push(url);
        if (url !== "/api/weather") return { ok: false };
        return { ok: true, json: async () => ({ hourly: {
          time: ["2026-12-10T09:00"], temperature_2m_kma_seamless: [6], precipitation_kma_seamless: [0],
          temperature_2m_ecmwf_ifs025: [5], precipitation_ecmwf_ifs025: [0],
          temperature_2m_best_match: [7], precipitation_best_match: [0],
        } }) };
      };
      route("weather");
      readRoute();
      await defaultWeatherPending;
      assert.deepEqual(requests, ["/api/weather"]);
      assert.match(weatherPage(), /KMA[\s\S]*ECMWF[\s\S]*Open-Meteo/);
      assert.match(weatherPage(), /#weather\?journeyWeather=1/);
      assert.doesNotMatch(weatherPage(), /data-action="weatherperiod\//);
      route("weather", { journeyWeather: 1 });
      readRoute();
      assert.equal(ui.routeWeather, true);
      assert.match(weatherPage(), /data-action="weatherperiod\/arrival"/);
      assert.match(requests[1], /^\/api\/weather\?/);
    })()
  `);
});

test("current weather asks only on tap and sends approximate coordinates in the body", async () => {
  const { run, context } = loadApp();
  let prompts = 0;
  context.navigator = { geolocation: { getCurrentPosition: (success, _error, options) => {
    prompts++;
    assert.equal(options.enableHighAccuracy, false);
    success({ coords: { latitude: 37.551234, longitude: 126.972345, accuracy: 60 } });
  } } };
  await run(String.raw`
    (async () => {
      const requests = [];
      fetch = async (url, options) => {
        requests.push({ url, method: options.method, body: options.body && JSON.parse(options.body) });
        return { ok: true, json: async () => options.method === "POST"
          ? { status: "ok", source: "ecmwf", at: "2026-12-10T09:00", temperature: 6 }
          : { status: "unavailable" } };
      };
      route("weather");
      readRoute();
      await defaultWeatherPending;
      assert.equal(requests.length, 1);
      assert.equal(currentWeatherLocation, null);
      dispatch("weather-location");
      readRoute();
      assert.equal(location.hash, "#weather?journeyWeather=1&period=now");
      await weatherRequests.get(weatherKey(weatherTarget()));
      assert.deepEqual(requests[1], { url: "/api/weather", method: "POST", body: {
        lat: "37.55", lon: "126.97", at: "2026-12-10T09:00",
      } });
      assert.match(weatherPage(), /현재 위치 주변/);
      assert.doesNotMatch(JSON.stringify(state), /37\.55/);
      dispatch("weather-location-clear");
      assert.equal(currentWeatherLocation, null);
      assert.equal(weatherTarget().label, "서울 도심");
    })()
  `);
  assert.equal(prompts, 1);
});

test("weather uses the browser forecast when the host cannot reach Open-Meteo", async () => {
  const { run } = loadApp();
  await run(String.raw`
    (async () => {
      const hour = "2026-12-10T09:00";
      const target = { point: [37.553456, 126.974561], position: 1, at: hour };
      const requests = [];
      let serverSample = { status: "unavailable" };
      fetch = async (url, options) => {
        requests.push({ url, options });
        if (url === "/api/weather") {
          return options.method === "POST"
            ? { ok: true, json: async () => serverSample }
            : { ok: false, status: 503 };
        }
        return { ok: true, json: async () => ({ hourly: { time: [hour],
          temperature_2m: [6], precipitation: [0.1], temperature_2m_ecmwf_ifs025: [6] } }) };
      };

      const sample = await requestForecast(target);
      assert.equal(sample.status, "ok");
      assert.equal(sample.temperature, 6);
      assert.equal(sample.source, "ecmwf");
      const direct = new URL(requests[1].url);
      assert.equal(direct.origin, "https://api.open-meteo.com");
      assert.equal(direct.searchParams.get("latitude"), "37.55");
      assert.equal(direct.searchParams.get("longitude"), "126.97");
      assert.equal(requests[1].options.credentials, "omit");
      assert.equal(requests[1].options.referrerPolicy, "no-referrer");

      serverSample = { status: "outside_window" };
      assert.equal((await requestForecast(target)).status, "outside_window");
      serverSample = { status: "ok", source: "kma", temperature: 7, at: hour };
      assert.equal((await requestForecast(target)).source, "kma");
      assert.equal(requests.length, 4);

      assert.equal((await requestDefaultForecast()).temp, 6);
      assert.equal(new URL(requests[5].url).searchParams.get("latitude"), "37.57");
    })()
  `);
});

test("trip weather uses and clears a recent rounded GPS departure origin if route lookup fails", async () => {
  const { run, context } = loadApp();
  context.navigator = { geolocation: { getCurrentPosition: (success) =>
    success({ coords: { latitude: 35.179554, longitude: 129.075642, accuracy: 15 } }) } };
  context.Event = class {};
  await run(String.raw`
    (async () => {
      let now = Date.now();
      Date.now = () => now;
      route("transit", { compare: 1, manual: 1 });
      readRoute();
      const values = { from: "", to: "박물관", date: "", time: "", buffer: "15" };
      const field = { dataset: {}, get value() { return values.from; }, set value(value) { values.from = value; }, dispatchEvent() {} };
      const form = { values, reportValidity: () => true, querySelector: () => field };
      shell.querySelector = () => form;
      const requests = [];
      fetch = async (url, options) => {
        requests.push({ url, method: options.method, body: options.body && JSON.parse(options.body) });
        return { ok: true, json: async () => url === "/api/transit" ? { status: "unconfigured" }
          : { status: "ok", source: "ecmwf", at: "2026-12-10T09:00", temperature: 6 } };
      };
      dispatch("transit-location");
      await new Promise((resolve) => setTimeout(resolve, 0));
      assert.equal(transitLookup.result.status, "unconfigured");
      assert.equal(currentTransitQuery().from, "35.17955,129.07564");
      dispatch("travel-weather");
      readRoute();
      await weatherRequests.get(weatherKey(weatherTarget()));
      assert.equal(weatherTarget().label, "출발지 주변");
      assert.equal(weatherTarget("departure").at, "2026-12-10T09:00");
      assert.equal(weatherTarget("arrival"), null);
      assert.match(weatherPage(), /출발지 주변/);
      assert.match(weatherPage(), /위치 사용 취소/);
      assert.match(location.hash, /manual=1/);
      assert.doesNotMatch(location.hash, /35\.18|129\.08/);
      assert.doesNotMatch(JSON.stringify(state), /35\.17955/);
      assert.deepEqual(requests[1], { url: "/api/weather", method: "POST", body: {
        lat: "35.18", lon: "129.08", at: "2026-12-10T09:00",
      } });
      dispatch("weather-location-clear");
      assert.equal(weatherTarget("now").label, "서울 도심");
      assert.equal(weatherTarget("departure"), null);

      route("transit", { compare: 1, manual: 1 });
      readRoute();
      dispatch("travel-weather");
      readRoute();
      assert.equal(weatherTarget("now").label, "출발지 주변");
      now += 300000;
      assert.equal(weatherTarget("now").label, "서울 도심");
      assert.equal(weatherTarget("departure"), null);
    })()
  `);
});

test("location denial, insecure contexts, and leaving the screen preserve manual flows", () => {
  const { run, context } = loadApp();
  let success, failure, prompts = 0;
  context.navigator = { geolocation: { getCurrentPosition: (ok, error) => { prompts++; success = ok; failure = error; } } };
  run(String.raw`
    let notice;
    notify = (message) => { notice = message; };
    ui.page = "weather";
    location.hash = "#weather";
    globalThis.isSecureContext = false;
    dispatch("weather-location");
    assert.match(notice, /HTTPS/);
    globalThis.isSecureContext = true;
    dispatch("weather-location");
  `);
  assert.equal(prompts, 1);
  failure({ code: 1 });
  run(String.raw`
    assert.match(notice, /위치 권한/);
    assert.equal(location.hash, "#weather");
    assert.equal(currentWeatherLocation, null);
    dispatch("weather-location");
    route("transit");
    readRoute();
  `);
  success({ coords: { latitude: 37.55, longitude: 126.97, accuracy: 50 } });
  run('assert.equal(location.hash, "#transit"); assert.equal(currentWeatherLocation, null);');
});

test("a cancelled location check ignores late callbacks and preserves the current screen", () => {
  const { run, context } = loadApp();
  let answer;
  let prompts = 0;
  context.navigator = { geolocation: { getCurrentPosition: (success) => { answer = success; prompts++; } } };
  run(String.raw`
    location.hash = "#weather";
    ui.page = "weather";
    fetch = () => { throw new Error("a cancelled location should not fetch weather"); };
    dispatch("weather-location");
    dispatch("weather-location");
    assert.match(weatherPage(), /현재 위치를 확인하고 있어요/);
    assert.match(weatherPage(), /aria-disabled="true"/);
    dispatch("travel-position-cancel");
    assert.match(weatherPage(), /위치 확인을 취소했어요/);
    assert.match(weatherPage(), /aria-disabled="false"/);
  `);
  assert.equal(prompts, 1);
  answer({ coords: { latitude: 37.55, longitude: 126.97, accuracy: 45 } });
  run('assert.equal(location.hash, "#weather"); assert.equal(currentWeatherLocation, null);');
});

test("choosing GPS before entering a destination still finds a route for departure now", async () => {
  const { run, context } = loadApp();
  context.navigator = { geolocation: { getCurrentPosition: (success) =>
    success({ coords: { latitude: 37.551234, longitude: 126.972345, accuracy: 25 } }) } };
  context.Event = class {};
  await run(String.raw`
    (async () => {
      ui.page = "transit";
      ui.transitCompare = true;
      const values = { from: "서울역", to: "", date: "2026-12-10", time: "14:00", buffer: "15" };
      const field = { dataset: {}, get value() { return values.from; }, set value(value) { values.from = value; }, dispatchEvent() {} };
      const form = { dataset: { form: "transit" }, values, reportValidity: () => !!values.to, querySelector: () => field };
      shell.querySelector = () => form;
      const requests = [];
      fetch = async (_url, options) => {
        requests.push(JSON.parse(options.body));
        return { ok: true, json: async () => ({ status: "unconfigured" }) };
      };
      dispatch("transit-location");
      assert.equal(requests.length, 0);
      assert.match(transportView(), /현재 위치를 출발지로 입력했어요/);
      values.to = "경복궁";
      submitForm(form);
      await new Promise((resolve) => setTimeout(resolve, 0));
      assert.equal(requests[0].from, "37.55123,126.97235");
      assert.equal(requests[0].to, "경복궁");
      assert.equal(requests[0].arrival, "");
      assert.equal(currentTransitQuery().useCurrentLocation, true);
    })()
  `);
});

test("sample transit and weather links share routes without starting a live request", () => {
  const { run } = loadApp();
  run(String.raw`
    let requests = 0;
    fetch = () => { requests++; throw new Error("sample started a live request"); };
    state.trip.hotel = "서울 호텔";
    state.itinerary = [{ id: "live-stop", date: "2026-12-10", time: "11:00", name: "경복궁" }];
    const pending = new AbortController();
    Object.assign(transitLookup, { stop: "live-stop", request: pending });
    route("transit", { sample: 1, route: "less-transfer", stop: "live-stop" });
    readRoute();
    assert.equal(pending.signal.aborted, true);
    assert.equal(ui.travelStopId, "");
    assert.match(transportView(), /data-transit-sample-route="less-transfer" aria-pressed="true"/);
    assert.match(transportView(), /#weather\?sample=1&amp;route=less-transfer/);
    dispatch("travel-weather");
    readRoute();
    assert.equal(ui.travelSample, true);
    assert.equal(location.hash, "#weather?sample=1&route=less-transfer");
    assert.match(weatherPage(), /#transit\?sample=1&amp;route=less-walking/);
    assert.match(weatherDemoResult("clear"), /#transit\?sample=1&amp;route=fastest/);
    dispatch("refreshweather");
    dispatch("travel-transit");
    readRoute();
    assert.equal(location.hash, "#transit?sample=1&route=less-transfer");
    assert.equal(requests, 0);
  `);
});

test("image rehearsal finds an extra charge without writing to the real order or wallet", () => {
  const { run, events } = loadApp();
  run(String.raw`
    ui.page = "images";
    state.orderItems = [{ id: "active-order", name: "기존 주문", quantity: 3, unitPrice: 5000 }];
    const previousOrder = JSON.stringify(state.orderItems);
    fetch = () => { throw new Error("sample started a live request"); };
  `);
  for (const action of ["start", "bibimbap", "qty-2", "compare"]) {
    clickSample(events, "[data-image-demo]", { imageDemo: action });
  }
  run(String.raw`
    assert.equal(imageDemoReceipt().cost, 33000);
    assert.equal(receiptComparison(imageDemoReceipt()).rows[0].status, "different");
    assert.match(imageOrderDemo(), /더 청구된 금액 <bdi>₩11,000/);
    assert.match(imageOrderDemo(), /직원에게 보여주기/);
    assert.equal(JSON.stringify(state.orderItems), previousOrder);
    assert.equal(getReceiptDraft(), undefined);
    assert.equal(state.expenses.length, 0);
  `);
});

test("the demo chooser offers separate image and mobility starting points", () => {
  const { run } = loadApp();
  run(String.raw`
    let requests = 0;
    fetch = () => { requests++; throw new Error("the demo chooser started a live request"); };
    route("demo");
    readRoute();
    assert.equal(ui.page, "demo");
    assert.equal(ui.imageSample, false);
    assert.equal(ui.sampleJourney, null);
    const chooser = sampleDemoChooser();
    assert.match(chooser, /href="#images\?sample=1"/);
    assert.match(chooser, /href="#transit\?journey=1"/);
    assert.doesNotMatch(chooser, /[?&](?:dish|qty)=/);
    assert.equal(requests, 0);
  `);
});

test("the focused image example ends at the receipt and leaves mobility and wallet state alone", () => {
  const { run, events, context } = loadApp();
  context.nodes.shell.querySelector = () => null;
  run(String.raw`
    let requests = 0;
    fetch = () => { requests++; throw new Error("the image example started a live request"); };
    state.orderItems = [{ id: "real-order", name: "기존 주문", quantity: 1, unitPrice: 5000 }];
    const initialState = JSON.stringify(state);
    route("images", { sample: 1 });
    readRoute();
    assert.equal(ui.imageSample, true);
    assert.equal(ui.sampleJourney, null);
    assert.equal(ui.travelSample, false);
    assert.doesNotMatch(imageTools(), /data-action="scan\/menu"/);
  `);
  for (const action of ["start", "bibimbap", "qty-2", "compare"]) {
    clickSample(events, "[data-image-demo]", { imageDemo: action });
  }
  run(String.raw`
    assert.equal(imageDemo.step, "compare");
    assert.match(imageTools(), /더 청구된 금액 <bdi>₩11,000/);
    assert.doesNotMatch(imageTools(), /#(?:transit|weather)|박물관/);
    assert.equal(ui.sampleJourney, null);
    assert.equal(JSON.stringify(state), initialState);
    assert.equal(getReceiptDraft(), undefined);
    assert.equal(requests, 0);
  `);
  clickSample(events, "[data-image-demo]", { imageDemo: "close" });
  run(String.raw`
    assert.equal(imageDemo.step, "intro");
    assert.equal(ui.page, "images");
    route("images", { journey: 1, dish: "bibimbap", qty: 2 });
    readRoute();
    assert.equal(ui.imageSample, true);
    assert.equal(ui.sampleJourney, null);
    assert.doesNotMatch(imageTools(), /#(?:transit|weather)|박물관/);
    assert.equal(requests, 0);
  `);
});

test("the mobility example runs from routes to weather without an order or live requests", () => {
  const { run, events, context } = loadApp();
  context.nodes.shell.querySelector = () => null;
  run(String.raw`
    let requests = 0;
    fetch = () => { requests++; throw new Error("the mobility example started a live request"); };
    state.orderItems = [{ id: "real-order", name: "기존 주문", quantity: 1, unitPrice: 5000 }];
    const initialState = JSON.stringify(state);
    route("transit", { journey: 1 });
    readRoute();
    assert.equal(ui.travelSample, true);
    assert.match(transportView(), /도착 날씨 확인하기/);
    assert.doesNotMatch(transportView(), /주문|영수증|#images/);
    assert.equal((sampleJourneyHeader().match(/<li(?=[\s>])/g) || []).length, 2);
  `);
  clickSample(events, "[data-transit-sample-route]", { transitSampleRoute: "less-transfer" });
  run(String.raw`
    assert.equal(ui.sampleJourney.routeId, "less-transfer");
    assert.match(location.hash, /journey=1.*route=less-transfer/);
    location.hash = sampleJourneyHref("weather", { weather: "clear" });
    readRoute();
    assert.match(weatherPage(), /기존 경로 유지/);
    assert.match(weatherPage(), /final=fastest/);
    location.hash = sampleJourneyHref("weather", { weather: "rain", finalRoute: weatherDemoPlan("rain") });
    readRoute();
    const summary = weatherPage();
    assert.match(summary, /덜 걷기.*13:45/);
    assert.doesNotMatch(summary, /주문|영수증|비빔밥|₩|[?&](?:dish|qty)=/);
    assert.doesNotMatch(sampleJourneyHeader(), /aria-current="step"/);
    assert.equal(JSON.stringify(state), initialState);
    assert.equal(getReceiptDraft(), undefined);
    assert.equal(requests, 0);
    dispatch("samplejourney-restart");
    readRoute();
    assert.equal(location.hash, "#transit?journey=1");
    assert.equal(ui.imageSample, false);
    assert.equal(imageDemo.step, "intro");
    location.hash = "#weather?journey=1&dish=bibimbap&qty=2&final=fastest";
    readRoute();
    assert.equal(ui.page, "weather");
    assert.equal(ui.sampleJourney.finalRoute.id, "fastest");
    assert.deepEqual(Object.keys(ui.sampleJourney).sort(), ["finalRoute", "routeId", "weather"]);
    assert.doesNotMatch(sampleJourneyHref("weather"), /[?&](?:dish|qty)=/);
    assert.equal(requests, 0);
  `);
});

test("weather rejects a mismatched forecast and keeps the last good sample during a failed refresh", async () => {
  const { run } = loadApp();
  await run(String.raw`
    (async () => {
      const target = chatWeatherTarget();
      const key = weatherKey(target);
      let sample = { status: "ok", source: "ecmwf", at: "2026-12-10T08:00", temperature: 8 };
      fetch = async () => ({ ok: true, json: async () => sample });
      assert.equal((await refreshWeather(target, true)).status, "unavailable");
      sample = { ...sample, at: target.at };
      assert.equal((await refreshWeather(target, true)).temperature, 8);
      const original = weatherSamples.get(key);
      original.saved -= 301000;
      sample = { status: "unavailable" };
      const pending = refreshWeather(target, true);
      assert.equal(cachedWeather(target).temperature, 8);
      assert.equal(cachedWeather(target).stale, true);
      assert.equal((await pending).stale, true);
      assert.equal(weatherSamples.get(key).received, original.received);
      weatherSamples.get(key).received -= 3601000;
      assert.equal((await refreshWeather(target, true)).status, "unavailable");
    })()
  `);
});
