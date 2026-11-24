const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const moduleText = readFileSync(path.join(__dirname, "../docs/majung/scripts/planner-journey.js"), "utf8");

function transfer(trip, city = "seoul", { itinerary = [], days = [] } = {}) {
  const location = { hash: "#planner?scope=trip&journey=arrival" };
  const ctx = {
    location, URLSearchParams, state: { trip, itinerary }, plannerPreferences: { city },
    plannerSession: { input: { city }, preview: { days } }, directory: { national: { names: ["국립중앙박물관", "National Museum of Korea"] } },
    plannerRegional: {}, nameOf: row => row.name,
    document: { addEventListener() {} }, persist() {}, t: ko => ko, esc: String, external: () => "",
    route(page, params) { location.hash = "#" + page + "?" + new URLSearchParams(params); },
  };
  vm.runInNewContext(moduleText, ctx);
  return {
    ask(q) { assert.equal(ctx.handlePlannerJourneyRequest(q), true); },
    routeLabel() { return ctx.plannerJourneyPanel().match(/<h3>([^<]+)<\/h3>/)[1]; },
    html() { return ctx.plannerJourneyPanel(); },
  };
}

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
  journey.ask("서울역에서 인천공항 또는 김포공항으로 가야 하나?");
  assert.equal(journey.routeLabel(), "서울역 → 공항 선택");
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
