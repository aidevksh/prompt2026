"use strict";

// Only intentions and chosen destinations belong to the saved conversation. GPS,
// forecasts, origin choices and provider route geometry stay in this tab.
const chatMobilityResults = new Map();
const inMobilityChat = () => ui.page === "home" || ui.page === "assistant";

function updateMobilityChat(message, follow = false) {
  if (!inMobilityChat()) return;
  if (follow) studio.follow = true;
  render();
  if (message) document.getElementById("chat-status").textContent = message;
}

function mobilityButton(verb, row, label, option = "", style = "chip") {
  const suffix = option ? "/" + encodeURIComponent(option) : "";
  return button("chat-mobility-" + verb + "/" + row.id + suffix, label, style);
}

function mobilityPlaceLabels(row, field) {
  const stop = getItem(state.itinerary, row.stop);
  const choices = transitPlaces(stop);
  const names = field === "origin"
    ? [stop && plannedOrigin(stop), state.trip.hotel, "서울역", "홍대입구역", "명동역"]
    : [...state.saved.map((id) => places[id]?.[0][0]), places.palace[0][0], places.market[0][0], "국립중앙박물관", "서울역"];
  return [...new Set(names)].filter((name) => choices.has(name) && name !== row.to && !coordinatePair(name)).slice(0, 4)
    .map((name) => [name, pair(choices.get(name))]);
}

function mobilityPlaceButtons(row, field) {
  return mobilityPlaceLabels(row, field).map(([name, label]) => mobilityButton(field, row, label, name)).join("");
}

function mobilityDestinationMatches(row) {
  if (!row.stop) return true;
  const stop = getItem(state.itinerary, row.stop);
  return stop && !hasTransitArrival(stop) && itineraryDestination(stop) === row.to;
}

function currentMobilityTask(row, task) {
  if (chatMobilityResults.get(row.id) !== task || !inMobilityChat()) return false;
  if (mobilityDestinationMatches(row)) return true;
  chatMobilityResults.delete(row.id);
  updateMobilityChat();
  return false;
}

function freshMobilityResult(row, task) {
  return task?.stage === "ready" && freshTripWeatherPosition(task.checked) &&
    (row.tool !== "weather" || task.target.at === currentHour());
}

function mobilityRouteSummary(row, task) {
  const routes = task.result.routes;
  const selected = routes[task.index];
  const firstRide = selected.rides[0];
  const boarding = transitStopName(firstRide, "from");
  const line = firstRide && (transitRideLine(firstRide) || rideVehicle(firstRide.vehicle));
  const first = transitJourneySteps(selected)[0];
  const walking = first?.mode === "walk" ? transitWalkInstructions(first)[0] : "";
  const boardingHint = [boarding, line].filter(Boolean).join(" · ");
  const action = first?.mode === "walk" && boarding
    ? t(boarding + "까지 걸어가세요", "Walk to " + boarding)
    : boardingHint ? t("타는 곳", "Board at") + " · " + boardingHint
      : t("도보 이동", "Walking route");
  const arrival = selected.arrival && travelTimeLabel(selected.arrival, false);
  const from = task.namedOrigin && transitPlaces(getItem(state.itinerary, row.stop)).get(task.namedOrigin);
  const timing = [from ? pair(from) : t("현재 위치", "Your location"),
    t("총", "Total") + " " + travelMinutes(selected.minutes),
    Number.isFinite(selected.walkMinutes) && t("도보", "Walk") + " " + travelMinutes(selected.walkMinutes),
    arrival && t("도착", "Arrive") + " " + arrival].filter(Boolean).join(" · ");
  const stop = getItem(state.itinerary, row.stop);
  const late = stop && Math.ceil((Date.parse(selected.arrival) - Date.parse(stopSlot(stop) + ":00+09:00")) / 60000);
  const getOff = transitStopName(firstRide, "to");
  const firstLeg = [first?.mode === "walk" && line, getOff && t("하차", "Get off at") + " " + getOff].filter(Boolean).join(" · ");
  const leastWalking = routes.reduce((best, item, i) =>
    Number.isFinite(item.walkMinutes) && (!Number.isFinite(routes[best].walkMinutes) || item.walkMinutes < routes[best].walkMinutes)
      ? i : best, 0);
  const alternate = task.index ? mobilityButton("option", row, t("추천 경로", "Recommended route"), "0")
    : leastWalking && Number.isFinite(selected.walkMinutes) ? mobilityButton("option", row,
      t("덜 걷는 길", "Walk less") + " · " + t("도보", "Walk") + " " + travelMinutes(routes[leastWalking].walkMinutes), String(leastWalking)) : "";
  return '<h3 dir="auto">' + esc(row.label) + '</h3><p>' + esc(timing) + '</p><strong dir="auto">' + esc(action) + '</strong>' +
    (walking ? '<p dir="auto">' + esc(walking) + '</p>' : "") +
    (firstLeg ? '<p dir="auto">' + esc(firstLeg) + '</p>' : "") +
    (late > 0 ? '<p>' + esc(t("일정보다 약 " + travelMinutes(late) + " 늦게 도착해요.",
      "Arrives about " + travelMinutes(late) + " after your scheduled stop.")) + '</p>' : "") +
    '<small class="ma-travel-source" translate="no">Google Maps</small><div class="actions">' +
    mobilityButton("route-detail", row, t("단계별 길 안내", "Step-by-step directions"), "", "ma-inline-action") + alternate + '</div>';
}

function chatMobilityReply(row) {
  const task = chatMobilityResults.get(row.id);
  const retry = mobilityButton("retry", row, t("다시 확인", "Check again"));
  let body;
  if (row.tool === "route" && !row.to) {
    body = "<p>" + esc(t("어디로 갈까요?", "Where would you like to go?")) + '</p><div class="actions">' +
      mobilityPlaceButtons(row, "destination") + "</div>";
  } else if (row.tool === "route" && !mobilityDestinationMatches(row)) {
    body = "<p>" + esc(t("일정이 바뀌었어요.", "Your itinerary changed.")) + "</p>" +
      button("chat-route", t("다음 일정 길찾기", "Directions to the next stop"), "ma-inline-action");
  } else if (!task || (task.stage === "ready" && !freshMobilityResult(row, task))) {
    body = "<p>" + esc(row.label || t("내 주변 날씨", "Weather near me")) + '</p>' + retry;
  } else if (task.stage === "locating" || task.stage === "loading") {
    body = '<p role="status">' + esc(task.stage === "locating" ? t("현재 위치를 확인하고 있어요.", "Finding your location…")
      : row.tool === "route" ? t("경로를 찾는 중이에요.", "Finding routes…") : t("예보를 불러오고 있어요.", "Loading the forecast…")) + '</p>';
  } else if (task.stage === "location-error") {
    body = "<p>" + esc(task.message) + '</p>' + (row.tool === "route" ? "<p>" + esc(t("출발지를 골라주세요.", "Choose your starting point.")) + "</p>" : "") +
      '<div class="actions">' + (row.tool === "route" ? mobilityPlaceButtons(row, "origin") :
        mobilityButton("seoul", row, t("서울 도심 날씨", "Central Seoul forecast"))) + retry + '</div>';
  } else if (task.stage === "failed") {
    const message = row.tool === "weather" ? t("예보를 가져오지 못했어요.", "The forecast is unavailable.")
      : task.result?.status === "no_route" ? t("지금 이용할 수 있는 대중교통 경로가 없어요.", "No public transit route is available right now.")
        : t("지금 경로를 가져오지 못했어요.", "Could not load a route right now.");
    body = "<p>" + esc(message) + '</p><div class="actions">' + retry +
      (row.tool === "route" ? transitDirections({ from: task.namedOrigin, to: row.to }, true) : "") + '</div>';
  } else if (row.tool === "route") {
    body = mobilityRouteSummary(row, task);
  } else {
    const sample = task.sample;
    body = "<h3>" + esc(task.target.label) + "</h3><p>" + esc(weatherSummary(sample)) + "</p>" +
      "<small>" + esc([travelTimeLabel(sample.at + ":00+09:00"), koreaWeatherTime()].join(" · ")) + "</small>" +
      (sample.stale ? "<p>" + esc(t("마지막으로 받은 예보예요.", "Showing the last available forecast.")) + "</p>" : "") +
      '<div class="actions">' + mobilityButton("weather-detail", row, t("날씨 자세히", "Weather details"), "", "ma-inline-action") + '</div>';
  }
  return '<section class="ma-response-card" data-chat-mobility="' + esc(row.tool) + '">' + body + '</section>';
}

async function loadMobilityResult(row, task, origin) {
  if (!currentMobilityTask(row, task)) return;
  task.stage = "loading";
  updateMobilityChat();
  try {
    if (row.tool === "route") {
      task.from = Array.isArray(origin) ? origin.map((v) => v.toFixed(5)).join(",") : origin;
      task.acquired = Array.isArray(origin) ? Date.now() : undefined;
      task.result = await requestTransitRoutes({ from: task.from, to: row.to, arrival: "", buffer: 15, lang: state.lang }, AbortSignal.timeout(15000));
      task.stage = task.result.status === "ok" ? "ready" : "failed";
    } else {
      task.target = Array.isArray(origin)
        ? { ...roundedWeatherLocation(origin), at: currentHour(), label: t("현재 위치 주변", "Near your location") }
        : chatWeatherTarget();
      task.sample = await refreshWeather(task.target, true) || cachedWeather(task.target);
      task.stage = task.sample?.status === "ok" ? "ready" : "failed";
    }
  } catch {
    task.stage = "failed";
  }
  if (!currentMobilityTask(row, task)) return;
  task.checked = Date.now();
  const message = task.stage !== "ready" ? t("조회 결과를 확인해 주세요.", "Check the lookup result.")
    : row.tool === "weather" ? weatherSummary(task.sample) : row.label + " · " + travelMinutes(task.result.routes[0].minutes);
  updateMobilityChat(message, turns().at(-1) === row);
}

function startMobilityLookup(row, namedOrigin) {
  if (!mobilityDestinationMatches(row)) return updateMobilityChat();
  const task = { stage: "locating", index: 0, namedOrigin };
  chatMobilityResults.delete(row.id);
  chatMobilityResults.set(row.id, task);
  if (chatMobilityResults.size > 8) chatMobilityResults.delete(chatMobilityResults.keys().next().value);
  if (namedOrigin) return loadMobilityResult(row, task, namedOrigin);
  updateMobilityChat(t("현재 위치를 확인하고 있어요.", "Finding your location…"), true);
  readTravelCoordinates(row.tool === "route" ? 250 : 3000, (point) => loadMobilityResult(row, task, point), (message) => {
    if (chatMobilityResults.get(row.id) !== task || !inMobilityChat()) return;
    Object.assign(task, { stage: "location-error", message });
    updateMobilityChat(message, turns().at(-1) === row);
  });
}

function openMobilityDetail(row, task) {
  if (!freshMobilityResult(row, task)) return startMobilityLookup(row, task?.namedOrigin);
  if (row.tool === "weather") {
    currentWeatherLocation = task.target.position ? task.target : null;
    return route("weather", { journeyWeather: 1, period: "now", ...(task.target.position ? {} : { weatherPlace: "seoul" }) });
  }
  const stop = getItem(state.itinerary, row.stop);
  const version = stopVersion(stop);
  cancelTransitLookup();
  clearTransitFollow();
  transitDraft = null;
  ui.transitQuery = { ...transitDefaults(stop), from: task.from, to: row.to, stopVersion: version, when: "now",
    useCurrentLocation: Number.isFinite(task.acquired), gpsAcquiredAt: task.acquired };
  Object.assign(transitLookup, { result: task.result, checkedAt: task.checked, selected: task.index, stop: row.stop || "", stopVersion: version });
  route("transit", { compare: 1, ...(stop ? { stop: stop.id } : { manual: 1 }) });
}

function chatMobilityAction(action) {
  if (!inMobilityChat()) return false;
  if (action === "chat-route" || action === "chat-weather") {
    const tool = action === "chat-route" ? "route" : "weather";
    const last = turns().at(-1);
    if (last?.kind === "chat-mobility" && last.tool === tool &&
        ["locating", "loading"].includes(chatMobilityResults.get(last.id)?.stage)) return true;
    const label = tool === "route" ? t("현재 위치 길찾기", "Directions from here") : t("내 주변 날씨", "Weather near me");
    if (plannerJourney.blockStaleWrite(label)) return true;
    const stop = tool === "route" && upcomingTransitStops()[0];
    turn("user", "text", { text: label });
    const row = turn("assistant", "chat-mobility", { tool, stop: stop?.id || "", to: stop ? itineraryDestination(stop) : "", label: stop ? nameOf(stop) : "" });
    persist();
    if (tool === "weather" || stop) startMobilityLookup(row);
    else updateMobilityChat(t("어디로 갈까요?", "Where would you like to go?"), true);
    return true;
  }
  if (!action.startsWith("chat-mobility-")) return false;
  const [verb, id, encoded = ""] = action.slice("chat-mobility-".length).split("/");
  const row = findTurn(id);
  if (row?.kind !== "chat-mobility") return true;
  if (verb === "destination" && row.tool === "route" && !row.to &&
      plannerJourney.blockStaleWrite(t("목적지 선택", "Choose a destination"))) return true;
  const task = chatMobilityResults.get(id);
  const choice = (verb === "destination" || verb === "origin") &&
    mobilityPlaceLabels(row, verb).find(([name]) => encodeURIComponent(name) === encoded);
  if (verb === "destination" && !row.to && choice) {
    row.to = choice[0];
    row.label = choice[1];
    persist();
    startMobilityLookup(row);
  } else if (verb === "origin" && row.tool === "route" && choice) startMobilityLookup(row, choice[0]);
  else if (verb === "seoul" && row.tool === "weather") startMobilityLookup(row, "seoul");
  else if (verb === "retry") startMobilityLookup(row, task?.namedOrigin);
  else if (verb === "option" && task?.result?.routes?.[Number(encoded)]) {
    if (!freshMobilityResult(row, task)) {
      startMobilityLookup(row, task.namedOrigin);
      return true;
    }
    task.index = Number(encoded);
    updateMobilityChat(travelMinutes(task.result.routes[task.index].minutes), true);
  } else if (verb === row.tool + "-detail" && mobilityDestinationMatches(row)) openMobilityDetail(row, task);
  return true;
}

function chatMobilityLeave() {
  for (const [id, task] of chatMobilityResults) {
    if (task.stage === "locating" || task.stage === "loading") chatMobilityResults.delete(id);
  }
}
