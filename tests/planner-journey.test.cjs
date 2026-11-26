const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const languageText = readFileSync(path.join(__dirname, "../docs/majung/scripts/planner-languages.js"), "utf8");
const moduleText = readFileSync(path.join(__dirname, "../docs/majung/scripts/planner-journey.js"), "utf8");

function transfer(trip, city = "seoul", { itinerary = [], days = [], stepfree = false, conversation = [], demo = false, persist = () => true } = {}) {
  const location = { hash: "#planner?scope=trip&journey=arrival" };
  const messages = [], studio = { draft: "", follow: false };
  const ctx = {
    location, URLSearchParams, itineraryDemo: demo, state: { trip, itinerary, stepfree, conversation }, plannerPreferences: { city },
    plannerSession: { input: { city }, preview: { days } }, directory: { national: { names: ["국립중앙박물관", "National Museum of Korea"] } },
    plannerRegional: {}, nameOf: row => row.name,
    document: { addEventListener() {} }, plannerStorageConflict: () => "", persist, t: ko => ko, esc: String, external: (id, url) => '<a data-external="' + id + '" href="' + url + '"></a>',
    itineraryClock: () => ({ date: "2026-11-24", time: "13:30" }), studio,
    plannerDayOffset: (date, days) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10),
    turn(role, kind, data) {
      const row = { role, kind, id: "turn-" + messages.length, ...data };
      messages.push(row);
      conversation.push(row);
      return row;
    },
    route(page, params) { location.hash = "#" + page + "?" + new URLSearchParams(params); },
  };
  vm.runInNewContext(languageText, ctx);
  vm.runInContext(moduleText, ctx);
  ctx.plannerLanguageInstall();
  return {
    ask(q, original = q) { assert.equal(ctx.handlePlannerJourneyRequest(q, undefined, original), true); },
    routeLabel() { return ctx.plannerJourneyPanel().match(/<h3>([^<]+)<\/h3>/)[1]; },
    html() { return ctx.plannerJourneyPanel(); },
    prepareArrival(q, cityHint) {
      return vm.runInContext("plannerJourney.prepareArrival", ctx)(q, cityHint);
    },
    open(params) { ctx.route("planner", params); },
    hash() { return location.hash; },
    submit(q) { studio.draft = q; return ctx.submitPlannerJourney(q); },
    previewTrip() { return vm.runInContext("plannerJourney.tripForPreview(state.trip, plannerPreferences.city)", ctx); },
    arrivalAirport() { return vm.runInContext("plannerJourney.arrivalAirportName()", ctx); },
    messages, studio,
  };
}

test("the home hotel shortcut uses the saved arrival airport without assuming Incheon", () => {
  assert.equal(transfer({ airport: "ICN" }).arrivalAirport(), "");
  assert.equal(transfer({ arrivalAirport: "GMP" }).arrivalAirport(), "김포국제공항");
  const selected = { arrivalAirport: "ICN", journeyChoices: { seoul: { arrival: { airport: "gmp" } } } };
  assert.equal(transfer(selected).arrivalAirport(), "김포국제공항");
  assert.equal(transfer({ arrivalAirport: "PUS" }, "seoul").arrivalAirport(), "");
  assert.equal(transfer({ arrivalAirport: "PUS" }, "busan").arrivalAirport(), "김해국제공항");
});

test("귀국 출발지를 다시 말하면 지난 경유지와 이름이 겹치는 숙소를 건너뛰어요", () => {
  const journey = transfer({ hotel: "서울역 호텔" });
  journey.ask("홍대에서 김포공항으로 가야 해");
  assert.match(journey.routeLabel(), /^홍대입구역 → .*김포국제공항$/);
  journey.ask("서울역에서 김포공항으로 가야 해");
  assert.equal(journey.routeLabel(), "서울역 → 공항철도 일반열차 → 김포국제공항");
  journey.ask("서울역 호텔에서 체크아웃했고 지금 홍대에서 김포공항으로 가");
  assert.match(journey.routeLabel(), /^홍대입구역 → .*김포국제공항$/);
  journey.ask("서울역 호텔에서 체크아웃했고 지금 서울역에서 김포공항으로 가");
  assert.equal(journey.routeLabel(), "서울역 → 공항철도 일반열차 → 김포국제공항");
});

test("오늘 귀국한다고 말해도 예전에 등록한 귀국편은 그 날짜에 남겨 둬요", () => {
  const trip = { departure: "2026-12-07", departureTime: "09:00", departureAirport: "GMP", flight: "DEMO" };
  const journey = transfer(trip);
  const q = "오늘 11시에 체크아웃했고 인천공항 비행기는 저녁 8시야. 지금 서울역에 있어";
  assert.ok(journey.submit(q));
  assert.match(journey.html(), /2026-11-24 · 한국 시각 20:00/);
  assert.doesNotMatch(journey.html(), /2026-12-07|09:00|DEMO/);
  assert.equal(journey.previewTrip().departureTime, "20:00");
  assert.equal(journey.previewTrip().departure, "2026-11-24");
  assert.equal(trip.departure, "2026-12-07");
  assert.equal(trip.departureTime, "09:00");
  assert.equal(trip.journeyChoices, undefined);
  assert.equal(journey.studio.draft, "");
  assert.equal(journey.messages[0].text, q);
  assert.equal(journey.messages[1].params.start, "2026-11-24");
  assert.equal(journey.messages[1].params.journey, "departure");
});

test("귀국일에는 고른 출발지, 숙소, 저장한 일정, 추천 장소 순으로 보여줘요", () => {
  const date = "2026-11-29", trip = { departure: date, departureAirport: "GMP" };
  const itinerary = [], days = [{ date, stops: [{ id: "national" }] }];
  const journey = transfer(trip, "seoul", { itinerary, days });
  journey.ask("이제 공항 가야 돼?");
  assert.match(journey.routeLabel(), /^국립중앙박물관 →/);
  itinerary.push({ date, name: "서점", time: "13:00" });
  assert.match(journey.routeLabel(), /^서점 →/);
  trip.hotel = "명동 숙소";
  assert.match(journey.routeLabel(), /^명동 숙소 →/);
  journey.ask("홍대에서 김포공항으로 가야 해");
  assert.match(journey.routeLabel(), /^홍대입구역 →/);
});

test("전날 추천은 날짜와 함께 직접 고를 수 있고 입국 목적지에는 섞이지 않아요", () => {
  const trip = { departure: "2026-11-29", departureAirport: "GMP", arrivalAirport: "ICN" };
  const days = [{ date: "2026-11-28", stops: [{ id: "national" }] }, { date: trip.departure, stops: [] }];
  const journey = transfer(trip, "seoul", { days });
  assert.doesNotMatch(journey.html(), /visit-national/);
  journey.ask("이제 공항 가야 돼?");
  assert.match(journey.routeLabel(), /^출발지 선택 →/);
  assert.match(journey.html(), /마지막 추천 장소 · 2026-11-28 · 국립중앙박물관/);
  trip.journeyChoices = { seoul: { departure: { place: "visit-national" } } };
  days[0].stops = [];
  assert.match(journey.routeLabel(), /^국립중앙박물관 →/);
});

test("마지막 방문지에서 공항으로 간다고 하면 저장한 그날의 출발지를 써요", () => {
  const date = "2026-11-29";
  for (const question of [
    "마지막 장소에서 김포공항으로 가야 해",
    "How do I get from my last stop to Gimpo Airport?",
    "最後の予定から金浦空港へ",
    "从最后一个行程去金浦机场",
  ]) {
    const trip = { departure: date, hotel: "명동 숙소" };
    const itinerary = [{ date, time: "15:00", name: "서점" }, { date, time: "12:00", name: "미술관" }];
    const journey = transfer(trip, "seoul", { itinerary });
    journey.ask(question);
    assert.match(journey.routeLabel(), /^서점 → .*김포국제공항$/, question);
    itinerary.length = 0;
    assert.equal(journey.routeLabel(), "출발지 선택 → 김포국제공항", question);
    assert.doesNotMatch(journey.html(), /google\.com\/maps\/dir/);
  }
});

test("입국 공항을 함께 언급해도 귀국편 공항을 골라요", () => {
  const trip = { hotel: "서울역 호텔", arrivalAirport: "ICN", departureAirport: "GMP" };
  const journey = transfer(trip);
  assert.match(journey.routeLabel(), /^인천국제공항 → .*서울역 호텔$/);
  journey.ask("입국은 인천공항이었고 귀국은 서울역에서 김포공항으로 가야 해");
  assert.equal(journey.routeLabel(), "서울역 → 공항철도 일반열차 → 김포국제공항");
  journey.ask("인천공항에서 서울역 호텔로 가고 싶어");
  assert.match(journey.routeLabel(), /^인천국제공항 → .*서울역 호텔$/);
  journey.ask("이제 공항 가야 돼?");
  assert.equal(journey.routeLabel(), "서울역 → 공항철도 일반열차 → 김포국제공항");
});

test("두 공항 중 어디인지 물으면 공항 선택을 보여줘요", () => {
  const journey = transfer({ hotel: "명동 숙소", departureAirport: "ICN" });
  journey.ask("서울역에서 김포공항으로 가야 해");
  journey.ask("서울역에서 인천공항 또는 김포공항으로 가야 하나?");
  assert.equal(journey.routeLabel(), "서울역 → 공항 선택");
  journey.open({ scope: "trip", journey: "departure", city: "seoul" });
  assert.match(journey.routeLabel(), /김포국제공항$/);
});

test("다른 도시의 등록 공항으로 택시 경로를 만들지 않아요", () => {
  const journey = transfer({ hotel: "제주시청 숙소", arrivalAirport: "ICN" }, "jeju");
  assert.equal(journey.routeLabel(), "공항 선택 → 제주시청 숙소");
  journey.ask("제주시청에서 인천공항으로 가야 해");
  assert.equal(journey.routeLabel(), "제주시청 → 인천국제공항");
});

test("숙소 출발 시각을 귀국편 비행 시각에 덮어쓰지 않아요", () => {
  const trip = { hotel: "서울역 호텔", departureTime: "22:00" };
  const journey = transfer(trip);
  journey.ask("서울역에서 김포공항으로 가려고 해. 오후 4시에 출발할 거야");
  assert.equal(trip.journeyChoices.seoul.departure.clock, undefined);
  journey.ask("서울역에서 오후 4시에 출발해서 김포공항으로 가. 비행기는 저녁 8시야");
  assert.equal(trip.journeyChoices.seoul.departure.clock, "20:00");
  journey.ask("내일 오후 5시에 출발해서 숙소에서 김포공항으로 가려고 해");
  assert.equal(trip.journeyChoices.seoul.departure.clock, "20:00");
  journey.ask("인천공항에 밤 11시에 도착해. 숙소까지 갈 수 있을까?");
  assert.equal(trip.journeyChoices.seoul.arrival.clock, "23:00");
});

test("말한 숙소 이름을 입국 카드와 지도 목적지에 그대로 써요", () => {
  const trip = { hotel: "등록 숙소", departureAirport: "GMP" };
  const journey = transfer(trip);
  const hotel = "Toyoko Inn Seoul Dongdaemun 2";
  journey.ask("I just landed at Incheon Airport. Take me straight to my hotel, " + hotel + ".");
  assert.equal(journey.routeLabel(), "인천국제공항 → " + hotel);
  const href = journey.html().match(/data-external="journey-map" href="([^"]+)"/)[1];
  const map = new URL(href);
  assert.equal(map.searchParams.get("origin"), "인천국제공항");
  assert.equal(map.searchParams.get("destination"), hotel);
  assert.doesNotMatch(journey.html(), /data-external="journey-rail"/);
  assert.equal(trip.hotel, "등록 숙소");
  journey.ask("이제 공항 가야 돼?");
  assert.equal(journey.routeLabel(), "등록 숙소 → 김포국제공항");
});

test("숙소 이름 속 역명과 마침표를 살리고 이름이 없으면 직접 입력을 열어 둬요", () => {
  const journey = transfer({});
  journey.ask("From Incheon Airport to my hotel, if possible.");
  assert.equal(journey.routeLabel(), "인천국제공항 → 도착지 선택");
  assert.match(journey.html().split("<details>")[0], /data-journey-hotel/);
  assert.doesNotMatch(journey.html(), /data-external="journey-map"/);
  journey.ask("From Incheon Airport to our hotel, St. James & Hongdae Inn.");
  assert.equal(journey.routeLabel(), "인천국제공항 → St. James & Hongdae Inn");
});

test("첫날 관광도 함께 물으면 두 번째 문장을 빼고 입국 목적지를 기억해요", () => {
  for (const verb of ["arrived", "landed"]) {
    const trip = { arrival: "2026-12-05", arrivalAirport: "GMP", hotel: "등록 숙소" };
    const journey = transfer(trip);
    const initial = journey.hash();
    const q = "I " + verb + " at Incheon Airport. Take me to my hotel, Toyoko Inn Seoul Dongdaemun 2. Then I want to explore Seoul today.";
    const params = journey.prepareArrival(q, "seoul");
    assert.equal(journey.hash(), initial);
    assert.equal(params.start, "2026-11-24");
    assert.equal(params.journey, "arrival");
    journey.open(params);
    assert.equal(journey.routeLabel(), "인천국제공항 → Toyoko Inn Seoul Dongdaemun 2");
    assert.match(journey.html(), /data-external="journey-map"/);
    assert.equal(trip.arrivalAirport, "GMP");
    assert.equal(trip.hotel, "등록 숙소");
  }
});

test("입국 뒤 구경할 곳을 숙소 이동의 도착지로 넣지 않아요", () => {
  const journey = transfer({});
  journey.open(journey.prepareArrival("I arrived at Incheon Airport. I want to explore Hongdae today.", "seoul"));
  assert.equal(journey.routeLabel(), "인천국제공항 → 도착지 선택");
});

test("계단 없는 공항길을 물으면 일반 길찾기 대신 직원에게 보여줄 질문을 남겨요", () => {
  for (const original of [
    "I need a step-free route from Incheon Airport to my hotel.",
    "仁川空港からホテルに行きたい。階段を使わずに移動したいです。",
    "从仁川机场去酒店，我需要无障碍路线。",
  ]) {
    const journey = transfer({ hotel: "명동 숙소", departureAirport: "GMP" });
    journey.ask("인천공항에서 숙소로 가는 방법", original);
    assert.equal(journey.routeLabel(), "인천국제공항 → 명동 숙소");
    assert.match(journey.html(), /lang="ko">계단 없이/);
    assert.match(journey.html(), /href="#access"/);
    assert.doesNotMatch(journey.html(), /data-external="journey-(map|rail)"/);
    journey.ask("서울역에서 김포공항으로 가야 해");
    assert.match(journey.html(), /data-external="journey-map"/);
    journey.ask("I no longer need a step-free route from Incheon Airport to my hotel.");
    assert.match(journey.html(), /data-external="journey-map"/);
  }
});

test("계단 회피를 등록했으면 귀국편에서도 확인할 구간을 보여줘요", () => {
  const journey = transfer({ departureAirport: "GMP" }, "seoul", { stepfree: true });
  journey.ask("서울역에서 김포공항으로 가야 해");
  assert.equal(journey.routeLabel(), "서울역 → 김포국제공항");
  assert.match(journey.html(), /무단차 경로 확인 필요/);
  assert.doesNotMatch(journey.html(), /data-external="journey-map"/);
});

test("말해 둔 여행 기간은 공항 카드에도 여행 기간으로 표시해요", () => {
  const trip = { sampleDates: true, arrival: "2026-12-04", departure: "2026-12-07" };
  const conversation = [];
  const journey = transfer(trip, "seoul", { conversation });
  assert.match(journey.html(), /예시 날짜 · 2026-12-04/);
  conversation.push({ kind: "planner-link", params: { scope: "request", start: "2026-11-27", end: "2026-11-29" } });
  journey.ask("서울역에서 김포공항으로 가야 해");
  assert.match(journey.html(), /요청한 관광 기간 · 2026-11-27 – 2026-11-29/);
  assert.doesNotMatch(journey.html(), /2026-12-07/);
  journey.ask("오늘 서울역에서 김포공항으로 가야 해");
  assert.match(journey.html(), /2026-11-24/);
  assert.doesNotMatch(journey.html(), /요청한 관광 기간|예시 날짜/);
  assert.equal(trip.departure, "2026-12-07");
});

test("자정 직후 귀국편에도 등록한 명동역 호텔을 지도 출발지로 써요", () => {
  for (const clock of ["00:10", "00:20"]) {
    const journey = transfer({ hotel: "명동역 호텔", departure: "2026-11-26", departureTime: clock });
    journey.ask("명동역 호텔에서 인천공항으로 귀국하러 가야 해");
    assert.equal(journey.routeLabel(), "명동역 호텔 → 인천국제공항");
    const url = new URL(journey.html().match(/data-external="journey-map" href="([^"]+)"/)[1]);
    assert.equal(url.searchParams.get("origin"), "명동역 호텔");
    assert.ok(journey.html().includes("2026-11-26 · 한국 시각 " + clock));
    journey.ask("명동역 호텔에서 체크아웃했고 지금 명동역에서 인천공항으로 가");
    assert.match(journey.routeLabel(), /^명동 →/);
  }
});

test("관광을 12월 1일까지 저장해도 11월 29일 귀국일과 그날 마지막 장소를 보여줘요", () => {
  const itinerary = [
    { date: "2026-11-29", time: "10:55", name: "서울역사박물관" },
    { date: "2026-12-01", time: "15:00", name: "덕수궁" },
  ];
  const conversation = [{ kind: "planner-link", params: { scope: "request", start: "2026-11-29", end: "2026-12-01" } }];
  for (const demo of [true, false]) {
    const trip = { arrival: "2026-11-27", departure: "2026-11-29", sampleDates: demo };
    const journey = transfer(trip, "seoul", { itinerary, conversation, demo });
    journey.open({ scope: "trip", journey: "departure" });
    const html = journey.html();
    assert.match(html, demo ? /<p>귀국일 · 예시 날짜 · 2026-11-29<\/p>/ : /<p>귀국일 · 2026-11-29<\/p>/);
    assert.match(html, /<p>요청한 관광 기간 · 2026-11-29 – 2026-12-01<\/p>/);
    assert.match(html, /마지막 일정 · 2026-11-29 · 서울역사박물관/);
    assert.doesNotMatch(html, /덕수궁/);
    journey.open({ scope: "trip", journey: "arrival" });
    assert.match(journey.html(), /입국일 · .*2026-11-27/);
    assert.doesNotMatch(journey.html(), /마지막 일정|귀국일 ·/);
  }
});

test("일본어와 중국어로 말한 숙소와 항공편만 지도와 비행 시각에 써요", () => {
  const examples = [
    ["明洞駅ホテル", "仁川空港から明洞のホテルに行きたいです。", "明洞のホテルから金浦空港へ帰国します。", "午後3時にホテルを出ます。", "飛行機は午後8時半に出発します。"],
    ["明洞站酒店", "从仁川机场去明洞的酒店。", "从明洞的酒店去金浦机场回国。", "下午3点从酒店出发。", "航班在晚上8点半起飞。"],
  ];
  for (const [hotel, arrival, departure, hotelTime, flightTime] of examples) {
    const trip = { hotel, departureTime: "19:50" };
    const journey = transfer(trip);
    journey.ask(arrival);
    const map = () => new URL(journey.html().match(/data-external="journey-map" href="([^"]+)"/)[1]);
    assert.equal(map().searchParams.get("destination"), hotel);
    journey.ask(hotelTime + departure);
    assert.equal(map().searchParams.get("origin"), hotel);
    assert.equal(trip.journeyChoices.seoul.departure.clock, undefined);
    assert.match(journey.html(), /19:50/);
    journey.ask(hotelTime + departure + flightTime);
    assert.equal(trip.journeyChoices.seoul.departure.clock, "20:30");
    journey.ask(departure + flightTime.replace("午後8時半", "夜12時").replace("晚上8点半", "晚上12点"));
    assert.equal(trip.journeyChoices.seoul.departure.clock, "00:00");
  }
});

test("항공편이 세 시인지 묻기만 하면 저장한 귀국 시각을 유지해요", () => {
  for (const q of [
    "명동 숙소에서 김포공항으로 가야 해. 귀국편은 오후 3시야?",
    "From my hotel to Gimpo Airport for my flight home. My flight is at 3 pm, right?",
    "明洞のホテルから金浦空港へ帰国します。飛行機は午後3時ですか？",
    "从明洞的酒店去金浦机场回国。航班是下午3点吗？",
  ]) {
    const trip = { departureTime: "19:50" };
    const journey = transfer(trip);
    journey.ask(q);
    assert.equal(trip.journeyChoices.seoul.departure.clock, undefined);
    assert.match(journey.html(), /19:50/);
  }
});

test("귀국길의 열차나 호텔 출발 시각을 항공편 시각으로 쓰지 않아요", () => {
  for (const words of [
    "明日、金浦空港から帰国します。空港鉄道は午前2時に出発します。",
    "明天从酒店去金浦机场回国。我凌晨2点从酒店出发，航班时间还不知道。",
    "明天从酒店去金浦机场回国。我的航班明天凌晨2点起飞吗？",
    "明天从酒店去金浦机场回国。还没确定是凌晨两点或凌晨三点的飞机。",
    "明天从酒店去金浦机场回国。我坐凌晨两点的火车，飞机时间还不知道。",
  ]) {
    const trip = { departure: "2026-12-02", departureTime: "19:50" };
    const journey = transfer(trip);
    journey.ask(words);
    assert.equal(trip.datedJourneyChoices["2026-11-25"].seoul.departure.clock, undefined);
    assert.equal(trip.departureTime, "19:50");
  }
});

test("탑승권 시각을 말하면 호텔 출발 시각과 구분해 그날 귀국편에 써요", () => {
  const cases = [
    ["내일 숙소에서 20:05에 출발해 김포공항으로 가.", "귀국편은 ", "야.", " 또는 "],
    ["Tomorrow I leave my hotel at 20:05 for Gimpo Airport.", "My flight departs at ", ".", " or "],
    ["ホテルを20:05に出ます。明日、金浦空港から帰国します。", "飛行機は", "に出発します。", "か"],
    ["我20:05从酒店出发，明天从金浦机场回国。", "航班", "起飞。", "或"],
  ];
  for (const [route, flight, suffix, either] of cases) {
    const trip = { departure: "2026-12-02", departureTime: "19:50" };
    const journey = transfer(trip);
    journey.ask(route);
    const savedClock = () => trip.datedJourneyChoices["2026-11-25"].seoul.departure.clock;
    assert.equal(savedClock(), undefined);
    for (const unknown of ["00:35" + either + "01:35", "00:35 UTC", "24:35", "00:75"]) {
      journey.ask(route + " " + flight + unknown + suffix);
      assert.equal(savedClock(), undefined, unknown);
    }
    for (const clock of ["00:35", "09:10", "23:59"]) {
      journey.ask(route + " " + flight + clock + suffix);
      assert.equal(savedClock(), clock);
    }
    assert.equal(trip.departure, "2026-12-02");
    assert.equal(trip.departureTime, "19:50");
  }
});

test("공항 선택이 저장되지 않으면 이전 편과 대화를 유지해요", () => {
  const trip = { departure: "2026-11-24", journeyChoices: { seoul: { departure: { airport: "icn" } } } };
  const journey = transfer(trip, "seoul", { persist: () => false });
  const before = structuredClone(trip);
  for (const day of ["오늘", "내일"]) {
    assert.ok(journey.submit(day + " 서울역에서 김포공항으로 귀국하러 가"));
    assert.deepEqual(trip, before);
    assert.equal(journey.messages.length, 0);
  }
});
