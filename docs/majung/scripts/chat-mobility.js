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
  const hotel = state.trip.hotel?.trim();
  const recent = state.itinerary.filter(item => !item.sampleItinerary && hasTransitArrival(item) &&
    Number.isFinite(item.transitArrived.at) && item.transitArrived.at <= Date.now())
    .sort((a, b) => b.transitArrived.at - a.transitArrived.at)[0];
  const visited = recent && itineraryDestination(recent);
  const saved = state.saved.map(id => places[id]?.[0][0]);
  const names = [hotel, visited, ...saved, ...(field === "origin" ? ["서울역", "홍대입구역", "명동역"]
    : [places.palace[0][0], places.market[0][0], "국립중앙박물관", "서울역"])];
  return [...new Set(names)].filter(name => name && name !== mobilityDestination(row) && !coordinatePair(name)).slice(0, 4)
    .map(name => {
      const label = choices.has(name) ? pair(choices.get(name)) : name;
      const kind = name === hotel ? t("숙소", "Hotel") : name === visited ? t("최근 도착", "Last visited") : "";
      return [name, kind ? kind + " · " + label : label];
    });
}

function mobilityPlaceButtons(row, field) {
  return mobilityPlaceLabels(row, field).map(([name, label]) => mobilityButton(field, row, label, name)).join("");
}

function mobilityDestination(row) {
  return row.to || chatMobilityResults.get(row.id)?.mapDestination || "";
}

function mobilityDestinationLabel(row) {
  return row.label || t("지도에서 고른 목적지", "Destination on the map");
}

// A pin is accepted only after the traveler explicitly confirms it. The device
// location is never requested by this picker, and an untouched map has no pin.
async function openMobilityMapPicker(row, field) {
  const title = field === "origin" ? t("출발지 고르기", "Choose your starting point") : t("목적지 고르기", "Choose your destination");
  dialog(title, '<div class="ma-transit-map"><p role="status" data-pick-status>' +
    esc(t("지도를 불러오고 있어요.", "Loading the map…")) + '</p>' +
    '<div class="ma-transit-map-frame" data-pick-map hidden></div><div data-pick-controls hidden><div class="actions">' +
    '<button type="button" class="chip" data-pick-center>' + esc(t("지도 중심에 핀 놓기", "Pin the map center")) + '</button>' +
    '<button type="button" class="primary" data-pick-confirm disabled>' +
    esc(field === "origin" ? t("여기서 출발", "Start here") : t("여기로 가기", "Go here")) + '</button></div></div></div>' +
    '<div class="actions">' + mobilityPlaceButtons(row, field) + '</div>', "chat-map-picker");
  const host = layer.querySelector("[data-pick-map]");
  const status = layer.querySelector("[data-pick-status]");
  const controls = layer.querySelector("[data-pick-controls]");
  const centerButton = layer.querySelector("[data-pick-center]");
  const confirm = layer.querySelector("[data-pick-confirm]");
  const unavailable = () => {
    if (!host.isConnected) return;
    host.hidden = controls.hidden = true;
    status.textContent = t("지도를 열 수 없어요. 아래에서 장소를 골라주세요.", "The map is unavailable. Choose a place below.");
  };
  if (globalThis.majungGuidedPreview || globalThis.navigator?.onLine === false) return unavailable();
  try {
    const sdk = await loadTransitMaps();
    if (!host.isConnected) return;
    const stop = getItem(state.itinerary, row.stop);
    // Center on the known destination if possible. The initial viewport never
    // counts as a selected origin, even if the location request was denied.
    const center = coordinatePair(mobilityDestination(row)) || coordinatePair(places[stop?.place]?.[4]) || [37.5665, 126.9780];
    host.hidden = false;
    const map = new sdk.Map(host, { center: { lat: center[0], lng: center[1] }, zoom: 14, mapId: "DEMO_MAP_ID",
      fullscreenControl: false, streetViewControl: false, mapTypeControl: false, clickableIcons: false, keyboardShortcuts: true });
    // Even a loaded SDK can fail to draw tiles (revoked key or lost connection).
    // Keep named places usable immediately, and require a visible map to pick a pin.
    const timeout = setTimeout(unavailable, 10000);
    host.closest("dialog").addEventListener("close", () => clearTimeout(timeout), { once: true });
    map.addListener("tilesloaded", () => {
      if (!host.isConnected || host.hidden || !controls.hidden || transitMapsAuthFailed) return;
      clearTimeout(timeout);
      controls.hidden = false;
      status.textContent = t("장소를 누르거나 지도를 움직여 중심에 핀을 놓으세요.", "Tap a place, or move the map and pin its center.");
    });
    let marker, point;
    const select = latLng => {
      if (!latLng || !host.isConnected || controls.hidden || transitMapsAuthFailed) return;
      const value = coordinatePair([latLng.lat(), latLng.lng()]);
      if (!value) return;
      point = value.map(n => n.toFixed(5)).join(",");
      if (marker) marker.position = latLng;
      else marker = new sdk.AdvancedMarkerElement({ map, position: latLng, title });
      confirm.disabled = field === "origin" && point === mobilityDestination(row);
      status.textContent = confirm.disabled ? t("목적지와 다른 곳을 골라주세요.", "Choose a different place from your destination.")
        : t("핀이 놓였어요.", "Pin selected.");
    };
    map.addListener("click", e => select(e.latLng));
    centerButton.onclick = () => select(map.getCenter());
    confirm.onclick = () => {
      if (transitMapsAuthFailed) return unavailable();
      if (!point || confirm.disabled || controls.hidden || !host.isConnected || !inMobilityChat() || !mobilityDestinationMatches(row)) return;
      if (field === "destination" && plannerJourney.blockStaleWrite(title)) return;
      closeDialog(false);
      if (field === "origin") startMobilityLookup(row, point);
      else startMobilityLookup(row, undefined, point);
    };
  } catch {
    unavailable();
  }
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
  const from = task.namedOrigin && (coordinatePair(task.namedOrigin) ? t("지도에서 고른 출발지", "Starting pin")
    : pair(transitPlaces(getItem(state.itinerary, row.stop)).get(task.namedOrigin) || [task.namedOrigin, task.namedOrigin]));
  const timing = [from || t("현재 위치", "Your location"),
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
  return '<h3 dir="auto">' + esc(mobilityDestinationLabel(row)) + '</h3><p>' + esc(timing) + '</p><strong dir="auto">' + esc(action) + '</strong>' +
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
  if (row.tool === "route" && !mobilityDestination(row)) {
    body = "<p>" + esc(t("어디로 갈까요?", "Where would you like to go?")) + '</p><div class="actions">' +
      mobilityPlaceButtons(row, "destination") + mobilityButton("map", row, t("지도에서 고르기", "Choose on a map"), "destination") + "</div>";
  } else if (row.tool === "route" && !mobilityDestinationMatches(row)) {
    body = "<p>" + esc(t("일정이 바뀌었어요.", "Your itinerary changed.")) + "</p>" +
      button("chat-route", t("다음 일정 길찾기", "Directions to the next stop"), "ma-inline-action");
  } else if (!task || (task.stage === "ready" && !freshMobilityResult(row, task))) {
    body = "<p>" + esc(row.tool === "route" ? mobilityDestinationLabel(row) : t("내 주변 날씨", "Weather near me")) + '</p>' + retry;
  } else if (task.stage === "locating" || task.stage === "loading") {
    body = '<p role="status">' + esc(task.stage === "locating" ? t("현재 위치를 확인하고 있어요.", "Finding your location…")
      : row.tool === "route" ? t("경로를 찾는 중이에요.", "Finding routes…") : t("예보를 불러오고 있어요.", "Loading the forecast…")) + '</p>' +
      (row.tool === "route" && task.stage === "locating" ? mobilityButton("choose-origin", row, t("출발지 직접 고르기", "Choose a starting point")) : "");
  } else if (task.stage === "location-error") {
    body = (task.message ? "<p>" + esc(task.message) + '</p>' : "") + (row.tool === "route" ? "<p>" + esc(t("출발지를 골라주세요.", "Choose your starting point.")) + "</p>" : "") +
      '<div class="actions">' + (row.tool === "route" ? mobilityPlaceButtons(row, "origin") +
        mobilityButton("map", row, t("지도에서 고르기", "Choose on a map"), "origin") :
        mobilityButton("seoul", row, t("서울 도심 날씨", "Central Seoul forecast"))) + retry + '</div>';
  } else if (task.stage === "failed") {
    const message = row.tool === "weather" ? t("예보를 가져오지 못했어요.", "The forecast is unavailable.")
      : task.result?.status === "no_route" ? t("지금 이용할 수 있는 대중교통 경로가 없어요.", "No public transit route is available right now.")
        : t("지금 경로를 가져오지 못했어요.", "Could not load a route right now.");
    body = "<p>" + esc(message) + '</p><div class="actions">' + retry +
      (row.tool === "route" ? mobilityButton("choose-origin", row, t("다른 출발지", "Choose another origin")) +
        transitDirections({ from: task.namedOrigin, to: mobilityDestination(row) }, true) : "") + '</div>';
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
      task.result = await requestTransitRoutes({ from: task.from, to: mobilityDestination(row), arrival: "", buffer: 15, lang: state.lang }, AbortSignal.timeout(15000));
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
    : row.tool === "weather" ? weatherSummary(task.sample) : mobilityDestinationLabel(row) + " · " + travelMinutes(task.result.routes[0].minutes);
  updateMobilityChat(message, turns().at(-1) === row);
}

function startMobilityLookup(row, namedOrigin, mapDestination = chatMobilityResults.get(row.id)?.mapDestination) {
  if (!mobilityDestinationMatches(row)) return updateMobilityChat();
  if (row.tool === "route" && !(row.to || mapDestination)) return updateMobilityChat();
  const task = { stage: "locating", index: 0, namedOrigin, mapDestination };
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
  ui.transitQuery = { ...transitDefaults(stop), from: task.from, to: mobilityDestination(row), stopVersion: version, when: "now",
    useCurrentLocation: Number.isFinite(task.acquired), gpsAcquiredAt: task.acquired,
    mapOrigin: task.namedOrigin && coordinatePair(task.namedOrigin) ? task.from : undefined, mapDestination: task.mapDestination };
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
  if (verb === "destination" && row.tool === "route" && !mobilityDestination(row) &&
      plannerJourney.blockStaleWrite(t("목적지 선택", "Choose a destination"))) return true;
  const task = chatMobilityResults.get(id);
  const choice = (verb === "destination" || verb === "origin") &&
    mobilityPlaceLabels(row, verb).find(([name]) => encodeURIComponent(name) === encoded);
  if (row.tool === "route" && verb === "map" && mobilityDestinationMatches(row) &&
      ((encoded === "origin" && task?.stage === "location-error") || (encoded === "destination" && !mobilityDestination(row)))) {
    openMobilityMapPicker(row, encoded);
  } else if (verb === "destination" && !mobilityDestination(row) && choice) {
    if (document.querySelector?.('dialog[data-kind="chat-map-picker"]')) closeDialog(false);
    row.to = choice[0];
    row.label = choice[1];
    persist();
    startMobilityLookup(row);
  } else if (verb === "origin" && row.tool === "route" && task?.stage === "location-error" && choice) {
    if (document.querySelector?.('dialog[data-kind="chat-map-picker"]')) closeDialog(false);
    startMobilityLookup(row, choice[0]);
  } else if (verb === "choose-origin" && row.tool === "route" && ["locating", "failed"].includes(task?.stage)) {
    // Replace the task so a location callback arriving after this tap is ignored.
    chatMobilityResults.set(id, { stage: "location-error", mapDestination: task.mapDestination });
    updateMobilityChat(t("출발지를 골라주세요.", "Choose your starting point."), true);
  } else if (verb === "seoul" && row.tool === "weather") startMobilityLookup(row, "seoul");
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
