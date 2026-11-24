"use strict";

const transitLookup = { request: null, result: null, selected: 0, stop: "", stopVersion: "", checkedAt: 0 };
const travelStop = () => getItem(state.itinerary, ui.travelStopId);
const stopSlot = (stop) => stop.date + "T" + stop.time;
const transitClock = () => {
  const now = koreaClock();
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
    date: stop.date, time: stop.time, buffer: 15,
  } : {
    stop: "", from: t("인천국제공항", "Incheon International Airport"), to: state.trip.hotel || "",
    date: "", time: "", buffer: 15,
  };
}

function currentTransitQuery(stop = travelStop()) {
  return ui.transitQuery?.stop === (stop?.id || "") && ui.transitQuery.stopVersion === stopVersion(stop)
    ? ui.transitQuery : transitDefaults(stop);
}

function transitMapUrl(query) {
  if (!query.to) return "";
  const params = new URLSearchParams({ api: "1", destination: query.to, travelmode: "transit" });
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
  route("transit", { stop: id });
}

function startItineraryTransit() {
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

function transitRouteDetail(route) {
  const departure = route.departure && travelTimeLabel(route.departure);
  const arrival = route.arrival && travelTimeLabel(route.arrival);
  return `<section class="ma-travel-route-detail" aria-live="polite">
    ${departure ? `<div class="ma-travel-highlight"><div><small>${esc(t("출발 권장", "Suggested departure"))}</small>
      <strong class="ma-travel-clock">${esc(departure)}</strong></div>
      ${arrival ? `<span>${esc(t("도착 예상", "Expected arrival"))} ${esc(arrival)}</span>` : ""}</div>` : ""}
    ${!route.timed && departure ? note(t("소요 시간을 바탕으로 계산했어요. 세부 출발 시각은 지도에서 확인하세요.", "Calculated from the trip duration. Verify exact times in Maps.")) : ""}
    ${route.rides.length ? `<ol class="ma-travel-rides">${route.rides.map((ride) => `<li><strong dir="auto">${esc([rideVehicle(ride.vehicle), ride.line].filter(Boolean).join(" · "))}</strong>
      ${ride.from || ride.to ? `<span dir="auto">${esc([ride.from, ride.to].filter(Boolean).join(" → "))}</span>` : ""}
      ${ride.headsign ? `<small dir="auto">${esc(ride.headsign)} · ${esc(t("방면", "Direction"))}</small>` : ""}</li>`).join("")}</ol>` : ""}
    <p>${route.fareKrw === null ? esc(t("제공된 요금 정보 없음", "No fare provided")) : esc(t("예상 교통비", "Estimated fare") + " · " + money(route.fareKrw))}</p>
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
    return note(fallback[result.status] || t("경로를 가져오지 못했어요. 다시 조회하거나 Google 지도에서 확인하세요.", "Could not load routes. Try again or check Google Maps."));
  }
  const route = activeTransitRoute();
  if (!route) return note(t("조회한 경로가 오래됐어요. 출발 전에 다시 조회하세요.", "Refresh the route before leaving."));
  return `<div class="ma-travel-choices ma-transit-options" role="group" aria-label="${esc(t("대중교통 경로", "Public transit routes"))}">
    ${result.routes.map((row, index) => `<button type="button" data-action="transit-option/${index}" aria-pressed="${index === transitLookup.selected}">
      <b>${esc(index === 0 ? t("추천 경로", "Recommended") : t("대안 경로", "Alternative"))}</b>
      <strong>${esc(travelMinutes(row.minutes))}</strong>
      <small>${esc(row.rides.map((ride) => rideVehicle(ride.vehicle)).join(" → ") || t("도보", "Walk"))}</small>
      <small>${esc(t("도보", "Walk") + " " + (row.walkMinutes === null ? "–" : travelMinutes(row.walkMinutes)) +
        " · " + t("환승", "Transfers") + " " + row.transfers)}</small>
    </button>`).join("")}</div>${transitRouteDetail(route)}
    <p class="ma-travel-source">${esc(t("경로 조회", "Route checked"))} ·
      ${esc(travelTimeLabel(new Date(transitLookup.checkedAt).toISOString()))}</p>`;
}

function transportView() {
  const stop = travelStop();
  const trip = currentTransitQuery();
  const busy = !!transitLookup.request && transitLookup.stop === (ui.travelStopId || "");
  const stops = upcomingTransitStops();
  if (stop && !stops.some((item) => item.id === stop.id)) stops.unshift(stop);
  const context = stops.length ? `<label class="language-select ma-transit-stop">${esc(t("내 일정에서 목적지 선택", "Destination from your itinerary"))}
    <select id="transit-stop"><option value="">${esc(t("직접 입력", "Enter manually"))}</option>
    ${stops.map((item) => `<option value="${esc(item.id)}" ${item.id === stop?.id ? "selected" : ""}>${esc(dateLabel(item.date) + " · " + item.time + " · " + nameOf(item))}</option>`).join("")}</select></label>` : "";
  const previous = stop && previousTransitStop(stop);
  let origin = "";
  if (stop && !trip.from) origin = t("현재 위치를 사용하거나 출발지를 입력해 주세요.", "Use your location or enter a starting point.");
  else if (stop && trip.from === plannedOrigin(stop)) {
    origin = trip.from === trip.to ? t("출발지와 목적지가 같아요. 다른 곳에 있다면 현재 위치를 사용하세요.", "The origin and destination are the same. Use your current location if you're elsewhere.")
      : previous ? t("같은 날 직전 일정에서 출발", "Origin is the previous stop that day") : t("숙소에서 출발", "Origin is your accommodation");
  }
  return panel(t("추천 경로 찾기", "Find recommended routes"), context +
      (origin ? `<p>${esc(origin)}</p>` : "") +
      `<div ${busy ? "inert" : ""}>` +
      form("transit",
        field("from", t("출발지", "From"), "text", trip.from, 'required maxlength="120" autocomplete="off"') +
        field("to", t("목적지", "Destination"), "text", trip.to, 'required maxlength="120" autocomplete="off"') +
        field("date", t("도착일 (한국 시각)", "Arrival date (Korea time)"), "date", trip.date) +
          field("time", t("도착 목표 시각", "Arrive by"), "time", trip.time) +
          field("buffer", t("도착 여유 (분)", "Arrival buffer (min)"), "number", trip.buffer, 'required min="0" max="60" step="1" inputmode="numeric"'),
        t("추천 경로 조회", "Find routes")) +
      `</div><div class="actions ma-travel-links">
        ${busy ? "" : button("transit-location", t("현재 위치를 출발지로", "Use my location as origin"), "chip", "pin")}
        ${transitDirections(trip)}
      </div>` +
      `<div data-transit-results>${transitResults()}
      <div class="actions ma-travel-links">
        ${button("travel-access", t("엘리베이터·출구 확인", "Check lifts and exits"), "chip", "sliders")}
        ${button("travel-weather", t("이동 중 날씨", "Weather for the trip"), "chip", "cloud")}
        ${button("phrase/3", t("현장 대화 카드", "Show Korean card"), "chip")}
      </div></div>`);
}

async function submitTransit(values) {
  const from = values.from.trim(), to = values.to.trim();
  const previous = currentTransitQuery();
  const date = values.date ?? previous.date, time = values.time ?? previous.time;
  const buffer = values.buffer === undefined ? previous.buffer : Number(values.buffer);
  if (!from || !to || from.toLocaleLowerCase() === to.toLocaleLowerCase()) {
    notify(t("서로 다른 출발지와 목적지를 입력하세요.", "Enter a different origin and destination."));
    return;
  }
  if (Boolean(date) !== Boolean(time)) {
    notify(t("도착일과 시간을 함께 입력하세요.", "Enter both the arrival date and time."));
    shell.querySelector(`form[data-form="transit"] [name="${date ? "time" : "date"}"]`)?.focus();
    return;
  }
  cancelTransitLookup();
  const stop = ui.travelStopId || "";
  const query = { from, to, date, time, buffer, stop, stopVersion: stopVersion(travelStop()) };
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
  const arrival = date && time ? date + "T" + time : "";
  const clock = transitClock();
  const remaining = (Date.parse(arrival + ":00+09:00") - Date.parse(clock + ":00+09:00")) / 60000;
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

function locateTransitOrigin() {
  const formElement = shell.querySelector('form[data-form="transit"]');
  const field = formElement?.querySelector('[name="from"]');
  const unavailable = () => notify(t("현재 위치를 확인할 수 없어요. 출발지를 직접 입력하세요.", "Location unavailable. Enter your origin instead."));
  if (!field || !navigator.geolocation) return unavailable();
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    if (!field.isConnected) return;
    field.value = coords.latitude.toFixed(5) + "," + coords.longitude.toFixed(5);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    if (formElement.reportValidity()) submitTransit(Object.fromEntries(new FormData(formElement)));
    else field.focus();
  }, () => { if (field.isConnected) unavailable(); }, { timeout: 8000, maximumAge: 60000 });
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
  const formElement = event.target.closest('form[data-form="transit"]');
  if (!formElement || ui.page !== "transit") return;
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
  const edited = ["from", "to", "date", "time", "buffer"].some((key) =>
    draft[key] !== undefined && draft[key] !== String(query[key]));
  if (results) results.hidden = edited;
});

document.addEventListener("change", (event) => {
  if (event.target.id !== "transit-stop") return;
  if (event.target.value) openStopTransit(event.target.value);
  else route("transit", { manual: 1 });
});
