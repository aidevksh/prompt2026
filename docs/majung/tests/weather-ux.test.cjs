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

test("rain alternatives show shorter walking and save only after confirmation", async () => {
  const stop = { id: "museum", date: "2026-12-11", time: "16:00" };
  const original = { minutes: 30, walkMinutes: 14, transfers: 0, departure: "2026-12-11T14:00+09:00", arrival: "2026-12-11T14:30+09:00" };
  const walking = { ...original, minutes: 40, walkMinutes: 4, arrival: "2026-12-11T14:40+09:00" };
  const lookup = { result: { routes: [original, walking] }, selected: 0 };
  let confirm;
  let saves = 0;
  const run = loadWeather({
    activeTransitRoute: () => lookup.result.routes[lookup.selected], transitLookup: lookup,
    ui: { page: "weather", routeWeather: true, weatherPeriod: "arrival" },
    travelStop: () => stop, stopVersion: () => "version", itineraryDestination: () => "Museum",
    currentTransitQuery: () => ({ stop: stop.id, from: "Seoul Station", to: "Museum" }),
    esc: String, pair: (labels) => labels[1], travelTimeLabel: (time) => time.slice(11, 16),
    travelMinutes: (minutes) => minutes + " min", button: (command, label) => command + " " + label,
    note: String, render() {}, notify() {}, plannerStorageConflict: () => "", withPlannerWriteLock: (run) => run(),
    confirmChange: (_title, _body, action) => { confirm = action; },
    persist: () => { saves++; return true; }, chooseTransitAlternative: (index) => { lookup.selected = index; },
  });
  const html = run(`
    const target = { point: [37.55, 126.97], at: "2026-12-11T14:30" };
    weatherSamples.set(weatherKey(target), { saved: Date.now(), value: { status: "ok", condition: "rain" } });
    arrivalRainAdvice(target);
  `);
  assert.match(html, /Leave as planned.*[\s\S]+Arrive 14:30.*Walk 14 min/);
  assert.match(html, /Walk less.*[\s\S]+Arrive 14:40.*Walk 4 min/);
  assert.match(html, /Leave later/);
  run('confirmWeatherMove("walking")');
  assert.equal(saves, 0);
  await confirm();
  assert.equal(saves, 1);
  assert.equal(lookup.selected, 1);
  assert.equal(stop.time, "16:00");
  assert.equal(stop.weatherMove.arrival, walking.arrival);
  assert.match(run("savedWeatherMove(travelStop())"), /Walk less.+14:40/);
});

test("later departure requests a new route and rejects an earlier provider departure", async () => {
  const original = { departure: "2099-12-11T14:00+09:00" };
  const earlier = { timed: true, minutes: 25, rides: [], departure: "2099-12-11T14:15+09:00", arrival: "2099-12-11T14:40+09:00" };
  const later = { ...earlier, departure: "2099-12-11T14:33+09:00", arrival: "2099-12-11T14:58+09:00" };
  let request;
  const run = loadWeather({
    activeTransitRoute: () => original, currentTransitQuery: () => ({ from: "Seoul Station", to: "Museum" }),
    render() {}, fetch: async (_url, options) => {
      request = JSON.parse(options.body);
      return { ok: true, json: async () => ({ status: "ok", routes: [earlier, later] }) };
    },
  });
  await run("lookUpLaterWeatherRoute()");
  assert.deepEqual(request, { from: "Seoul Station", to: "Museum", departure: "2099-12-11T14:30", lang: "en" });
  assert.equal(run("laterWeatherRoute.route.arrival"), later.arrival);
  assert.equal(run('weatherMoveFitsSchedule(laterWeatherRoute.route, { date: "2099-12-11", time: "14:45" })'), false);
});
