"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const weatherScript = fs.readFileSync(path.join(__dirname, "../scripts/conditions.js"), "utf8");

function loadWeather(overrides = {}) {
  const context = vm.createContext({
    URLSearchParams, AbortSignal, location: { hash: "#weather", protocol: "https:" },
    document: { addEventListener() {} }, state: { lang: "en", trip: {} }, ui: { page: "weather", weatherPeriod: "now" },
    places: {}, t: (_ko, en) => en,
    activeTransitRoute: () => null, currentTransitQuery: () => ({ stop: "", from: "", to: "" }),
    coordinatePair: () => null, travelStop: () => null, travelRouteParams: () => ({}),
    koreaClock: () => ({ date: "2026-12-11", time: "14:35" }),
    ...overrides,
  });
  vm.runInContext(weatherScript, context);
  return (code) => vm.runInContext(code, context);
}

test("manual station weather uses a named place in the URL and rejects unknown places", () => {
  const routes = [];
  const location = { hash: "#weather?journeyWeather=1&weatherPlace=station", protocol: "https:" };
  const run = loadWeather({ location, route: (view, params) => routes.push([view, new URLSearchParams(params).toString()]) });
  assert.equal(run('weatherTarget("now").label'), "Seoul Station");
  assert.deepEqual(Array.from(run('weatherTarget("now").point')), [37.55, 126.97]);
  location.hash = "#weather?journeyWeather=1&weatherPlace=unknown";
  assert.equal(run('weatherTarget("now").label'), "Central Seoul");
  run('chooseWeatherPlace("unknown"); chooseWeatherPlace("gimpo");');
  assert.deepEqual(routes, [["weather", "journeyWeather=1&period=now&weatherPlace=gimpo"]]);
});

test("browser forecast fallback keeps current rain and the next three hourly samples", async () => {
  let requestUrl;
  const run = loadWeather({ fetch: async (url) => {
    requestUrl = new URL(url);
    return { ok: true, json: async () => ({ hourly: {
      time: ["2026-12-11T14:00", "2026-12-11T15:00", "2026-12-11T16:00", "2026-12-11T17:00", "2026-12-11T18:00"],
      temperature_2m: [10, 11, 12, 11, 10], weather_code: [61, 2, 0, 3, 45],
      precipitation_probability: [80, 40, 0, 0, 5], precipitation: [0.4, 0, 0, 0, 0],
    } }) };
  } });
  const forecast = await run('weatherInBrowser({ point: [37.55984, 126.97962], at: "2026-12-11T14:35" })');
  assert.equal(forecast.condition, "rain");
  assert.equal(forecast.rainChance, 80);
  assert.deepEqual(Array.from(forecast.hours, (hour) => hour.condition), ["cloudy", "clear", "overcast"]);
  assert.equal(requestUrl.searchParams.get("latitude"), "37.56");
  assert.match(requestUrl.searchParams.get("hourly"), /precipitation_probability,weather_code/);
  assert.equal(run('weatherTemperatureUnit = "fahrenheit"; weatherTemperature(10)'), "50°F");
});
