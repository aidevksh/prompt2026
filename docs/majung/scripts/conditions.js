"use strict";

let defaultForecast = null;
let defaultWeatherPending = null;
let defaultWeatherError = false;
let currentWeatherLocation = null;
let currentWeatherPosition = 0;
let tripWeatherOrigin = null;

const weatherSamples = new Map();
const weatherRequests = new Map();
const weatherPeriods = {
  now: ["지금", "Now"],
  departure: ["출발", "Departure"],
  arrival: ["도착", "Arrival"],
};
const weatherConditions = {
  clear: ["맑음", "Clear"], cloudy: ["구름 많음", "Cloudy"], overcast: ["흐림", "Overcast"],
  fog: ["안개", "Fog"], rain: ["비", "Rain"], sleet: ["비 또는 눈", "Rain or snow"],
  snow: ["눈", "Snow"], storm: ["뇌우", "Thunderstorms"],
};

function currentHour() {
  const clock = koreaClock();
  return clock.date + "T" + clock.time.slice(0, 2) + ":00";
}

function defaultForecastBody(forecast = defaultForecast) {
  if (!forecast) return "";
  const checked = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date(forecast.checked));
  const rows = forecast.rows.map(([model, temperature, precipitation]) => `<div>
    <b>${esc(model)}</b><span>${Number.isFinite(temperature) ? esc(temperature) + " °C" : "—"}</span>
    <span>${Number.isFinite(precipitation) ? esc(precipitation) + " mm" : "—"}</span></div>`).join("");
  return `<div class="forecast-main"><strong>${esc(forecast.temp)}°</strong>
    <div><b>${esc(t("서울", "Seoul"))}</b><small>${esc(t("업데이트", "Updated"))} ${esc(checked)} KST</small></div></div>
    <div class="forecast-rows">${rows}</div>
    <small>${esc(t("강수량 · 시간대별 모델 예보", "Precipitation"))} · ${esc(forecast.hour)} KST</small>
    ${forecast.rows.some(([model, temperature]) => model === "KMA" && !Number.isFinite(temperature))
    ? note(t("이 시간의 기상청 예보를 가져올 수 없어요.", "KMA data is unavailable for this hour.")) : ""}`;
}

function defaultWeatherNotice() {
  if (defaultWeatherPending) {
    return `<p class="note" role="status">${esc(t("날씨를 불러오고 있어요", "Update weather"))}</p>`;
  }
  return defaultWeatherError ? note(t("네트워크 연결을 확인하세요", "Network unavailable")) : "";
}

async function weatherJson(endpoint, options) {
  const response = await fetch(endpoint, options);
  if (!response.ok) throw new Error("weather unavailable");
  return response.json();
}

function openMeteoInBrowser(params) {
  return weatherJson("https://api.open-meteo.com/v1/forecast?" + new URLSearchParams(params), {
    signal: AbortSignal.timeout(12000), credentials: "omit", referrerPolicy: "no-referrer",
  });
}

async function requestDefaultForecast() {
  const forecast = location.protocol === "file:" ? null
    : await weatherJson("/api/weather", { signal: AbortSignal.timeout(14000) }).catch(() => null);
  const { hourly } = forecast || await openMeteoInBrowser({
    latitude: "37.57", longitude: "126.98", timezone: "Asia/Seoul",
    hourly: "temperature_2m,precipitation", models: "ecmwf_ifs025,best_match", forecast_days: "2",
  });
  const index = hourly?.time?.indexOf(currentHour()) ?? -1;
  if (index < 0) throw new Error("current hour unavailable");
  const rows = [
    ["KMA", "kma_seamless"], ["ECMWF", "ecmwf_ifs025"], ["Open-Meteo", "best_match"],
  ].map(([label, model]) => [
    label,
    hourly["temperature_2m_" + model]?.[index],
    hourly["precipitation_" + model]?.[index],
  ]);
  const available = rows.filter(([, value]) => Number.isFinite(value));
  if (!available.length) throw new Error("temperature unavailable");
  return { temp: available[available.length - 1][1], rows, hour: hourly.time[index], checked: Date.now() };
}

function refreshDefaultWeather() {
  if (defaultWeatherPending) return defaultWeatherPending;
  defaultWeatherPending = requestDefaultForecast().then((forecast) => {
    defaultForecast = forecast;
    defaultWeatherError = false;
    return forecast;
  }).catch(() => {
    defaultWeatherError = true;
    return defaultForecast;
  }).finally(() => {
    defaultWeatherPending = null;
    if (ui.page === "home" || (ui.page === "weather" && !ui.routeWeather && !ui.travelSample)) render();
  });
  if (ui.page === "weather" && !ui.routeWeather && !ui.travelSample) render();
  return defaultWeatherPending;
}

function chatWeatherTarget() {
  return { point: [37.57, 126.98], label: t("서울 도심", "Central Seoul"), at: currentHour() };
}

function roundedWeatherLocation(point) {
  return { point: point.map((part) => Number(part.toFixed(2))), position: ++currentWeatherPosition };
}

function freshTripWeatherPosition(checkedAt) {
  const age = Date.now() - checkedAt;
  return Number.isFinite(checkedAt) && age >= 0 && age < 300000;
}

function captureTripWeatherOrigin() {
  const query = currentTransitQuery();
  const point = query.useCurrentLocation && freshTripWeatherPosition(query.gpsAcquiredAt) && coordinatePair(query.from);
  tripWeatherOrigin = point ? { ...roundedWeatherLocation(point), stop: query.stop, acquiredAt: query.gpsAcquiredAt } : null;
}

function activeTripWeatherOrigin(query = currentTransitQuery()) {
  return tripWeatherOrigin && query.useCurrentLocation && tripWeatherOrigin.stop === query.stop &&
    tripWeatherOrigin.acquiredAt === query.gpsAcquiredAt && freshTripWeatherPosition(tripWeatherOrigin.acquiredAt)
    ? tripWeatherOrigin : null;
}

function locateWeather() {
  if (ui.page !== "weather" || ui.travelSample) return;
  requestTravelPosition(3000, t("서울 날씨나 일정의 날씨는 계속 볼 수 있어요.", "You can still view Seoul or trip weather."), (point) => {
    currentWeatherLocation = roundedWeatherLocation(point);
    route("weather", { journeyWeather: 1, ...travelRouteParams(), period: "now" });
  });
}

function clearWeatherLocation() {
  pendingTravelPosition = null;
  travelPositionFeedback = null;
  currentWeatherLocation = null;
  tripWeatherOrigin = null;
  render();
  refreshWeather(weatherTarget());
}

function weatherTarget(period = ui.weatherPeriod || "now", stop = travelStop()) {
  const trip = activeTransitRoute(stop?.id || "");
  const query = currentTransitQuery(stop);
  const validQuery = (stop?.id || "") === query.stop;
  const handoff = activeTripWeatherOrigin(query);
  const origin = handoff ? { ...handoff, label: t("출발지 주변", "Near the starting point") } : null;
  if (period === "departure") {
    if (origin) return { ...origin, at: trip?.departure?.slice(0, 16) || currentHour() };
    if (query.useCurrentLocation) return null;
    const point = coordinatePair(trip?.origin) || (validQuery ? coordinatePair(query.from) : null);
    return point && trip?.departure ? { point, label: t("출발지", "Origin"), at: trip.departure.slice(0, 16) } : null;
  }
  if (period === "arrival") {
    const fromRoute = coordinatePair(trip?.destination) || (validQuery ? coordinatePair(query.to) : null);
    const place = coordinatePair(places[stop?.place]?.[4]);
    const destinationEdited = stop && validQuery && query.to !== itineraryDestination(stop);
    const point = fromRoute || (!destinationEdited ? place : null);
    const planned = validQuery && query.date && query.time ? query.date + "T" + query.time
      : stop ? stop.date + "T" + stop.time : "";
    const at = trip?.arrival?.slice(0, 16) || planned;
    return point && at ? { point, label: stop && !destinationEdited ? nameOf(stop) : t("목적지", "Destination"), at } : null;
  }
  if (currentWeatherLocation) return { ...currentWeatherLocation, label: t("현재 위치 주변", "Near your location"), at: currentHour() };
  if (origin) return { ...origin, at: currentHour() };
  const point = query.useCurrentLocation ? null : coordinatePair(trip?.origin);
  return point ? { point, label: t("출발지", "Origin"), at: currentHour() } : chatWeatherTarget();
}

const weatherKey = (target) => target && (target.position ? "current/" + target.position :
  target.point.map((part) => part.toFixed(2)).join(",")) + "/" + target.at.slice(0, 13);

function cachedWeather(target) {
  const key = weatherKey(target);
  const sample = weatherSamples.get(key);
  if (!sample) return null;
  const now = Date.now();
  if (now - sample.saved < 300000) return sample.value;
  if (weatherRequests.has(key) && sample.value.status === "ok" && now - sample.received < 3600000) {
    return { ...sample.value, stale: true };
  }
  return null;
}

function weatherSummary(sample) {
  const value = new Intl.NumberFormat(state.lang, { maximumFractionDigits: 1 });
  const condition = weatherConditions[sample.condition];
  return [
    Number.isFinite(sample.temperature) ? value.format(sample.temperature) + "°C" : "",
    condition && pair(condition),
    Number.isFinite(sample.rainChance)
      ? t("강수확률", "Precipitation chance") + " " + new Intl.NumberFormat(state.lang, { style: "percent" }).format(sample.rainChance / 100)
      : Number.isFinite(sample.rainMm) ? t("예상 강수량", "Estimated precipitation") + " " + value.format(sample.rainMm) + " mm" : "",
  ].filter(Boolean).join(" · ");
}

function forecastBody(target = chatWeatherTarget(), saved = null) {
  if (!target) return note(t("경로를 먼저 조회하면 출발지와 도착 시간대 예보를 볼 수 있어요.", "Look up a route to check the forecast for your travel times."));
  const sample = saved || cachedWeather(target);
  if (!sample && weatherRequests.has(weatherKey(target)))
    return `<p role="status">${esc(t("예보를 불러오고 있어요.", "Loading the forecast…"))}</p>`;
  if (!sample) return "";
  if (sample.status === "outside_window")
    return note(t("선택한 날짜와 시간의 예보가 아직 없어요.", "A forecast is not available for this date and time yet."));
  if (sample.status !== "ok")
    return note(t("예보를 가져오지 못했어요. 잠시 뒤 다시 확인하세요.", "Could not load the forecast. Try again shortly."));
  const source = sample.source === "kma"
    ? [t("기상청 단기예보", "KMA short-range forecast"), "https://www.data.go.kr/data/15084084/openapi.do"]
    : ["ECMWF IFS · Open-Meteo", "https://open-meteo.com/en/docs/ecmwf-api"];
  return `<section class="ma-travel-forecast" aria-live="polite">
    <div class="ma-travel-highlight"><div><small>${esc(target.label)}</small>
      <strong class="ma-travel-clock">${esc(new Intl.NumberFormat(state.lang, { maximumFractionDigits: 1 }).format(sample.temperature))}°C</strong></div>
      <span>${esc(travelTimeLabel(sample.at + ":00+09:00"))}</span></div>
    <p>${esc(weatherSummary({ ...sample, temperature: null }))}</p>
    ${sample.stale ? note(t("마지막으로 받은 예보를 표시하고 있어요.", "Showing the last available forecast.")) : ""}
    <p class="ma-travel-source">${external("provider", source[1], source[0])} ·
      ${esc(sample.issuedAt ? t("발표", "Issued") : t("조회", "Checked"))}
      ${esc(travelTimeLabel(sample.issuedAt || sample.checkedAt))}</p></section>`;
}

async function weatherInBrowser(target) {
  const { hourly } = await openMeteoInBrowser({
    latitude: target.point[0].toFixed(2), longitude: target.point[1].toFixed(2), timezone: "Asia/Seoul",
    forecast_days: "5", hourly: "temperature_2m,precipitation", models: "ecmwf_ifs025",
  });
  const at = target.at.slice(0, 13) + ":00";
  const index = hourly.time.indexOf(at);
  if (index < 0 || !Number.isFinite(hourly.temperature_2m[index])) return { status: "outside_window" };
  return { status: "ok", source: "ecmwf", at, checkedAt: new Date().toISOString(),
    temperature: hourly.temperature_2m[index], rainMm: hourly.precipitation?.[index] };
}

async function requestServerForecast(target) {
  const params = {
    lat: target.point[0].toFixed(2), lon: target.point[1].toFixed(2), at: target.at,
  };
  const signal = AbortSignal.timeout(22000);
  const response = target.position ? await fetch("/api/weather", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params), signal,
  }) : await fetch("/api/weather?" + new URLSearchParams(params), { signal });
  if (!response.ok) throw new Error("weather unavailable");
  const data = await response.json();
  if (!["ok", "outside_window", "unavailable"].includes(data?.status) ||
      (data.status === "ok" && (!Number.isFinite(data.temperature) ||
        !["kma", "ecmwf"].includes(data.source) || data.at !== target.at.slice(0, 13) + ":00"))) {
    throw new Error("invalid forecast");
  }
  return data;
}

async function requestForecast(target) {
  const forecast = location.protocol === "file:" ? null : await requestServerForecast(target).catch(() => null);
  return forecast && forecast.status !== "unavailable" ? forecast : weatherInBrowser(target);
}

function refreshWeather(target = chatWeatherTarget(), force = false) {
  if (ui.page === "weather" && ui.travelSample) return;
  const key = weatherKey(target);
  if (!key || (!force && cachedWeather(target))) return;
  if (weatherRequests.has(key)) return weatherRequests.get(key);
  const pending = requestForecast(target).catch(() => ({ status: "unavailable" })).then((value) => {
    weatherRequests.delete(key);
    const old = weatherSamples.get(key);
    const now = Date.now();
    const keepPrevious = value.status === "unavailable" && old?.value.status === "ok" && now - old.received < 3600000;
    if (keepPrevious) value = { ...old.value, stale: true };
    weatherSamples.delete(key);
    weatherSamples.set(key, { value, saved: now, received: keepPrevious ? old.received : now });
    if (weatherSamples.size > 48) weatherSamples.delete(weatherSamples.keys().next().value);
    if (ui.page === "weather" && ui.routeWeather && !ui.travelSample) render();
    return value;
  });
  weatherRequests.set(key, pending);
  if (ui.page === "weather" && ui.routeWeather) render();
  return pending;
}

const weatherDemoCases = {
  rain: { label: ["도착할 때 비", "Rain at arrival"], temperature: 5, condition: "rain", rainChance: 80 },
  clear: { label: ["가는 동안 맑음", "Clear throughout"], temperature: 8, condition: "clear", rainChance: 10 },
};
let weatherDemoCase = "rain";

function weatherDemoPlan(scenario) {
  const [fastest] = transitSample.routes;
  const sheltered = transitSample.routes.reduce((best, route) => route.outdoorMinutes < best.outdoorMinutes ? route : best);
  return scenario === "rain" ? sheltered : fastest;
}

function weatherDemoForecast(label, place, time, sample) {
  const temperature = new Intl.NumberFormat(state.lang, { style: "unit", unit: "celsius" }).format(sample.temperature);
  return `<article class="ma-weather-demo-weather">
    <header><span>${esc(label)}</span><time>${esc(time)}</time></header>
    <h3>${esc(pair(place))}</h3>
    <strong>${esc(temperature)}</strong>
    <p>${esc(weatherSummary({ ...sample, temperature: null }))}</p>
  </article>`;
}

function weatherDemoDifference(minutes) {
  return t(`${travelMinutes(Math.abs(minutes))} ${minutes < 0 ? "줄어듦" : "늘어남"}`,
    `${travelMinutes(Math.abs(minutes))} ${minutes < 0 ? "less" : "more"}`);
}

function weatherDemoResult(scenario) {
  const suggested = weatherDemoPlan(scenario);
  const [fastest] = transitSample.routes;
  const requested = ui.sampleJourney?.routeId || new URLSearchParams(location.hash.split("?")[1]).get("route");
  const selected = transitSample.routes.find((route) => route.id === requested);
  const baseline = selected || fastest;
  const walkingChange = suggested.outdoorMinutes - baseline.outdoorMinutes;
  const travelChange = suggested.minutes - baseline.minutes;
  const maxWalk = Math.max(...transitSample.routes.map((route) => route.outdoorMinutes));
  const rainy = scenario === "rain";
  const guidance = rainy
    ? t("우산을 챙기고, 역 직원에게 실내 환승 동선을 확인하세요.", "Pack an umbrella and ask station staff about indoor transfers.")
    : t("예시에서는 빠른 경로로 이동하고, 도착 전에 실외 도보 구간을 확인하세요.", "In this example, take the faster route and check the outdoor walking sections before you arrive.");
  return `<div class="ma-weather-demo-forecasts" role="group" aria-label="${esc(t("출발과 도착 예시 날씨", "Example weather at departure and arrival"))}">
    ${weatherDemoForecast(t("출발", "Departure"), transitSample.origin, transitSample.departure, weatherDemoCases.clear)}
    ${weatherDemoForecast(t("도착 일정", "Arrival appointment"), transitSample.destination, transitSample.appointment, weatherDemoCases[scenario])}
  </div>
  <section class="ma-weather-demo-advice" aria-labelledby="weather-demo-advice-title">
    <h3 id="weather-demo-advice-title">${esc(t("추천 경로", "Recommended route"))} · ${esc(pair(suggested.label))}</h3>
    ${walkingChange || travelChange ? `<p class="ma-weather-demo-impact"><span>${esc(t(pair(baseline.label) + " 경로 대비", "Compared with " + pair(baseline.label)))}</span>
      ${walkingChange ? `<span>${esc(t("실외 도보", "Outdoor walking"))} ${esc(weatherDemoDifference(walkingChange))}</span>` : ""}
      ${travelChange ? `<span>${esc(t("전체 이동", "Total travel"))} ${esc(weatherDemoDifference(travelChange))}</span>` : ""}</p>` : ""}
    <p>${esc(guidance)}</p>
    <div class="ma-sample-actions">${ui.sampleJourney ? `
      <a class="ma-sample-link" href="${esc(sampleJourneyHref("weather", { finalRoute: suggested }))}">${esc(t("추천 경로로 확정", "Confirm the recommended route"))}</a>
      ${suggested !== selected ? `<a href="${esc(sampleJourneyHref("weather", { finalRoute: selected }))}">${esc(t("기존 경로 유지", "Keep my route"))}</a>` : ""}` : `
      <a class="ma-sample-link" href="#transit?sample=1&amp;route=${esc(suggested.id)}">${icon("route")}
        ${esc(t("추천 경로 보기", "See the recommended route"))}</a>`}</div>
  </section>
  <section class="ma-weather-demo-compare" aria-labelledby="weather-demo-compare-title">
    <h3 id="weather-demo-compare-title">${esc(t("경로별 실외 도보", "Outdoor walking by route"))}</h3>
    <ul>${transitSample.routes.map((route) => `<li>
      <div><strong>${esc(pair(route.label))}${route === selected ? ` <small class="ma-weather-demo-selected">${esc(t("선택한 경로", "Selected route"))}</small>` : ""}</strong>
      <span>${esc(travelMinutes(route.minutes))} ${esc(t("이동", "total"))}</span></div>
      <div class="ma-weather-demo-meter"><div aria-hidden="true"><span style="--walk-percent:${route.outdoorMinutes / maxWalk * 100}%"></span></div>
      <span>${esc(travelMinutes(route.outdoorMinutes))}</span></div>
    </li>`).join("")}</ul>
  </section>`;
}

function weatherDemo() {
  const scenario = ui.sampleJourney?.weather || weatherDemoCase;
  return panel(t("날씨에 맞춰 경로 고르기", "Choose a route for the weather"), `<div class="ma-weather-demo">
    <p class="ma-sample-tag">${esc(t("시연용 예시", "Demo example"))}</p>
    <p>${esc(t("도착 시간에 비가 올 때, 조금 더 걸려도 실외에서 걷는 시간을 줄일 수 있어요.", "If rain is due at arrival, a slightly longer route can cut your outdoor walking time."))}</p>
    <div class="ma-weather-demo-controls" role="group" aria-label="${esc(t("예시 날씨 선택", "Example weather options"))}">
      ${Object.entries(weatherDemoCases).map(([key, sample]) => `<button type="button" data-weather-demo-case="${key}" aria-pressed="${key === scenario}">${esc(pair(sample.label))}</button>`).join("")}
    </div>
    <p class="ma-sr" role="status" data-weather-demo-status></p>
    <div data-weather-demo-result>${weatherDemoResult(scenario)}</div>
    <div class="ma-sample-actions">${ui.sampleJourney ? `<a data-journey-back href="${esc(sampleJourneyHref("transit"))}">${esc(t("교통 선택으로 돌아가기", "Back to route selection"))}</a>`
      : `<a href="#weather">${esc(t("날씨 화면으로 돌아가기", "Back to weather"))}</a>`}</div>
  </div>`);
}

document.addEventListener("click", (event) => {
  const option = event.target.closest("[data-weather-demo-case]");
  if (!option || !ui.travelSample || ui.page !== "weather") return;
  const key = option.dataset.weatherDemoCase;
  if (key === (ui.sampleJourney?.weather || weatherDemoCase) || !Object.hasOwn(weatherDemoCases, key)) return;
  const demo = option.closest(".ma-weather-demo");
  if (ui.sampleJourney) {
    ui.sampleJourney.weather = key;
    history.replaceState(history.state, "", sampleJourneyHref("weather"));
  } else weatherDemoCase = key;
  for (const choice of demo.querySelectorAll("[data-weather-demo-case]")) {
    choice.setAttribute("aria-pressed", String(choice === option));
  }
  demo.querySelector("[data-weather-demo-result]").innerHTML = weatherDemoResult(key);
  if (ui.sampleJourney) demo.querySelector("[data-journey-back]").href = sampleJourneyHref("transit");
  demo.querySelector("[data-weather-demo-status]").textContent =
    t("추천 경로", "Recommended route") + " · " + pair(weatherDemoPlan(key).label);
});

function weatherPage() {
  if (ui.sampleJourney?.finalRoute) return sampleJourneySummary();
  if (ui.travelSample) return weatherDemo();
  if (!ui.routeWeather) {
    return panel(t("서울 날씨", "Live weather"),
      defaultForecastBody() + defaultWeatherNotice() + `<div class="actions ma-travel-links">
      ${button("refreshweather", t("현재 예보 조회", "Update weather"), "primary", "cloud")}
      ${travelPositionButtons("weather-location", t("내 주변 날씨", "Weather near me"))}
      ${linkPage("rescue", "chip")}
      <a class="chip" href="#weather?journeyWeather=1">${esc(t("이동 중 날씨", "Weather for the trip"))}</a>
      </div>${travelPositionStatus()}${weatherLocationNote()}` + external("provider", "https://open-meteo.com/en/docs", t("날씨 출처", "Weather source"))) +
      weatherSampleEntry();
  }
  const stop = travelStop();
  const target = weatherTarget();
  const pending = weatherRequests.has(weatherKey(target));
  const periods = Object.entries(weatherPeriods).map(([period, label]) => {
    const option = weatherTarget(period, stop);
    return `<button type="button" data-action="weatherperiod/${period}" aria-pressed="${period === (ui.weatherPeriod || "now")}">
      <strong>${esc(pair(label))}</strong><small>${esc(option ? option.at.slice(11, 16) : t("경로 필요", "Route needed"))}</small></button>`;
  }).join("");
  return weatherSampleEntry() + panel(t("이동 중 날씨", "Weather for the trip"), `
    ${stop ? `<p>${esc(nameOf(stop))} · ${esc(dateLabel(stop.date))} ${esc(stop.time)}</p>` : ""}
    <div class="ma-travel-choices ma-travel-periods" role="group" aria-label="${esc(t("예보 시점", "Forecast time"))}">${periods}</div>
    ${forecastBody(target)}
    ${pending && cachedWeather(target) ? `<p role="status">${esc(t("최신 예보를 확인하고 있어요.", "Checking for a newer forecast…"))}</p>` : ""}
    <div class="actions ma-travel-links">
      ${target && !pending ? button("refreshweather", t("예보 다시 조회", "Refresh forecast"), "chip", "cloud") : ""}
      ${travelPositionButtons("weather-location", t("내 주변 날씨", "Weather near me"))}
      ${currentWeatherLocation || activeTripWeatherOrigin() ? button("weather-location-clear", t("위치 사용 취소", "Stop using my location"), "chip") : ""}
      ${!target ? button("travel-transit", t("교통 경로 조회", "Find a route"), "primary", "route") : ""}
      <a class="chip" href="#weather">${esc(t("서울 날씨", "Seoul weather"))}</a>
      ${external("warnings", "https://www.weather.go.kr/w/weather/warning/status.do", t("기상청 특보 확인", "Check KMA weather alerts"))}
    </div>${travelPositionStatus()}${weatherLocationNote()}`);
}

function weatherLocationNote() {
  return `<small>${esc(t("내 주변 날씨에는 약 1km 단위로 줄인 좌표를 사용해요.", "Weather near you uses your location rounded to about 1 km."))}</small>`;
}

function weatherSampleEntry() {
  return travelSampleEntry("#weather?sample=1", "cloud",
    t("비가 오면 어느 경로가 나을까요?", "Which route works better in the rain?"),
    t("도착할 때 비가 내리는 예시로 실외 도보 시간과 이동 시간을 비교해 보세요.",
      "Try an example with rain at arrival and compare outdoor walking and travel time."),
    t("날씨 예시 열기", "Open weather example"));
}
