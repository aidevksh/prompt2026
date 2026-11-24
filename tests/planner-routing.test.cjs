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
