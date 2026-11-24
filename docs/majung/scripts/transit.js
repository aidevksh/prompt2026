"use strict";

const transitLookup = { request: null, result: null, selected: 0, stop: "", stopVersion: "", mode: -1, checkedAt: 0 };
const travelStop = () => getItem(state.itinerary, ui.travelStopId);
const stopVersion = (stop) => stop ? JSON.stringify([stop.date, stop.time, stop.place, stop.name]) : "";

function coordinatePair(value) {
  const pair = Array.isArray(value) ? value : typeof value === "string" && /^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$/.test(value)
    ? value.split(",").map(Number) : [];
  return pair.length === 2 && pair.every(Number.isFinite) && Math.abs(pair[0]) <= 90 && Math.abs(pair[1]) <= 180 ? pair : null;
}

function activeTransitRoute(stop = ui.travelStopId || "") {
  return transitLookup.stop === stop && transitLookup.mode === ui.mode &&
    transitLookup.stopVersion === stopVersion(getItem(state.itinerary, stop)) &&
    Date.now() - transitLookup.checkedAt < 300000
    ? transitLookup.result?.routes?.[transitLookup.selected] : null;
}

function itineraryDestination(stop) {
  return (stop.place && places[stop.place]?.[0][0]) || nameOf(stop);
}

function transitDefaults(stop = travelStop()) {
  return stop ? {
    stop: stop.id, from: state.trip.hotel || "", to: itineraryDestination(stop),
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

function transitMapUrl(query, driving = false) {
  if (!query.to) return "";
  const params = new URLSearchParams({ api: "1", destination: query.to, travelmode: driving ? "driving" : "transit" });
  if (query.from) params.set("origin", query.from);
  return "https://www.google.com/maps/dir/?" + params;
}

function transitDirections(query, driving) {
  const url = transitMapUrl(query, driving);
  return `<a data-external="directions" ${url ? `href="${esc(url)}"` : "hidden"} target="_blank" rel="noopener noreferrer">
    ${esc(t("Google 지도에서 열기", "Open in Google Maps"))} ↗</a>`;
}

function openStopTransit(id) {
  if (!getItem(state.itinerary, id)) return;
  ui.mode = 0;
  route("transit", { stop: id });
}

function cancelTransitLookup() {
  const request = transitLookup.request;
  transitLookup.request = null;
  if (request) request.abort();
}

function transitRouteDetail(route) {
  const departure = route.departure && travelTimeLabel(route.departure);
  const arrival = route.arrival && travelTimeLabel(route.arrival);
  return `<section class="ma-travel-route-detail" aria-live="polite">
    ${departure ? `<div class="ma-travel-highlight"><div><small>${esc(t("출발 권장", "Suggested departure"))}</small>
      <strong class="ma-travel-clock">${esc(departure)}</strong></div>
      ${arrival ? `<span>${esc(t("도착 예상", "Expected arrival"))} ${esc(arrival)}</span>` : ""}</div>` : ""}
    ${!route.timed && departure ? note(t("소요 시간을 바탕으로 계산했어요. 세부 출발 시각은 지도에서 확인하세요.", "Calculated from the trip duration. Verify exact times in Maps.")) : ""}
    ${route.rides.length ? `<ol class="ma-travel-rides">${route.rides.map((ride) => `<li><strong dir="auto">${esc(ride.line || t("대중교통", "Public transit"))}</strong>
      ${ride.from || ride.to ? `<span dir="auto">${esc([ride.from, ride.to].filter(Boolean).join(" → "))}</span>` : ""}
      ${ride.headsign ? `<small dir="auto">${esc(ride.headsign)} · ${esc(t("방면", "Direction"))}</small>` : ""}</li>`).join("")}</ol>` : ""}
    <p>${route.fareKrw === null ? esc(t("제공된 요금 정보 없음", "No fare provided")) : esc(t("예상 교통비", "Estimated fare") + " · " + money(route.fareKrw))}</p>
    <p class="ma-travel-source ma-google-attribution" translate="no">Google Maps</p>
  </section>`;
}

function transitResults() {
  if (transitLookup.stop !== (ui.travelStopId || "") || transitLookup.mode !== ui.mode) return "";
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
  return `<div class="ma-travel-choices" role="group" aria-label="${esc(t("대중교통 경로", "Public transit routes"))}">
    ${result.routes.map((row, index) => `<button type="button" data-action="transit-option/${index}" aria-pressed="${index === transitLookup.selected}">
      <b>${esc(result.routes.length === 1 ? t("조회된 경로", "Available route")
        : row.preference === "LESS_WALKING" ? t("덜 걷기 우선", "Less walking") : t("환승 적게", "Fewer transfers"))}</b>
      <strong>${esc(travelMinutes(row.minutes))}</strong>
      <small>${esc(t("도보", "Walk") + " " + (row.walkMinutes === null ? "–" : travelMinutes(row.walkMinutes)) +
        " · " + t("환승", "Transfers") + " " + row.transfers)}</small>
    </button>`).join("")}</div>${transitRouteDetail(route)}
    <p class="ma-travel-source">${esc(t("경로 조회", "Route checked"))} ·
      ${esc(travelTimeLabel(new Date(transitLookup.checkedAt).toISOString()))}</p>
    ${result.partial ? note(t("일부 경로 조건을 조회하지 못했어요.", "Some route preferences could not be checked.")) : ""}`;
}

function transportView() {
  const mode = transport[ui.mode] || transport[0];
  const stop = travelStop();
  const trip = currentTransitQuery();
  const busy = !!transitLookup.request && transitLookup.mode === ui.mode && transitLookup.stop === (ui.travelStopId || "");
  const directions = ui.mode < 3 ? transitDirections(trip, ui.mode === 2) : "";
  const lookup = ui.mode < 2;
  const context = stop ? `<p>${esc(dateLabel(stop.date))} · ${esc(stop.time)} · ${esc(nameOf(stop))}</p>` : "";
  return `<div class="choices">${transport.map((row, index) =>
    button("mode/" + index, pair(row), index === ui.mode ? "active" : "", row[2])).join("")}</div>` +
    panel(t("출발지와 목적지", "Origin and destination"), context +
      `<div ${busy ? "inert" : ""}>` +
      form("transit",
        field("from", t("출발지", "From"), "text", trip.from, 'required maxlength="120" autocomplete="off"') +
        field("to", t("목적지", "Destination"), "text", trip.to, 'required maxlength="120" autocomplete="off"') +
        (lookup ? field("date", t("도착일 (한국 시각)", "Arrival date (Korea time)"), "date", trip.date) +
          field("time", t("도착 목표 시각", "Arrive by"), "time", trip.time) +
          field("buffer", t("도착 여유 (분)", "Arrival buffer (min)"), "number", trip.buffer, 'required min="0" max="60" step="1" inputmode="numeric"') : ""),
        lookup ? t("경로 비교", "Compare routes") : t("이 구간 선택", "Use this journey")) +
      `</div><div class="actions ma-travel-links">
        ${busy ? "" : button("transit-location", t("현재 위치를 출발지로", "Use my location as origin"), "chip", "pin")}
        ${directions}
      </div>` +
      `<div data-transit-results>${lookup ? transitResults() : ""}
      <div class="actions ma-travel-links">
        ${button("travel-access", t("엘리베이터·출구 확인", "Check lifts and exits"), "chip", "sliders")}
        ${button("travel-weather", t("이동 중 날씨", "Weather for the trip"), "chip", "cloud")}
        ${button("phrase/" + (ui.mode === 2 ? 2 : 3), t("현장 대화 카드", "Show Korean card"), "chip")}
      </div></div>
      <details class="ma-travel-tips"><summary>${esc(t("교통수단 이용 팁", "Travel tips"))}</summary>
        <p>${esc(t(mode[5], mode[6]))}</p>
        ${external("operator", mode[7], t("운영사에서 확인", "Open operator"))}
      </details>`);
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
  if (ui.mode < 2 && Boolean(date) !== Boolean(time)) {
    notify(t("도착일과 시간을 함께 입력하세요.", "Enter both the arrival date and time."));
    shell.querySelector(`form[data-form="transit"] [name="${date ? "time" : "date"}"]`)?.focus();
    return;
  }
  cancelTransitLookup();
  const stop = ui.travelStopId || "";
  const query = { from, to, date, time, buffer, stop, stopVersion: stopVersion(travelStop()) };
  ui.transitQuery = query;
  const mode = ui.mode;
  Object.assign(transitLookup, { stop, mode, stopVersion: query.stopVersion, result: null, selected: 0, checkedAt: 0 });
  if (mode >= 2 || location.protocol === "file:") {
    if (mode < 2) transitLookup.result = { status: "unconfigured" };
    render();
    return;
  }
  const request = new AbortController();
  transitLookup.request = request;
  render();
  const deadline = setTimeout(() => request.abort(), 15000);
  try {
    const response = await fetch("/api/transit", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: request.signal,
      body: JSON.stringify({ from, to, arrival: date && time ? date + "T" + time : "", buffer, lang: state.lang }),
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
      if (ui.page === "transit" && (ui.travelStopId || "") === stop && ui.mode === mode) render();
    }
  }
}

function locateTransitOrigin() {
  const field = shell.querySelector('form[data-form="transit"] [name="from"]');
  const unavailable = () => notify(t("현재 위치를 확인할 수 없어요. 출발지를 직접 입력하세요.", "Location unavailable. Enter your origin instead."));
  if (!field || !navigator.geolocation) return unavailable();
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    if (!field.isConnected) return;
    field.value = coords.latitude.toFixed(5) + "," + coords.longitude.toFixed(5);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.focus();
    notify(t("출발지에 현재 위치를 입력했어요.", "Your current location is ready as the origin."));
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
    const url = transitMapUrl(draft, ui.mode === 2);
    link.hidden = !url;
    if (url) link.href = url;
    else link.removeAttribute("href");
  }
  const results = panel?.querySelector("[data-transit-results]");
  const query = currentTransitQuery();
  const edited = ["from", "to", "date", "time", "buffer"].some((key) =>
    draft[key] !== undefined && draft[key] !== String(query[key]));
  if (results && ui.mode < 2) results.hidden = edited;
});
