"use strict";

const transitLookup = { request: null, result: null, selected: 0, stop: "", stopVersion: "", checkedAt: 0 };
const transitFollow = { route: null, index: null, arrived: false };
const transitLiveLocation = createTransitLiveLocation();
const transitLiveGuide = { hash: null, enabled: false, watching: false, status: "off" };
let pendingTravelPosition = null;
let travelPositionFeedback = null;
let itineraryPositionAttempt = null;
let transitEditRevision = 0;
let transitDraft = null;
let transitDisclosureHash = "";
const openTransitDisclosures = new Set();
const travelStop = () => getItem(state.itinerary, ui.travelStopId);
const stopSlot = (stop) => stop.date + "T" + stop.time;
const transitAttendanceKey = (stop) => JSON.stringify([stopSlot(stop), itineraryDestination(stop)]);
const hasTransitArrival = (stop) => !!stop?.transitArrived && stop.transitArrived.key === transitAttendanceKey(stop);
const isTravelStop = (stop) => itineraryDemo || !stop.sampleItinerary;
const transitClock = () => {
  const now = itineraryClock();
  return now.date + "T" + now.time;
};
function upcomingTransitStops() {
  const clock = transitClock();
  return ordered().filter((stop) => isTravelStop(stop) && stopSlot(stop) >= clock && !hasTransitArrival(stop));
}

function isFoodTransitDestination(stop, destination = itineraryDestination(stop)) {
  if (stop?.place) return stop.place === "market" || stop.place === "rest";
  const name = destination.trim();
  const known = ["market", "rest"].some((place) => places[place][0].some((label) =>
    label.toLowerCase() === name.toLowerCase())) || name === "광장시장";
  return known || (!!stop && /(?:식당|레스토랑|카페|먹거리\s*골목)$|\b(?:restaurant|caf[eé]|food hall|food market)\b/iu.test(name));
}

function homeJourneyContext() {
  const date = itineraryClock().date;
  const now = Date.now();
  // Use only the most recent confirmed arrival, including at a non-food stop.
  const latest = state.itinerary.reduce((previous, stop) => {
    const arrival = stop.transitArrived;
    return isTravelStop(stop) && hasTransitArrival(stop) && arrival.date === date &&
      Number.isFinite(arrival.at) && arrival.at <= now &&
      (!previous || arrival.at >= previous.transitArrived.at) ? stop : previous;
  }, null);
  if (latest && !latest.transitArrived.menuDismissed &&
      now - latest.transitArrived.at < 45 * 60_000 && isFoodTransitDestination(latest)) {
    return { kind: "menu", stop: latest, key: "menu:" + latest.id + ":" + latest.transitArrived.at };
  }
  const next = upcomingTransitStops()[0];
  return next ? { kind: "next", stop: next, key: "next:" + next.id } : { kind: "choose", stop: null, key: "choose" };
}

async function dismissHomeMenu(stopId) {
  const { kind, stop } = homeJourneyContext();
  if (kind !== "menu" || stop.id !== stopId) return { ok: false };
  const arrival = stop.transitArrived;
  return withPlannerWriteLock(() => {
    const conflict = plannerStorageConflict();
    if (conflict) return { ok: false, message: conflict };
    const current = homeJourneyContext();
    if (current.kind !== "menu" || current.stop !== stop || stop.transitArrived !== arrival) return { ok: false };
    stop.transitArrived = { ...arrival, menuDismissed: true };
    if (persist()) return { ok: true };
    stop.transitArrived = arrival;
    return { ok: false };
  });
}

const previousTransitStop = (stop) => ordered().findLast((item) =>
  isTravelStop(item) && item.date === stop.date && stopSlot(item) < stopSlot(stop));
const stopVersion = (stop) => stop ? JSON.stringify([stop.date, stop.time, itineraryDestination(stop), plannedOrigin(stop)]) : "";

function coordinatePair(value) {
  const pair = Array.isArray(value) ? value : typeof value === "string" && /^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$/.test(value)
    ? value.split(",").map(Number) : [];
  return pair.length === 2 && pair.every(Number.isFinite) && Math.abs(pair[0]) <= 90 && Math.abs(pair[1]) <= 180 ? pair : null;
}

function travelPositionButtons(action, label, style = "chip") {
  const pending = pendingTravelPosition?.hash === location.hash;
  return `<button type="button" class="${style}" data-action="${esc(action)}" id="travel-position-trigger"
    aria-disabled="${pending}" aria-describedby="travel-position-status">${icon("pin")}<span>${esc(label)}</span></button>
    <button type="button" class="chip" data-action="travel-position-cancel" id="travel-position-cancel" ${pending ? "" : "hidden"}>
    <span>${esc(t("위치 확인 취소", "Cancel location check"))}</span></button>`;
}

function travelPositionStatus() {
  const message = travelPositionFeedback?.hash === location.hash ? travelPositionFeedback.message : "";
  return `<p id="travel-position-status" class="ma-travel-position-status" role="status">${esc(message)}</p>`;
}

function setTravelPositionFeedback(message) {
  travelPositionFeedback = message ? { hash: location.hash, message } : null;
  const status = document.getElementById("travel-position-status");
  if (!status) {
    if (message) notify(message);
    return;
  }
  status.textContent = message;
  const pending = pendingTravelPosition?.hash === location.hash;
  const trigger = document.getElementById("travel-position-trigger");
  const cancel = document.getElementById("travel-position-cancel");
  trigger?.setAttribute("aria-disabled", String(pending));
  if (cancel) {
    if (!pending && document.activeElement === cancel) trigger?.focus();
    cancel.hidden = !pending;
  }
}

function cancelTravelPosition() {
  const request = pendingTravelPosition;
  if (request?.hash !== location.hash) return;
  pendingTravelPosition = null;
  setTravelPositionFeedback(t("위치 확인을 취소했어요.", "Location check cancelled."));
  request.onUnavailable?.();
}

function requestTravelPosition(maxAccuracy, fallback, apply, onUnavailable) {
  if (globalThis.majungGuidedPreview) return apply(globalThis.majungGuidedPreview.origin);
  const unavailable = (message) => {
    setTravelPositionFeedback(message + " " + fallback);
    onUnavailable?.();
  };
  if (globalThis.isSecureContext === false || location.protocol === "file:") {
    unavailable(t("휴대폰 위치는 HTTPS 주소에서 사용할 수 있어요.", "Location on a phone requires an HTTPS address."));
    return;
  }
  if (!globalThis.navigator?.geolocation) {
    unavailable(t("이 기기에서 위치를 가져올 수 없어요.", "This device cannot provide your location."));
    return;
  }
  const hash = location.hash;
  if (pendingTravelPosition?.hash === hash) return;
  const request = { hash, onUnavailable };
  pendingTravelPosition = request;
  const finish = () => {
    if (pendingTravelPosition !== request) return false;
    pendingTravelPosition = null;
    return location.hash === hash;
  };
  setTravelPositionFeedback(t("현재 위치를 확인하고 있어요.", "Finding your location…"));
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    if (!finish()) return;
    const point = coordinatePair([coords.latitude, coords.longitude]);
    if (!point || (Number.isFinite(coords.accuracy) && coords.accuracy > maxAccuracy)) {
      unavailable(t("현재 위치를 정확히 확인하기 어려워요.", "Your location is not accurate enough."));
      return;
    }
    setTravelPositionFeedback("");
    apply(point);
  }, (error) => {
    if (!finish()) return;
    unavailable(error?.code === 1
      ? t("위치 권한이 꺼져 있어요. 브라우저 설정에서 허용할 수 있어요.", "Location permission is blocked. You can allow it in your browser settings.")
      : t("현재 위치를 가져오지 못했어요.", "Could not get your location."));
  }, { timeout: 10000, maximumAge: 0, enableHighAccuracy: maxAccuracy <= 250 });
}

function selectedTransitRoute(stop = ui.travelStopId || "") {
  return transitLookup.stop === stop &&
    transitLookup.stopVersion === stopVersion(getItem(state.itinerary, stop))
    ? transitLookup.result?.routes?.[transitLookup.selected] : null;
}

function activeTransitRoute(stop) {
  return Date.now() - transitLookup.checkedAt < 300000 ? selectedTransitRoute(stop) : null;
}

function itineraryDestination(stop) {
  return (stop.place && places[stop.place]?.[0][0]) || nameOf(stop);
}

function plannedTransitStart(stop) {
  const confirmed = state.itinerary.reduce((latest, item) =>
    item.id !== stop.id && isTravelStop(item) && hasTransitArrival(item) && item.transitArrived.date === stop.date &&
    (!latest || item.transitArrived.at > latest.transitArrived.at) ? item : latest, null);
  if (confirmed) return { name: itineraryDestination(confirmed), confirmed: true };
  const previous = previousTransitStop(stop);
  return { name: previous ? itineraryDestination(previous) : state.trip.hotel || "", confirmed: false };
}

function plannedOrigin(stop) {
  return plannedTransitStart(stop).name;
}

function transitDefaults(stop = travelStop()) {
  return stop ? {
    stop: stop.id, from: plannedOrigin(stop), to: itineraryDestination(stop),
    date: stop.date, time: stop.time, buffer: 15, when: "arrive",
  } : {
    stop: "", from: "", to: "",
    date: "", time: "", buffer: 15, when: "now",
  };
}

function currentTransitQuery(stop = travelStop()) {
  return ui.transitQuery?.stop === (stop?.id || "") && ui.transitQuery.stopVersion === stopVersion(stop)
    ? ui.transitQuery : transitDefaults(stop);
}

function transitMapUrl(query, travelmode = "transit") {
  if (!query.to) return "";
  const params = new URLSearchParams({ api: "1", destination: query.to, travelmode });
  if (query.from) params.set("origin", query.from);
  return "https://www.google.com/maps/dir/?" + params;
}

function transitDirections(query, prominent) {
  if (globalThis.majungGuidedPreview) return "";
  const url = transitMapUrl(query);
  const label = prominent ? t("Google 지도에서 길찾기", "Directions in Google Maps")
    : t("Google 지도에서 열기", "Open in Google Maps");
  return `<a class="${prominent ? "primary ma-transit-map-action" : "chip"}" data-external="directions"
    ${url ? `href="${esc(url)}"` : "hidden"} target="_blank" rel="noopener noreferrer">
    ${icon("route")}<span>${esc(label)} ↗</span></a>`;
}

function openStopTransit(id) {
  if (!getItem(state.itinerary, id)) return;
  route("transit", { compare: 1, stop: id });
}

function openManualTransit(from = "", to = "", { gpsAcquiredAt } = {}) {
  cancelTransitLookup();
  clearTransitFollow();
  Object.assign(transitLookup, { result: null, selected: 0, stop: "", stopVersion: "", checkedAt: 0 });
  ui.transitQuery = { ...transitDefaults(null), from, to, stopVersion: "",
    useCurrentLocation: Number.isFinite(gpsAcquiredAt), gpsAcquiredAt };
  transitDraft = null;
  route("transit", { compare: 1, manual: 1 });
}

function resetItineraryPosition() {
  if (itineraryPositionAttempt?.hash !== location.hash) itineraryPositionAttempt = null;
  if (transitDraft?.hash !== location.hash) transitDraft = null;
  if (transitDisclosureHash !== location.hash) {
    transitDisclosureHash = location.hash;
    openTransitDisclosures.clear();
  }
}

function startItineraryTransit() {
  if (globalThis.majungGuidedPreview || !ui.transitCompare || transitFormDraft()) return;
  const stop = travelStop();
  if (!stop || !isTravelStop(stop) || hasTransitArrival(stop)) return;
  const version = stopVersion(stop);
  const sameRoute = transitLookup.stop === stop.id && transitLookup.stopVersion === version;
  if (sameRoute && (transitLookup.request || transitLookup.result || transitFollow.route)) return;
  const query = currentTransitQuery(stop);
  const hash = location.hash;
  const revision = transitEditRevision;
  const current = () => ui.page === "transit" && ui.transitCompare && location.hash === hash &&
    travelStop()?.id === stop.id && stopVersion(travelStop()) === version && transitEditRevision === revision &&
    !transitLookup.request && !transitFormDraft();
  const fallback = () => {
    if (current() && query.from && query.to && query.from !== query.to) {
      return submitTransit({ ...query, when: stopSlot(stop) > transitClock() ? query.when : "now" });
    }
  };
  const key = JSON.stringify([hash, stop.id, version]);
  if (itineraryPositionAttempt?.key === key && itineraryPositionAttempt.pending) return;
  if (itineraryPositionAttempt?.key === key || ui.transitQuery === query || !query.to ||
      stop.date !== itineraryClock().date || !globalThis.navigator?.permissions?.query ||
      !navigator.geolocation || globalThis.isSecureContext === false || location.protocol === "file:") return fallback();
  const attempt = { key, hash, pending: true };
  itineraryPositionAttempt = attempt;
  const ready = (permission) => {
    if (itineraryPositionAttempt !== attempt || !current() || pendingTravelPosition?.hash === hash) {
      attempt.pending = false;
      return;
    }
    if (permission?.state !== "granted") {
      attempt.pending = false;
      return fallback();
    }
    requestTravelPosition(250, t("저장된 장소에서 출발할 수 있어요.", "You can start from a saved place."), (point) => {
      attempt.pending = false;
      if (!current()) return;
      submitTransit({
        ...query, from: point.map((value) => value.toFixed(5)).join(","), when: "now",
        useCurrentLocation: true, gpsAcquiredAt: Date.now(),
      });
    }, () => {
      attempt.pending = false;
      return fallback();
    });
  };
  try {
    return Promise.resolve(navigator.permissions.query({ name: "geolocation" })).then(ready, () => ready(null));
  } catch {
    return ready(null);
  }
}

function transitFormDraft() {
  return transitDraft?.hash === location.hash && transitDraft.query === ui.transitQuery &&
    transitDraft.version === stopVersion(travelStop())
    ? transitDraft.values : null;
}

function cancelTransitLookup() {
  const request = transitLookup.request;
  transitLookup.request = null;
  if (request) request.abort();
}

function rideVehicle(vehicle) {
  if (vehicle === "INTERCITY_BUS") return t("시외·고속버스", "Intercity bus");
  if (["BUS", "TROLLEYBUS"].includes(vehicle)) return t("버스", "Bus");
  if (["SUBWAY", "METRO_RAIL"].includes(vehicle)) return t("지하철", "Subway");
  if (["RAIL", "HEAVY_RAIL", "COMMUTER_TRAIN", "HIGH_SPEED_TRAIN", "LONG_DISTANCE_TRAIN"].includes(vehicle)) return t("기차", "Train");
  if (["TRAM", "LIGHT_RAIL", "MONORAIL"].includes(vehicle)) return t("경전철·트램", "Light rail / tram");
  if (vehicle === "FERRY") return t("여객선", "Ferry");
  return t("대중교통", "Public transit");
}

function isTransitBus(ride) {
  return ["BUS", "TROLLEYBUS", "INTERCITY_BUS"].includes(ride.vehicle);
}

function transitRideLine(ride) {
  const line = ride.line;
  return ["SUBWAY", "METRO_RAIL"].includes(ride.vehicle) && /^\d+$/.test(line)
    ? t(`${line}호선`, `Line ${line}`) : line;
}

function transitStop(label, name, location, at, alternateName, { nameLang = "", alternateLang = "ko" } = {}) {
  const point = coordinatePair(location);
  const time = at && travelTimeLabel(at);
  if (!name && !alternateName && !point && !time) return "";
  const mapUrl = point ? "https://www.google.com/maps/search/?" + new URLSearchParams({ api: "1", query: point.join(",") }) : "";
  const mapLabel = [label, name || alternateName, t("지도에서 보기", "View on map")].filter(Boolean).join(" · ");
  return `<div class="ma-transit-stop-row">
    <div>${label ? `<small>${esc(label)}</small>` : ""}
      ${name ? `<strong${nameLang ? ` lang="${esc(nameLang)}"` : ""} dir="auto">${esc(name)}</strong>` : ""}
      ${alternateName && alternateName !== name ? `<small lang="${esc(alternateLang)}" dir="auto">${esc(alternateName)}</small>` : ""}
      ${time ? `<time datetime="${esc(at)}">${esc(time)}</time>` : ""}</div>
    ${mapUrl ? `<a class="chip" href="${esc(mapUrl)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(mapLabel)}">
      ${icon("pin")}${esc(t("지도", "Map"))}</a>` : ""}
  </div>`;
}

const transitStopSources = {
  seoul_bus: ["https://data.seoul.go.kr/dataList/OA-1095/L/1/datasetView.do", "서울 열린데이터광장", "Seoul Open Data Plaza"],
  seoul_subway: ["https://www.data.go.kr/data/15098251/fileData.do", "서울교통공사 운행시각표", "Seoul Metro timetable"],
};

function transitIntermediateStops(ride, bilingual = state.lang !== "ko") {
  const count = Number.isSafeInteger(ride.stopCount) && ride.stopCount > 0 ? ride.stopCount - 1 : null;
  const countLabel = count === null ? "" : count === 0 ? t("중간 정차 없음", "No stops in between")
    : t("중간 정차", "Stops in between") + " · " + new Intl.NumberFormat(state.lang).format(count) + t("곳", "");
  const source = Object.hasOwn(transitStopSources, ride.stopSource) ? transitStopSources[ride.stopSource] : null;
  const stops = ride.intermediateStops;
  const hasStopList = count > 0 && source && Array.isArray(stops) && stops.length === count &&
    stops.every((stop) => typeof stop?.name === "string" && stop.name.trim());
  const list = hasStopList ? `<ol class="ma-transit-stop-list" aria-label="${esc(t("중간 정차 순서", "Intermediate stops in order"))}">
    ${stops.map(({name, englishName}) => `<li><span lang="ko" dir="auto">${esc(name)}</span>
      ${bilingual && typeof englishName === "string" && englishName.trim() && englishName !== name
        ? `<small lang="en" dir="auto">${esc(englishName)}</small>` : ""}</li>`).join("")}</ol>` : "";
  const confirmed = source && (hasStopList || (count === 0 && ride.fromKorean && ride.toKorean));
  const credit = confirmed ? `<a class="ma-transit-stop-credit" href="${esc(source[0])}" target="_blank" rel="noopener noreferrer">
    ${esc(t("정차 정보", "Stop data"))} · ${esc(t(source[1], source[2]))}</a>` : "";
  const missing = !hasStopList && count !== 0
    ? t("중간 정차 이름은 확인할 수 없어요.", "Intermediate stop names unavailable.") : "";
  return { countLabel, list, credit, missing };
}

function transitRideDetail(ride) {
  const board = transitStop(t("승차", "Board"), ride.from, ride.fromLocation, ride.boardAt, ride.fromKorean);
  const alight = transitStop(t("하차", "Get off"), ride.to, ride.toLocation, ride.alightAt, ride.toKorean);
  const { countLabel, list, credit, missing } = transitIntermediateStops(ride);
  return `<li><strong dir="auto">${esc([rideVehicle(ride.vehicle), ride.line].filter(Boolean).join(" · "))}</strong>
    ${ride.headsign ? `<small dir="auto">${esc(ride.headsign.replace(/\s+방면$/, ""))} · ${esc(t("방면", "Direction"))}</small>` : ""}
    <div class="ma-transit-stops">${board}
      ${countLabel ? `<p class="ma-transit-stop-count">${esc(countLabel)}</p>` : ""}
      ${missing ? `<p class="ma-transit-stop-missing">${esc(missing)}</p>` : ""}${list}${alight}${credit}
    </div></li>`;
}

function transitJourneySteps(route) {
  const { rides, steps } = route;
  const rideSteps = Array.isArray(steps) ? steps.filter((step) => step?.mode === "ride") : [];
  if (!Array.isArray(steps) || rideSteps.length !== rides.length || rideSteps.some((step, index) => step.rideIndex !== index)) {
    return rides.map((_, rideIndex) => ({ mode: "ride", rideIndex }));
  }
  return steps.filter((step) => step?.mode === "ride" || step?.mode === "walk");
}

function transitWalkLabel(index, firstRide, lastRide, guide = false) {
  if (firstRide < 0) return t("도보", "Walk");
  if (index < firstRide) return guide
    ? t("첫 승차 장소까지 걸어가세요", "Walk to the first stop") : t("승차 전 도보", "Before boarding");
  if (index > lastRide) return guide
    ? t("목적지까지 걸어가세요", "Walk to your destination") : t("하차 후 도보", "After getting off");
  return t("환승 도보", "Walk to transfer");
}

function transitStopName(ride, key) {
  const korean = ride?.[key + "Korean"];
  const english = ride?.[key + "English"];
  const preferred = state.lang === "ko" ? korean : state.lang === "en" ? english : "";
  return preferred || ride?.[key] || korean || english;
}

function transitRideStop(ride, key, label, showTime = true) {
  const provided = ride[key];
  const korean = ride[key + "Korean"] || (/\p{Script=Hangul}/u.test(provided || "") ? provided : "");
  const english = ride[key + "English"];
  const alternative = english || provided;
  const name = korean || alternative || t("현장 표지판에서 확인", "Check local signs");
  return transitStop(label, name, null, showTime ? (key === "from" ? ride.boardAt : ride.alightAt) : "",
    korean ? alternative : "", { nameLang: korean ? "ko" : english ? "en" : state.lang,
      alternateLang: english ? "en" : state.lang });
}

function transitKeyStops(rides) {
  if (!rides.length) return "";
  const transfers = rides.slice(0, -1).map((ride, index) => {
    const next = rides[index + 1];
    const nextStop = transitStopName(next, "from");
    const changeStop = nextStop && nextStop !== transitStopName(ride, "to");
    return `<li>${transitRideStop(ride, "to", t("환승 하차", "Transfer at"), false)}
      ${changeStop ? transitRideStop(next, "from", t("다음 타는 곳", "Board next at"), false) : ""}</li>`;
  });
  return `<ol class="ma-transit-key-stops" aria-label="${esc(t("주요 역·정류장", "Key stations and stops"))}">
    <li>${transitRideStop(rides[0], "from", t("타는 곳", "Board at"), false)}</li>
    ${transfers.join("")}
    <li>${transitRideStop(rides.at(-1), "to", t("내리는 곳", "Get off at"), false)}</li>
  </ol>`;
}

function transitWalkInstructions(step) {
  return Array.isArray(step.instructions)
    ? step.instructions.filter((instruction) => typeof instruction === "string" && instruction.trim())
    : typeof step.instruction === "string" && step.instruction.trim() ? [step.instruction] : [];
}

function transitWalkInstructionList(step) {
  const instructions = transitWalkInstructions(step);
  if (!instructions.length) return "";
  return instructions.length === 1 ? `<p dir="auto">${esc(instructions[0])}</p>`
    : `<ol class="ma-transit-walk-directions">${instructions.map((instruction) => `<li dir="auto">${esc(instruction)}</li>`).join("")}</ol>`;
}

function transitMapStart(route, previousRide = null) {
  if (previousRide) return { point: coordinatePair(previousRide.toLocation), label: t("환승 도보 출발점", "Transfer walk start") };
  const query = currentTransitQuery();
  const preview = globalThis.majungGuidedPreview;
  const gps = !preview && query.useCurrentLocation ? coordinatePair(query.from) : null;
  const point = gps || coordinatePair(route.origin);
  const label = preview ? t("예시 출발 위치", "Sample starting location")
    : gps ? t("GPS로 확인한 출발 위치", "Starting location from GPS") : t("출발 지점", "Route start");
  return { point, label };
}

function transitBoardingWalkUrl(route, ride, previousRide = null) {
  if (globalThis.majungGuidedPreview || !ride) return "";
  const to = coordinatePair(ride.fromLocation)?.join(",") || transitStopName(ride, "from");
  return transitMapUrl({ from: transitMapStart(route, previousRide).point?.join(","), to }, "walking");
}

function transitBoardingWalkMap(route, ride, previousRide) {
  const url = transitBoardingWalkUrl(route, ride, previousRide);
  if (!url) return "";
  return `<a class="chip ma-transit-walk-map" href="${esc(url)}" target="_blank" rel="noopener noreferrer">
    ${icon("pin")}<span>${esc(t("도보 길찾기 지도 열기", "Open walking directions"))}</span></a>`;
}

function transitJourneyMap(route, walk = null, ride = null, showFallback = false, followLocation = false) {
  const preview = globalThis.majungGuidedPreview;
  const destination = ride
    ? { point: coordinatePair(ride.fromLocation), label: transitStopName(ride, "from") || t("타는 곳", "Boarding stop") }
    : { point: coordinatePair(route.destination), label: t("목적지", "Destination") };
  const label = walk ? t("승차 지점까지 지도 보기", "Map to the boarding stop")
    : t("전체 경로 지도 보기", "Map of the full route");
  const fallbackUrl = showFallback && !preview ? ride ? transitBoardingWalkUrl(route, ride, walk?.previousRide) : transitMapUrl(currentTransitQuery()) : "";
  return transitInlineMap({ origin: transitMapStart(route, walk?.previousRide), destination,
    polylines: walk ? walk.polylines : ride ? [] : [route.polyline], label,
    preview: Boolean(preview), sampleEmbed: preview?.stationMap, fallbackUrl,
    liveLocation: followLocation && !preview, open: followLocation && transitLiveGuide.enabled,
    caption: preview ? t("서울역 광장 지도 · 예시 출발점 표시", "Seoul Station Plaza · Sample starting point") : "" });
}

function transitBusStopMap(ride) {
  if (globalThis.majungGuidedPreview || !isTransitBus(ride)) return "";
  const from = coordinatePair(ride.fromLocation);
  const to = coordinatePair(ride.toLocation);
  return transitInlineMap({
    origin: { point: from, label: transitStopName(ride, "from") || t("타는 곳", "Boarding stop") },
    destination: { point: to, label: transitStopName(ride, "to") || t("내리는 곳", "Alighting stop") },
    label: t("버스 정류장 지도 보기", "Show bus stops on map"),
    fallbackUrl: from && to ? transitMapUrl({ from: from.join(","), to: to.join(",") }) : "",
  });
}

function transitRouteSteps(route) {
  const steps = transitJourneySteps(route);
  const firstRide = steps.findIndex((step) => step?.mode === "ride");
  const lastRide = steps.findLastIndex((step) => step?.mode === "ride");
  return steps.map((step, index) => {
    if (step.mode === "ride") return transitRideDetail(route.rides[step.rideIndex]);
    const label = transitWalkLabel(index, firstRide, lastRide);
    return `<li><strong>${esc(label)}${Number.isFinite(step.minutes) ? " · " + esc(travelMinutes(step.minutes)) : ""}</strong>
      ${transitWalkInstructionList(step)}</li>`;
  }).join("");
}

function clearTransitFollow() {
  clearTransitLiveGuide();
  transitFollow.route = null;
  transitFollow.index = null;
  transitFollow.arrived = false;
}

function chooseTransitAlternative(index) {
  if (!transitLookup.result?.routes?.[index]) return false;
  if (index !== transitLookup.selected) clearTransitFollow();
  transitLookup.selected = index;
  return true;
}

function transitFollowSteps(route) {
  const steps = transitJourneySteps(route);
  const firstRide = steps.findIndex((step) => step.mode === "ride");
  const lastRide = steps.findLastIndex((step) => step.mode === "ride");
  return steps.flatMap((step, index) => {
    if (step.mode === "walk") {
      const next = steps[index + 1];
      const boardingRide = next?.mode === "ride" ? route.rides[next.rideIndex] : null;
      const previous = boardingRide && index > firstRide ? steps.slice(0, index).findLast((item) => item.mode === "ride") : null;
      const pickup = index < firstRide ? transitStopName(boardingRide, "from") : "";
      return [{ ...step, boardingRide, previousRide: previous ? route.rides[previous.rideIndex] : null,
        title: pickup ? t(`${pickup}까지 걸어가세요`, `Walk to ${pickup}`)
        : transitWalkLabel(index, firstRide, lastRide, true) }];
    }
    const ride = route.rides[step.rideIndex];
    return [{ mode: "board", ride, title: step.rideIndex
      ? t("다음 노선으로 갈아타세요", "Board your next service")
      : t("여기에서 타세요", "Board here") },
    { mode: "alight", ride, transfer: step.rideIndex < route.rides.length - 1,
      title: t("여기에서 내리세요", "Get off here") }];
  });
}

function transitStepUsesLiveLocation(step) {
  return !globalThis.majungGuidedPreview && Boolean(step?.boardingRide);
}

function transitLocationStatusText() {
  return {
    waiting: t("GPS 위치를 확인하고 있어요.", "Finding your GPS location…"),
    tracking: t("GPS 위치를 갱신하고 있어요.", "Updating your GPS location."),
    inaccurate: t("GPS 오차가 커요. 타는 곳을 직접 확인하고 다음 버튼을 누르세요.", "GPS is imprecise. Check the stop and use the next button."),
    denied: t("위치 권한이 꺼져 있어요. 버튼으로 안내를 이어갈 수 있어요.", "Location permission is blocked. You can continue with the buttons."),
    unavailable: t("GPS 위치를 가져오지 못했어요. 버튼으로 안내를 이어갈 수 있어요.", "GPS location is unavailable. You can continue with the buttons."),
    unsupported: t("이 브라우저에서 GPS 추적을 사용할 수 없어요.", "GPS tracking is unavailable in this browser."),
    off: t("GPS 추적이 꺼져 있어요.", "GPS tracking is off."),
  }[transitLiveGuide.status];
}

function transitLocationButtonText() {
  return transitLiveGuide.enabled ? t("GPS 추적 끄기", "Stop GPS tracking") : t("GPS 추적 켜기", "Start GPS tracking");
}

function refreshTransitLocationStatus(status) {
  transitLiveGuide.status = status;
  const message = shell.querySelector?.("[data-transit-live-status]");
  if (message) message.textContent = transitLocationStatusText();
  const control = shell.querySelector?.('[data-action="transit-follow/location"] span');
  if (control) control.textContent = transitLocationButtonText();
}

function stopTransitLiveWatch() {
  transitLiveLocation.stop();
  transitLiveGuide.watching = false;
  updateTransitMapLocation(null);
}

function clearTransitLiveGuide() {
  stopTransitLiveWatch();
  Object.assign(transitLiveGuide, { hash: null, enabled: false, status: "off" });
}

function transitLiveGuideIsCurrent(route) {
  return ui.transitCompare && location.hash === transitLiveGuide.hash && transitFollow.route === route &&
    selectedTransitRoute() === route && !transitFormDraft();
}

function syncTransitLiveGuide(route = transitFollow.route, step = route ? transitFollowSteps(route)[transitFollow.index] : null) {
  if (!route || !transitLiveGuide.enabled || !transitLiveGuideIsCurrent(route) ||
      !transitStepUsesLiveLocation(step) || document.hidden) {
    if (transitLiveGuide.watching) stopTransitLiveWatch();
    return;
  }
  if (globalThis.isSecureContext === false || location.protocol === "file:") {
    transitLiveGuide.enabled = false;
    refreshTransitLocationStatus("unsupported");
    return;
  }
  const target = coordinatePair(step?.boardingRide?.fromLocation);
  if (transitLiveGuide.watching) {
    transitLiveLocation.setTarget(target);
    return;
  }
  const started = transitLiveLocation.start({ target,
    onPosition({ point }) {
      if (transitLiveGuideIsCurrent(route) && !document.hidden) updateTransitMapLocation(point);
    },
    onArrival() {
      if (!transitLiveGuideIsCurrent(route) || !transitLiveGuide.enabled || document.hidden) return;
      const currentStep = transitFollowSteps(route)[transitFollow.index];
      if (currentStep?.boardingRide) changeTransitFollow("next", { automatic: true });
    },
    onStatus(status) {
      if (!transitLiveGuideIsCurrent(route)) return;
      if (status === "denied" || status === "unsupported") {
        transitLiveGuide.enabled = false;
        stopTransitLiveWatch();
      } else if (status === "unavailable") {
        updateTransitMapLocation(null);
      }
      refreshTransitLocationStatus(status);
    },
  });
  transitLiveGuide.watching = started;
  if (!started) {
    transitLiveGuide.enabled = false;
    refreshTransitLocationStatus(transitLiveGuide.status);
  }
}

function transitFollowRide(ride, mode, transfer) {
  const boarding = mode === "board";
  const key = boarding ? "from" : "to";
  const label = boarding ? t("타는 곳", "Board at") : transfer
    ? t("환승 하차", "Get off to transfer") : t("내리는 곳", "Get off at");
  const line = [rideVehicle(ride.vehicle), transitRideLine(ride)].filter(Boolean).join(" · ");
  return `<p class="ma-transit-follow-line" dir="auto">${esc(line)}</p>
    <div class="ma-transit-primary-stop">${transitRideStop(ride, key, label)}</div>
    ${boarding && ride.headsign ? `<p dir="auto">${esc(ride.headsign.replace(/\s+방면$/, ""))} · ${esc(t("방면", "Direction"))}</p>` : ""}
    ${boarding && transitStopName(ride, "to") ? `<div class="ma-transit-next-stop">${transitRideStop(ride, "to", t("내리는 곳", "Get off at"), false)}</div>` : ""}`;
}

function transitFollowStopOrder(ride) {
  const { countLabel, list, credit, missing } = transitIntermediateStops(ride, true);
  return `<section class="ma-transit-follow-stops" aria-label="${esc(t("정차 순서", "Stop order"))}">
    <p>${esc([countLabel, missing].filter(Boolean).join(" · "))}</p>${list}${credit}</section>`;
}

function transitRouteStopOrder(route) {
  if (!route.rides.length) return "";
  return `<section class="ma-transit-route-stop-order" aria-labelledby="transit-stop-order-heading">
    <h3 id="transit-stop-order-heading">${esc(t("정차 순서", "Stop order"))}</h3>
    ${route.rides.map((ride) => `<article class="ma-transit-route-stop-group">
      <strong dir="auto">${esc([rideVehicle(ride.vehicle), transitRideLine(ride)].filter(Boolean).join(" · "))}</strong>
      ${transitRideStop(ride, "from", t("타는 곳", "Board at"), false)}
      ${transitFollowStopOrder(ride)}
      ${transitRideStop(ride, "to", t("내리는 곳", "Get off at"), false)}
    </article>`).join("")}</section>`;
}

function transitFollowPanel(route) {
  if (transitFollow.route !== route) return `<div class="ma-transit-follow-entry">
    ${button("transit-follow/start", t("이 경로로 이동", "Use this route"), "primary", "route")}
  </div>`;
  const steps = transitFollowSteps(route);
  const index = transitFollow.index;
  const arrivalAction = transitArrivalAction();
  const arrived = !arrivalAction;
  const canGuide = steps.length > 0 && !arrived;
  const arrivalControl = arrivalAction
    ? button(arrivalAction, t("도착했어요", "I’ve arrived"), index === null && canGuide ? "light" : "primary")
    : button("go/home", pair(pages.home), "primary");
  if (index === null) return `<section class="ma-transit-confirmed" aria-labelledby="transit-follow-heading">
    <h2 id="transit-follow-heading" tabindex="-1">${esc(arrived ? t("도착했어요", "Arrived") : t("선택한 경로", "Route chosen"))}</h2>
    ${transitRouteOverview(route, [route])}
    ${canGuide && steps.some(transitStepUsesLiveLocation) ? `<p class="ma-transit-gps-hint">${esc(t(
      "위치를 허용하면 이 화면을 볼 때 승차 지점 근처에서 안내가 바뀌어요.",
      "Allow location to advance the guide near the boarding stop while this screen is open."))}</p>` : ""}
    <div class="ma-transit-follow-actions">
    ${canGuide ? button("transit-follow/steps", t("단계별 길 안내", "Step-by-step directions"), "primary", "route") : ""}
    ${arrivalControl}</div>
  </section>`;
  const step = steps[index];
  const stale = !activeTransitRoute();
  const title = step?.title || t("이동 단계를 마쳤어요", "Journey steps complete");
  const advance = step?.mode === "board" ? t("탔어요", "I boarded") : step?.mode === "alight"
    ? t("내렸어요", "I got off") : step?.boardingRide ? t("타는 곳에 도착했어요", "I’m at the stop")
      : t("도보 구간을 마쳤어요", "Finished walking");
  const number = new Intl.NumberFormat(state.lang);
  const useLocation = transitStepUsesLiveLocation(step);
  return `<section class="ma-transit-follow" aria-labelledby="transit-follow-heading">
    <p class="ma-transit-follow-progress">${esc(t("이동 안내", "Route guide"))} ·
      ${esc(number.format(Math.min(index + 1, steps.length)) + " / " + number.format(steps.length))}</p>
    <h2 id="transit-follow-heading" tabindex="-1">${esc(title)}</h2>
    ${step?.ride ? transitFollowRide(step.ride, step.mode, step.transfer) : ""}
    ${step?.mode === "walk" ? `${Number.isFinite(step.minutes) ? `<p>${esc(t("도보", "Walk") + " " + travelMinutes(step.minutes))}</p>` : ""}
      ${transitWalkInstructionList(step)}` : ""}
    ${useLocation ? `<p class="ma-transit-gps-hint" data-transit-live-status role="status">${esc(transitLocationStatusText())}</p>` : ""}
    ${stale ? `<p class="ma-travel-source">${esc(t("출발 전에 조회한 경로예요. 운행 변경은 지도에서 확인하세요.", "These steps use the route you started. Check Maps for service changes."))}</p>` : ""}
    <div class="actions ma-transit-follow-actions">
      ${step ? button("transit-follow/next", advance, "primary") : ""}
      ${step ? "" : arrivalControl}
    </div>
    ${step?.boardingRide ? transitJourneyMap(route, step, step.boardingRide, false, useLocation) : ""}
    ${step?.ride ? transitFollowStopOrder(step.ride) : ""}
    ${step?.ride ? transitBusStopMap(step.ride) : ""}
    ${step?.boardingRide ? transitBoardingWalkMap(route, step.boardingRide, step.previousRide) : ""}
    <div class="actions ma-transit-follow-actions">
      ${useLocation ? button("transit-follow/location", transitLocationButtonText(), "light") : ""}
      ${index > 0 ? button("transit-follow/back", t("이전 단계", "Previous step"), "light") : ""}
      ${step ? button("transit-follow/end", t("선택한 경로", "Route summary"), "light") : ""}
    </div>
  </section>`;
}

function transitAtPlannedDestination(stop = travelStop()) {
  return !!stop && currentTransitQuery(stop).to === itineraryDestination(stop);
}

function transitDestinationOffersMenu() {
  const stop = travelStop();
  return isFoodTransitDestination(transitAtPlannedDestination(stop) ? stop : null, currentTransitQuery().to);
}

function transitArrivalAction() {
  if (transitFollow.route && transitFollow.route === selectedTransitRoute() && transitFollow.arrived) return "";
  const stop = travelStop();
  if (transitAtPlannedDestination(stop)) return hasTransitArrival(stop) ? "" : "transit-follow/arrive";
  return transitDestinationOffersMenu() ? "transit-follow/arrive-menu" : "transit-follow/arrive";
}

function transitArrivalStop() {
  const stop = travelStop();
  return stop && isTravelStop(stop) && !hasTransitArrival(stop) && transitAtPlannedDestination(stop) ? stop : null;
}

function openTransitMenu() {
  if (transitFollow.route) {
    transitFollow.arrived = true;
    transitFollow.index = null;
  }
  route("scan", { mode: "menu", from: "transit", ...(ui.travelStopId ? { stop: ui.travelStopId } : { manual: 1 }) });
}

async function confirmTransitArrival(journey) {
  const stop = transitArrivalStop();
  const offersMenu = transitDestinationOffersMenu();
  const canArrive = () => {
    if (journey) return !transitFollow.arrived && transitFollow.route === journey && selectedTransitRoute() === journey &&
      (transitFollow.index === null || transitFollow.index >= transitFollowSteps(journey).length);
    const trip = currentTransitQuery();
    return !!trip.from && trip.from === trip.to;
  };
  if (!stop) {
    if (!canArrive()) return;
    if (offersMenu && !transitAtPlannedDestination()) openTransitMenu();
    else {
      if (journey) {
        transitFollow.arrived = true;
        transitFollow.index = null;
      }
      route("home");
    }
    return;
  }
  const attendance = transitAttendanceKey(stop);
  const hash = location.hash;
  const result = await withPlannerWriteLock(() => {
    const conflict = plannerStorageConflict();
    if (conflict) return { ok: false, message: conflict };
    if (location.hash !== hash || ui.page !== "transit" || transitArrivalStop() !== stop ||
        transitAttendanceKey(stop) !== attendance || !canArrive()) return { ok: false };
    const previous = stop.transitArrived;
    stop.transitArrived = { key: attendance, date: itineraryClock().date, at: Date.now() };
    if (!persist()) {
      if (previous) stop.transitArrived = previous;
      else delete stop.transitArrived;
      return { ok: false };
    }
    return { ok: true };
  });
  if (!result.ok) {
    if (result.message) notify(result.message);
    return;
  }
  clearTransitFollow();
  if (location.hash === hash) {
    openTransitDisclosures.clear();
    route("home");
  }
  notify(t("도착을 기록했어요.", "Arrival marked."));
}

function changeTransitFollow(action, { automatic = false } = {}) {
  if (ui.page !== "transit") return;
  const route = action === "start" ? activeTransitRoute() : selectedTransitRoute();
  if (action === "arrive" || (action === "arrive-menu" && transitDestinationOffersMenu()))
    return confirmTransitArrival(transitFollow.route);
  if (!route) return;
  const focusWasInGuide = shell.querySelector?.(".ma-transit-follow")?.contains?.(document.activeElement);
  if (action === "start") {
    clearTransitLiveGuide();
    transitFollow.route = route;
    transitFollow.index = null;
    transitFollow.arrived = false;
    openTransitDisclosures.delete("alternatives");
    openTransitDisclosures.delete("tools");
    ui.transitWeatherOpen = false;
  } else {
    if (transitFollow.route !== route) return;
    const steps = transitFollowSteps(route);
    if (action === "location") {
      if (!transitStepUsesLiveLocation(steps[transitFollow.index])) return;
      transitLiveGuide.enabled = !transitLiveGuide.enabled;
      if (transitLiveGuide.enabled) {
        transitLiveGuide.hash = location.hash;
        syncTransitLiveGuide(route, steps[transitFollow.index]);
        shell.querySelector?.(".ma-transit-follow [data-transit-map]")?.setAttribute("open", "");
      } else {
        stopTransitLiveWatch();
        refreshTransitLocationStatus("off");
      }
      return;
    }
    if (action === "end") {
      clearTransitLiveGuide();
      transitFollow.index = null;
    }
    if (action === "steps" && steps.length) {
      clearTransitLiveGuide();
      transitFollow.index = 0;
      if (steps.some(transitStepUsesLiveLocation)) {
        transitLiveGuide.hash = location.hash;
        transitLiveGuide.enabled = true;
      }
    }
    if (Number.isInteger(transitFollow.index)) {
      if (action === "back") transitFollow.index = Math.max(0, transitFollow.index - 1);
      if (action === "next") transitFollow.index = Math.min(steps.length, transitFollow.index + 1);
    }
  }
  render();
  const focus = shell.querySelector?.("#transit-follow-heading") ||
    shell.querySelector?.('[data-action="transit-follow/start"]') ||
    shell.querySelector?.('form[data-form="transit"] button[type="submit"]');
  if (automatic) {
    if (focusWasInGuide) focus?.focus({ preventScroll: true });
    notify(t("승차 지점 근처예요. 승차 안내를 확인하세요.", "Near the boarding stop. Check the boarding instructions."));
  } else focus?.focus();
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopTransitLiveWatch();
  else syncTransitLiveGuide();
});
window.addEventListener("pagehide", stopTransitLiveWatch);
window.addEventListener("pageshow", () => syncTransitLiveGuide());

function transitRouteDetail(route) {
  const departure = route.departure && travelTimeLabel(route.departure);
  const warnings = Array.isArray(route.warnings) ? route.warnings.filter((warning) => typeof warning === "string") : [];
  const operators = Array.isArray(route.operators) ? route.operators.filter((operator) => typeof operator === "string") : [];
  const steps = transitRouteSteps(route);
  return `<section class="ma-travel-route-detail" aria-live="polite">
    ${departure ? `<div class="ma-travel-highlight"><div><small>${esc(t("출발 권장", "Suggested departure"))}</small>
      <strong class="ma-travel-clock">${esc(departure)}</strong></div>
      <small>${esc(t("한국 시간", "Korea time"))}</small></div>` : ""}
    ${!route.timed && departure ? note(t("소요 시간을 바탕으로 계산했어요. 세부 출발 시각은 지도에서 확인하세요.", "Calculated from the trip duration. Verify exact times in Maps.")) : ""}
    ${route.rides.length ? `<div class="actions ma-travel-links"><a class="chip" href="#card">${icon("card")}${esc(t("승차 전 티머니 사용법", "How to pay before boarding"))}</a></div>` : ""}
    ${steps ? `<ol class="ma-travel-rides">${steps}</ol>` : ""}
    <p>${Number.isFinite(route.fareKrw) ? esc(t("예상 교통비", "Estimated fare") + " · " + money(route.fareKrw)) : esc(t("제공된 요금 정보 없음", "No fare provided"))}</p>
    ${operators.length ? `<p dir="auto">${esc(t("운영사", "Operators") + " · " + operators.join(" · "))}</p>` : ""}
    ${warnings.map((warning) => note(warning)).join("")}
    ${globalThis.majungGuidedPreview
      ? `<p class="ma-travel-source">${esc(t("예시 경로", "Sample routes"))}</p>`
      : '<p class="ma-travel-source ma-google-attribution" translate="no">Google Maps</p>'}
  </section>`;
}

function transitArrivalLabel(timestamp) {
  const date = currentTransitQuery().date || itineraryClock().date;
  return travelTimeLabel(timestamp, typeof timestamp !== "string" || timestamp.slice(0, 10) !== date);
}

function transitModes(route) {
  const modes = route.rides.map((ride) => rideVehicle(ride.vehicle));
  return modes.filter((mode, index) => mode !== modes[index - 1]).join(" → ");
}

function transitRouteOverview(route, alternatives) {
  const arrival = transitArrivalLabel(route.arrival);
  const timing = [t("예상 이동", "Estimated travel time") + " " + travelMinutes(route.minutes),
    Number.isFinite(route.walkMinutes) ? t("도보", "Walk") + " " + travelMinutes(route.walkMinutes) : "",
    arrival ? t("도착", "Arrive") + " " + arrival : ""].filter(Boolean).join(" · ");
  const ride = route.rides[0];
  const pickup = transitStopName(ride, "from");
  const vehicle = ride && rideVehicle(ride.vehicle);
  const line = ride && transitRideLine(ride);
  const title = ride ? [route.rides.length > 1 ? t("첫 탑승", "First ride") : "", vehicle, line]
    .filter(Boolean).join(" · ") : t("도보 이동", "Walking route");
  const firstStep = transitJourneySteps(route)[0];
  const walkToBoard = ride && firstStep?.mode === "walk";
  const approachTitle = pickup ? t(`먼저 ${pickup}까지 걷기`, `First: walk to ${pickup}`)
    : t("먼저 타는 곳까지 걷기", "First: walk to the boarding stop");
  const firstInstruction = walkToBoard ? transitWalkInstructions(firstStep)[0] : "";
  const onward = route.rides.length > 1 ? transitModes(route) : "";
  const planned = transitArrivalStop();
  const expected = Date.parse(route.arrival);
  const late = planned && Math.ceil((expected - Date.parse(stopSlot(planned) + ":00+09:00")) / 60000);
  const earlier = late > 0 ? alternatives.reduce((best, item, index) => {
    const at = Date.parse(item.arrival);
    return at < best.at ? { at, index } : best;
  }, { at: expected, index: -1 }) : { index: -1 };
  return `<div class="ma-transit-overview" aria-live="polite">
    <div class="ma-transit-route-glance">
      ${walkToBoard ? `<div class="ma-transit-walk-preview">
        <strong dir="auto">${esc(approachTitle)}${Number.isFinite(firstStep.minutes) ? ` · ${esc(travelMinutes(firstStep.minutes))}` : ""}</strong>
        ${firstInstruction ? `<span dir="auto">${esc(firstInstruction)}</span>` : transitBoardingWalkMap(route, ride)}
        ${transitJourneyMap(route, firstStep, ride, Boolean(firstInstruction))}
      </div>` : ""}
      <strong class="ma-transit-route-vehicle" dir="auto">${esc(title)}</strong>
      ${transitKeyStops(route.rides)}
      ${onward && onward !== vehicle ? `<span>${esc(onward)}</span>` : ""}
      <span class="ma-transit-route-timing">${esc(timing)}</span>
      ${!walkToBoard && (!ride || route.rides.some(isTransitBus)) ? transitJourneyMap(route, null, null, true) : ""}
    </div>
    ${late > 0 ? note(t("일정 시작보다 약 ", "Expected to arrive about ") + travelMinutes(late) +
      t(" 늦게 도착할 수 있어요.", " after the scheduled start.")) : ""}
    ${earlier.index >= 0 ? button("transit-option/" + earlier.index, t("가장 빨리 도착하는 경로", "Earliest arrival route"), "chip", "route") : ""}
  </div>`;
}

function transitRouteComparison(routes) {
  if (routes.length < 2) return "";
  const fastest = Math.min(...routes.map((row) => row.minutes));
  const walks = routes.map((row) => row.walkMinutes).filter(Number.isFinite);
  const leastWalking = Math.min(...walks);
  const stop = transitArrivalStop();
  const scheduledAt = stop && Date.parse(stopSlot(stop) + ":00+09:00");
  return `<details class="ma-transit-route-options" id="transit-route-options" data-transit-disclosure="alternatives"
    ${openTransitDisclosures.has("alternatives") ? "open" : ""}>
    <summary>${esc(t("이전 화면", "Back to route"))}</summary>
    <form data-transit-compare-form>
      <fieldset class="ma-travel-choices ma-transit-options">
        <legend>${esc(t("이용할 경로 고르기", "Choose a route"))}</legend>
        ${routes.map((row, index) => {
          const arrival = transitArrivalLabel(row.arrival);
          const afterSchedule = scheduledAt && Date.parse(row.arrival) > scheduledAt;
          const label = row.walkMinutes === leastWalking && walks.some((minutes) => minutes > leastWalking)
            ? t("덜 걷기", "Least walking") : row.minutes === fastest ? t("가장 빠름", "Fastest")
              : index === 0 ? t("추천 경로", "Recommended") : t("대안 경로", "Alternative");
          const summary = [transitModes(row), Number.isFinite(row.walkMinutes) ? t("도보", "Walk") + " " + travelMinutes(row.walkMinutes) : "",
            arrival ? t("도착", "Arrive") + " " + arrival : ""].filter(Boolean).join(" · ");
          return `<label>
          <input type="radio" name="route" value="${index}" ${index === transitLookup.selected ? "checked" : ""}>
          <b>${esc(label)}</b>
          <strong>${esc(travelMinutes(row.minutes))}</strong>
          ${summary ? `<small>${esc(summary)}</small>` : ""}
          ${afterSchedule ? `<small>${esc(t("일정 시작 이후 도착", "Arrives after your scheduled start"))}</small>` : ""}
        </label>`;
        }).join("")}
      </fieldset>
      <button type="submit" class="primary">${esc(t("이 경로로 이동", "Use this route"))}</button>
    </form>
  </details>`;
}

function transitResults() {
  if (transitLookup.stop !== (ui.travelStopId || "")) return "";
  if (transitLookup.request)
    return `<div class="ma-travel-feedback"><p role="status">${esc(t("경로를 찾는 중이에요.", "Finding routes…"))}</p>
      ${button("transit-cancel", t("조회 취소", "Cancel search"), "chip")}</div>`;
  const result = transitLookup.result;
  if (!result) return "";
  if (result.status !== "ok") {
    const fallback = {
      outside_window: t("설정한 도착 시각으로 조회할 수 없어요. 날짜와 시간을 확인하세요.", "This arrival time is outside the route search window."),
      unconfigured: t("앱 안의 경로 서비스가 연결되지 않았어요.", "In-app routing is unavailable here."),
      no_route: t("표시할 대중교통 경로가 없어요. 출발지나 목적지를 확인하세요.", "No public transit route was returned. Check the origin and destination."),
      cancelled: t("경로 조회를 취소했어요.", "Route search cancelled."),
    };
    const service = result.reason === "credentials" ? fallback.unconfigured : result.reason === "rate_limit"
      ? t("경로 서비스가 잠시 바빠요. 잠시 뒤 다시 조회하거나 Google 지도에서 확인하세요.", "The route service is busy. Try later or check Google Maps.") : "";
    const stop = transitArrivalStop();
    const showLeaveNow = result.status === "no_route" && stop?.date === itineraryClock().date && currentTransitQuery().when === "arrive";
    const retry = ["unavailable", "cancelled"].includes(result.status) && result.reason !== "credentials";
    return note(fallback[result.status] || service || t("경로를 가져오지 못했어요. 다시 조회하거나 Google 지도에서 확인하세요.", "Could not load routes. Try again or check Google Maps.")) +
      (showLeaveNow ? button("transit-leave-now", t("지금 출발하는 경로 확인", "Find routes leaving now"), "chip", "route") : "") +
      (retry ? button("transit-refresh", t("경로 다시 조회", "Refresh routes"), "chip", "route") : "");
  }
  const selected = selectedTransitRoute();
  const route = activeTransitRoute() || (transitFollow.route === selected ? selected : null);
  if (!route) return note(t("조회한 경로가 오래됐어요. 출발 전에 다시 조회하세요.", "Refresh the route before leaving.")) +
    button("transit-refresh", t("경로 다시 조회", "Refresh routes"), "chip", "route");
  const guide = transitFollowPanel(route);
  const following = transitFollow.route === route;
  const showStopOrder = !following || (transitFollow.index === null && !transitFollow.arrived);
  return `<div class="ma-transit-recommendation">
    ${following ? guide : transitRouteOverview(route, result.routes) + guide}
    ${showStopOrder ? transitRouteStopOrder(route) : ""}
    ${state.stepfree ? note(t("엘리베이터 운행 상태는 확인되지 않았어요.", "Lift status not verified")) : ""}
    </div>
    ${activeTransitRoute() ? transitRouteComparison(result.routes) : ""}`;
}

function transitResultDetails(route) {
  if (!route) return "";
  return `<details class="ma-transit-route-options ma-transit-details" data-transit-disclosure="route-details" ${openTransitDisclosures.has("route-details") ? "open" : ""}>
    <summary>${esc(t("경로 자세히", "Route details"))}</summary>
    ${transitRouteDetail(route)}
    <p class="ma-travel-source">${esc(t("경로 조회", "Route checked"))} ·
      ${esc(travelTimeLabel(new Date(transitLookup.checkedAt).toISOString()))}</p></details>`;
}

function transportGuideView() {
  const mode = transport[ui.mode];
  const query = ui.legacyTransitQuery;
  const journey = query || transitDefaults(null);
  const directions = query && ui.mode < 3
    ? external("directions", transitMapUrl(query, ui.mode === 2 ? "driving" : "transit"),
      t("Google 지도에서 경로 확인", "Check route in Google Maps")) : "";
  return `<div class="choices" role="group" aria-label="${esc(t("교통수단", "Transport modes"))}">
      ${transport.map((item, index) => `<button type="button" data-action="mode/${index}"
        class="${index === ui.mode ? "active" : ""}" aria-pressed="${index === ui.mode}">
        ${icon(item[2])}<span>${esc(pair(item))}</span></button>`).join("")}
    </div>` + panel(pair(mode),
      `<h3>${esc(t(mode[3], mode[4]))}</h3><p>${esc(t(mode[5], mode[6]))}</p>
      <p>${esc(t("숙소", "Hotel"))} · ${esc(state.trip.hotel || t("주소 미입력", "Address not entered"))}</p>` +
      `<details class="ma-transit-place-picker"><summary>${esc(t("주소를 직접 검색", "Search addresses manually"))}</summary>` +
      form("transit",
        field("from", t("출발지", "From"), "text", journey.from, "required") +
        field("to", t("목적지", "Destination"), "text", journey.to, "required"),
        t("이 구간 선택", "Use this route")) + "</details>" +
      (query?.from ? pill(journey.from + " → " + journey.to) : "") +
      note(state.stepfree
        ? t("계단 회피 설정 중 · 역무원에게 엘리베이터 동선을 확인하세요.", "Step-free preference on · Ask station staff about lift access.")
        : t("실시간 운행과 잔여석은 운영사에서 확인하세요.", "Check live service and seats with the operator.")) +
      `<div class="actions">
        ${linkPage("access", "chip")}
        ${button("phrase/" + (ui.mode === 2 ? 2 : 3), t("현장 대화 카드", "Show Korean card"), "chip")}
        ${linkPage("map", "chip")}${linkPage("trip", "chip")}${directions}
        ${external("operator", mode[7], t("운영사에서 확인", "Open operator"))}
        <a class="chip" href="#transit?compare=1">${esc(t("내 일정 경로 비교", "Compare itinerary routes"))}</a>
      </div>`);
}

const transitLandmarks = [
  ["인천국제공항 제1여객터미널", "Incheon Airport Terminal 1"],
  ["인천국제공항 제2여객터미널", "Incheon Airport Terminal 2"],
  ["김포공항 국내선 터미널", "Gimpo Airport domestic terminal"],
  ["김포공항 국제선 터미널", "Gimpo Airport international terminal"],
  ["서울역", "Seoul Station"], ["홍대입구역", "Hongik University Station"],
  ["명동역", "Myeongdong Station"], places.palace[0], places.market[0],
  ["국립중앙박물관", "National Museum of Korea"],
];

function transitPlaceLabel([korean, english]) {
  const localized = t(korean, english);
  return localized === korean ? korean : localized + " · " + korean;
}

function transitPlaces(stop) {
  const previous = stop && plannedOrigin(stop);
  const labels = [
    ...(previous ? [[previous, previous]] : []),
    ...(state.trip.hotel ? [[state.trip.hotel, state.trip.hotel]] : []),
    ...state.saved.map((id) => places[id]?.[0]).filter(Boolean), ...transitLandmarks,
  ];
  const unique = new Map();
  for (const label of labels) {
    if (!unique.has(label[0])) unique.set(label[0], label);
  }
  return unique;
}

function transitQuickChoices(trip, stop, stops, placesByName) {
  if (trip.from && trip.to) return "";
  const pick = trip.to ? "from" : "to";
  const candidates = pick === "from"
    ? [stop && plannedOrigin(stop), state.trip.hotel, "서울역", "홍대입구역", "명동역"]
    : [...state.saved.map((id) => places[id]?.[0][0]), "경복궁", "광장시장", "국립중앙박물관", "서울역"];
  const names = [...new Set(candidates)].filter((name) => placesByName.has(name) && name !== trip.to).slice(0, 4);
  return `<div class="ma-transit-quick-choices">
    ${!trip.to && stops.length ? `<div role="group" aria-label="${esc(t("내 일정에서 목적지 선택", "Destination from your itinerary"))}">
      ${stops.slice(0, 3).map((item) =>
        button("journeystop/" + item.id, item.time + " · " + nameOf(item), "chip", "route")).join("")}</div>` : ""}
    <div role="group" aria-label="${esc(pick === "from" ? t("출발지 바로 선택", "Quick origin choices") : t("목적지 바로 선택", "Quick destination choices"))}">
      ${names.map((name) => `<button type="button" class="chip" data-transit-place-choice="${pick}" value="${esc(name)}">${esc(transitPlaceLabel(placesByName.get(name)))}</button>`).join("")}
    </div>
  </div>`;
}

function transitQuickControls(stop, context, options, trip, showGps) {
  const controls = `<div class="ma-transit-quick-controls">
    ${context}
    <div class="ma-transit-quick-picks">
      <label>${esc(t("출발지 선택", "Choose a starting point"))}<select data-transit-quick-pick="from"><option value="">${esc(t("역·공항·숙소·저장한 장소", "Station, airport, your hotel or saved place"))}</option>${options}</select></label>
      ${!stop ? `<label>${esc(t("목적지 선택", "Choose a destination"))}<select data-transit-quick-pick="to"><option value="">${esc(t("저장한 장소·주요 역 선택", "Saved places and major stations"))}</option>${options}</select></label>` : ""}
    </div></div>`;
  return `<details class="ma-transit-place-picker" data-transit-disclosure="places" ${openTransitDisclosures.has("places") ? "open" : ""}>
    <summary>${esc(trip.from && trip.to ? t("출발지·목적지 변경", "Change origin or destination")
      : t("다른 장소 고르기", "Choose another place"))}</summary>
    ${showGps ? transitLocationControl() : ""}
    ${controls}</details>`;
}

function transitLocationControl(primary = false) {
  const preview = globalThis.majungGuidedPreview;
  const label = preview ? t("예시 위치 사용", "Use demo location") : t("현재 위치를 출발지로", "Use my location as origin");
  return `<div class="ma-transit-location-card">
    <div class="actions ma-travel-links ma-transit-gps">
      ${travelPositionButtons("transit-location", label, primary ? "primary" : "chip")}
    </div>${preview ? "" : `<small>${esc(t("허용한 출발 좌표는 Google 경로 조회에 쓰여요.", "If you allow it, your origin coordinates are sent to Google for routes."))}</small>`}
    ${travelPositionStatus()}
  </div>`;
}

function transitFormFields(trip, options) {
  const when = trip.when || (trip.date && trip.time ? "arrive" : "now");
  const plannedLabel = transitLandmarks.find(([korean]) => korean === trip.to);
  const destinationNote = state.lang !== "ko" && plannedLabel && plannedLabel[0] !== plannedLabel[1]
    ? `<small data-transit-place-note>${esc(transitPlaceLabel(plannedLabel))}</small>` : "";
  const inputAttributes = 'required maxlength="120" autocomplete="off" list="ma-transit-landmarks"';
  const located = trip.useCurrentLocation && Number.isFinite(trip.gpsAcquiredAt)
    ? ` data-located-origin="${esc(trip.from)}" data-located-at="${trip.gpsAcquiredAt}"` : "";
  return `<div class="ma-transit-places">
      <div>${field("to", t("목적지", "Destination"), "text", trip.to, inputAttributes)}${destinationNote}</div>
      ${field("from", t("출발지", "From"), "text", trip.from, inputAttributes + located)}
      <datalist id="ma-transit-landmarks">${options}</datalist>
    </div>
    ${opts("when", t("출발·도착 기준", "When to travel"), [
      ["now", t("지금 출발", "Leave now")], ["arrive", t("도착 시각 지정", "Arrive by")],
    ], when)}
    <fieldset class="ma-transit-schedule" data-transit-schedule ${when !== "arrive" ? "hidden disabled" : ""}>
      <legend>${esc(t("한국 시간", "Korea time"))}</legend>
      ${field("date", t("도착일 (한국 시각)", "Arrival date (Korea time)"), "date", trip.date, "required")}
      ${field("time", t("도착 목표 시각", "Arrive by"), "time", trip.time, "required")}
      ${field("buffer", t("도착 여유 (분)", "Arrival buffer (min)"), "number", trip.buffer, 'required min="0" max="60" step="1" inputmode="numeric"')}
    </fieldset>
    <p id="ma-transit-error" role="alert" class="ma-transit-error"></p>`;
}

function transitOriginSummary(trip, stop) {
  if (trip.useCurrentLocation && globalThis.majungGuidedPreview) return t("예시 출발 · 서울역 광장", "Demo origin · Seoul Station Plaza");
  if (trip.useCurrentLocation) return trip.when === "arrive" ? t("현재 위치를 출발지로 사용합니다.", "Current location set")
    : t("현재 위치 출발", "From your location");
  if (!trip.from) return t("출발지를 아직 고르지 않았어요.", "Origin not selected.");
  const planned = stop && plannedTransitStart(stop);
  const label = planned?.name === trip.from && !planned.confirmed ? t("예상 출발", "Suggested origin") : t("출발", "From");
  return label + " · " + trip.from;
}

function transportView() {
  if (!ui.transitCompare) return transportGuideView();
  const stop = travelStop();
  const draft = transitFormDraft();
  const trip = draft || currentTransitQuery();
  const journey = activeTransitRoute() || (transitFollow.route === selectedTransitRoute() ? transitFollow.route : null);
  const busy = !!transitLookup.request && transitLookup.stop === (ui.travelStopId || "");
  const stops = upcomingTransitStops();
  if (stop && isTravelStop(stop) && !stops.some((item) => item.id === stop.id)) stops.unshift(stop);
  const context = stops.length ? `<label class="language-select ma-transit-stop">${esc(t("내 일정에서 목적지 선택", "Destination from your itinerary"))}
    <select id="transit-stop"><option value="">${esc(t("다른 목적지 고르기", "Choose another destination"))}</option>
    ${stops.map((item) => `<option value="${esc(item.id)}" ${item.id === stop?.id ? "selected" : ""}>${esc(dateLabel(item.date) + " · " + item.time + " · " +
      (item.place && places[item.place] ? transitPlaceLabel(places[item.place][0]) : nameOf(item)))}</option>`).join("")}</select></label>` : "";
  const placesByName = transitPlaces(stop);
  const options = [...placesByName.values()].map((label) =>
    `<option value="${esc(label[0])}">${esc(transitPlaceLabel(label))}</option>`).join("");
  const planned = stop && trip.to === itineraryDestination(stop);
  const samePlace = !!trip.from && trip.from === trip.to;
  const arrivalAction = samePlace && transitArrivalAction();
  const hasResult = !!transitLookup.result && transitLookup.stop === (stop?.id || "") &&
    transitLookup.stopVersion === stopVersion(stop);
  const mapFirst = !!trip.to && !journey && !samePlace && !busy && hasResult;
  const mapLink = `<div class="actions ma-travel-links">${transitDirections(trip, mapFirst)}</div>`;
  const showGps = !!trip.to && !trip.useCurrentLocation && !journey && !busy && !mapFirst && !samePlace;
  const showTools = draft || ui.transitWeatherOpen || openTransitDisclosures.has("tools");
  const named = trip.to && placesByName.get(trip.to);
  const destination = planned ? nameOf(stop) : named ? pair(named) : trip.to || t("갈 곳을 골라주세요", "Choose where to go");
  return `<section class="panel ma-transit-story" aria-labelledby="ma-transit-destination">
      <div class="ma-transit-heading">
        <h1 id="ma-transit-destination" dir="auto">${esc(destination)}</h1>
        ${trip.from || planned ? `<p dir="auto">
          ${trip.from ? esc(transitOriginSummary(trip, stop)) : ""}
          ${trip.from && planned ? " · " : ""}
          ${planned ? `<time datetime="${esc(stopSlot(stop))}">${esc(
            (stop.date === itineraryClock().date ? "" : dateLabel(stop.date) + " · ") + stop.time)}</time>` : ""}
        </p>` : ""}
      </div>
      <div class="ma-transit-start">
        ${showGps ? transitLocationControl(true) : ""}
        ${journey || busy ? "" : transitQuickChoices(trip, stop, stops, placesByName)}
      </div>
      <div data-transit-results tabindex="-1" ${draft ? "hidden" : ""}>${transitResults()}
      ${samePlace ? note(t("출발지와 목적지가 같아요.", "The origin and destination are the same.")) : ""}
      ${arrivalAction ? button(arrivalAction, t("도착했어요", "I’ve arrived"), "primary") : ""}
      </div>
      ${mapFirst ? mapLink : ""}
      ${journey && journey !== transitFollow.route ? `<div data-transit-weather-result ${draft ? "hidden" : ""}>
        ${transitWeatherSummaryCard(activeTransitRoute(), stop)}
      </div>` : ""}
      <details class="ma-transit-place-picker ma-transit-settings" data-transit-disclosure="tools" ${showTools ? "open" : ""}>
        <summary>${esc(t("이동 옵션", "Travel options"))}</summary>
        ${activeTransitRoute() && transitLookup.result?.routes?.length > 1 ? `<div class="actions ma-travel-links">
          <button class="chip" type="button" data-open-route-comparison aria-controls="transit-route-options">${esc(t("다른 경로 비교", "Compare other routes"))}</button>
        </div>` : ""}
        <div data-transit-particulars ${draft ? "hidden" : ""}>
          ${transitResultDetails(journey)}
          ${transitWeatherCard(stop)}
        </div>
        ${transitQuickControls(stop, context, options, trip, !showGps)}
        <details class="ma-transit-place-picker ma-transit-editor" data-transit-disclosure="editor" ${draft || openTransitDisclosures.has("editor") ? "open" : ""}>
          <summary>${esc(t("주소·시간 직접 입력", "Enter an address or time"))}</summary>
          <div class="ma-transit-query" ${busy ? "inert" : ""}>${form("transit", transitFormFields(trip, options), t("추천 경로 조회", "Find routes"))}</div>
        </details>
        ${mapFirst ? "" : mapLink}
        <div class="actions ma-travel-links">
          ${button("travel-access", t("엘리베이터·출구 확인", "Check lifts and exits"), "chip", "sliders")}
          ${button("phrase/3", t("현장 대화 카드", "Show Korean card"), "chip")}
          <a class="chip" href="#transit">${esc(t("교통수단별 이용 안내", "Transport mode guides"))}</a>
        </div>
      </details>
    </section>`;
}

function searchCurrentTransitTrip(leaveNow = false) {
  if (ui.page !== "transit" || !ui.transitCompare || transitFormDraft() || transitLookup.request) return;
  const trip = currentTransitQuery();
  if (!trip.from || !trip.to || trip.from === trip.to) return;
  const when = leaveNow || (trip.date && trip.time && trip.date + "T" + trip.time <= transitClock()) ? "now" : trip.when;
  if (trip.useCurrentLocation && !leaveNow) return locateTransitOrigin(when);
  return submitTransit({ ...trip, when });
}

async function submitTransit(values) {
  const from = values.from.trim(), to = values.to.trim();
  const previous = currentTransitQuery();
  const date = values.date ?? previous.date, time = values.time ?? previous.time;
  const buffer = values.buffer === undefined ? previous.buffer : Number(values.buffer);
  const useCurrentLocation = values.useCurrentLocation === true ||
    (values.useCurrentLocation !== false && previous.useCurrentLocation === true && previous.from === from);
  const gpsAcquiredAt = useCurrentLocation && Number.isFinite(values.gpsAcquiredAt) ? values.gpsAcquiredAt
    : useCurrentLocation && previous.from === from ? previous.gpsAcquiredAt : undefined;
  const explicitWhen = values.when === "now" || values.when === "arrive";
  const when = explicitWhen ? values.when : !useCurrentLocation && (date || time) ? "arrive" : "now";
  if (!from || !to) {
    reportTransitError(from ? "to" : "from", from ? t("목적지를 입력하세요.", "Enter a destination")
      : t("출발지를 선택하세요.", "Choose a starting point"));
    return;
  }
  if (from.toLocaleLowerCase() === to.toLocaleLowerCase()) {
    reportTransitError("to", t("서로 다른 출발지와 목적지를 입력하세요.", "Enter a different origin and destination."));
    return;
  }
  if (when === "arrive" && (!date || !time)) {
    reportTransitError(date ? "time" : "date", t("한국 시간으로 도착 날짜와 시각을 입력하세요.", "Enter an arrival date and time in Korea time"));
    return;
  }
  const arrival = when === "arrive" ? date + "T" + time : "";
  const remaining = (Date.parse(arrival + ":00+09:00") - Date.parse(transitClock() + ":00+09:00")) / 60000;
  if (explicitWhen && when === "arrive" && !(remaining > 0)) {
    reportTransitError("time", t("현재 이후의 도착 시각을 선택하세요.", "Pick a future arrival time"));
    return;
  }
  pendingTravelPosition = null;
  travelPositionFeedback = null;
  transitDraft = null;
  cancelTransitLookup();
  clearTransitFollow();
  const stop = ui.travelStopId || "";
  const query = { from, to, date, time, buffer, when, stop, stopVersion: stopVersion(travelStop()), useCurrentLocation, gpsAcquiredAt };
  ui.transitQuery = query;
  Object.assign(transitLookup, { stop, stopVersion: query.stopVersion, result: null, selected: 0, checkedAt: 0 });
  if (location.protocol === "file:" && !globalThis.majungGuidedPreview) {
    transitLookup.result = { status: "unconfigured" };
    render();
    return;
  }
  const request = new AbortController();
  transitLookup.request = request;
  render();
  const effectiveBuffer = stop && remaining > 0 ? Math.min(buffer, Math.max(0, Math.ceil(remaining) - 1)) : buffer;
  const deadline = setTimeout(() => request.abort(), 15000);
  try {
    let result = globalThis.majungGuidedPreview?.routes(from, to);
    if (!result) {
      const response = await fetch("/api/transit", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: request.signal,
        body: JSON.stringify({ from, to, arrival: stop && remaining < 1 ? "" : arrival, buffer: effectiveBuffer, lang: state.lang }),
      });
      if (!response.ok) throw new Error("route lookup failed");
      result = await response.json();
    }
    if (!["ok", "outside_window", "unconfigured", "no_route", "unavailable"].includes(result?.status) ||
        (result.status === "ok" && (!Array.isArray(result.routes) || !result.routes.length ||
          !result.routes.every((route) => Number.isFinite(route?.minutes) && Array.isArray(route.rides) &&
            route.rides.every((ride) => ride && typeof ride === "object"))))) {
      throw new Error("invalid route result");
    }
    if (request === transitLookup.request) {
      transitLookup.result = result;
      transitLookup.checkedAt = Date.now();
    }
  } catch {
    if (request === transitLookup.request) transitLookup.result = { status: "unavailable" };
  } finally {
    clearTimeout(deadline);
    if (request === transitLookup.request) {
      transitLookup.request = null;
      if (ui.page === "transit" && (ui.travelStopId || "") === stop) {
        render();
        refreshTransitWeather();
      }
    }
  }
}

function reportTransitError(name, message, focus = true) {
  const formElement = shell.querySelector('form[data-form="transit"]');
  const feedback = formElement?.querySelector("#ma-transit-error");
  if (!feedback || typeof feedback.setAttribute !== "function") {
    notify(message);
    return;
  }
  const input = formElement.querySelector(`[name="${name}"]`);
  feedback.textContent = message;
  input?.setAttribute("aria-describedby", feedback.id);
  input?.setAttribute("aria-invalid", "true");
  if (focus) {
    const editor = formElement.closest?.(".ma-transit-editor");
    if (editor) {
      const tools = editor.closest?.(".ma-transit-settings");
      if (tools) tools.open = true;
      editor.open = true;
    }
    input?.focus();
  }
}

function focusTransitResult(pending) {
  const hash = location.hash;
  const query = ui.transitQuery;
  const results = shell.querySelector("[data-transit-results]");
  results?.focus?.({ preventScroll: true });
  return pending.then(() => {
    if (location.hash !== hash || ui.transitQuery !== query) return;
    const focused = document.activeElement;
    if (focused && focused !== results && focused !== document.body) return;
    const next = shell.querySelector("[data-transit-compare]") ||
      shell.querySelector('[data-action="transit-follow/start"], .ma-transit-map-action');
    (next || shell.querySelector("[data-transit-results]"))?.focus?.({ preventScroll: true });
  });
}

function locateTransitOrigin(when = "now") {
  if (!ui.transitCompare) return;
  const formSelector = 'form[data-form="transit"]';
  const previousOrigin = shell.querySelector(formSelector)?.querySelector('[name="from"]')?.value;
  if (previousOrigin === undefined) return;
  const revision = transitEditRevision;
  requestTravelPosition(250, t("저장된 장소에서 출발할 수 있어요.", "You can start from a saved place."), (point) => {
    const formElement = shell.querySelector(formSelector);
    const field = formElement?.querySelector('[name="from"]');
    if (!field || field.value !== previousOrigin || transitEditRevision !== revision) return;
    const gpsAcquiredAt = Date.now();
    field.value = point.map((value) => value.toFixed(5)).join(",");
    if (field.dataset) {
      field.dataset.locatedOrigin = field.value;
      field.dataset.locatedAt = String(gpsAcquiredAt);
    }
    const fields = Object.fromEntries(new FormData(formElement));
    if (fields.to.trim()) {
      const moveFocus = document.activeElement?.id === "travel-position-trigger";
      const pending = submitTransit({
        ...currentTransitQuery(), from: field.value, to: fields.to, when,
        useCurrentLocation: true, gpsAcquiredAt,
      });
      return moveFocus ? focusTransitResult(pending) : pending;
    }
    field.dispatchEvent(new Event("input", { bubbles: true }));
    setTravelPositionFeedback(t("현재 위치를 출발지로 입력했어요. 목적지를 골라주세요.",
      "Your location is set as the origin. Choose a destination."));
  });
}

function travelTimeLabel(timestamp, includeDate = true) {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat(state.lang, {
    timeZone: "Asia/Seoul", ...(includeDate ? { month: "short", day: "numeric" } : {}),
    hour: "numeric", minute: "2-digit",
  }).format(date);
}

function travelMinutes(minutes) {
  return new Intl.NumberFormat(state.lang, { style: "unit", unit: "minute", unitDisplay: "short" }).format(minutes);
}

function nextTripTravelCard(stop, { home = false } = {}) {
  if (!stop || !isTravelStop(stop) || hasTransitArrival(stop)) return "";
  const place = stop.place === "museum" ? "national" : stop.place;
  const photo = typeof photoCredits !== "undefined" && Object.hasOwn(photoCredits, place) ? place : "";
  if (home) {
    const label = nameOf(stop);
    const localName = places[stop.place]?.[0]?.[0];
    const time = `<time datetime="${esc(stopSlot(stop))}">${esc(dateLabel(stop.date))} · ${esc(stop.time)}</time>`;
    return `<section aria-labelledby="ma-home-heading">
      <h1 id="ma-home-heading">${esc(t("다음 일정", "Your next stop"))}</h1>
      <div class="ma-next-journey-card">
        ${photo ? `<div class="ma-home-destination-photo">
          <img class="ma-next-journey-photo" src="assets/photos/${esc(photo)}.webp" alt="">
          ${time}
        </div>` : ""}
        <div class="ma-next-journey-info">
          ${photo ? "" : time}
          <h2 dir="auto">${esc(label)}</h2>
          ${localName && state.lang !== "ko" && localName !== label ? `<p lang="ko" dir="ltr">${esc(localName)}</p>` : ""}
          ${button("journeystop/" + stop.id, t("길 안내 받기", "Get directions"), "primary", "route")}
        </div>
      </div>
    </section>`;
  }
  const planned = currentTransitQuery(stop).to === itineraryDestination(stop);
  const route = planned ? activeTransitRoute(stop.id) : null;
  const weather = planned ? cachedWeather(weatherTarget("arrival", stop)) : null;
  return `<section class="panel ma-next-journey">
    <h2>${esc(t("다음 일정", "Next stop"))}</h2>
    <div class="ma-next-journey-card">
    ${photo ? `<img class="ma-next-journey-photo" src="assets/photos/${esc(photo)}.webp" alt="">` : ""}
    <div class="ma-next-journey-info">
    <div class="ma-next-journey-name">
      <p>${esc(dateLabel(stop.date))} · ${esc(stop.time)}</p>
      <h3 dir="auto">${esc(nameOf(stop))}</h3>
    </div>
    ${route?.departure ? `<div class="ma-travel-highlight"><div><small>${esc(t("출발 권장", "Suggested departure"))}</small>
      <strong class="ma-travel-clock">${esc(travelTimeLabel(route.departure))}</strong></div><span>${esc(travelMinutes(route.minutes))}</span></div>` : ""}
    ${weather?.status === "ok" ? `<p>${esc(t("도착 시간대", "Around arrival") + " · " + weatherSummary(weather))}</p>` : ""}
    <div class="actions ma-travel-links">
      ${button("journeystop/" + stop.id, t("이동 안내", "Trip directions"), "primary", "route")}
    </div>
    </div>
    </div>
    </section>`;
}

document.addEventListener("input", (event) => {
  if (ui.page !== "transit" || !ui.transitCompare) return;
  const formElement = event.target.closest('form[data-form="transit"]');
  if (!formElement) return;
  transitEditRevision += 1;
  if (pendingTravelPosition?.hash === location.hash) {
    pendingTravelPosition = null;
    setTravelPositionFeedback("");
  }
  const name = event.target.name;
  const feedback = formElement.querySelector?.("#ma-transit-error");
  if (feedback?.textContent) {
    feedback.textContent = "";
    formElement.querySelectorAll?.('[aria-describedby="ma-transit-error"]').forEach((input) => {
      input.removeAttribute("aria-describedby");
      input.removeAttribute("aria-invalid");
    });
  }
  if (name === "when") {
    const schedule = formElement.querySelector("[data-transit-schedule]");
    if (schedule) schedule.disabled = schedule.hidden = event.target.value !== "arrive";
  }
  if (name === "to") {
    const placeNote = formElement.querySelector("[data-transit-place-note]");
    if (placeNote) placeNote.hidden = true;
  }
  const fields = Object.fromEntries(new FormData(formElement));
  const trip = currentTransitQuery();
  const located = formElement.querySelector('[name="from"]')?.dataset;
  const draft = { ...trip, ...fields, from: fields.from.trim(), to: fields.to.trim(),
    useCurrentLocation: located?.locatedOrigin === fields.from.trim(),
    gpsAcquiredAt: located?.locatedOrigin === fields.from.trim() ? Number(located.locatedAt) : undefined };
  const panel = formElement.closest(".panel");
  const link = panel?.querySelector('[data-external="directions"]');
  if (link) {
    const url = transitMapUrl(draft);
    link.hidden = !url;
    if (url) link.href = url;
    else link.removeAttribute("href");
  }
  const results = panel?.querySelector("[data-transit-results]");
  const weather = panel?.querySelector("[data-transit-weather-result]");
  const particulars = panel?.querySelector("[data-transit-particulars]");
  const edited = ["from", "to", "when", "date", "time", "buffer"].some((key) =>
    String(draft[key]) !== String(trip[key]));
  transitDraft = edited ? { hash: location.hash, query: ui.transitQuery, version: stopVersion(travelStop()), values: draft } : null;
  if (results) results.hidden = edited;
  if (weather) weather.hidden = edited;
  if (particulars) particulars.hidden = edited;
});

document.addEventListener("change", (event) => {
  const { target } = event;
  if (target.id === "transit-stop") {
    if (target.value) openStopTransit(target.value);
    else {
      const trip = transitFormDraft() || currentTransitQuery();
      openManualTransit(trip.from, "", { gpsAcquiredAt: trip.useCurrentLocation ? trip.gpsAcquiredAt : undefined });
    }
    return;
  }
  const pick = target.dataset?.transitQuickPick;
  return chooseTransitPlace(pick, target.value);
});

document.addEventListener("click", (event) => {
  const choice = event.target.closest("[data-transit-place-choice]");
  if (choice) return chooseTransitPlace(choice.dataset.transitPlaceChoice, choice.value);
  if (event.target.closest("[data-transit-compare], [data-open-route-comparison]")) {
    const options = shell.querySelector("#transit-route-options");
    if (!options) return;
    options.open = true;
    openTransitDisclosures.add("alternatives");
    options.querySelector('input[name="route"]:checked')?.focus();
  }
});

document.addEventListener("submit", (event) => {
  const form = event.target;
  if (!form.matches("form[data-transit-compare-form]")) return;
  event.preventDefault();
  const choice = form.querySelector('input[name="route"]:checked');
  if (!choice || !activeTransitRoute() || !chooseTransitAlternative(Number(choice.value))) return;
  openTransitDisclosures.delete("alternatives");
  clearTransitFollow();
  changeTransitFollow("start");
  refreshTransitWeather();
});

function chooseTransitPlace(pick, value) {
  if (ui.page !== "transit" || !ui.transitCompare || (pick !== "from" && pick !== "to") || !value) return;
  const trip = { ...(transitFormDraft() || currentTransitQuery()), [pick]: value };
  if (pick === "from") {
    trip.useCurrentLocation = false;
    trip.gpsAcquiredAt = undefined;
  }
  transitEditRevision += 1;
  cancelTransitLookup();
  pendingTravelPosition = null;
  travelPositionFeedback = null;
  if (trip.from && trip.to && trip.from !== trip.to) {
    return focusTransitResult(submitTransit(trip));
  }
  const stop = travelStop();
  transitDraft = null;
  clearTransitFollow();
  ui.transitQuery = { ...trip, stopVersion: stopVersion(stop) };
  Object.assign(transitLookup, { result: null, selected: 0, stop: stop?.id || "", stopVersion: stopVersion(stop), checkedAt: 0 });
  render();
  shell.querySelector(pick === "to" ? "#travel-position-trigger, .ma-transit-map-action"
    : '[data-transit-place-choice="to"]')?.focus({ preventScroll: true });
  refreshTransitWeather();
}

document.addEventListener("toggle", ({ target }) => {
  const disclosure = target.dataset?.transitDisclosure;
  if (!disclosure || !target.isConnected || ui.page !== "transit") return;
  if (target.open) openTransitDisclosures.add(disclosure);
  else {
    openTransitDisclosures.delete(disclosure);
    if (disclosure === "alternatives" && (target.contains(document.activeElement) || document.activeElement === document.body)) {
      const previous = shell.querySelector("[data-transit-compare]") || shell.querySelector("[data-open-route-comparison]");
      previous?.focus();
    }
  }
}, true);

document.addEventListener("invalid", (event) => {
  const { target } = event;
  if (!ui.transitCompare || !target.closest('form[data-form="transit"]') || !target.validity.valueMissing) return;
  const messages = {
    from: t("출발지를 선택하세요.", "Choose a starting point"), to: t("목적지를 입력하세요.", "Enter a destination"),
    date: t("한국 시간으로 도착 날짜와 시각을 입력하세요.", "Enter an arrival date and time in Korea time"),
  };
  const message = messages[target.name === "time" ? "date" : target.name];
  if (message) reportTransitError(target.name, message, false);
}, true);
