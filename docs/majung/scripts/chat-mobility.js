"use strict";

// Only intentions and chosen destinations belong to the saved conversation. GPS,
// forecasts, origin choices, provider route geometry and the live guide stay in this tab.
const chatMobilityResults = new Map();
// The chat guide watches GPS on its own, so leaving for the map screen never shares a watch.
let chatLiveWatch = null;
const chatLiveLocation = () => (chatLiveWatch ??= typeof createTransitLiveLocation === "function"
  ? createTransitLiveLocation() : { start: () => false, stop() {}, setTarget() {} });
const cjkText = () => ["ja", "zh"].includes(state.lang);
let chatWakeLock = null;
const inMobilityChat = () => ui.page === "home" || ui.page === "assistant";
const chatFill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? "");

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

const clockLabel = (timestamp) => travelTimeLabel(timestamp, false);
const minutesBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 60000);
const stopStart = (stop) => stopSlot(stop) + ":00+09:00";

function mobilityLine(ride) {
  const line = transitRideLine(ride);
  return line && isTransitBus(ride) ? rideVehicle(ride.vehicle) + " " + line : line || rideVehicle(ride.vehicle);
}

function mobilityToward(ride) {
  const sign = ride?.headsign?.replace(/\s+방면$/, "");
  return sign ? chatFill(t("{sign} 방면", "toward {sign}"), { sign }) : "";
}

function mobilityStops(count) {
  if (!Number.isSafeInteger(count) || count < 1) return "";
  return chatFill(count === 1 ? t("{n}개 정거장", "{n} stop") : t("{n}개 정거장", "{n} stops"),
    { n: new Intl.NumberFormat(state.lang).format(count) });
}

// One short line per leg, in the order the traveler meets them.
function mobilityLegs(route) {
  const steps = transitJourneySteps(route);
  const firstRide = steps.findIndex((step) => step.mode === "ride");
  const lastRide = steps.findLastIndex((step) => step.mode === "ride");
  return steps.map((step, index) => {
    if (step.mode === "ride") {
      const ride = route.rides[step.rideIndex];
      return { mode: "ride", text: [mobilityLine(ride), mobilityToward(ride), mobilityStops(ride.stopCount)].filter(Boolean).join(" · "),
        detail: transitStopName(ride, "to") && t("하차", "Get off at") + " " + transitStopName(ride, "to") };
    }
    const minutes = Number.isFinite(step.minutes) ? travelMinutes(step.minutes) : "";
    const boarding = index < firstRide ? transitStopName(route.rides[steps[firstRide].rideIndex], "from") : "";
    const text = boarding ? chatFill(t("{stop}까지 걷기", "Walk to {stop}"), { stop: boarding })
      : firstRide >= 0 && index > lastRide ? t("목적지까지 걷기", "Walk to the destination")
        : firstRide < 0 ? t("걸어서 이동", "Walk there") : t("환승 도보", "Walk to transfer");
    return { mode: "walk", text: [text, minutes].filter(Boolean).join(" · ") };
  });
}

function mobilityLegList(route) {
  return '<ol class="ma-route-legs">' + mobilityLegs(route).map((leg) =>
    '<li data-mode="' + leg.mode + '"><span dir="auto">' + esc(leg.text) + '</span>' +
    (leg.detail ? '<small dir="auto">' + esc(leg.detail) + '</small>' : "") + '</li>').join("") + '</ol>';
}

function mobilitySchedule(route, stop) {
  if (!stop || !route.arrival) return "";
  const gap = minutesBetween(route.arrival, stopStart(stop));
  if (gap >= 0) return chatFill(t("{time} 일정보다 {n} 일찍", "{n} before {time}"), { n: travelMinutes(gap), time: stop.time });
  return chatFill(t("{time} 일정보다 {n} 늦게", "{n} after {time}"), { n: travelMinutes(-gap), time: stop.time });
}

function mobilityLeastWalking(routes) {
  return routes.reduce((best, item, i) =>
    Number.isFinite(item.walkMinutes) && (!Number.isFinite(routes[best].walkMinutes) || item.walkMinutes < routes[best].walkMinutes)
      ? i : best, 0);
}

function mobilityArrivalRain(route) {
  const sample = typeof routeArrivalWeather === "function" ? routeArrivalWeather(route) : null;
  return routeRainLikely(sample) ? sample : null;
}

function mobilityRainNote(task, stop) {
  const routes = task.result.routes;
  const selected = routes[task.index];
  if (task.index) {
    // The traveler chose the drier route: say what it costs in one sentence.
    const fastest = routes[0];
    const saved = fastest.walkMinutes - selected.walkMinutes;
    const later = minutesBetween(fastest.arrival, selected.arrival);
    if (!(saved > 0) || !Number.isFinite(later)) return "";
    const gap = stop && minutesBetween(selected.arrival, stopStart(stop));
    const tail = !stop ? "" : gap >= 0 ? chatFill(t("{time} 전에 도착해요.", "still before {time}."), { time: stop.time })
      : chatFill(t("{time}보다 {n} 늦어요.", "{n} after {time}."), { time: stop.time, n: travelMinutes(-gap) });
    return chatFill(t("도보 {saved} 줄고 {later} 늦게 도착해요 — ", "Walk {saved} less, arrive {later} later — "),
      { saved: travelMinutes(saved), later: travelMinutes(Math.max(0, later)) }) + tail;
  }
  const rain = mobilityArrivalRain(selected);
  if (!rain) return "";
  const amount = rain.rainChance >= 50 ? new Intl.NumberFormat(state.lang, { style: "percent" }).format(rain.rainChance / 100)
    : rain.rainMm >= .1 ? new Intl.NumberFormat(state.lang, { maximumFractionDigits: 1 }).format(rain.rainMm) + " mm" : "";
  const chance = !amount ? "" : cjkText() ? "（" + amount + "）" : " (" + amount + ")";
  const best = mobilityLeastWalking(routes);
  const saved = best ? selected.walkMinutes - routes[best].walkMinutes : 0;
  return [chatFill(t("도착할 때 비 올 가능성이 높아요{chance}.", "Rain likely when you arrive{chance}."), { chance }),
    saved > 0 && chatFill(t("덜 걷는 길은 도보가 {n} 줄어요.", "The less-walking route saves {n} on foot."), { n: travelMinutes(saved) })]
    .filter(Boolean).join(cjkText() ? "" : " ");
}

function mobilitySources(task) {
  const route = task.result.routes[task.index];
  const sample = typeof routeArrivalWeather === "function" ? routeArrivalWeather(route) : null;
  const weather = sample?.status === "ok" ? [sample.source === "kma" ? t("기상청", "KMA") : "ECMWF",
    sample.checkedAt && clockLabel(sample.checkedAt)].filter(Boolean).join(" ") : "";
  return '<p class="ma-travel-source"><span translate="no">Google Maps</span> ' + esc(clockLabel(new Date(task.checked).toISOString())) +
    (weather ? " · " + esc(weather) : "") + '</p>';
}

function mobilityOrigin(row, task) {
  const from = task.namedOrigin && (coordinatePair(task.namedOrigin) ? t("지도에서 고른 출발지", "Starting pin")
    : pair(transitPlaces(getItem(state.itinerary, row.stop)).get(task.namedOrigin) || [task.namedOrigin, task.namedOrigin]));
  if (from) return '<small class="ma-route-from">' + esc(chatFill(t("{place}에서 출발", "From {place}"), { place: from })) + '</small>';
  // Where the fix goes is said once, where the traveler sees the result.
  return '<small class="ma-route-from">' + esc(t("현재 위치에서 · GPS", "From your location · GPS")) + '</small>' +
    '<small class="ma-route-privacy">' + esc(t("위치는 이 경로 조회에만 쓰고 저장하지 않아요.", "Your location is used for this route only and isn't saved.")) + '</small>';
}

function mobilityRouteSummary(row, task) {
  const routes = task.result.routes;
  const selected = routes[task.index];
  const stop = getItem(state.itinerary, row.stop);
  const arrival = selected.arrival && clockLabel(selected.arrival);
  const schedule = mobilitySchedule(selected, stop);
  const best = mobilityLeastWalking(routes);
  const alternate = task.index ? mobilityButton("option", row, t("가장 빠른 길", "Fastest route"), "0")
    : best && Number.isFinite(selected.walkMinutes) ? mobilityButton("option", row,
      t("덜 걷는 길", "Walk less") + " · " + t("도보", "Walk") + " " + travelMinutes(routes[best].walkMinutes), String(best)) : "";
  const rain = mobilityRainNote(task, stop);
  return mobilityOrigin(row, task) +
    '<h3 dir="auto">' + esc(chatFill(t("{place}까지", "To {place}"), { place: mobilityDestinationLabel(row) })) + '</h3>' +
    '<p class="ma-route-eta"><strong>' + esc(travelMinutes(selected.minutes)) + '</strong><span>' +
    esc([arrival && t("도착", "Arrive") + " " + arrival, schedule].filter(Boolean).join(" · ")) + '</span></p>' +
    mobilityLegList(selected) +
    (rain ? '<p class="ma-route-rain">' + icon("cloud") + '<span>' + esc(rain) + '</span></p>' : "") +
    '<div class="actions">' + mobilityButton("start", row, t("안내 시작", "Start"), "", "primary") + alternate + '</div>' +
    '<div class="ma-route-foot">' + mobilitySources(task) +
    mobilityButton("route-detail", row, t("지도·전체 단계", "Map & all steps"), "", "ma-link") + '</div>';
}

// ——— Live guide inside the conversation ———

function mobilitySteps(task) {
  return transitFollowSteps(task.result.routes[task.index]);
}

function activeMobilityGuide() {
  for (const [id, task] of chatMobilityResults) {
    const row = findTurn(id);
    if (row && Number.isInteger(task.follow) && !task.arrived) return { row, task };
  }
  return null;
}

function mobilityStepText(step) {
  if (!step) return t("목적지에 도착하면 눌러 주세요", "Tap when you arrive");
  if (step.mode === "board") return chatFill(t("{line} 타기", "Board {line}"), { line: [mobilityLine(step.ride), mobilityToward(step.ride)].filter(Boolean).join(" ") });
  if (step.mode === "alight") return chatFill(t("{stop}에서 내리기", "Get off at {stop}"), { stop: transitStopName(step.ride, "to") || t("내릴 곳", "your stop") });
  // Walk titles are built here from translated words, never from a sentence with a name inside.
  return step.boardingRide ? chatFill(t("{stop}까지 걷기", "Walk to {stop}"),
    { stop: transitStopName(step.boardingRide, "from") || t("타는 곳", "the stop") }) : t("목적지까지 걷기", "Walk to the destination");
}

function mobilityThen(steps, index) {
  const next = steps[index + 1];
  return next ? t("다음", "Then") + " · " + mobilityStepText(next) : "";
}

function mobilityAdvanceLabel(step) {
  return !step ? t("도착했어요", "I’ve arrived") : step.mode === "board" ? t("탔어요", "I boarded")
    : step.mode === "alight" ? t("내렸어요", "I got off") : step.boardingRide ? t("타는 곳에 도착했어요", "I’m at the stop")
      : t("도착했어요", "I’ve arrived");
}

function mobilityGpsText(task) {
  const guide = task.gps;
  if (!guide) return "";
  if (guide.status === "tracking")
    return Number.isFinite(guide.distance) ? chatFill(t("GPS로 따라가는 중 · 타는 곳까지 {m}m", "Following you · {m} m to the stop"),
      { m: Math.max(0, Math.round(guide.distance / 10) * 10) }) : t("GPS로 따라가는 중", "Following you");
  return mobilityStatusText(guide.status);
}

function mobilityStatusText(status) {
  return {
    waiting: t("GPS 위치를 확인하고 있어요.", "Finding your GPS location…"),
    tracking: t("GPS 위치를 갱신하고 있어요.", "Updating your GPS location."),
    inaccurate: t("GPS 오차가 커요. 타는 곳을 직접 확인하고 다음 버튼을 누르세요.", "GPS is imprecise. Check the stop and use the next button."),
    denied: t("위치 권한이 꺼져 있어요. 버튼으로 안내를 이어갈 수 있어요.", "Location permission is blocked. You can continue with the buttons."),
    unavailable: t("GPS 위치를 가져오지 못했어요. 버튼으로 안내를 이어갈 수 있어요.", "GPS location is unavailable. You can continue with the buttons."),
    unsupported: t("이 브라우저에서 GPS 추적을 사용할 수 없어요.", "GPS tracking is unavailable in this browser."),
  }[status] || "";
}

function mobilityGuideView(row, task) {
  const route = task.result.routes[task.index];
  const steps = mobilitySteps(task);
  const index = task.follow;
  const step = steps[index];
  const number = new Intl.NumberFormat(state.lang);
  const progress = step ? chatFill(t("{n}/{total}단계", "Step {n} of {total}"), { n: number.format(index + 1), total: number.format(steps.length) })
    : t("마지막 단계", "Last step");
  let body = "";
  if (step?.mode === "walk") {
    body = (Number.isFinite(step.minutes) ? '<p>' + esc(t("도보", "Walk") + " " + travelMinutes(step.minutes)) + '</p>' : "") +
      transitWalkInstructionList(step);
  } else if (step?.mode === "board") {
    body = transitFollowRide(step.ride, "board", false);
  } else if (step?.mode === "alight") {
    // Underground there is no GPS: the stop order is the guide, and the traveler confirms it.
    body = transitFollowStopOrder(step.ride) + '<p class="ma-travel-source">' +
      esc(t("지하에서는 GPS 대신 역 안내판으로 확인하세요.", "No GPS underground — check the station signs.")) + '</p>';
  } else {
    body = '<p dir="auto">' + esc(mobilityDestinationLabel(row)) + '</p>';
  }
  const gps = task.gps ? '<p class="ma-transit-gps-hint" data-chat-gps="' + esc(row.id) + '" role="status">' + esc(mobilityGpsText(task)) + '</p>' : "";
  const secondary = index > 0 ? mobilityButton("back", row, t("이전 단계", "Previous step"))
    : mobilityButton("end", row, t("안내 끝내기", "End guide"));
  return '<p class="ma-route-progress">' + esc(progress) + (route.arrival ? " · " + esc(t("도착", "Arrive") + " " + clockLabel(route.arrival)) : "") + '</p>' +
    '<h3 dir="auto" tabindex="-1" id="chat-guide-' + esc(row.id) + '">' + esc(mobilityStepText(step)) + '</h3>' + body + gps +
    '<div class="actions">' + mobilityButton("next", row, mobilityAdvanceLabel(step), "", "primary") + secondary + '</div>' +
    '<div class="ma-route-foot"><p class="ma-travel-source">' + esc(mobilityThen(steps, index)) + '</p>' +
    mobilityButton("route-detail", row, t("지도·전체 단계", "Map & all steps"), "", "ma-link") + '</div>';
}

function mobilityArrivedView(row, task) {
  const stop = getItem(state.itinerary, row.stop);
  const at = new Date(task.arrived).toISOString();
  const gap = stop ? minutesBetween(at, stopStart(stop)) : NaN;
  const timing = [t("도착", "Arrived") + " " + clockLabel(at), Number.isFinite(gap) && gap >= 0
    ? chatFill(t("{n} 일찍", "{n} early"), { n: travelMinutes(gap) }) : Number.isFinite(gap)
      ? chatFill(t("{n} 늦게", "{n} late"), { n: travelMinutes(-gap) }) : ""].filter(Boolean).join(" · ");
  const next = stop && upcomingTransitStops().find((item) => item.id !== stop.id);
  const food = stop ? isFoodTransitDestination(stop) : isFoodTransitDestination(null, mobilityDestination(row));
  return '<small class="ma-route-from">' + esc(timing) + '</small><h3 dir="auto">' + esc(mobilityDestinationLabel(row)) + '</h3>' +
    (stop ? '<p>' + esc(t("방문을 기록했어요.", "Visit logged.")) + '</p>' : "") +
    (next ? '<p>' + esc(t("다음", "Next") + " · " + next.time + " " + nameOf(next)) + '</p>' : "") +
    (food ? '<div class="actions">' + (typeof chatPhotoShortcut === "function" ? chatPhotoShortcut(true)
      : button("chat-photo", t("메뉴판 찍기", "Take a menu photo"), "primary", "camera")) + '</div>' : "");
}

function chatMobilityReply(row) {
  const task = chatMobilityResults.get(row.id);
  const retry = mobilityButton("retry", row, t("다시 확인", "Check again"));
  let body;
  if (row.tool === "route" && task?.arrived) {
    body = mobilityArrivedView(row, task);
  } else if (row.tool === "route" && !mobilityDestination(row)) {
    body = "<p>" + esc(t("어디로 갈까요?", "Where would you like to go?")) + '</p><div class="actions">' +
      mobilityPlaceButtons(row, "destination") + mobilityButton("map", row, t("지도에서 고르기", "Choose on a map"), "destination") + "</div>";
  } else if (row.tool === "route" && !mobilityDestinationMatches(row)) {
    body = "<p>" + esc(t("일정이 바뀌었어요.", "Your itinerary changed.")) + "</p>" +
      button("chat-route", t("다음 일정 길찾기", "Directions to the next stop"), "ma-inline-action");
  } else if (row.tool === "route" && task?.stage === "ready" && Number.isInteger(task.follow)) {
    // A started guide keeps its steps even after the five-minute freshness window.
    body = mobilityGuideView(row, task);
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
    // A failed lookup still ends in a next step: a map app with the destination filled in.
    body = "<p>" + esc(message) + '</p><div class="actions">' + retry +
      (row.tool === "route" ? mobilityButton("choose-origin", row, t("다른 출발지", "Choose another origin")) +
        transitDirections({ from: task.namedOrigin, to: mobilityDestination(row) }, true) + mobilityNaverLink(row) : "") + '</div>';
  } else if (row.tool === "route") {
    body = mobilityRouteSummary(row, task);
  } else {
    const sample = task.sample;
    body = "<h3>" + esc(task.target.label) + "</h3><p>" + esc(weatherSummary(sample)) + "</p>" +
      "<small>" + esc([travelTimeLabel(sample.at + ":00+09:00"), koreaWeatherTime()].join(" · ")) + "</small>" +
      (sample.stale ? "<p>" + esc(t("마지막으로 받은 예보예요.", "Showing the last available forecast.")) + "</p>" : "") +
      '<div class="actions">' + mobilityButton("weather-detail", row, t("날씨 자세히", "Weather details"), "", "ma-inline-action") + '</div>';
  }
  const live = row.tool === "route" && Number.isInteger(task?.follow) && !task.arrived;
  return '<section class="ma-response-card ma-route-card' + (live ? " ma-route-live" : "") + '" id="chat-mobility-' + esc(row.id) +
    '" data-chat-mobility="' + esc(row.tool) + '">' + body + '</section>';
}

function mobilityNaverLink(row) {
  // A Korean map app searches by name; a dropped pin has no name to search.
  if (!row.to || coordinatePair(row.to)) return "";
  return '<a class="chip" href="' + esc("https://map.naver.com/p/search/" + encodeURIComponent(row.to)) +
    '" target="_blank" rel="noopener noreferrer">' + icon("pin") + '<span>' + esc(t("네이버 지도", "Naver Map")) + ' ↗</span></a>';
}

function mobilitySpeech(row, task) {
  const selected = task.result.routes[task.index];
  const ride = selected.rides?.[0];
  const line = ride ? [mobilityLine(ride), mobilityToward(ride), mobilityStops(ride.stopCount)].filter(Boolean).join(", ") : "";
  return [chatFill(t("{min} 걸리고 {time}에 도착해요.", "{min}, arriving {time}."), { min: travelMinutes(selected.minutes), time: clockLabel(selected.arrival) }),
    line && line + (cjkText() ? "。" : "."), t("준비되면 시작이라고 말하세요.", "Say “start” when you’re ready.")].filter(Boolean).join(cjkText() ? "" : " ");
}

// Spoken answers are one or two sentences; the card carries the rest.
function speakMobility(words) {
  if (typeof voiceSession === "undefined" || !["ready", "listening"].includes(voiceSession.phase)) return;
  const text = typeof words === "function" ? words() : words;
  if (!text) return;
  if (voiceSession.recognition) endVoiceRecognition(voiceSession.recognition, true);
  clearVoiceTimer();
  voiceSpeak(text, state.lang);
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
  if (task.stage !== "ready" || row.tool !== "route") return;
  speakMobility(() => mobilitySpeech(row, task));
  // The arrival forecast belongs to the route card; ask for each route once.
  if (typeof routeArrivalWeatherTarget !== "function") return;
  for (const route of task.result.routes.slice(0, 2)) {
    const target = routeArrivalWeatherTarget(route);
    const pending = target && refreshWeather({ ...target, label: mobilityDestinationLabel(row) });
    pending?.then(() => {
      if (chatMobilityResults.get(row.id) === task && task.follow == null && inMobilityChat()) updateMobilityChat();
    });
  }
}

function startMobilityLookup(row, namedOrigin, mapDestination = chatMobilityResults.get(row.id)?.mapDestination) {
  if (!mobilityDestinationMatches(row)) return updateMobilityChat();
  if (row.tool === "route" && !(row.to || mapDestination)) return updateMobilityChat();
  stopMobilityGuide(chatMobilityResults.get(row.id));
  const task = { stage: "locating", index: 0, namedOrigin, mapDestination, follow: null };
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
  if (!task?.result || (task.follow == null && !freshMobilityResult(row, task))) return startMobilityLookup(row, task?.namedOrigin);
  if (row.tool === "weather") {
    currentWeatherLocation = task.target.position ? task.target : null;
    return route("weather", { journeyWeather: 1, period: "now", ...(task.target.position ? {} : { weatherPlace: "seoul" }) });
  }
  const stop = getItem(state.itinerary, row.stop);
  const version = stopVersion(stop);
  stopMobilityGuide(task);
  cancelTransitLookup();
  clearTransitFollow();
  transitDraft = null;
  ui.transitQuery = { ...transitDefaults(stop), from: task.from, to: mobilityDestination(row), stopVersion: version, when: "now",
    useCurrentLocation: Number.isFinite(task.acquired), gpsAcquiredAt: task.acquired,
    mapOrigin: task.namedOrigin && coordinatePair(task.namedOrigin) ? task.from : undefined, mapDestination: task.mapDestination };
  Object.assign(transitLookup, { result: task.result, checkedAt: task.checked, selected: task.index, stop: row.stop || "", stopVersion: version });
  route("transit", { compare: 1, ...(stop ? { stop: stop.id } : { manual: 1 }) });
}

function stopMobilityGuide(task) {
  chatLiveLocation().stop();
  if (task) task.gps = null;
  chatWakeLock?.release?.().catch?.(() => {});
  chatWakeLock = null;
}

function distanceMeters([lat, lon], [toLat, toLon]) {
  const rad = Math.PI / 180;
  const a = Math.sin((toLat - lat) * rad / 2) ** 2 + Math.cos(lat * rad) * Math.cos(toLat * rad) * Math.sin((toLon - lon) * rad / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(a)));
}

function refreshMobilityGps(row, task) {
  const node = document.querySelector('[data-chat-gps="' + CSS.escape(row.id) + '"]');
  if (node) node.textContent = mobilityGpsText(task);
}

// While the traveler walks to the first stop, GPS opens the boarding step by itself.
function syncMobilityGuide(row, task) {
  const step = mobilitySteps(task)[task.follow];
  const target = coordinatePair(step?.boardingRide?.fromLocation);
  if (!step?.boardingRide || globalThis.majungGuidedPreview || !Number.isFinite(task.acquired)) {
    chatLiveLocation().stop();
    task.gps = null;
    return;
  }
  if (globalThis.isSecureContext === false || location.protocol === "file:") {
    task.gps = { status: "unsupported" };
    return;
  }
  task.gps = { status: "waiting" };
  const started = chatLiveLocation().start({ target,
    onPosition({ point }) {
      if (chatMobilityResults.get(row.id) !== task || !task.gps) return;
      task.gps.distance = target ? distanceMeters(point, target) : NaN;
      refreshMobilityGps(row, task);
    },
    onArrival() {
      if (chatMobilityResults.get(row.id) !== task || task.follow == null || !inMobilityChat()) return;
      advanceMobilityGuide(row, task, "next");
      notify(t("승차 지점 근처예요. 승차 안내를 확인하세요.", "Near the boarding stop. Check the boarding instructions."));
    },
    onStatus(status) {
      if (chatMobilityResults.get(row.id) !== task || !task.gps) return;
      task.gps.status = status;
      if (status === "denied" || status === "unsupported") chatLiveLocation().stop();
      refreshMobilityGps(row, task);
    },
  });
  if (!started && task.gps.status === "waiting") task.gps.status = "unavailable";
}

function focusMobilityGuide(row) {
  const card = document.getElementById("chat-mobility-" + row.id);
  card?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  document.getElementById("chat-guide-" + row.id)?.focus({ preventScroll: true });
}

function startMobilityGuide(row, task) {
  if (!freshMobilityResult(row, task) || !mobilitySteps(task).length) return startMobilityLookup(row, task?.namedOrigin);
  for (const [, other] of chatMobilityResults) if (other !== task && other.follow != null) other.follow = null;
  task.follow = 0;
  syncMobilityGuide(row, task);
  navigator.wakeLock?.request?.("screen").then((lock) => { chatWakeLock = lock; }).catch(() => {});
  updateMobilityChat(mobilityStepText(mobilitySteps(task)[0]));
  focusMobilityGuide(row);
}

async function arriveMobility(row, task) {
  const stop = getItem(state.itinerary, row.stop);
  if (stop && isTravelStop(stop) && !hasTransitArrival(stop) && mobilityDestinationMatches(row)) {
    const attendance = transitAttendanceKey(stop);
    const result = await withPlannerWriteLock(() => {
      const conflict = plannerStorageConflict();
      if (conflict) return { ok: false, message: conflict };
      if (transitAttendanceKey(stop) !== attendance || hasTransitArrival(stop)) return { ok: false };
      const previous = stop.transitArrived;
      stop.transitArrived = { key: attendance, date: itineraryClock().date, at: Date.now() };
      if (persist()) return { ok: true };
      if (previous) stop.transitArrived = previous;
      else delete stop.transitArrived;
      return { ok: false };
    });
    if (!result.ok) {
      if (result.message) notify(result.message);
      return;
    }
  }
  stopMobilityGuide(task);
  task.arrived = Date.now();
  updateMobilityChat(t("도착을 기록했어요.", "Arrival marked."));
  focusMobilityGuide(row);
}

function advanceMobilityGuide(row, task, verb) {
  const steps = mobilitySteps(task);
  const step = steps[task.follow];
  if (verb === "back") task.follow = Math.max(0, task.follow - 1);
  // The last walk ends at the door, so its button records the arrival.
  else if (!step || (step.mode === "walk" && !step.boardingRide)) return arriveMobility(row, task);
  else task.follow += 1;
  syncMobilityGuide(row, task);
  updateMobilityChat(mobilityStepText(steps[task.follow]));
  focusMobilityGuide(row);
}

function mobilityVoiceCommand(command) {
  const live = activeMobilityGuide();
  const last = [...turns()].reverse().find((row) => row.kind === "chat-mobility" && row.tool === "route");
  const ready = last && chatMobilityResults.get(last.id);
  if (command === "start" && !live && ready && freshMobilityResult(last, ready)) return startMobilityGuide(last, ready);
  if (!live) return;
  const { row, task } = live;
  if (command === "next") return advanceMobilityGuide(row, task, "next");
  if (command === "stop") {
    stopMobilityGuide(task);
    task.follow = null;
    updateMobilityChat(t("안내를 끝냈어요.", "Guide ended."));
    return;
  }
  const step = mobilitySteps(task)[task.follow];
  notify([mobilityStepText(step), mobilityThen(mobilitySteps(task), task.follow)].filter(Boolean).join(". "));
}

function chatMobilityAction(action) {
  if (!inMobilityChat()) return false;
  const [base, target = ""] = action.split("/");
  if (base === "chat-route" || base === "chat-weather") {
    const tool = base === "chat-route" ? "route" : "weather";
    const last = turns().at(-1);
    if (last?.kind === "chat-mobility" && last.tool === tool &&
        ["locating", "loading"].includes(chatMobilityResults.get(last.id)?.stage)) return true;
    const live = tool === "route" && activeMobilityGuide();
    if (live && (!target || target === live.row.stop)) {
      focusMobilityGuide(live.row);
      return true;
    }
    const label = tool === "route" ? t("현재 위치 길찾기", "Directions from here") : t("내 주변 날씨", "Weather near me");
    const words = (typeof takeChatToolWords === "function" && takeChatToolWords()) || label;
    if (plannerJourney.blockStaleWrite(label)) return true;
    const stops = tool === "route" ? upcomingTransitStops() : [];
    const stop = stops.find((item) => item.id === decodeURIComponent(target)) || stops[0];
    turn("user", "text", { text: words });
    const row = turn("assistant", "chat-mobility", { tool, stop: stop?.id || "", to: stop ? itineraryDestination(stop) : "", label: stop ? nameOf(stop) : "" });
    persist();
    if (tool === "weather" || stop) startMobilityLookup(row);
    else updateMobilityChat(t("어디로 갈까요?", "Where would you like to go?"), true);
    return true;
  }
  if (base === "chat-guide") {
    mobilityVoiceCommand(target);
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
  } else if (verb === "start" && task) startMobilityGuide(row, task);
  else if ((verb === "next" || verb === "back") && Number.isInteger(task?.follow) && !task.arrived) advanceMobilityGuide(row, task, verb);
  else if (verb === "end" && task) {
    stopMobilityGuide(task);
    task.follow = null;
    updateMobilityChat(t("안내를 끝냈어요.", "Guide ended."));
  } else if (verb === "focus") focusMobilityGuide(row);
  else if (verb === row.tool + "-detail" && mobilityDestinationMatches(row)) openMobilityDetail(row, task);
  return true;
}

function chatMobilityLeave() {
  for (const [id, task] of chatMobilityResults) {
    if (task.stage === "locating" || task.stage === "loading") chatMobilityResults.delete(id);
    else if (task.follow != null) stopMobilityGuide(task);
  }
}

// The live bar keeps the current step above the conversation while the traveler keeps talking.
function chatLiveBar() {
  const live = activeMobilityGuide();
  if (!live) return "";
  const { row, task } = live;
  const steps = mobilitySteps(task);
  const step = steps[task.follow];
  // Coming back from the map screen picks the GPS watch up again.
  if (!task.gps && step?.boardingRide) syncMobilityGuide(row, task);
  const count = new Intl.NumberFormat(state.lang);
  return '<div class="ma-live-bar" role="region" aria-label="' + esc(t("진행 중인 길 안내", "Guide in progress")) + '">' +
    '<button type="button" data-action="chat-mobility-focus/' + esc(row.id) + '">' + icon("route") +
    '<span><b dir="auto">' + esc(mobilityStepText(step)) + '</b><small dir="auto">' +
    esc(mobilityThen(steps, task.follow) || mobilityDestinationLabel(row)) + '</small></span><small class="ma-live-count">' +
    esc(count.format(Math.min(task.follow + 1, steps.length)) + "/" + count.format(steps.length)) + '</small></button>' +
    '<button type="button" class="ma-live-end" data-action="chat-mobility-end/' + esc(row.id) + '" aria-label="' +
    esc(t("안내 끝내기", "End guide")) + '">' + icon("close") + '</button></div>';
}

// Leave-by for the home card comes from a route the traveler already asked for, never a hidden lookup.
function chatRouteGlance(stop) {
  for (const [id, task] of chatMobilityResults) {
    const row = findTurn(id);
    if (row?.stop !== stop.id || task.stage !== "ready" || !freshMobilityResult(row, task)) continue;
    const route = task.result.routes[task.index];
    const leave = Date.parse(stopStart(stop)) - (route.minutes + 15) * 60000;
    const ride = route.rides[0];
    return [leave > Date.now() ? t("출발", "Leave by") + " " + clockLabel(new Date(leave).toISOString()) : t("지금 출발", "Leave now"),
      travelMinutes(route.minutes), ride && mobilityLine(ride)].filter(Boolean).join(" · ");
  }
  return "";
}
