"use strict";

let defaultForecast = null;
let defaultWeatherPending = null;
let defaultWeatherError = false;
let currentWeatherLocation = null;
let currentWeatherPosition = 0;
let tripWeatherOrigin = null;
let laterWeatherRoute = null;
let weatherTemperatureUnit = "celsius";
try {
  if (localStorage.getItem("majung-weather-unit") === "fahrenheit") weatherTemperatureUnit = "fahrenheit";
} catch { /* A temperature preference is optional. */ }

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
const weatherHourlyFields = "temperature_2m,precipitation,precipitation_probability,weather_code";
const koreaWeatherTime = () => t("한국 시간 (UTC+9)", "Korea time (UTC+9)");

function currentHour() {
  const clock = koreaClock();
  return clock.date + "T" + clock.time.slice(0, 2) + ":00";
}

function weatherTemperature(celsius) {
  const value = weatherTemperatureUnit === "fahrenheit" ? celsius * 1.8 + 32 : celsius;
  return new Intl.NumberFormat(state.lang, {
    style: "unit", unit: weatherTemperatureUnit, maximumFractionDigits: 1,
  }).format(value);
}

function weatherUnitControl() {
  return `<div class="ma-weather-units" role="group" aria-label="${esc(t("기온 단위", "Temperature unit"))}">
    ${[["celsius", "°C"], ["fahrenheit", "°F"]].map(([unit, label]) =>
      `<button type="button" class="chip" data-weather-unit="${unit}" aria-pressed="${unit === weatherTemperatureUnit}">${label}</button>`).join("")}
  </div>`;
}

function hourlyForecastBody(hours) {
  const samples = Array.isArray(hours) ? hours.filter((item) => Number.isFinite(item?.temperature) &&
    typeof item.at === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:00$/.test(item.at) &&
    Number.isFinite(Date.parse(item.at + ":00+09:00"))).slice(0, 3) : [];
  if (!samples.length) return "";
  const clock = new Intl.DateTimeFormat(state.lang, { timeZone: "Asia/Seoul", hour: "numeric", minute: "2-digit" });
  return `<div class="ma-weather-next">
    <h3>${esc(t("다음 3시간", "Next 3 hours"))}</h3>
    <ul>${samples.map((sample) => `<li><time datetime="${esc(sample.at)}:00+09:00">${esc(clock.format(new Date(sample.at + ":00+09:00")))}</time>
      <strong>${esc(weatherTemperature(sample.temperature))}</strong>
      <span>${esc(weatherSummary({ ...sample, temperature: null }))}</span></li>`).join("")}</ul>
  </div>`;
}

function defaultForecastBody(forecast = defaultForecast) {
  if (!forecast) return "";
  const checked = travelTimeLabel(forecast.issuedAt || forecast.checked);
  const at = forecast.hour + ":00+09:00";
  const rows = forecast.rows.map(([model, temperature, precipitation]) => `<div>
    <b>${esc(model)}</b><span>${Number.isFinite(temperature) ? esc(weatherTemperature(temperature)) : "—"}</span>
    <span>${Number.isFinite(precipitation) ? esc(precipitation) + " mm" : "—"}</span></div>`).join("");
  return `<div class="forecast-main"><strong>${esc(weatherTemperature(forecast.temp))}</strong>
    <div><b>${esc(t("서울", "Seoul"))}</b><small>${esc(t("예보 기준 시각", "Forecast hour"))} <time datetime="${esc(at)}">${esc(travelTimeLabel(at))}</time> · ${esc(koreaWeatherTime())}</small></div></div>
    <p>${esc(weatherSummary(forecast))}</p>
    ${hourlyForecastBody(forecast.hours)}
    <p class="ma-travel-source">${esc(t("마지막 갱신", "Last updated"))} ${esc(checked)} · ${esc(koreaWeatherTime())}</p>
    <details class="ma-weather-models"><summary>${esc(t("기상 모델", "Weather models"))}</summary>
      <div class="forecast-rows">${rows}</div>
      <small>${esc(t("강수량 · 시간대별 모델 예보", "Precipitation"))}</small>
      ${forecast.rows.some(([model, temperature]) => model === "KMA" && !Number.isFinite(temperature))
      ? note(t("이 시간의 기상청 예보를 가져올 수 없어요.", "KMA data is unavailable for this hour.")) : ""}
    </details>`;
}

function defaultWeatherNotice() {
  if (defaultWeatherPending) {
    return `<p class="note" role="status">${esc(t("예보를 불러오고 있어요.", "Loading the forecast…"))}</p>`;
  }
  if (!defaultWeatherError && !defaultForecast?.stale) return "";
  return note(defaultForecast
    ? t("마지막으로 받은 예보를 표시하고 있어요.", "Showing the last available forecast.")
    : t("예보를 가져오지 못했어요. 잠시 뒤 다시 확인하세요.", "Could not load the forecast. Try again shortly."));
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

function weatherCode(code) {
  if (code === 0 || code === 1) return "clear";
  if (code === 2) return "cloudy";
  if (code === 3) return "overcast";
  if (code === 45 || code === 48) return "fog";
  if ([71, 73, 75, 77, 85, 86].includes(code)) return "snow";
  if ([95, 96, 99].includes(code)) return "storm";
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return "rain";
  return null;
}

function browserWeatherSlot(hourly, index, model = "") {
  const suffix = model ? "_" + model : "";
  const condition = hourly["condition" + suffix]?.[index];
  return { at: hourly.time[index], temperature: hourly["temperature_2m" + suffix]?.[index],
    rainMm: hourly["precipitation" + suffix]?.[index], rainChance: hourly["precipitation_probability" + suffix]?.[index],
    condition: Object.hasOwn(weatherConditions, condition) ? condition : weatherCode(hourly["weather_code" + suffix]?.[index]) };
}

function browserWeatherHours(hourly, index, model = "") {
  return hourly.time.slice(index + 1, index + 4).map((_, offset) => browserWeatherSlot(hourly, index + offset + 1, model));
}

async function requestDefaultForecast() {
  const forecast = location.protocol === "file:" ? null
    : await weatherJson("/api/weather", { signal: AbortSignal.timeout(14000) }).catch(() => null);
  const { hourly } = forecast || await openMeteoInBrowser({
    latitude: "37.57", longitude: "126.98", timezone: "Asia/Seoul",
    hourly: weatherHourlyFields, models: "ecmwf_ifs025,best_match", forecast_days: "2",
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
  const model = ["best_match", "ecmwf_ifs025", "kma_seamless"].find((candidate) =>
    Number.isFinite(hourly["temperature_2m_" + candidate]?.[index]));
  if (!model) throw new Error("temperature unavailable");
  const current = browserWeatherSlot(hourly, index, model);
  return { ...current, temperature: null, temp: current.temperature, rows, hour: current.at, checked: Date.now(),
    hours: browserWeatherHours(hourly, index, model),
    ...(model === "kma_seamless" && forecast?.kma ? { issuedAt: forecast.kma.issuedAt, stale: forecast.kma.stale } : {}) };
}

function shouldRefreshDefaultWeather() {
  return !defaultWeatherPending && (!defaultForecast || defaultForecast.hour !== currentHour() ||
    Date.now() - defaultForecast.checked >= 300000);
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
    if (ui.page === "assistant" || (ui.page === "weather" && !ui.routeWeather)) render();
  });
  if (ui.page === "weather" && !ui.routeWeather) render();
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
  if (ui.page !== "weather") return;
  requestTravelPosition(3000, t("장소를 직접 골라 예보를 볼 수 있어요.", "Choose a place to see its forecast."), (point) => {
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

function weatherPlaces() {
  // Airport reference points from the Republic of Korea AIP, rounded for local forecasts.
  const choices = [
    ["seoul", ["서울 도심", "Central Seoul"], [37.57, 126.98]],
    ["station", ["서울역", "Seoul Station"], [37.55, 126.97]],
    ["incheon", ["인천국제공항", "Incheon International Airport"], [37.46, 126.44], [
      "인천국제공항 제1여객터미널", "Incheon Airport Terminal 1", "인천국제공항 제2여객터미널", "Incheon Airport Terminal 2",
    ]],
    ["gimpo", ["김포국제공항", "Gimpo International Airport"], [37.56, 126.80], [
      "김포공항 국내선 터미널", "Gimpo Airport domestic terminal", "김포공항 국제선 터미널", "Gimpo Airport international terminal",
    ]],
  ].map(([id, names, point, aliases = []]) => ({ id, label: t(...names), point, names: [...names, ...aliases] }));
  choices.push(
    ...Object.entries(places).filter(([, place]) => coordinatePair(place[4])).map(([id, place]) => ({
      id: "place-" + id, label: pair(place[0]), point: coordinatePair(place[4]),
      names: id === "market" ? [...place[0], "광장시장"] : place[0],
    })),
  );
  const hotel = state.trip.hotel?.trim();
  const query = currentTransitQuery();
  const sameHotel = hotel && !query.useCurrentLocation && query.from === hotel;
  const hotelPoint = coordinatePair(hotel) || (sameHotel ? coordinatePair(activeTransitRoute()?.origin) : null) ||
    choices.find((choice) => choice.names?.some((name) => name.toLowerCase() === hotel?.toLowerCase()))?.point;
  if (hotelPoint) choices.push({ id: "hotel", label: t("내 숙소", "Your hotel"), point: hotelPoint });
  return choices;
}

function weatherNamedPlace(name) {
  const normalized = typeof name === "string" ? name.trim().toLowerCase() : "";
  return normalized ? weatherPlaces().find((place) => place.names?.some((alias) => alias.toLowerCase() === normalized)) : null;
}

function weatherPlace() {
  const id = new URLSearchParams(location.hash.split("?")[1]).get("weatherPlace");
  return id ? weatherPlaces().find((place) => place.id === id) : null;
}

function weatherDestinationOption() {
  const stop = travelStop() || upcomingTransitStops()[0];
  const target = weatherTarget("arrival", stop);
  return target ? { stop, target } : null;
}

function chooseWeatherPlace(id) {
  const destination = id === "destination" ? weatherDestinationOption() : null;
  if (!destination && !weatherPlaces().some((place) => place.id === id)) return;
  currentWeatherLocation = null;
  if (destination) route("weather", { journeyWeather: 1, ...travelRouteParams(destination.stop?.id), period: "arrival" });
  else route("weather", { journeyWeather: 1, ...travelRouteParams(), period: "now", weatherPlace: id });
}

function weatherLocationControls(label) {
  const destination = weatherDestinationOption();
  const selected = weatherPlace()?.id ?? (destination && ui.weatherPeriod === "arrival" ? "destination" : "seoul");
  return `<div class="ma-weather-location">
    <p><span>${esc(t("예보 지역", "Forecast location"))}</span> <strong>${esc(label)}</strong></p>
    <div class="actions ma-travel-links">${travelPositionButtons("weather-location", t("내 주변 날씨", "Weather near me"))}
      ${currentWeatherLocation || activeTripWeatherOrigin() ? button("weather-location-clear", t("위치 사용 취소", "Stop using my location"), "chip") : ""}
    </div>
    ${travelPositionStatus()}
    <div class="ma-weather-location-picker">
      <label for="weather-place-choice">${esc(t("장소 선택", "Choose a place"))}</label>
      <select id="weather-place-choice">${weatherPlaces().map(({ id, label: name }) =>
        `<option value="${esc(id)}"${id === selected ? " selected" : ""}>${esc(name)}</option>`).join("")}
        ${destination ? `<option value="destination"${selected === "destination" ? " selected" : ""}>${esc(t("일정 목적지", "Trip destination"))} · ${esc(destination.target.label)}</option>` : ""}
      </select>
      <button type="button" class="chip" data-weather-place-apply>${esc(t("예보 보기", "View forecast"))}</button>
    </div>
    ${weatherLocationNote()}
  </div>`;
}

function weatherTarget(period = ui.weatherPeriod || "now", stop = travelStop(), includeCurrentDestination = false) {
  const trip = activeTransitRoute(stop?.id || "");
  const query = currentTransitQuery(stop);
  const validQuery = (stop?.id || "") === query.stop;
  const originLabel = validQuery && query.from && !coordinatePair(query.from) ? query.from : t("출발지", "Origin");
  const destinationLabel = validQuery && query.to && !coordinatePair(query.to) ? query.to : t("목적지", "Destination");
  const handoff = activeTripWeatherOrigin(query);
  const origin = handoff ? { ...handoff, label: t("출발지 주변", "Near the starting point") } : null;
  if (period === "departure") {
    if (origin) return { ...origin, at: trip?.departure?.slice(0, 16) || currentHour() };
    if (query.useCurrentLocation) return null;
    const point = coordinatePair(trip?.origin) || (validQuery ? coordinatePair(query.from) : null);
    return point && trip?.departure ? { point, label: originLabel, at: trip.departure.slice(0, 16) } : null;
  }
  if (period === "arrival") {
    const destination = validQuery ? query.to : "";
    const scheduled = stop && (!validQuery || destination === itineraryDestination(stop));
    const named = weatherNamedPlace(destination || (scheduled ? itineraryDestination(stop) : ""));
    const point = coordinatePair(trip?.destination) || coordinatePair(destination) ||
      (scheduled ? coordinatePair(places[stop.place]?.[4]) : null) || named?.point;
    const planned = scheduled && stop.date && stop.time ? stop.date + "T" + stop.time
      : validQuery && query.when !== "now" && query.date && query.time ? query.date + "T" + query.time : "";
    const arrival = trip?.arrival?.slice(0, 16);
    const at = arrival || planned || (includeCurrentDestination ? currentHour() : "");
    if (!point || !at) return null;
    const timing = arrival ? "arrival" : planned ? "planned" : "current";
    const label = scheduled ? nameOf(stop) : named?.label || destinationLabel;
    return { point, label, at, timing };
  }
  if (currentWeatherLocation) return { ...currentWeatherLocation, label: t("현재 위치 주변", "Near your location"), at: currentHour() };
  const selected = weatherPlace();
  if (selected) return { ...selected, at: currentHour() };
  if (origin) return { ...origin, at: currentHour() };
  const point = query.useCurrentLocation ? null : coordinatePair(trip?.origin);
  return point ? { point, label: originLabel, at: currentHour() } : chatWeatherTarget();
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
    Number.isFinite(sample.temperature) ? weatherTemperature(sample.temperature) : "",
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
  const at = sample.at + ":00+09:00";
  const checked = travelTimeLabel(sample.checkedAt || sample.issuedAt);
  return `<section class="ma-travel-forecast" aria-live="polite">
    <div class="ma-travel-highlight"><div><small>${esc(target.label)}</small>
      <strong class="ma-travel-clock">${esc(weatherTemperature(sample.temperature))}</strong></div>
      <span>${esc(t("예보 기준 시각", "Forecast hour"))} <time datetime="${esc(at)}">${esc(travelTimeLabel(at))}</time> · ${esc(koreaWeatherTime())}</span></div>
    <p>${esc(weatherSummary({ ...sample, temperature: null }))}</p>
    ${hourlyForecastBody(sample.hours)}
    ${sample.stale ? note(t("마지막으로 받은 예보를 표시하고 있어요.", "Showing the last available forecast.")) : ""}
    <p class="ma-travel-source">${external("provider", source[1], source[0])}
      ${checked ? ` · ${esc(t("마지막 갱신", "Last updated"))} ${esc(checked)} · ${esc(koreaWeatherTime())}` : ""}</p></section>`;
}

async function weatherInBrowser(target) {
  const { hourly } = await openMeteoInBrowser({
    latitude: target.point[0].toFixed(2), longitude: target.point[1].toFixed(2), timezone: "Asia/Seoul",
    forecast_days: "5", hourly: weatherHourlyFields, models: "ecmwf_ifs025",
  });
  const at = target.at.slice(0, 13) + ":00";
  const index = hourly.time.indexOf(at);
  if (index < 0 || !Number.isFinite(hourly.temperature_2m[index])) return { status: "outside_window" };
  return { status: "ok", source: "ecmwf", checkedAt: new Date().toISOString(),
    ...browserWeatherSlot(hourly, index), hours: browserWeatherHours(hourly, index) };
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
    updateWeatherScreen(key);
    return value;
  });
  weatherRequests.set(key, pending);
  updateWeatherScreen(key);
  return pending;
}

function routeArrivalWeatherTarget(route) {
  const point = coordinatePair(route?.destination);
  const at = route?.arrival?.slice(0, 16);
  return point && at ? { point, at } : null;
}

function routeArrivalWeather(route) {
  return cachedWeather(routeArrivalWeatherTarget(route));
}

function tripWeatherInTransit() {
  return ui.page === "transit" && ui.transitCompare;
}

function tripWeatherVisible() {
  return ui.page === "weather" || tripWeatherInTransit();
}

function transitWeatherTargets() {
  const stop = travelStop();
  return ui.transitWeatherOpen ? Object.keys(weatherPeriods).map((period) => weatherTarget(period, stop, true))
    : [weatherTarget("arrival", stop, true)];
}

function refreshTransitWeather(force = false) {
  if (!tripWeatherInTransit()) return;
  if (ui.transitWeatherOpen && !activeTripWeatherOrigin()) captureTripWeatherOrigin();
  const targets = new Map(transitWeatherTargets().filter(Boolean).map((target) => [weatherKey(target), target]));
  return Promise.all(Array.from(targets.values(), (target) => refreshWeather(target, force)));
}

function updateWeatherScreen(key) {
  if (ui.page === "weather") {
    if (ui.routeWeather) render();
    return;
  }
  if (!tripWeatherInTransit()) return;
  if (!key || transitWeatherTargets().some((target) => weatherKey(target) === key) ||
      weatherKey(routeArrivalWeatherTarget(weatherMoveOptions()?.later?.route)) === key) {
    updateTransitWeatherCard();
  }
}

function routeRainLikely(sample) {
  return sample?.status === "ok" && !sample.stale && sample.condition !== "snow" &&
    (["rain", "storm", "sleet"].includes(sample.condition) || sample.rainChance >= 50 || sample.rainMm >= .1);
}

const weatherMoveLabels = {
  scheduled: ["예정대로 출발", "Leave as planned"],
  walking: ["도보가 적은 경로", "Walk less"],
  later: ["출발 시간 늦추기", "Leave later"],
};

function weatherMoveDetails(item) {
  return [
    item.departure && t("출발", "Depart") + " " + travelTimeLabel(item.departure),
    item.arrival && t("도착", "Arrive") + " " + travelTimeLabel(item.arrival),
    t("이동", "Total travel") + " " + travelMinutes(item.minutes),
    Number.isFinite(item.walkMinutes) ? t("도보", "Walk") + " " + travelMinutes(item.walkMinutes) : t("도보 시간 미확인", "Walking time unavailable"),
    Number.isFinite(item.transfers) ? t("환승", "Transfers") + " " + new Intl.NumberFormat(state.lang).format(item.transfers) : "",
  ].filter(Boolean).join(" · ");
}

function weatherMoveOptions() {
  const original = activeTransitRoute();
  if (!original) return null;
  const byWalking = transitLookup.result.routes
    .filter(item => Number.isFinite(item.walkMinutes) && (!Number.isFinite(original.walkMinutes) || item.walkMinutes < original.walkMinutes))
    .sort((a, b) => a.walkMinutes - b.walkMinutes || a.minutes - b.minutes);
  const stop = weatherMoveStop();
  const walking = byWalking.find((item) => weatherMoveFitsSchedule(item, stop)) || byWalking[0];
  const later = laterWeatherRoute?.original === original ? laterWeatherRoute : null;
  return { scheduled: original, walking, later };
}

function weatherLaterDeparture(original) {
  const departure = Date.parse(original.departure);
  if (!Number.isFinite(departure)) return "";
  const next = Math.ceil(Math.max(departure + 30 * 60000, Date.now() + 2 * 60000) / 60000) * 60000;
  return new Date(next + 9 * 60 * 60000).toISOString().slice(0, 16);
}

async function lookUpLaterWeatherRoute() {
  const original = activeTransitRoute();
  const query = currentTransitQuery();
  const departure = original && weatherLaterDeparture(original);
  if (!departure || !query.from || !query.to || (laterWeatherRoute?.original === original && laterWeatherRoute.pending)) return;
  const attempt = { original, pending: true, route: null };
  laterWeatherRoute = attempt;
  updateWeatherScreen();
  try {
    const response = await fetch("/api/transit", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ from: query.from, to: query.to, departure, lang: state.lang }),
    });
    if (!response.ok) throw new Error("route lookup failed");
    const result = await response.json();
    const earliestDeparture = Date.parse(departure + ":00+09:00");
    if (result.status === "ok" && Array.isArray(result.routes)) {
      attempt.route = result.routes.find(item => item?.timed === true && Number.isFinite(item.minutes) &&
        Array.isArray(item.rides) && Date.parse(item.departure) >= earliestDeparture &&
        Date.parse(item.arrival) > Date.parse(item.departure)) || null;
    }
    const target = routeArrivalWeatherTarget(attempt.route);
    if (target && tripWeatherVisible() && laterWeatherRoute === attempt && activeTransitRoute() === original) refreshWeather(target);
  } catch {
    attempt.route = null;
  } finally {
    attempt.pending = false;
    if (tripWeatherVisible() && laterWeatherRoute === attempt && activeTransitRoute() === original) updateWeatherScreen();
  }
}

function weatherMoveFitsSchedule(item, stop) {
  return !stop || Date.parse(item.arrival) <= Date.parse(stop.date + "T" + stop.time + ":00+09:00");
}

function weatherMoveStop() {
  const stop = travelStop();
  return stop && currentTransitQuery(stop).to === itineraryDestination(stop) ? stop : null;
}

function savedWeatherMove(stop) {
  const plan = stop?.weatherMove;
  if (!plan || plan.version !== stopVersion(stop) || !Object.hasOwn(weatherMoveLabels, plan.choice)) return "";
  return t("저장한 이동", "Saved travel") + " · " + pair(weatherMoveLabels[plan.choice]) + " · " +
    [plan.departure && travelTimeLabel(plan.departure), plan.arrival && travelTimeLabel(plan.arrival)].filter(Boolean).join(" → ");
}

function confirmWeatherMove(choice) {
  const options = weatherMoveOptions();
  const item = choice === "later" ? options?.later?.route : options?.[choice];
  const stop = weatherMoveStop();
  if (!Object.hasOwn(weatherMoveLabels, choice) || !item || !weatherMoveFitsSchedule(item, stop)) return;
  confirmChange(pair(weatherMoveLabels[choice]), weatherMoveDetails(item), async () => {
    const result = await withPlannerWriteLock(() => {
      const conflict = plannerStorageConflict();
      if (conflict) return { ok: false, message: conflict };
      if (!tripWeatherVisible() || activeTransitRoute() !== options.scheduled ||
          weatherMoveStop() !== stop || !weatherMoveFitsSchedule(item, stop)) {
        return { ok: false, message: t("경로나 일정이 바뀌었어요. 다시 비교해 주세요.", "The route or itinerary changed. Compare again.") };
      }
      if (stop) {
        const previous = stop.weatherMove;
        stop.weatherMove = { version: stopVersion(stop), choice, departure: item.departure, arrival: item.arrival };
        if (!persist()) {
          if (previous) stop.weatherMove = previous;
          else delete stop.weatherMove;
          return { ok: false };
        }
      }
      if (choice === "later") {
        clearTransitFollow();
        transitLookup.result = { ...transitLookup.result, routes: [item] };
        transitLookup.selected = 0;
        transitLookup.checkedAt = Date.now();
      } else {
        chooseTransitAlternative(transitLookup.result.routes.indexOf(item));
      }
      return { ok: true };
    });
    if (result.ok) {
      render();
      if (tripWeatherInTransit()) refreshTransitWeather();
      else refreshWeather(weatherTarget());
      notify(stop ? t("일정에 이동 계획을 저장했어요.", "Travel plan saved to your itinerary.")
        : t("현재 경로에 반영했어요.", "Current route updated."));
    } else if (result.message) notify(result.message);
  });
}

function arrivalRainAdvice(target, period = ui.weatherPeriod) {
  if (period !== "arrival") return "";
  const stop = weatherMoveStop();
  const saved = savedWeatherMove(stop);
  const options = weatherMoveOptions();
  if (!options || !routeRainLikely(cachedWeather(target))) return saved ? note(saved) : "";
  const { scheduled, walking, later } = options;
  const laterForecast = routeArrivalWeather(later?.route);
  const row = (choice, item, empty, extra = "") => `<li>
    <strong>${esc(pair(weatherMoveLabels[choice]))}</strong>
    <p>${esc(item ? weatherMoveDetails(item) : empty)}</p>
    ${extra}
    ${item && (weatherMoveFitsSchedule(item, stop)
      ? button("weather-move/" + choice, stop ? t("이 이동 저장", "Save this travel plan") : t("이 이동 선택", "Choose this route"), "chip")
      : `<small>${esc(t("일정 시작 전에 도착하기 어려워요.", "This route arrives after your scheduled visit."))}</small>`) || ""}
  </li>`;
  const laterAction = !later?.route && weatherLaterDeparture(scheduled)
    ? `<button type="button" class="chip" data-action="weather-later" aria-disabled="${Boolean(later?.pending)}">
      ${esc(later && !later.pending ? t("다시 조회", "Try again")
        : t("30분 늦게 출발하는 경로 조회", "Find a route leaving 30 minutes later"))}</button>
      ${later?.pending ? `<small role="status">${esc(t("늦은 출발 경로를 찾고 있어요.", "Looking up a later departure…"))}</small>` : ""}`
    : "";
  return `<section class="ma-weather-arrival-advice">
    <h3>${esc(t("도착할 때 비", "Rain at arrival"))}</h3>
    <p>${esc(t("경로별 도착 시각과 총 도보 시간을 비교해 보세요. 시각은 한국 기준이에요.", "Compare arrival times and total walking. Times are in Korea time."))}</p>
    ${saved ? note(saved) : ""}
    <ol class="ma-weather-moves">
      ${row("scheduled", scheduled, "", `<small>${esc(t("선택한 경로", "Selected route"))}</small>`)}
      ${row("walking", walking, t("도보 시간이 더 짧다고 확인된 경로가 없어요.", "No alternative with confirmed shorter walking."))}
      ${row("later", later?.route, later && !later.pending ? t("늦은 출발 경로를 아직 확인하지 못했어요.", "A later departure could not be confirmed.") :
        t("다음 경로와 도착 예보를 조회할 수 있어요.", "Check the next route and its arrival forecast."),
        laterForecast?.status === "ok" ? `<small>${esc(weatherSummary(laterForecast))}</small>` : laterAction)}
    </ol>
    ${tripWeatherInTransit() ? "" : button("travel-transit", t("경로 비교", "Compare routes"), "chip", "route")}
  </section>`;
}

function tripWeatherLine(target) {
  if (!target) return t("경로를 조회하면 예보를 볼 수 있어요.", "Look up a route to see this forecast.");
  const sample = cachedWeather(target);
  if (sample?.status === "ok") {
    return [weatherSummary(sample), sample.stale ? t("이전 예보", "Last available forecast") : ""].filter(Boolean).join(" · ");
  }
  if (sample?.status === "outside_window") return t("해당 시간의 예보가 아직 없어요.", "No forecast is available for that time yet.");
  if (sample?.status === "unavailable") return t("예보를 가져오지 못했어요.", "Could not load the forecast.");
  return t("예보를 확인하고 있어요.", "Checking the forecast…");
}

function destinationWeatherLabel(target) {
  if (target?.timing === "arrival") return t("도착 무렵 날씨", "Weather around arrival");
  if (target?.timing === "planned") return t("일정 시각 목적지 날씨", "Destination weather at planned time");
  if (target?.timing === "current") return t("목적지 현재 날씨", "Current destination weather");
  return t("목적지 날씨", "Destination weather");
}

function tripWeatherSummary(route, stop) {
  const target = weatherTarget("arrival", stop, true);
  const rain = target?.timing === "arrival" && routeRainLikely(cachedWeather(target));
  const walking = rain && route ? weatherMoveOptions()?.walking : null;
  const canChooseWalking = walking && Number.isFinite(route.walkMinutes) && weatherMoveFitsSchedule(walking, weatherMoveStop());
  const arriveChange = walking && Math.round((Date.parse(walking.arrival) - Date.parse(route.arrival)) / 60000);
  const timing = Number.isFinite(arriveChange) && arriveChange !== 0
    ? arriveChange > 0 ? t("도착이 ", "Arrives ") + travelMinutes(arriveChange) + t(" 늦어요.", " later.")
      : t("도착이 ", "Arrives ") + travelMinutes(-arriveChange) + t(" 빨라요.", " earlier.")
    : "";
  const summary = [target?.label, target?.timing === "planned" ? target.at.slice(11, 16) : "", tripWeatherLine(target)]
    .filter(Boolean).join(" · ");
  return `<p class="ma-weather-inline-label" role="status"><strong>${esc(destinationWeatherLabel(target))}</strong>
    <span>${esc(summary)}</span></p>
    ${canChooseWalking ? `<div class="ma-weather-inline-option"><p>${esc(t("도보 ", "Walking ") +
      travelMinutes(route.walkMinutes) + " → " + travelMinutes(walking.walkMinutes) + (timing ? " · " + timing : ""))}</p>
      <button class="chip" type="button" data-transit-compare aria-controls="transit-route-options">
        ${esc(t("비 오는 날 경로 비교", "Compare routes in the rain"))}
      </button></div>` : ""}`;
}

function tripWeatherDetails(stop) {
  const targets = Object.entries(weatherPeriods).map(([period, label]) => {
    const target = weatherTarget(period, stop, true);
    return { period, label: period === "arrival" ? destinationWeatherLabel(target) : pair(label), target };
  });
  const arrival = targets.find(({ period }) => period === "arrival").target;
  const pending = targets.some(({ target }) => weatherRequests.has(weatherKey(target)));
  return `<dl class="ma-weather-trip-periods">${targets.map(({ label, target }) => `<div>
    <dt>${esc(label)}${target ? " · " + esc(target.label) : ""}</dt>
    <dd>${esc(tripWeatherLine(target))}</dd></div>`).join("")}</dl>
    ${weatherUnitControl()}
    ${forecastBody(arrival || targets[0].target)}
    ${arrivalRainAdvice(arrival?.timing === "arrival" ? arrival : null, "arrival")}
    <div class="actions ma-travel-links">
      <button type="button" class="chip" data-trip-weather-refresh aria-disabled="${pending}">${esc(t("예보 다시 조회", "Refresh forecast"))}</button>
      ${weatherWarningsLink()}
    </div>`;
}

function transitWeatherCard(route = activeTransitRoute(), stop = travelStop()) {
  return `<section class="ma-weather-inline" data-transit-weather aria-label="${esc(t("이동 중 날씨", "Weather for the trip"))}">
    <div data-trip-weather-summary>${tripWeatherSummary(route, stop)}</div>
    <details id="trip-weather-details"${ui.transitWeatherOpen ? " open" : ""}>
      <summary>${esc(t("날씨 자세히", "Weather details"))}</summary>
      <div data-trip-weather-details-body>${ui.transitWeatherOpen ? tripWeatherDetails(stop) : ""}</div>
    </details>
  </section>`;
}

function tripWeatherControlKey(element) {
  return element?.hasAttribute("data-trip-weather-refresh") ? "refresh"
    : element?.hasAttribute("data-transit-compare") ? "route-comparison"
    : element?.dataset.action || element?.dataset.weatherUnit || element?.getAttribute("href");
}

function updateTransitWeatherCard() {
  const card = document.querySelector("[data-transit-weather]");
  if (!card) return;
  const stop = travelStop();
  const focused = document.activeElement;
  const summary = card.querySelector("[data-trip-weather-summary]");
  const body = card.querySelector("[data-trip-weather-details-body]");
  const restoreFocus = summary.contains(focused) || body.contains(focused);
  const focusKey = restoreFocus ? tripWeatherControlKey(focused) : "";
  summary.innerHTML = tripWeatherSummary(activeTransitRoute(), stop);
  body.innerHTML = ui.transitWeatherOpen ? tripWeatherDetails(stop) : "";
  if (restoreFocus) {
    const replacement = focusKey && Array.from(card.querySelectorAll("button, a")).find((element) =>
      tripWeatherControlKey(element) === focusKey);
    const laterOption = focusKey === "weather-later" && card.querySelector('[data-action="weather-move/later"]');
    (replacement || laterOption || card.querySelector("summary")).focus({ preventScroll: true });
  }
}

document.addEventListener("toggle", (event) => {
  const details = event.target;
  if (!tripWeatherInTransit() || details.id !== "trip-weather-details" || !details.isConnected ||
      ui.transitWeatherOpen === details.open) return;
  ui.transitWeatherOpen = details.open;
  if (details.open) refreshTransitWeather();
  updateTransitWeatherCard();
}, true);

document.addEventListener("click", (event) => {
  if (!tripWeatherVisible()) return;
  if (tripWeatherInTransit() && event.target.closest("[data-trip-weather-refresh]")) {
    refreshTransitWeather(true);
    return;
  }
  if (event.target.closest("[data-weather-place-apply]")) {
    chooseWeatherPlace(document.getElementById("weather-place-choice")?.value);
    return;
  }
  const unit = event.target.closest("[data-weather-unit]")?.dataset.weatherUnit;
  if (!["celsius", "fahrenheit"].includes(unit) || unit === weatherTemperatureUnit) return;
  weatherTemperatureUnit = unit;
  try { localStorage.setItem("majung-weather-unit", unit); } catch { /* The current page still remembers the unit. */ }
  if (tripWeatherInTransit()) updateTransitWeatherCard();
  else render();
  document.querySelector(`[data-weather-unit="${unit}"]`)?.focus({ preventScroll: true });
});

function weatherWarningsLink() {
  return external("warnings", state.lang === "ko" ? "https://www.weather.go.kr/w/special-report/overall.do"
    : "https://www.kma.go.kr/neng/forecast/warning.do", t("기상청 특보 확인", "Check KMA weather alerts"));
}

function weatherPage() {
  if (!ui.routeWeather) {
    return panel(t("서울 날씨", "Live weather"),
      weatherLocationControls(chatWeatherTarget().label) + weatherUnitControl() + defaultForecastBody() + defaultWeatherNotice() + `<div class="actions ma-travel-links">
      ${button("refreshweather", t("현재 예보 조회", "Update weather"), "primary", "cloud")}
      ${linkPage("rescue", "chip")}
      <a class="chip" href="#weather?journeyWeather=1">${esc(t("이동 중 날씨", "Weather for the trip"))}</a>
      ${weatherWarningsLink()}
      </div>` + external("provider", "https://open-meteo.com/en/docs", t("날씨 출처", "Weather source")));
  }
  const target = weatherTarget();
  const pending = weatherRequests.has(weatherKey(target));
  const periods = Object.entries(weatherPeriods).map(([period, label]) => {
    const option = weatherTarget(period);
    return `<button type="button" data-action="weatherperiod/${period}" aria-pressed="${period === (ui.weatherPeriod || "now")}">
      <strong>${esc(period === "arrival" && option ? destinationWeatherLabel(option) : pair(label))}</strong><small>${esc(option ? option.at.slice(11, 16) : t("경로 필요", "Route needed"))}</small></button>`;
  }).join("");
  const targetTime = target && ui.weatherPeriod !== "now" ? travelTimeLabel(target.at + ":00+09:00") : "";
  const targetLabel = ui.weatherPeriod === "arrival" ? destinationWeatherLabel(target) : pair(weatherPeriods[ui.weatherPeriod || "now"]);
  return panel(t("이동 중 날씨", "Weather for the trip"), `
    ${weatherLocationControls(target?.label || t("목적지", "Destination"))}
    <div class="ma-travel-choices ma-travel-periods" role="group" aria-label="${esc(t("예보 시점", "Forecast time"))}">${periods}</div>
    ${targetTime ? `<p class="ma-travel-source">${esc(targetLabel)} · ${esc(targetTime)} · ${esc(koreaWeatherTime())}</p>` : ""}
    ${weatherUnitControl()}
    ${forecastBody(target)}
    ${arrivalRainAdvice(target)}
    ${pending && cachedWeather(target) ? `<p role="status">${esc(t("최신 예보를 확인하고 있어요.", "Checking for a newer forecast…"))}</p>` : ""}
    <div class="actions ma-travel-links">
      ${target && !pending ? button("refreshweather", t("예보 다시 조회", "Refresh forecast"), "chip", "cloud") : ""}
      ${!target ? button("travel-transit", t("교통 경로 조회", "Find a route"), "primary", "route") : ""}
      <a class="chip" href="#weather">${esc(t("서울 날씨", "Seoul weather"))}</a>
      ${weatherWarningsLink()}
    </div>`);
}

function weatherLocationNote() {
  return `<small>${esc(t("내 주변 날씨에는 약 1km 단위로 줄인 좌표를 사용해요.", "Weather near you uses your location rounded to about 1 km."))}</small>`;
}
