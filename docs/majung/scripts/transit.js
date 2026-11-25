"use strict";

const transitLookup = { request: null, result: null, selected: 0, stop: "", stopVersion: "", checkedAt: 0 };
let pendingTravelPosition = null;
let travelPositionFeedback = null;
const transitSample = {
  appointment: "14:00", departure: "13:04",
  origin: ["경복궁", "Gyeongbokgung Palace"], destination: ["국립중앙박물관", "National Museum of Korea"],
  routes: [
    {
      id: "fastest", label: ["빨리 도착", "Earliest arrival"], arrival: "13:40", minutes: 36,
      walkMinutes: 11, outdoorMinutes: 9, transfers: 1,
      legs: [
        ["도보 · 5분", "Walk · 5 min", "경복궁에서 경복궁역까지", "Gyeongbokgung Palace to Gyeongbokgung Station"],
        ["지하철 3호선", "Subway Line 3", "경복궁역에서 충무로역까지", "Gyeongbokgung to Chungmuro"],
        ["지하철 4호선", "Subway Line 4", "충무로역에서 이촌역까지", "Chungmuro to Ichon"],
        ["도보 · 6분", "Walk · 6 min", "이촌역에서 박물관까지", "Ichon Station to the museum"],
      ],
      checks: ["충무로역 환승 엘리베이터와 이촌역 출구를 확인하세요.", "Check the transfer lift at Chungmuro and the exit at Ichon."],
    },
    {
      id: "less-walking", label: ["덜 걷기", "Less walking"], arrival: "13:45", minutes: 41,
      walkMinutes: 5, outdoorMinutes: 4, transfers: 1,
      legs: [
        ["도보 · 3분", "Walk · 3 min", "경복궁에서 버스 정류장까지", "Gyeongbokgung Palace to the bus stop"],
        ["시내버스", "City bus", "경복궁 인근에서 삼각지역 인근까지", "From near Gyeongbokgung Palace to near Samgakji Station"],
        ["지하철 4호선", "Subway Line 4", "삼각지역에서 이촌역까지", "Samgakji to Ichon"],
        ["도보 · 2분", "Walk · 2 min", "이촌역에서 박물관까지", "Ichon Station to the museum"],
      ],
      checks: ["저상버스 여부와 삼각지역 진입 엘리베이터를 확인하세요.", "Check for a low-floor bus and a lift into Samgakji Station."],
    },
    {
      id: "less-transfer", label: ["환승 줄이기", "Fewer transfers"], arrival: "13:51", minutes: 47,
      walkMinutes: 10, outdoorMinutes: 8, transfers: 0,
      legs: [
        ["도보 · 4분", "Walk · 4 min", "경복궁에서 버스 정류장까지", "Gyeongbokgung Palace to the bus stop"],
        ["시내버스", "City bus", "경복궁 인근에서 이촌역 인근까지", "From near Gyeongbokgung Palace to near Ichon Station"],
        ["도보 · 6분", "Walk · 6 min", "버스 정류장에서 박물관까지", "Bus stop to the museum"],
      ],
      checks: ["저상버스 여부와 하차 정류장에서 박물관까지 턱이 있는지 확인하세요.", "Check for a low-floor bus and curb access between the stop and museum."],
    },
  ],
};
const travelStop = () => getItem(state.itinerary, ui.travelStopId);
const stopSlot = (stop) => stop.date + "T" + stop.time;
const transitClock = () => {
  const now = itineraryClock();
  return now.date + "T" + now.time;
};
function upcomingTransitStops() {
  const clock = transitClock();
  return ordered().filter((stop) => stopSlot(stop) >= clock);
}
const previousTransitStop = (stop) => ordered().findLast((item) =>
  item.date === stop.date && stopSlot(item) < stopSlot(stop));
const stopVersion = (stop) => stop ? JSON.stringify([stop.date, stop.time, itineraryDestination(stop), plannedOrigin(stop)]) : "";

function coordinatePair(value) {
  const pair = Array.isArray(value) ? value : typeof value === "string" && /^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$/.test(value)
    ? value.split(",").map(Number) : [];
  return pair.length === 2 && pair.every(Number.isFinite) && Math.abs(pair[0]) <= 90 && Math.abs(pair[1]) <= 180 ? pair : null;
}

function travelPositionButtons(action, label) {
  const pending = pendingTravelPosition?.hash === location.hash;
  return `<button type="button" class="chip" data-action="${esc(action)}" id="travel-position-trigger"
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
  if (pendingTravelPosition?.hash !== location.hash) return;
  pendingTravelPosition = null;
  setTravelPositionFeedback(t("위치 확인을 취소했어요.", "Location check cancelled."));
}

function requestTravelPosition(maxAccuracy, fallback, apply) {
  const unavailable = (message) => setTravelPositionFeedback(message + " " + fallback);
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
  const request = { hash };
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

function activeTransitRoute(stop = ui.travelStopId || "") {
  return transitLookup.stop === stop &&
    transitLookup.stopVersion === stopVersion(getItem(state.itinerary, stop)) &&
    Date.now() - transitLookup.checkedAt < 300000
    ? transitLookup.result?.routes?.[transitLookup.selected] : null;
}

function itineraryDestination(stop) {
  return (stop.place && places[stop.place]?.[0][0]) || nameOf(stop);
}

function plannedOrigin(stop) {
  const previous = previousTransitStop(stop);
  return previous ? itineraryDestination(previous) : state.trip.hotel || "";
}

function transitDefaults(stop = travelStop()) {
  return stop ? {
    stop: stop.id, from: plannedOrigin(stop), to: itineraryDestination(stop),
    date: stop.date, time: stop.time, buffer: 15, when: "arrive",
  } : {
    stop: "", from: "", to: state.trip.hotel || "",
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

function transitDirections(query) {
  const url = transitMapUrl(query);
  return `<a data-external="directions" ${url ? `href="${esc(url)}"` : "hidden"} target="_blank" rel="noopener noreferrer">
    ${esc(t("Google 지도에서 열기", "Open in Google Maps"))} ↗</a>`;
}

function openStopTransit(id) {
  if (!getItem(state.itinerary, id)) return;
  route("transit", { compare: 1, stop: id });
}

function openManualTransit(from = "", to = "") {
  cancelTransitLookup();
  Object.assign(transitLookup, { result: null, selected: 0, stop: "", stopVersion: "", checkedAt: 0 });
  ui.transitQuery = { ...transitDefaults(null), from, to, stopVersion: "" };
  route("transit", { compare: 1, manual: 1 });
}

function startItineraryTransit() {
  if (ui.travelSample) return;
  const stop = travelStop();
  if (!stop || (transitLookup.stop === stop.id && transitLookup.stopVersion === stopVersion(stop) &&
      (transitLookup.request || transitLookup.result))) return;
  const query = currentTransitQuery(stop);
  if (query.from && query.to && query.from !== query.to) submitTransit(query);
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

function transitStop(label, name, location, at, korean) {
  const point = coordinatePair(location);
  const time = at && travelTimeLabel(at);
  if (!name && !korean && !point && !time) return "";
  const mapUrl = point ? "https://www.google.com/maps/search/?" + new URLSearchParams({ api: "1", query: point.join(",") }) : "";
  const mapLabel = [label, name || korean, t("지도에서 보기", "View on map")].filter(Boolean).join(" · ");
  return `<div class="ma-transit-stop-row">
    <div><small>${esc(label)}</small>${name ? `<strong dir="auto">${esc(name)}</strong>` : ""}
      ${korean && korean !== name ? `<small lang="ko" dir="auto">${esc(korean)}</small>` : ""}
      ${time ? `<time datetime="${esc(at)}">${esc(time)}</time>` : ""}</div>
    ${mapUrl ? `<a class="chip" href="${esc(mapUrl)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(mapLabel)}">
      ${icon("pin")}${esc(t("지도", "Map"))}</a>` : ""}
  </div>`;
}

const transitStopSources = {
  seoul_bus: ["https://data.seoul.go.kr/dataList/OA-1095/L/1/datasetView.do", "서울 열린데이터광장", "Seoul Open Data Plaza"],
  seoul_subway: ["https://www.data.go.kr/data/15098251/fileData.do", "서울교통공사 운행시각표", "Seoul Metro timetable"],
};

function transitRideDetail(ride) {
  const board = transitStop(t("승차", "Board"), ride.from, ride.fromLocation, ride.boardAt, ride.fromKorean);
  const alight = transitStop(t("하차", "Get off"), ride.to, ride.toLocation, ride.alightAt, ride.toKorean);
  const count = Number.isSafeInteger(ride.stopCount) && ride.stopCount > 0 ? ride.stopCount - 1 : null;
  const intermediate = count === null ? "" : count === 0 ? t("중간 정차 없음", "No stops in between")
    : t("중간 정차", "Stops in between") + " · " + new Intl.NumberFormat(state.lang).format(count) + t("곳", "");
  const source = Object.hasOwn(transitStopSources, ride.stopSource) ? transitStopSources[ride.stopSource] : null;
  const stops = ride.intermediateStops;
  const hasStopList = count > 0 && source && Array.isArray(stops) && stops.length === count &&
    stops.every((stop) => typeof stop?.name === "string" && stop.name.trim());
  const stopList = hasStopList ? `<ol class="ma-transit-stop-list" aria-label="${esc(t("중간 정차 순서", "Intermediate stops in order"))}">
    ${stops.map(({name, englishName}) => `<li><span lang="ko" dir="auto">${esc(name)}</span>
      ${state.lang !== "ko" && typeof englishName === "string" && englishName.trim() && englishName !== name
        ? `<small lang="en" dir="auto">${esc(englishName)}</small>` : ""}</li>`).join("")}</ol>` : "";
  const stopCredit = hasStopList ? `<a class="ma-transit-stop-credit" href="${esc(source[0])}" target="_blank" rel="noopener noreferrer">
    ${esc(t("정차 정보", "Stop data"))} · ${esc(t(source[1], source[2]))}</a>` : "";
  return `<li><strong dir="auto">${esc([rideVehicle(ride.vehicle), ride.line].filter(Boolean).join(" · "))}</strong>
    ${ride.headsign ? `<small dir="auto">${esc(ride.headsign.replace(/\s+방면$/, ""))} · ${esc(t("방면", "Direction"))}</small>` : ""}
    ${board || alight || intermediate ? `<div class="ma-transit-stops">${board}
      ${intermediate ? `<p class="ma-transit-stop-count">${esc(intermediate)}</p>` : ""}${stopList}${alight}${stopCredit}</div>` : ""}</li>`;
}

function transitRouteSteps(route) {
  const { rides, steps } = route;
  const rideSteps = Array.isArray(steps) ? steps.filter((step) => step?.mode === "ride") : [];
  if (!Array.isArray(steps) || rideSteps.length !== rides.length || rideSteps.some((step, index) => step.rideIndex !== index)) {
    return rides.map(transitRideDetail).join("");
  }
  const firstRide = steps.findIndex((step) => step?.mode === "ride");
  const lastRide = steps.findLastIndex((step) => step?.mode === "ride");
  return steps.map((step, index) => {
    if (step?.mode === "ride") return transitRideDetail(rides[step.rideIndex]);
    if (step?.mode !== "walk") return "";
    const label = firstRide < 0 ? t("도보", "Walk") : index < firstRide ? t("승차 전 도보", "Before boarding")
      : index > lastRide ? t("하차 후 도보", "After getting off") : t("환승 도보", "Walk to transfer");
    return `<li><strong>${esc(label)}${Number.isFinite(step.minutes) ? " · " + esc(travelMinutes(step.minutes)) : ""}</strong>
      ${step.instruction ? `<small dir="auto">${esc(step.instruction)}</small>` : ""}</li>`;
  }).join("");
}

function transitRouteDetail(route) {
  const departure = route.departure && travelTimeLabel(route.departure);
  const arrival = route.arrival && travelTimeLabel(route.arrival);
  const trip = currentTransitQuery();
  const goal = trip.useCurrentLocation && trip.date && trip.time ? Date.parse(trip.date + "T" + trip.time + ":00+09:00") : NaN;
  const minutesLate = Math.ceil((Date.parse(route.arrival) - goal) / 60000);
  const warnings = Array.isArray(route.warnings) ? route.warnings.filter((warning) => typeof warning === "string") : [];
  const operators = Array.isArray(route.operators) ? route.operators.filter((operator) => typeof operator === "string") : [];
  const steps = transitRouteSteps(route);
  const rain = typeof routeArrivalWeather === "function" && typeof routeRainLikely === "function" && routeRainLikely(routeArrivalWeather(route));
  return `<section class="ma-travel-route-detail" aria-live="polite">
    ${departure ? `<div class="ma-travel-highlight"><div><small>${esc(t("출발 권장", "Suggested departure"))}</small>
      <strong class="ma-travel-clock">${esc(departure)}</strong></div>
      ${arrival ? `<span>${esc(t("도착 예상", "Expected arrival"))} ${esc(arrival)}</span>` : ""}
      <small>${esc(t("한국 시간", "Korea time"))}</small></div>` : ""}
    ${!route.timed && departure ? note(t("소요 시간을 바탕으로 계산했어요. 세부 출발 시각은 지도에서 확인하세요.", "Calculated from the trip duration. Verify exact times in Maps.")) : ""}
    ${minutesLate > 0 ? note(t("이 경로로 지금 출발하면 목표 시각보다 ", "Leaving now on this route is expected to be late by ") + travelMinutes(minutesLate) + t(" 늦게 도착할 수 있어요.", ".")) : ""}
    ${rain ? note(t("도착 무렵 비가 올 수 있어요. 총 도보 시간과 환승 횟수를 비교하세요.", "Rain is possible around your arrival. Compare total walking and transfers.")) : ""}
    ${route.rides.length ? `<div class="actions ma-travel-links"><a class="chip" href="#card">${icon("card")}${esc(t("승차 전 티머니 사용법", "How to pay before boarding"))}</a></div>` : ""}
    ${steps ? `<ol class="ma-travel-rides">${steps}</ol>` : ""}
    <p>${Number.isFinite(route.fareKrw) ? esc(t("예상 교통비", "Estimated fare") + " · " + money(route.fareKrw)) : esc(t("제공된 요금 정보 없음", "No fare provided"))}</p>
    ${operators.length ? `<p dir="auto">${esc(t("운영사", "Operators") + " · " + operators.join(" · "))}</p>` : ""}
    ${warnings.map((warning) => note(warning)).join("")}
    <p class="ma-travel-source ma-google-attribution" translate="no">Google Maps</p>
  </section>`;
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
      unconfigured: t("Google 지도에서 이 구간의 경로를 확인할 수 있어요.", "Open Google Maps for directions for this journey."),
      no_route: t("표시할 대중교통 경로가 없어요. 출발지나 목적지를 확인하세요.", "No public transit route was returned. Check the origin and destination."),
      cancelled: t("경로 조회를 취소했어요.", "Route search cancelled."),
    };
    const service = result.reason === "credentials" ? fallback.unconfigured : result.reason === "rate_limit"
      ? t("경로 서비스가 잠시 바빠요. 잠시 뒤 다시 조회하거나 Google 지도에서 확인하세요.", "The route service is busy. Try later or check Google Maps.") : "";
    return note(fallback[result.status] || service || t("경로를 가져오지 못했어요. 다시 조회하거나 Google 지도에서 확인하세요.", "Could not load routes. Try again or check Google Maps."));
  }
  const route = activeTransitRoute();
  if (!route) return note(t("조회한 경로가 오래됐어요. 출발 전에 다시 조회하세요.", "Refresh the route before leaving."));
  const metrics = [
    ["minutes", t("가장 빠름", "Fastest")], ["walkMinutes", t("덜 걷기", "Least walking")],
    ["transfers", t("환승 적음", "Fewest transfers")],
  ].map(([key, label]) => [key, label, Math.min(...result.routes.map((row) => row[key]).filter(Number.isFinite))]);
  return `${state.stepfree ? note(t("엘리베이터 운행 상태는 확인되지 않았어요.", "Lift status not verified")) : ""}
    <div class="ma-travel-choices ma-transit-options" role="group" aria-label="${esc(t("대중교통 경로", "Public transit routes"))}">
    ${result.routes.map((row, index) => `<button type="button" data-action="transit-option/${index}" aria-pressed="${index === transitLookup.selected}">
      <b>${esc(index === 0 ? t("추천 경로", "Recommended") : t("대안 경로", "Alternative"))}</b>
      ${result.routes.length > 1 ? `<small class="ma-transit-route-tags">${esc(metrics.filter(([key, , minimum]) => row[key] === minimum).map(([, label]) => label).join(" · "))}</small>` : ""}
      <strong>${esc(travelMinutes(row.minutes))}</strong>
      <small>${esc(row.rides.map((ride) => rideVehicle(ride.vehicle)).join(" → ") || t("도보", "Walk"))}</small>
      <small>${esc(t("도보", "Walk") + " " + (Number.isFinite(row.walkMinutes) ? travelMinutes(row.walkMinutes) : "–") +
        " · " + t("환승", "Transfers") + " " + (Number.isFinite(row.transfers) ? new Intl.NumberFormat(state.lang).format(row.transfers) : "–"))}</small>
      ${row.arrival ? `<small>${esc(t("도착 예상", "Expected arrival") + " · " + travelTimeLabel(row.arrival))}</small>` : ""}
      ${Number.isFinite(row.fareKrw) ? `<small>${esc(t("예상 교통비", "Estimated fare") + " · " + money(row.fareKrw))}</small>` : ""}
    </button>`).join("")}</div>${transitRouteDetail(route)}
    <p class="ma-travel-source">${esc(t("경로 조회", "Route checked"))} ·
      ${esc(travelTimeLabel(new Date(transitLookup.checkedAt).toISOString()))}</p>`;
}

function transitSampleView() {
  const { origin, destination, appointment, departure, routes } = transitSample;
  const requested = ui.sampleJourney?.routeId || new URLSearchParams(location.hash.split("?")[1]).get("route");
  const selected = routes.find((example) => example.id === requested) || routes[0];
  const metrics = (example) => `<span>${esc(t("도보", "Walk") + " " + travelMinutes(example.walkMinutes))}</span>
    <span>${esc(t("환승", "Transfers") + " " + new Intl.NumberFormat(state.lang).format(example.transfers))}</span>`;
  const options = routes.map((example) => `<button type="button" data-transit-sample-route="${example.id}" aria-pressed="${example === selected}">
    <b>${esc(pair(example.label))}</b><strong>${esc(travelMinutes(example.minutes))}</strong>
    <span class="ma-transit-sample-metrics">${metrics(example)}</span></button>`).join("");
  const appointmentTime = (label, time) => `<div><dt>${esc(label)}</dt><dd><time datetime="${time}">${time}</time></dd></div>`;
  const legs = selected.legs.map(([ko, en, placeKo, placeEn]) =>
    `<li><strong>${esc(t(ko, en))}</strong><span>${esc(t(placeKo, placeEn))}</span></li>`).join("");
  return `<section class="panel ma-transit-sample" aria-labelledby="transit-sample-title">
    <div class="ma-transit-sample-head">
      <span class="ma-sample-tag">${esc(t("예시 경로", "Sample routes"))}</span>
      <h2 id="transit-sample-title">${esc(t("내게 맞는 경로 비교", "Choose a route that suits you"))}</h2>
      <p class="ma-transit-sample-journey">${esc(pair(origin))} <span aria-hidden="true">→</span><span class="ma-sr"> ${esc(t("에서", "to"))} </span> ${esc(pair(destination))}</p>
      <p>${esc(t("비교를 위한 예시예요. 실제 운행과 시설 상태는 현장에서 확인하세요.", "These are sample journeys. Check service and facilities before travelling."))}</p>
    </div>
    <div class="ma-travel-choices ma-transit-sample-options" role="group" aria-label="${esc(t("이동 우선 기준", "Route priorities"))}">${options}</div>
    <div class="ma-transit-sample-detail">
      <div>
        <h3>${esc(pair(selected.label))}</h3>
        <dl class="ma-transit-sample-times">
          ${appointmentTime(t("출발", "Leave"), departure)}
          ${appointmentTime(t("예상 도착", "Expected arrival"), selected.arrival)}
          ${appointmentTime(t("내 일정", "Itinerary"), appointment)}
        </dl>
        <ol class="ma-transit-sample-legs" aria-label="${esc(t("이동 순서", "Journey steps"))}">${legs}</ol>
      </div>
      <aside class="ma-transit-sample-access" aria-labelledby="transit-sample-access-title">
        <h3 id="transit-sample-access-title">${esc(t("출발 전 확인", "Check before leaving"))}</h3>
        <p>${esc(pair(selected.checks))}</p>
        <details><summary>${esc(t("직원에게 보여줄 문장", "Show this to staff"))}</summary>
          <p class="ma-transit-sample-phrase" lang="ko">휠체어로 갈 수 있는 길을 알려 주세요.</p>
          ${state.lang !== "ko" ? `<p lang="en">Please show me a wheelchair-accessible route.</p>` : ""}
        </details>
      </aside>
    </div>
    <div class="ma-sample-actions">
      ${ui.sampleJourney ? `
        <a class="ma-sample-link" href="${esc(sampleJourneyHref("weather"))}">${esc(t("도착 날씨 확인하기", "Check the weather at arrival"))}</a>` : `
        <a class="ma-sample-link" href="#weather?sample=1&amp;route=${selected.id}">${esc(t("이 경로의 날씨 예시 보기", "See sample weather for this route"))}</a>
        <a href="#transit?compare=1">${esc(t("내 일정 경로로 돌아가기", "Back to my itinerary routes"))}</a>`}
    </div>
  </section>`;
}

function transitSampleEntry() {
  return travelSampleEntry("#transit?journey=1", "route", t("이동 예시 체험", "Try a travel example"),
    t("빨리 도착하는 길, 덜 걷는 길, 환승이 적은 길을 비교해요.", "Compare earlier arrival, less walking and fewer transfers."),
    t("이동 예시 시작", "Try the travel example"));
}

function transportGuideView() {
  const mode = transport[ui.mode];
  const query = ui.legacyTransitQuery;
  const journey = query || { ...transitDefaults(null), from: t("인천국제공항", "Incheon International Airport") };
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
      form("transit",
        field("from", t("출발지", "From"), "text", journey.from, "required") +
        field("to", t("목적지", "Destination"), "text", journey.to, "required"),
        t("이 구간 선택", "Use this route")) +
      (query?.from ? pill(journey.from + " → " + journey.to) : "") +
      note(state.stepfree
        ? t("계단 회피 설정 중 · 역무원에게 엘리베이터 동선을 확인하세요.", "Step-free preference on · Ask station staff about lift access.")
        : t("예시 구간 · 실시간 운행 및 잔여석은 운영사에서 확인하세요.", "Sample route · Check live service and seats with the operator.")) +
      `<div class="actions">
        ${linkPage("access", "chip")}
        ${button("phrase/" + (ui.mode === 2 ? 2 : 3), t("현장 대화 카드", "Show Korean card"), "chip")}
        ${linkPage("map", "chip")}${linkPage("trip", "chip")}${directions}
        ${external("operator", mode[7], t("운영사에서 확인", "Open operator"))}
        <a class="chip" href="#transit?compare=1">${esc(t("내 일정 경로 비교", "Compare itinerary routes"))}</a>
      </div>`) + transitSampleEntry();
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

function transitPlaceOptions() {
  const labels = state.trip.hotel ? [[state.trip.hotel, state.trip.hotel], ...transitLandmarks] : transitLandmarks;
  return labels.map((label) => `<option value="${esc(label[0])}">${esc(transitPlaceLabel(label))}</option>`).join("");
}

function transitPlacePicker(options) {
  return `<details class="ma-transit-place-picker"><summary>${esc(t("역·공항·숙소 선택", "Choose a station, airport or your hotel"))}</summary>
    <div>
      <label>${esc(t("출발지 선택", "Choose a starting point"))}<select data-transit-pick="from"><option value=""></option>${options}</select></label>
      <label>${esc(t("목적지 선택", "Choose a destination"))}<select data-transit-pick="to"><option value=""></option>${options}</select></label>
    </div>
  </details>`;
}

function transitFormFields(trip) {
  const options = transitPlaceOptions();
  const when = trip.when || (trip.date && trip.time ? "arrive" : "now");
  const plannedLabel = transitLandmarks.find(([korean]) => korean === trip.to);
  const destinationNote = state.lang !== "ko" && plannedLabel && plannedLabel[0] !== plannedLabel[1]
    ? `<small data-transit-place-note>${esc(transitPlaceLabel(plannedLabel))}</small>` : "";
  const inputAttributes = 'required maxlength="120" autocomplete="off" list="ma-transit-landmarks"';
  const currentLocation = travelPositionButtons("transit-location", t("현재 위치를 출발지로", "Use my location as origin"));
  return `<div class="ma-transit-places">
      <div>${field("to", t("목적지", "Destination"), "text", trip.to, inputAttributes)}${destinationNote}</div>
      <div class="actions ma-travel-links ma-transit-gps">${currentLocation}</div>
      ${travelPositionStatus()}
      ${field("from", t("출발지", "From"), "text", trip.from, inputAttributes)}
      <datalist id="ma-transit-landmarks">${options}</datalist>
      ${transitPlacePicker(options)}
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

function transportView() {
  if (ui.travelSample) return transitSampleView();
  if (!ui.transitCompare) return transportGuideView();
  const stop = travelStop();
  const trip = currentTransitQuery();
  const busy = !!transitLookup.request && transitLookup.stop === (ui.travelStopId || "");
  const stops = upcomingTransitStops();
  if (stop && !stops.some((item) => item.id === stop.id)) stops.unshift(stop);
  const context = stops.length ? `<label class="language-select ma-transit-stop">${esc(t("내 일정에서 목적지 선택", "Destination from your itinerary"))}
    <select id="transit-stop"><option value="">${esc(t("직접 입력", "Enter manually"))}</option>
    ${stops.map((item) => `<option value="${esc(item.id)}" ${item.id === stop?.id ? "selected" : ""}>${esc(dateLabel(item.date) + " · " + item.time + " · " +
      (item.place && places[item.place] ? transitPlaceLabel(places[item.place][0]) : nameOf(item)))}</option>`).join("")}</select></label>` : "";
  const previous = stop && previousTransitStop(stop);
  let origin = "";
  if (trip.useCurrentLocation) origin = trip.when === "arrive" ? t("현재 위치를 출발지로 사용합니다.", "Current location set")
    : t("현재 위치에서 지금 출발하는 경로를 기준으로 안내해요.", "Routes use your location and assume you are leaving now.");
  else if (stop && !trip.from) origin = t("현재 위치를 사용하거나 출발지를 입력해 주세요.", "Use your location or enter a starting point.");
  else if (stop && trip.from === plannedOrigin(stop)) {
    origin = trip.from === trip.to ? t("출발지와 목적지가 같아요. 다른 곳에 있다면 현재 위치를 사용하세요.", "The origin and destination are the same. Use your current location if you're elsewhere.")
      : previous ? t("같은 날 직전 일정에서 출발", "Origin is the previous stop that day") : t("숙소에서 출발", "Origin is your accommodation");
  }
  return panel(t("추천 경로 찾기", "Find recommended routes"),
      `<div class="ma-transit-query" ${busy ? "inert" : ""}>` + form("transit", transitFormFields(trip), t("추천 경로 조회", "Find routes")) +
      context + (origin ? `<p>${esc(origin)}</p>` : "") +
      `</div><div class="actions ma-travel-links">
        ${transitDirections(trip)}
      </div>` +
      (busy ? "" : `<small>${esc(t("허용한 출발 좌표는 Google 경로 조회에 쓰여요. 이동 중 날씨를 열면 약 1km 단위의 출발지 좌표로 예보를 확인해요.", "If you allow it, your origin coordinates are sent to Google for routes. Opening trip weather checks the forecast using your origin rounded to about 1 km."))}</small>`) +
      `<div data-transit-results>${transitResults()}
      <div class="actions ma-travel-links">
        ${button("travel-access", t("엘리베이터·출구 확인", "Check lifts and exits"), "chip", "sliders")}
        ${button("travel-weather", t("이동 중 날씨", "Weather for the trip"), "chip", "cloud")}
        ${button("phrase/3", t("현장 대화 카드", "Show Korean card"), "chip")}
      </div></div>
      <div class="actions"><a class="chip" href="#transit">${esc(t("교통수단별 이용 안내", "Transport mode guides"))}</a></div>`) + transitSampleEntry();
}

async function submitTransit(values) {
  if (ui.travelSample) return;
  const from = values.from.trim(), to = values.to.trim();
  const previous = currentTransitQuery();
  const date = values.date ?? previous.date, time = values.time ?? previous.time;
  const buffer = values.buffer === undefined ? previous.buffer : Number(values.buffer);
  const useCurrentLocation = values.useCurrentLocation === true || (previous.useCurrentLocation === true && previous.from === from);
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
  cancelTransitLookup();
  const stop = ui.travelStopId || "";
  const query = { from, to, date, time, buffer, when, stop, stopVersion: stopVersion(travelStop()), useCurrentLocation, gpsAcquiredAt };
  ui.transitQuery = query;
  Object.assign(transitLookup, { stop, stopVersion: query.stopVersion, result: null, selected: 0, checkedAt: 0 });
  if (location.protocol === "file:") {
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
    const response = await fetch("/api/transit", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: request.signal,
      body: JSON.stringify({ from, to, arrival: stop && remaining < 1 ? "" : arrival, buffer: effectiveBuffer, lang: state.lang }),
    });
    if (!response.ok) throw new Error("route lookup failed");
    const result = await response.json();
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
      if (ui.page === "transit" && (ui.travelStopId || "") === stop) render();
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
  if (focus) input?.focus();
}

function locateTransitOrigin() {
  if (!ui.transitCompare || ui.travelSample) return;
  const formSelector = 'form[data-form="transit"]';
  const previousOrigin = shell.querySelector(formSelector)?.querySelector('[name="from"]')?.value;
  if (previousOrigin === undefined) return;
  requestTravelPosition(250, t("출발지를 직접 입력할 수 있어요.", "You can enter an origin manually."), (point) => {
    const formElement = shell.querySelector(formSelector);
    const field = formElement?.querySelector('[name="from"]');
    if (!field || field.value !== previousOrigin) return;
    const gpsAcquiredAt = Date.now();
    field.value = point.map((value) => value.toFixed(5)).join(",");
    if (field.dataset) {
      field.dataset.locatedOrigin = field.value;
      field.dataset.locatedAt = String(gpsAcquiredAt);
    }
    field.dispatchEvent(new Event("input", { bubbles: true }));
    if (formElement.reportValidity()) submitTransit({
      ...Object.fromEntries(new FormData(formElement)), useCurrentLocation: true, gpsAcquiredAt,
    });
    else setTravelPositionFeedback(t("현재 위치를 출발지로 입력했어요. 목적지를 확인한 뒤 경로를 조회하세요.",
      "Your location is set as the origin. Check the destination, then find routes."));
  });
}

function travelTimeLabel(timestamp) {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat(state.lang, {
    timeZone: "Asia/Seoul", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  }).format(date);
}

function travelMinutes(minutes) {
  return new Intl.NumberFormat(state.lang, { style: "unit", unit: "minute", unitDisplay: "short" }).format(minutes);
}

function nextTripTravelCard(stop) {
  if (!stop) return "";
  const route = activeTransitRoute(stop.id);
  const weather = cachedWeather(weatherTarget("arrival", stop));
  return panel(t("다음 일정", "Next stop"), `
    <p>${esc(dateLabel(stop.date))} · ${esc(stop.time)} · ${esc(nameOf(stop))}</p>
    ${route?.departure ? `<div class="ma-travel-highlight"><div><small>${esc(t("출발 권장", "Suggested departure"))}</small>
      <strong class="ma-travel-clock">${esc(travelTimeLabel(route.departure))}</strong></div><span>${esc(travelMinutes(route.minutes))}</span></div>` : ""}
    ${weather?.status === "ok" ? `<p>${esc(t("도착 시간대", "Around arrival") + " · " + weatherSummary(weather))}</p>` : ""}
    <div class="actions ma-travel-links">
      ${button("journeystop/" + stop.id, t("경로 비교", "Compare routes"), "primary", "route")}
      ${button("travel-weather/" + stop.id, t("도착 시간대 날씨", "Weather around arrival"), "chip", "cloud")}
    </div>`);
}

document.addEventListener("input", (event) => {
  if (ui.page !== "transit" || !ui.transitCompare) return;
  const formElement = event.target.closest('form[data-form="transit"]');
  if (!formElement) return;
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
  const draft = { ...fields, from: fields.from.trim(), to: fields.to.trim() };
  const panel = formElement.closest(".panel");
  const link = panel?.querySelector('[data-external="directions"]');
  if (link) {
    const url = transitMapUrl(draft);
    link.hidden = !url;
    if (url) link.href = url;
    else link.removeAttribute("href");
  }
  const results = panel?.querySelector("[data-transit-results]");
  const query = currentTransitQuery();
  const edited = ["from", "to", "when", "date", "time", "buffer"].some((key) =>
    draft[key] !== undefined && draft[key] !== String(query[key]));
  if (results) results.hidden = edited;
});

document.addEventListener("change", (event) => {
  const { target } = event;
  if (target.id === "transit-stop") {
    if (target.value) openStopTransit(target.value);
    else route("transit", { compare: 1, manual: 1 });
  }
  const pick = target.dataset?.transitPick;
  if ((pick !== "from" && pick !== "to") || !target.value) return;
  const input = target.closest('form[data-form="transit"]')?.querySelector(`[name="${pick}"]`);
  if (!input) return;
  input.value = target.value;
  target.value = "";
  input.dispatchEvent(new Event("input", { bubbles: true }));
});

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

document.addEventListener("click", (event) => {
  if (ui.page !== "transit" || !ui.travelSample) return;
  const choice = event.target.closest("[data-transit-sample-route]")?.dataset.transitSampleRoute;
  if (!transitSample.routes.some((example) => example.id === choice)) return;
  const position = shell.querySelector(".ma-scroll")?.scrollTop ?? 0;
  if (ui.sampleJourney) ui.sampleJourney.routeId = choice;
  history.replaceState(history.state, "", ui.sampleJourney ? sampleJourneyHref("transit") : `#transit?sample=1&route=${choice}`);
  render();
  const scroll = shell.querySelector(".ma-scroll");
  if (scroll) scroll.scrollTop = position;
  shell.querySelector(`[data-transit-sample-route="${choice}"]`)?.focus({ preventScroll: true });
});
