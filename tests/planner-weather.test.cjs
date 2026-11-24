const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const script = readFileSync(path.join(__dirname, "../docs/majung/scripts/planner-data.js"), "utf8");
const now = { date: "2026-11-28", time: "13:30" };

function browser(times, amounts, notices = "no_match") {
  const requests = [];
  const page = vm.createContext({
    URLSearchParams, AbortSignal, koreaClock: () => now, location: { protocol: "http:" },
    fetch: async (url) => {
      requests.push(url);
      const data = url === "/api/weather"
        ? { hourly: { time: times, precipitation_best_match: amounts } }
        : { id: "history", base: null, notices: { status: notices }, closedIds: notices === "closed" ? ["history"] : [] };
      return { ok: true, json: async () => data };
    },
  });
  vm.runInContext(script, page);
  return { conditions: page.plannerConditions, requests };
}

test("방문일에 남은 강수 예보를 해당 한 시간의 시작 시각에 연결한다", async () => {
  const { conditions } = browser(["2026-11-28T13:00", "2026-11-28T14:00", "2026-11-28T20:00",
    "2026-11-29T00:00", "2026-11-29T01:00"], [6, 0, 2.5, 1, 0]);
  const result = await conditions(now, "", "seoul");
  assert.equal(result.city, "seoul");
  assert.equal(result.weatherDate, now.date);
  assert.equal(result.rain, false);
  assert.equal(result.rainByHour["13:00"], false);
  assert.equal(result.rainByHour["19:00"], true);
  assert.equal(result.rainByHour["20:00"], null);
  assert.equal(result.rainByHour["23:00"], true);
  assert.equal(result.rainByHour["00:00"], undefined);
});

test("현재 예보가 없어도 저녁 예보와 박물관 휴관 근거를 각각 보존한다", async () => {
  const { conditions } = browser(["2026-11-28T14:00", "2026-11-28T20:00"], [null, 2.5], "closed");
  const result = await conditions(now, "", "seoul");
  assert.equal(result.rain, null);
  assert.equal(result.rainByHour["19:00"], true);
  assert.equal(result.venueEvidence.notices.status, "closed");
  assert.deepEqual(Array.from(result.closedIds), ["history"]);
  assert.equal(result.closureDate, now.date);
});

test("사용자 비 제보와 시연은 시간대별 예보로 표시하지 않고 다른 도시에 서울 자료를 쓰지 않는다", async () => {
  const { conditions, requests } = browser([], []);
  for (const scenario of ["rain", "reported-rain"]) {
    const result = await conditions(now, scenario, "busan");
    assert.equal(result.city, "busan");
    assert.equal(result.rain, true);
    assert.equal(result.rainByHour, undefined);
  }
  const jeju = await conditions(now, "", "jeju");
  assert.equal(jeju.city, "jeju");
  assert.equal(jeju.rain, null);
  assert.equal(jeju.venueEvidence, null);
  assert.equal(requests.length, 0);
});

function sourcesPage() {
  const page = vm.createContext({ pages: {}, screens: {}, document: { addEventListener() {} },
    state: { lang: "en" }, t: (ko, en) => en, esc: String });
  vm.runInContext(readFileSync(path.join(__dirname, "../docs/majung/scripts/planner-ui.js"), "utf8"), page);
  return page;
}

test("저녁에 비가 와도 지금 예보의 확인 여부와 박물관 공지를 함께 보여준다", async () => {
  const page = sourcesPage();
  for (const [current, expected] of [
    [null, "Weather unverified 13:00 KST · Rain forecast 19:00–20:00 KST"],
    [0, "Dry forecast 13:00 KST · Rain forecast 19:00–20:00 KST"],
    [1, "Rain forecast 13:00–14:00, 19:00–20:00 KST"],
  ]) {
    const { conditions } = browser(["2026-11-28T14:00", "2026-11-28T20:00"], [current, 2.5], "closed");
    const html = page.plannerSources({ conditions: await conditions(now, "", "seoul"), input: { now } });
    assert.ok(html.includes(expected), expected);
    assert.equal(html.match(/Rain forecast/g).length, 1);
    assert.match(html, /Same-day notices · Closed/);
  }
});

test("박물관 기본 정보 수집과 자정 뒤 공지 조회는 각각의 한국 날짜로 표시한다", () => {
  const page = sourcesPage();
  const venueEvidence = { base: { fetchedAt: "2026-11-24T14:03:43+00:00" },
    notices: { status: "no_match", checkedAt: "2026-11-24T15:35:07Z" } };
  const html = page.plannerSources({ conditions: { rainSource: "reported", venueEvidence }, input: { now } });
  assert.match(html, /Catalog fetched · Nov 24, 2026, 23:03 KST/);
  assert.match(html, /Notices checked · Nov 25, 2026, 00:35 KST/);
  assert.match(html, /No matching closure in the notices checked/);
  for (const stamp of [null, undefined, "2026-11-24T15:35", "badZ"])
    assert.equal(page.plannerEvidenceTime(stamp), "Unverified");
});
