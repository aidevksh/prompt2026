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

test("trip weather requests only arrival until opened, then reuses matching forecasts", async () => {
  const actual = { origin: [37.55, 126.97], destination: [37.52, 126.98],
    departure: "2026-12-11T14:10+09:00", arrival: "2026-12-11T15:00+09:00" };
  const requests = [];
  const run = loadWeather({
    ui: { page: "transit", transitCompare: true, transitWeatherOpen: false },
    document: { addEventListener() {}, querySelector: () => null },
    activeTransitRoute: () => actual, coordinatePair: (value) => Array.isArray(value) ? value : null,
    render: () => assert.fail("Weather updates must not redraw the route form"),
    fetch: async (url, options) => {
      const params = new URL(url, "https://majung.example").searchParams;
      const at = params.get("at");
      requests.push([params.get("lat"), at, options.method]);
      return { ok: true, json: async () => ({
        status: "ok", source: "ecmwf", at: at.slice(0, 13) + ":00", condition: "rain", temperature: 10,
      }) };
    },
  });
  await run("Promise.all([refreshTransitWeather(), refreshTransitWeather()])");
  assert.deepEqual(requests, [["37.52", "2026-12-11T15:00", undefined]]);
  await run("ui.transitWeatherOpen = true; refreshTransitWeather()");
  assert.deepEqual(requests, [
    ["37.52", "2026-12-11T15:00", undefined], ["37.55", "2026-12-11T14:10", undefined],
  ]);
});

test("weather details distinguish the visit time from an estimated route arrival", () => {
  const stop = { id: "visit", date: "2026-12-11", time: "16:25" };
  const destination = "National Museum of Korea";
  let actual = null;
  const run = loadWeather({
    places: { national: [["국립중앙박물관", destination], [], [], 0, "37.5239,126.9806"] },
    activeTransitRoute: () => actual, travelStop: () => stop,
    transitLookup: { result: { routes: [] } },
    itineraryDestination: () => destination, nameOf: () => destination,
    currentTransitQuery: () => ({ stop: stop.id, from: "", to: destination, when: "now" }),
    coordinatePair: (value) => value === "37.5239,126.9806" ? [37.5239, 126.9806] : Array.isArray(value) ? value : null,
    esc: String, pair: (labels) => labels[1], external: (_id, _url, label) => label,
  });

  assert.deepEqual(Array.from(run('weatherTarget("arrival").point')), [37.5239, 126.9806]);
  assert.equal(run('weatherTarget("arrival").at'), "2026-12-11T16:25");
  assert.match(run("transitWeatherCard()"), /Weather details/);
  assert.doesNotMatch(run("transitWeatherCard()"), /National Museum of Korea/);
  run("ui.transitWeatherOpen = true");
  assert.match(run("transitWeatherCard()"), /Destination weather at planned time · National Museum of Korea/);
  assert.doesNotMatch(run("transitWeatherCard()"), /Weather around arrival/);

  actual = { destination: [37.52, 126.98], arrival: "2026-12-11T16:05+09:00" };
  assert.deepEqual(Array.from(run('weatherTarget("arrival").point')), [37.52, 126.98]);
  assert.equal(run('weatherTarget("arrival").at'), "2026-12-11T16:05");
  assert.match(run("transitWeatherCard()"), /Weather around arrival/);
});

test("a selected airport preset requests its current forecast without an arrival estimate", async () => {
  let destination = "Incheon Airport Terminal 1";
  const requests = [];
  const run = loadWeather({
    ui: { page: "transit", transitCompare: true },
    document: { addEventListener() {}, querySelector: () => null },
    currentTransitQuery: () => ({ stop: "", from: "", to: destination, when: "now" }),
    esc: String, pair: (labels) => labels[1],
    external: (_id, _url, label) => label, travelTimeLabel: (value) => value?.slice(11, 16),
    fetch: async (url) => {
      const params = new URL(url, "https://majung.example").searchParams;
      requests.push([params.get("lat"), params.get("lon"), params.get("at")]);
      return { ok: true, json: async () => ({ status: "ok", source: "ecmwf", at: params.get("at"),
        condition: "clear", temperature: 5 }) };
    },
  });

  await run("refreshTransitWeather()");
  assert.deepEqual(requests, [["37.46", "126.44", "2026-12-11T14:00"]]);
  assert.doesNotMatch(run("transitWeatherCard()"), /Incheon International Airport|Clear|ECMWF/);
  run("ui.transitWeatherOpen = true");
  assert.match(run("transitWeatherCard()"), /Current destination weather · Incheon International Airport[\s\S]*Clear[\s\S]*ECMWF IFS · Open-Meteo/);
  assert.doesNotMatch(run("transitWeatherCard()"), /Weather around arrival/);
  assert.equal(run('weatherTarget("arrival")'), null);

  destination = "Unknown Airport";
  run("ui.transitWeatherOpen = false");
  await run("refreshTransitWeather()");
  assert.equal(requests.length, 1);
  assert.doesNotMatch(run("transitWeatherCard()"), /Current destination weather/);
});

test("the rain card offers a shorter walk only when it still reaches the visit on time", () => {
  const stop = { id: "museum", date: "2026-12-11", time: "16:00" };
  const original = { minutes: 30, walkMinutes: 14, departure: "2026-12-11T14:00+09:00",
    arrival: "2026-12-11T14:30+09:00", destination: [37.52, 126.98] };
  const walking = { ...original, minutes: 40, walkMinutes: 4, arrival: "2026-12-11T14:40+09:00" };
  const late = { ...walking, minutes: 125, walkMinutes: 1, arrival: "2026-12-11T16:05+09:00" };
  const run = loadWeather({
    ui: { page: "transit", transitCompare: true, transitWeatherOpen: false },
    activeTransitRoute: () => original, transitLookup: { result: { routes: [original, late, walking] } },
    coordinatePair: (value) => Array.isArray(value) ? value : null,
    travelStop: () => stop, itineraryDestination: () => "Museum", nameOf: () => "Museum",
    currentTransitQuery: () => ({ stop: stop.id, from: "Seoul Station", to: "Museum" }),
    esc: String, pair: (labels) => labels[1], travelMinutes: (minutes) => minutes + " min",
    button: (command, label) => command + " " + label,
  });
  run(`
    weatherSamples.set(weatherKey(weatherTarget("arrival")), {
      saved: Date.now(), value: { status: "ok", condition: "rain", temperature: 10 },
    });
  `);
  const brief = run("transitWeatherSummaryCard()");
  assert.match(brief, /Rain expected near arrival[\s\S]*data-transit-compare[^>]*aria-controls="transit-route-options"[^>]*>\s*Compare routes with less walking/);
  assert.doesNotMatch(brief, /Museum|10°C|Walking|Arrives 10 min later/);
  stop.time = "14:35";
  assert.match(run("transitWeatherSummaryCard()"), /Rain expected near arrival/);
  assert.doesNotMatch(run("transitWeatherSummaryCard()"), /data-transit-compare/);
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
