"use strict";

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

function chatWeatherTarget() {
  return { point: [37.57, 126.98], label: t("서울 도심", "Central Seoul"), at: currentHour() };
}

function weatherTarget(period = ui.weatherPeriod || "now", stop = travelStop()) {
  const trip = activeTransitRoute(stop?.id || "");
  const query = currentTransitQuery(stop);
  const validQuery = (stop?.id || "") === query.stop;
  if (period === "departure") {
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
  const point = coordinatePair(trip?.origin);
  return point ? { point, label: t("출발지", "Origin"), at: currentHour() } : chatWeatherTarget();
}

const weatherKey = (target) => target && target.point.map((part) => part.toFixed(2)).join(",") +
  "/" + target.at.slice(0, 13);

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

async function weatherFromFile(target) {
  const params = new URLSearchParams({
    latitude: target.point[0].toFixed(2), longitude: target.point[1].toFixed(2), timezone: "Asia/Seoul",
    forecast_days: "5", hourly: "temperature_2m,precipitation", models: "ecmwf_ifs025",
  });
  const response = await fetch("https://api.open-meteo.com/v1/forecast?" + params, { signal: AbortSignal.timeout(16000) });
  if (!response.ok) throw new Error("weather unavailable");
  const { hourly } = await response.json();
  const at = target.at.slice(0, 13) + ":00";
  const index = hourly.time.indexOf(at);
  if (index < 0 || !Number.isFinite(hourly.temperature_2m[index])) return { status: "outside_window" };
  return { status: "ok", source: "ecmwf", at, checkedAt: new Date().toISOString(),
    temperature: hourly.temperature_2m[index], rainMm: hourly.precipitation?.[index] };
}

async function requestForecast(target) {
  if (location.protocol === "file:") return weatherFromFile(target);
  const params = new URLSearchParams({
    lat: target.point[0].toFixed(2), lon: target.point[1].toFixed(2), at: target.at,
  });
  const response = await fetch("/api/weather?" + params, { signal: AbortSignal.timeout(22000) });
  if (!response.ok) throw new Error("weather unavailable");
  const data = await response.json();
  if (!["ok", "outside_window", "unavailable"].includes(data?.status) ||
      (data.status === "ok" && (!Number.isFinite(data.temperature) ||
        !["kma", "ecmwf"].includes(data.source) || data.at !== target.at.slice(0, 13) + ":00"))) {
    throw new Error("invalid forecast");
  }
  return data;
}

function refreshWeather(target = chatWeatherTarget(), force = false) {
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
    if (["weather", "home"].includes(ui.page)) render();
    return value;
  });
  weatherRequests.set(key, pending);
  if (ui.page === "weather") render();
  return pending;
}

function weatherPage() {
  const stop = travelStop();
  const target = weatherTarget();
  const pending = weatherRequests.has(weatherKey(target));
  const periods = Object.entries(weatherPeriods).map(([period, label]) => {
    const option = weatherTarget(period, stop);
    return `<button type="button" data-action="weatherperiod/${period}" aria-pressed="${period === (ui.weatherPeriod || "now")}">
      <strong>${esc(pair(label))}</strong><small>${esc(option ? option.at.slice(11, 16) : t("경로 필요", "Route needed"))}</small></button>`;
  }).join("");
  return panel(t("이동 중 날씨", "Weather for the trip"), `
    ${stop ? `<p>${esc(nameOf(stop))} · ${esc(dateLabel(stop.date))} ${esc(stop.time)}</p>` : ""}
    <div class="ma-travel-choices ma-travel-periods" role="group" aria-label="${esc(t("예보 시점", "Forecast time"))}">${periods}</div>
    ${forecastBody(target)}
    ${pending && cachedWeather(target) ? `<p role="status">${esc(t("최신 예보를 확인하고 있어요.", "Checking for a newer forecast…"))}</p>` : ""}
    <div class="actions ma-travel-links">
      ${target && !pending ? button("refreshweather", t("예보 다시 조회", "Refresh forecast"), "chip", "cloud") : ""}
      ${!target ? button("travel-transit", t("교통 경로 조회", "Find a route"), "primary", "route") : ""}
      ${external("warnings", "https://www.weather.go.kr/w/weather/warning/status.do", t("기상청 특보 확인", "Check KMA weather alerts"))}
    </div>`);
}
