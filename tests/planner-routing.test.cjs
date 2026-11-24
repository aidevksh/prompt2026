"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

// Load the same classic scripts as the static app, with no network or browser storage.
const app = vm.createContext({
  systemLanguage: () => "ko", screens: {}, document: { addEventListener() {} },
  state: { lang: "ko" }, localePacks: {},
});
for (const file of ["catalog", "views", "routes", "discovery", "planner-engine"]) {
  const filename = path.join(__dirname, "../docs/majung/scripts", file + ".js");
  vm.runInContext(readFileSync(filename, "utf8"), app, { filename });
}
const date = "2026-11-24";
const places = vm.runInContext("[...Object.keys(plannerVisits), ...Object.keys(plannerRegional)]", app);

function preview(city, time, options = {}, onlyPlace) {
  const closedIds = onlyPlace ? places.filter(id => id !== onlyPlace) : [];
  return app.planPreview({
    city, dates: [date], now: { date, time }, trip: {}, anchors: [], companion: "any", pace: "easy",
    interests: [], stepfree: false, conditions: { rain: null, closedIds, sample: false }, ...options,
  }).days[0];
}

test("서귀포에서 제주시까지 이동할 시간이 있어야 오후 방문을 넣어요", () => {
  const trip = { hotel: "서귀포버스터미널 인근 숙소" };
  const early = preview("jeju", "13:00", { trip }, "jejuFolklore").stops;
  assert.equal(early.length, 1);
  assert.ok(early[0].time >= "14:31");
  assert.equal(preview("jeju", "14:30", { trip }, "jejuFolklore").stops.length, 0);
  const anchor = { date, name: "서귀포버스터미널", time: "16:00", locked: true };
  assert.equal(preview("jeju", "13:30", { anchors: [anchor] }, "jejuFolklore").stops.length, 0);
});

test("서울과 부산 박물관은 출발역에서 입구까지 걸어가는 시간을 써요", () => {
  for (const [city, hotel, id] of [["seoul", "이촌역", "national"], ["busan", "대연역", "busanMuseum"]]) {
    assert.equal(preview(city, "13:30", { trip: { hotel } }, id).stops[0]?.time, "13:40");
  }
});

test("도시 이름이 붙은 시청 약속을 그 도시에 남겨요", () => {
  for (const [city, label] of [["seoul", "서울시청"], ["busan", "부산시청"], ["jeju", "제주시청"]]) {
    const anchor = { date, name: label, time: "18:00", locked: true };
    const same = preview(city, "12:00", { anchors: [anchor] });
    assert.ok(same.stops.length);
    assert.ok(same.stops.every(stop => stop.end <= "17:30"));
    const elsewhere = city === "seoul" ? "jeju" : "seoul";
    assert.equal(preview(elsewhere, "12:00", { anchors: [anchor] }).stops.length, 0);
  }
});

test("광안리 예약이 있는 날에는 제주 관람을 끼워 넣지 않아요", () => {
  for (const name of ["광안리해수욕장 예약", "Dinner at Gwangalli Beach", "広安里の予約", "广安里晚餐"]) {
    const anchors = [{ date, name, time: "14:00", locked: true }];
    assert.ok(preview("busan", "09:00", { anchors }).stops.length);
    const jeju = preview("jeju", "09:00", { anchors });
    assert.equal(jeju.stops.length, 0);
    assert.match(jeju.reason, /도시 간 이동/);
    assert.ok(preview("jeju", "09:00", { anchors, dates: ["2026-11-25"] }).stops.length);
  }
});

test("직접 적은 부산박물관 예약이 있는 날에는 제주 관람을 넣지 않아요", () => {
  const booking = { date, place: "", time: "17:00", locked: true };
  const order = ["jejuMuseum", "jejuFolklore"];
  for (const name of ["부산박물관", "Busan Museum", "釜山博物館", "釜山博物馆"]) {
    const anchors = [Object.freeze({ ...booking, name })];
    const jeju = preview("jeju", "13:00", { anchors, order });
    assert.equal(jeju.stops.length, 0, name);
    assert.match(jeju.reason, /도시 간 이동/);
    assert.ok(preview("busan", "13:00", { anchors }).stops.length);
  }
  for (const name of ["박물관", "부산박물관 근처 식사"]) {
    assert.ok(preview("jeju", "13:00", { anchors: [{ ...booking, name }], order }).stops.length);
  }
  const knownJeju = { ...booking, place: "jejuMok", name: "부산박물관" };
  assert.ok(preview("jeju", "13:00", { anchors: [knownJeju], order }).stops.length);
});

test("당일 입국·귀국이면 공항 카드에서 바꾼 두 시각 사이에만 방문해요", () => {
  for (const city of ["seoul", "busan", "jeju"]) {
    const legs = { arrival: { clock: "08:00" }, departure: { clock: "19:00" } };
    const trip = { arrival: date, departure: date, arrivalTime: "05:00", departureTime: "23:00",
      journeyChoices: { [city]: legs } };
    const visits = preview(city, "07:00", { trip }).stops;
    assert.ok(visits.length);
    assert.ok(visits.every(stop => stop.time >= "10:00" && stop.end <= "15:00"));
    legs.departure.clock = "16:00";
    assert.equal(preview(city, "13:30", { trip }).stops.length, 0);
    legs.arrival.clock = "15:00";
    assert.equal(preview(city, "07:00", { trip }).stops.length, 0);
  }
});

test("귀국길에 서귀포 숙소를 경유하면 돌아가는 시간도 남겨요", () => {
  const trip = { hotel: "서귀포버스터미널", departure: date, departureTime: "22:00" };
  const anchors = [{ date, place: "jejuMok", time: "11:00", end: "12:00", locked: true }];
  assert.equal(preview("jeju", "15:00", { trip, anchors }, "jejuMuseum").stops.length, 1);
  trip.journeyChoices = { jeju: { departure: { place: "hotel", airport: "cju" } } };
  assert.equal(preview("jeju", "15:00", { trip, anchors }, "jejuMuseum").stops.length, 0);
});

test("같은 날 다른 도시의 공항을 이용하면 시내 이동으로 가정하지 않아요", () => {
  for (const [city, arrivalAirport] of [["seoul", "CJU"], ["busan", "인천국제공항"], ["jeju", "PUS"]]) {
    const trip = { arrival: date, arrivalTime: "08:00", arrivalAirport };
    assert.equal(preview(city, "13:00", { trip }).stops.length, 0);
    assert.ok(preview(city, "13:00", { trip: { ...trip, arrival: "2026-11-23" } }).stops.length);
  }
});

test("자정 직후 귀국편은 전날 야경이 끝나는 시각까지 확인해요", () => {
  const trip = { departure: "2027-01-01", departureTime: "00:10", hotel: "명동역 호텔" };
  const now = { date: "2026-12-31", time: "09:00" };
  const lastNight = { trip, dates: [now.date], now, interests: ["view"] };
  const visits = () => preview("seoul", "09:00", lastNight, "deok").stops;
  assert.equal(visits().length, 0); // 19:30–20:20 would cross the 20:10 airport cutoff.
  trip.journeyChoices = { seoul: { departure: { clock: "00:20" } } };
  assert.equal(visits()[0]?.end, "20:20");
  trip.journeyChoices.seoul.departure.place = "hotel";
  assert.equal(visits().length, 0);
  trip.journeyChoices.seoul.departure.clock = "03:30";
  assert.equal(visits()[0]?.end, "20:20");
  trip.departure = "2027-01-02";
  trip.journeyChoices.seoul.departure.clock = "00:10";
  assert.equal(visits()[0]?.end, "20:20");
});

test("이미 끝난 예약 뒤에는 그 장소에서 다음 방문까지 이동해요", () => {
  const anchors = [{ date, place: "jejuMok", time: "11:00", end: "12:00", locked: true }];
  const hotel = { hotel: "서귀포버스터미널" };
  assert.equal(preview("jeju", "15:05", { trip: hotel }, "jejuFolklore").stops.length, 0);
  const result = preview("jeju", "15:05", { trip: hotel, anchors }, "jejuFolklore");
  assert.ok(result.stops[0]?.time >= "15:05" && result.stops[0].end <= "17:00");
});

test("공항을 고르기 전에도 날짜와 시각이 정해진 귀국편은 비워 둬요", () => {
  const day = "2026-11-25", flightDay = "2026-11-26";
  const flight = { clock: "02:00", place: "hotel" };
  const trip = { departure: "2026-11-29", datedJourneyChoices: { [flightDay]: { seoul: { departure: flight } } } };
  const options = { trip, dates: [day], now: { date: day, time: "12:00" }, interests: ["view"] };
  assert.match(preview("seoul", "12:00", options).reason || "", /02:00.*22:00/);
  assert.equal(preview("seoul", "12:00", { ...options, dates: [flightDay] }).stops.length, 0);
  flight.clock = "00:10";
  assert.equal(preview("seoul", "12:00", options, "deok").stops.length, 0);
  delete flight.clock;
  assert.ok(preview("seoul", "12:00", options, "deok").stops.length);
  assert.ok(preview("seoul", "12:00", { ...options, dates: [flightDay] }).stops.length);
});

test("귀국편 시각이 미정이면 그날 아침 관람을 잡지 않아요", () => {
  const day = "2026-11-26", tripEnd = "2026-12-02";
  const options = { dates: [day], now: { date: "2026-11-25", time: "13:00" }, order: ["deok"] };
  const check = trip => preview("seoul", "13:00", { ...options, trip });
  const flight = { airport: "gmp" };
  const dated = { departure: tripEnd, departureTime: "19:50",
    datedJourneyChoices: { [day]: { seoul: { departure: flight } } } };
  const card = { departure: day, journeyChoices: { seoul: { departure: flight } } };
  for (const trip of [dated, card]) {
    const result = check(trip);
    assert.equal(result.stops.length, 0);
    assert.match(result.reason, /출발 시각.*미확인/);
  }
  flight.clock = "04:15";
  assert.equal(check(dated).stops.length, 0);
  flight.clock = "19:00";
  const earlyVisits = check(dated).stops;
  assert.ok(earlyVisits.length);
  assert.ok(earlyVisits.every(stop => stop.end <= "15:00"));
  assert.ok(check({ departure: day }).stops.length); // Only the trip end date was set.
});

test("제주 도착 기록이 있으면 이미 끝난 부산 방문을 남기고 제주 남은 시간만 짜요", () => {
  const busan = { date, place: "busanMuseum", time: "09:40", end: "10:40" };
  const local = { date, place: "jejuMok", time: "14:00", end: "14:50" };
  const dinner = { date, name: "제주시청 저녁 예약", time: "18:00", locked: true };
  const taxi = { date, name: "제주시청 공항행 택시", time: "19:30", locked: true };
  const anchors = [taxi, busan, dinner, local];
  const conditions = { city: "jeju", rain: true, rainSource: "reported", weatherDate: date, closedIds: [] };
  const arrival = { airport: "cju", clock: "13:00" };
  const trip = { datedJourneyChoices: { [date]: { jeju: { arrival } } } };
  const check = (overrides = {}) => preview("jeju", "15:00", { trip, anchors, conditions, pace: "full", ...overrides });
  const before = JSON.stringify(anchors);
  const { stops, reason } = check();
  assert.match(reason, /공항 도착 13:00/);
  assert.ok(stops.length);
  assert.ok(stops.every(s => ["jejuMuseum", "jejuFolklore"].includes(s.id) && s.time >= "15:00" && s.end < "17:30"));
  assert.equal(JSON.stringify(anchors), before);
  for (const other of [{}, { datedJourneyChoices: { "2026-11-23": trip.datedJourneyChoices[date] } },
    { datedJourneyChoices: { [date]: { jeju: { arrival: { airport: "cju" } } } } }]) {
    assert.equal(check({ trip: other }).stops.length, 0);
  }
  for (const changes of [{ end: undefined }, { end: "09:00" }, { end: "13:00" }, { end: "13:05" }, { time: "16:00", end: "17:00" }]) {
    assert.equal(check({ anchors: [local, { ...busan, ...changes }, dinner, taxi] }).stops.length, 0);
  }
  assert.equal(check({ now: { date, time: "12:59" } }).stops.length, 0);
  arrival.airport = "pus";
  assert.equal(check().stops.length, 0);
  arrival.airport = "cju";
  trip.datedJourneyChoices[date].jeju.departure = { airport: "cju", clock: "18:50" };
  assert.equal(check().stops.length, 0);
});

test("친구와 부모님 모두 가능한 야경을 남기고 저녁 예약을 먼저 지켜요", () => {
  for (const [city, viewpoint] of [["seoul", "deok"], ["busan", "busanBeach"]]) {
    for (const companion of ["friends", "parents"]) {
      const options = { companion, interests: ["view"] };
      assert.ok(preview(city, "12:00", options).stops.some(s => s.id === viewpoint && s.time >= "19:30"));
      const anchor = { date, time: "18:00", locked: true, name: "저녁 약속" };
      assert.ok(preview(city, "12:00", { ...options, anchors: [anchor] }).stops.every(s => s.end < "18:00"));
    }
  }
  for (const companion of ["friends", "parents"]) {
    assert.equal(preview("jeju", "18:00", { companion, interests: ["view"] }).stops.length, 0);
  }
});

test("이동 후 마지막 입장과 관람 종료가 모두 가능한지 확인해요", () => {
  // Unknown origin uses the 40-minute local transfer estimate. Regional outdoor windows are demo assumptions.
  for (const [city, id, now, last, tooLate] of [
    ["seoul", "deok", "19:20", "20:00", "19:21"],
    ["busan", "busanMuseum", "16:20", "17:00", "16:21"],
    ["jeju", "jejuMuseum", "16:20", "17:00", "16:21"], // A full hour must still fit before 18:00.
    ["busan", "busanBeach", "19:20", "20:00", "19:21"],
    ["jeju", "jejuCoast", "15:20", "16:00", "15:21"],
  ]) {
    assert.equal(preview(city, now, {}, id).stops[0]?.time, last);
    assert.equal(preview(city, tooLate, {}, id).stops.length, 0);
  }
});

test("정기 휴관일에는 부산과 제주의 박물관을 건너뛰어요", () => {
  const monday = "2026-11-30";
  for (const [city, id] of [["busan", "busanMuseum"], ["busan", "busanHistory"], ["jeju", "jejuMuseum"]]) {
    assert.equal(preview(city, "09:00", { dates: [monday], now: { date: monday, time: "09:00" } }, id).stops.length, 0);
  }
  assert.equal(app.plannerHours("jejuMuseum", date).last, 17 * 60 + 30);
});

test("여행 중 직접 적어 둔 장소는 비가 와도 다시 추천하지 않아요", () => {
  const today = "2026-11-28", tomorrow = "2026-11-29";
  const booking = { id: "booking", date: tomorrow, time: "10:00", locked: true, place: "" };
  const options = {
    dates: [today], itineraryDates: [today, tomorrow], now: { date: today, time: "13:00" },
    trip: { arrival: "2026-11-27", departure: tomorrow, hotel: "부산역 호텔" }, interests: ["art"],
    conditions: { city: "busan", rainSource: "reported", weatherDate: today, rain: true, closedIds: [] },
  };
  for (const [row, expectMuseum] of [
    [{ name: "부산박물관" }, false], [{ name: " Busan Museum " }, false],
    [{ name: "박물관" }, true], [{ name: "부산박물관 근처 식사" }, true],
    [{ name: "부산박물관", date: "2026-11-26" }, true],
    [{ name: "부산박물관", place: "busanHistory" }, true],
  ]) {
    const anchor = Object.freeze({ ...booking, ...row });
    const day = preview("busan", "13:00", { ...options, anchors: [anchor] });
    assert.equal(day.stops.some(stop => stop.id === "busanMuseum"), expectMuseum, JSON.stringify(row));
    if (!expectMuseum) assert.ok(day.stops.some(stop => stop.id === "busanHistory"));
  }
});

test("일본어와 중국어 화면에서 본 이름으로 예약해도 같은 장소를 알아봐요", t => {
  const previousLanguage = app.state.lang;
  t.after(() => { app.state.lang = previousLanguage; });
  for (const [lang, name, partial] of [["ja", "釜山博物館", "博物館"], ["zh", "釜山博物馆", "博物馆"]]) {
    const filename = path.join(__dirname, "../docs/majung/locales", lang + ".js");
    vm.runInContext(readFileSync(filename, "utf8"), app, { filename });
    app.state.lang = lang;
    const tomorrow = "2026-11-25";
    const anchor = { date: tomorrow, time: "10:00", name, locked: true, place: "" };
    const options = { itineraryDates: [date, tomorrow], anchors: [anchor], interests: ["art"] };
    assert.equal(preview("busan", "13:00", options, "busanMuseum").stops.length, 0, name);
    assert.equal(preview("busan", "13:00", { ...options, anchors: [{ ...anchor, name: partial }] },
      "busanMuseum").stops.length, 1, partial);
  }
});

test("영어로 다시 열어도 이전 언어로 직접 적은 예약을 알아봐요", t => {
  const previousLanguage = app.state.lang;
  const previousPacks = app.localePacks;
  t.after(() => {
    app.state.lang = previousLanguage;
    app.localePacks = previousPacks;
  });
  app.state.lang = "en";
  app.localePacks = {};
  const today = "2026-11-28", tomorrow = "2026-11-29";
  const options = { dates: [today], itineraryDates: [today, tomorrow], now: { date: today, time: "08:00" } };
  for (const lang of ["ja", "zh"]) {
    // Read the labels the traveler saw without loading the old pack into the planner.
    const filename = path.join(__dirname, "../docs/majung/locales", lang + ".js");
    const packs = {};
    vm.runInNewContext(readFileSync(filename, "utf8"), { localePacks: packs }, { filename });
    // The market has no verified visit window in the catalog.
    for (const id of places.filter(id => id !== "market")) {
      const city = app.plannerLocation(id).city;
      assert.equal(preview(city, "08:00", options, id).stops.length, 1, id);
      const name = packs[lang][app.plannerPlaceNames(id)[1]];
      assert.ok(name, id);
      const anchor = { name, date: tomorrow, time: "10:00", locked: true, place: "" };
      assert.equal(preview(city, "08:00", { ...options, anchors: [anchor] }, id).stops.length, 0, name);
    }
  }
  for (const name of ["釜山 博物館", "博物馆"]) {
    const anchor = { name, date: tomorrow, time: "10:00", locked: true, place: "" };
    assert.equal(preview("busan", "08:00", { ...options, anchors: [anchor] }, "busanMuseum").stops.length, 1, name);
  }
});

test("덕수궁 야경은 관람 중 비가 오면 다음 마른 시간에 시작해요", () => {
  const forecast = { closedIds: places.filter(id => id !== "deok"), sample: false,
    rainSource: "forecast", weatherDate: date, rain: false, rainByHour: { "19:00": true, "20:00": false } };
  const night = { interests: ["view"], conditions: forecast };
  assert.deepEqual(Array.from(preview("seoul", "13:30", night).stops, s => [s.time, s.end]), [["20:00", "20:50"]]);
  forecast.rainByHour["20:00"] = true;
  assert.equal(preview("seoul", "13:30", night).stops.length, 0);
  forecast.rainByHour["19:00"] = false;
  // A visit ending exactly at 20:00 finishes before the 20:00–21:00 wet interval.
  assert.equal(preview("seoul", "18:30", { conditions: forecast }).stops[0]?.end, "20:00");
  assert.equal(preview("seoul", "18:35", { conditions: forecast }).stops.length, 0);
  forecast.rain = true;
  forecast.rainByHour = { "13:00": true, "19:00": false, "20:00": null };
  assert.equal(preview("seoul", "13:30", night).stops[0]?.time, "19:30");
});

test("서울 예보와 당일 비 제보는 해당 도시와 날짜에만 써요", () => {
  const forecast = { closedIds: [], sample: false, rainSource: "forecast", weatherDate: date,
    rain: true, rainByHour: { "19:00": true, "20:00": true } };
  const options = { interests: ["view"], conditions: forecast };
  assert.ok(preview("busan", "13:30", options).stops.some(s => s.id === "busanBeach"));
  assert.ok(preview("seoul", "13:30", { ...options, dates: ["2026-11-25"] }).stops.some(s => s.id === "deok"));
  for (const [rainSource, sample] of [["sample", true], ["reported", false], ["forecast", false]]) {
    const conditions = { rainSource, sample, rain: true, closedIds: [] };
    const day = preview("seoul", "13:30", { ...options, conditions });
    assert.ok(day.stops.length);
    assert.ok(day.stops.every(s => !["palace", "chang", "deok"].includes(s.id)));
  }
});
