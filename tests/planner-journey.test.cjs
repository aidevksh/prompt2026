const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const moduleText = readFileSync(path.join(__dirname, "../docs/majung/scripts/planner-journey.js"), "utf8");

function transfer(trip, city = "seoul") {
  const location = { hash: "#planner?scope=trip&journey=arrival" };
  const ctx = {
    location, URLSearchParams, state: { trip, itinerary: [] }, plannerPreferences: { city },
    document: { addEventListener() {} }, persist() {}, t: ko => ko, esc: String, external: () => "",
    route(page, params) { location.hash = "#" + page + "?" + new URLSearchParams(params); },
  };
  vm.runInNewContext(moduleText, ctx);
  return {
    ask(q) { assert.equal(ctx.handlePlannerJourneyRequest(q), true); },
    routeLabel() { return ctx.plannerJourneyPanel().match(/<h3>([^<]+)<\/h3>/)[1]; },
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
