const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const scripts = ["planner-save", "planner-journey", "chat-mobility"].map(name =>
  readFileSync(join(__dirname, "../scripts", name + ".js"), "utf8"));
function trip() {
  const stop = { id: "next", name: "시장" };
  const history = [], locations = [], routes = [];
  const context = vm.createContext({
    AbortSignal, state: { lang: "ko", itinerary: [stop] }, ui: { page: "home" }, studio: {},
    turns: () => history, findTurn: id => history.find(row => row.id === id),
    turn(role, kind, values) {
      const row = { role, kind, ...values, id: String(history.length + 1) };
      history.push(row);
      return row;
    },
    render() {}, persist() {}, t: (ko) => ko, travelMinutes: n => n + "분",
    document: { getElementById: () => ({}), addEventListener() {} },
    esc: String, button: (action, label) => '<button data-action="' + action + '">' + label + '</button>',
    upcomingTransitStops: () => [stop], itineraryDestination: s => s.name, nameOf: s => s.name,
    getItem: (rows, id) => rows.find(row => row.id === id), hasTransitArrival: () => false,
    readTravelCoordinates: (accuracy, accept, deny) => locations.push({ accuracy, accept, deny }),
    requestTransitRoutes: query => new Promise(resolve => routes.push({ query, resolve })),
  });
  const run = script => vm.runInContext(script, context);
  for (const script of scripts) run(script);
  return { run, history, locations, routes, context, stop };
}

test("repeated taps and older responses cannot replace a newer route or persist its GPS fix", async () => {
  const { run, locations, routes, history } = trip();
  run('chatMobilityAction("chat-route"); chatMobilityAction("chat-route")');
  assert.equal(locations.length, 1);
  assert.equal(history.length, 2);
  const first = locations[0].accept([37.55462, 126.97064]);
  run('chatMobilityAction("chat-mobility-retry/2")');
  const second = locations[1].accept([37.56, 126.98]);
  routes[1].resolve({ status: "ok", routes: [{ minutes: 8 }] });
  await second;
  routes[0].resolve({ status: "ok", routes: [{ minutes: 40 }] });
  await first;
  assert.equal(run('chatMobilityResults.get("2").result.routes[0].minutes'), 8);
  assert.equal(routes[0].query.from, "37.55462,126.97064");
  assert.doesNotMatch(JSON.stringify(history), /37\.55|126\.97|"routes"|37\.56|126\.98/);
});

test("leaving the chat while waiting for location discards the fix without calling the provider", async () => {
  const { run, locations, routes, context } = trip();
  run('chatMobilityAction("chat-route")');
  context.ui.page = "settings";
  run('chatMobilityLeave()');
  context.ui.page = "assistant";
  await locations[0].accept([37.55, 126.97]);
  assert.equal(routes.length, 0);
  assert.equal(run('chatMobilityResults.size'), 0);
  assert.match(run('chatMobilityReply(findTurn("2"))'), /chat-mobility-retry/);
  run('chatMobilityAction("chat-mobility-retry/2")');
  assert.equal(locations.length, 2);
});

test("changing a scheduled destination invalidates the old route before sending GPS to the provider", async () => {
  const { run, stop, locations, routes } = trip();
  run('chatMobilityAction("chat-route")');
  stop.name = "박물관";
  await locations[0].accept([37.55, 126.97]);
  assert.equal(routes.length, 0);
  assert.equal(run('mobilityDestinationMatches(findTurn("2"))'), false);
});

test("the route chosen in chat carries into live guidance without a second provider or GPS lookup", async () => {
  const { run, context, locations, routes } = trip();
  const destinations = [];
  Object.assign(context, {
    transitLookup: {}, transitDraft: null, cancelTransitLookup() {}, clearTransitFollow() {},
    transitDefaults: stop => ({ stop: stop.id }), stopVersion: () => "v1", freshTripWeatherPosition: () => true,
    route: (page, query) => destinations.push({ page, ...query }),
  });
  run('chatMobilityAction("chat-route")');
  const pending = locations[0].accept([37.55, 126.97]);
  const result = { status: "ok", routes: [{ minutes: 20, walkMinutes: 10 }, { minutes: 23, walkMinutes: 4 }] };
  routes[0].resolve(result);
  await pending;
  run('chatMobilityAction("chat-mobility-option/2/1"); chatMobilityAction("chat-mobility-route-detail/2")');
  assert.deepEqual(destinations, [{ page: "transit", compare: 1, stop: "next" }]);
  assert.equal(context.transitLookup.selected, 1);
  assert.equal(context.transitLookup.result, result);
  assert.equal(context.ui.transitQuery.from, "37.55000,126.97000");
  assert.equal(locations.length, 1);
  assert.equal(routes.length, 1);
});

test("forecast cards distinguish a cached forecast, an expired lookup, and a new Korea forecast hour", async () => {
  const { run, context, locations, history } = trip();
  let at = "2026-11-28T14:00";
  let recent = true;
  Object.assign(context, {
    roundedWeatherLocation: point => ({ point: point.map(n => Number(n.toFixed(2))), position: 1 }),
    currentHour: () => at, weatherSummary: sample => sample.temperature + "°C",
    freshTripWeatherPosition: () => recent, koreaWeatherTime: () => "UTC+9", travelTimeLabel: () => at,
    refreshWeather: async target => ({ status: "ok", temperature: 14, stale: true, at: target.at }),
  });
  run('chatMobilityAction("chat-weather")');
  await locations[0].accept([37.55462, 126.97064]);
  const card = () => run('chatMobilityReply(findTurn("2"))');
  assert.match(card(), /14°C/);
  assert.match(card(), /마지막으로 받은 예보/);
  assert.match(card(), /날씨 자세히/);
  assert.doesNotMatch(JSON.stringify(history), /37\.55|126\.97/);
  recent = false;
  assert.match(card(), /chat-mobility-retry/);
  assert.doesNotMatch(card(), /14°C/);
  recent = true;
  at = "2026-11-28T15:00";
  assert.doesNotMatch(card(), /14°C/);
  run('chatMobilityAction("chat-mobility-weather-detail/2")');
  assert.equal(locations.length, 2);
});

test("touch actions in a stale tab preserve the itinerary and expenses saved in another tab", () => {
  const { run, context, history, locations } = trip();
  let stored = null, writes = 0;
  const dialogs = [];
  Object.assign(context.state, { version: 1, conversation: history, itinerary: [], expenses: [] });
  Object.assign(context, {
    storageKey: "trip", lastStoredState: stored, localStorage: { getItem: () => stored }, initial: {},
    upcomingTransitStops: () => [], dialog: (title, body, kind) => dialogs.push({ title, body, kind }),
    persist() {
      writes++;
      stored = JSON.stringify(context.state);
      context.lastStoredState = stored;
      return true;
    },
  });
  run('chatMobilityAction("chat-route")');
  assert.equal(writes, 1);
  assert.equal(history.length, 2);
  const otherTab = { ...JSON.parse(stored), itinerary: [{ id: "new-stop" }], expenses: [{ cost: 5800 }] };
  stored = JSON.stringify(otherTab);
  for (const action of ["chat-weather", "chat-route", "chat-mobility-destination/2/market"]) {
    assert.equal(run("chatMobilityAction(" + JSON.stringify(action) + ")"), true);
    assert.equal(stored, JSON.stringify(otherTab));
    assert.equal(dialogs.at(-1).kind, "journey-conflict");
  }
  assert.equal(writes, 1);
  assert.equal(history.length, 2);
  assert.equal(history[1].to, "");
  assert.equal(locations.length, 0);
});

test("denied location offers the hotel and latest confirmed visit without assuming an origin", async () => {
  const { run, context, locations, routes, history } = trip();
  const named = n => [n, n];
  Object.assign(context.state, { trip: { hotel: "Nine Tree" }, saved: [] });
  Object.assign(context, {
    hasTransitArrival: s => s.transitArrived?.key === s.name,
    coordinatePair: () => null, pair: labels => labels[0],
    places: { palace: [["palace", "palace"]], market: [["market", "market"]] },
    transitPlaces: () => new Map([["Nine Tree", named("Nine Tree")], ["서울역", named("서울역")]]),
  });
  function visited(name, age, props = {}) {
    return { name, transitArrived: { key: name, at: Date.now() - age }, ...props };
  }
  context.state.itinerary.push(visited("early", 90000), visited("last actual", 60000),
    visited("future", -60000), visited("sample", 1000, { sampleItinerary: true }),
    { name: "changed visit", transitArrived: { key: "previous name", at: Date.now() - 5000 } },
    { name: "scheduled but not visited" });
  run('chatMobilityAction("chat-route")');
  locations[0].deny("GPS denied");
  const card = run('chatMobilityReply(findTurn("2"))');
  assert.match(card, /숙소 · Nine Tree/);
  assert.match(card, /최근 도착 · last actual/);
  assert.match(card, /chat-mobility-map\/2\/origin/);
  assert.doesNotMatch(card, /early|future|sample|changed visit|scheduled but not visited/);
  assert.equal(routes.length, 0);
  run('chatMobilityAction("chat-mobility-origin/2/last%20actual")');
  assert.equal(routes[0].query.from, "last actual");
  assert.equal(routes[0].query.to, "시장");
  assert.equal(locations.length, 1);
  assert.doesNotMatch(JSON.stringify(history), /last actual/);
});

test("choosing an origin while GPS is pending discards even a late valid GPS fix", async () => {
  const { run, locations, routes } = trip();
  run('chatMobilityAction("chat-route")');
  assert.match(run('chatMobilityReply(findTurn("2"))'), /chat-mobility-choose-origin/);
  run('chatMobilityAction("chat-mobility-choose-origin/2")');
  await locations[0].accept([37.55462, 126.97064]);
  assert.equal(routes.length, 0);
  assert.equal(run('chatMobilityResults.get("2").stage'), "location-error");
});
