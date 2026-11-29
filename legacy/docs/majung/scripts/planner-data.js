"use strict";

async function plannerConditions(now, sampleScenario = "", city) {
  city ??= typeof plannerPreferences === "undefined" ? "seoul" : plannerPreferences.city ?? "seoul";
  const seoul = city === "seoul" || city === "서울";
  const unverifiedClosure = "당일 임시휴무 미확인";
  const result = { city: seoul ? "seoul" : city, rain: null, closedIds: [], sample: false, rainSource: null, weatherDate: null, venueEvidence: null };

  if (sampleScenario === "rain") {
    return {
      ...result,
      rain: true,
      rainSource: "sample",
      sample: true,
      weatherDate: now.date,
      note: "시연용 비 예시 · " + unverifiedClosure,
    };
  }
  if (sampleScenario === "closure" && seoul) {
    return {
      ...result,
      closedIds: ["deok"],
      sample: true,
      closureDate: now.date,
      note: "시연용 임시휴무 예시 · 덕수궁 · 날씨 미확인",
    };
  }

  const today = now.date === koreaClock().date;
  const reported = sampleScenario === "reported-rain";
  const weather = reported
    ? { rain: true, rainSource: "reported", weatherDate: now.date, note: "여행자가 알려준 비 · 기상 관측 미확인" }
    : today && seoul ? plannerWeather(now) : { note: "해당 날짜·지역 날씨 미확인" };
  const checkVenue = today && seoul && (!sampleScenario || reported) &&
    ["http:", "https:"].includes(location.protocol);
  // Rain the traveler reported still comes with the forecast's numbers when there are any.
  const [conditions, venueEvidence, forecast] = await Promise.all([
    weather, checkVenue ? plannerVenueEvidence(now.date) : null, reported && today && seoul ? plannerWeather(now) : null,
  ]);
  const closed = venueEvidence?.notices.status === "closed" &&
    venueEvidence.closedIds.includes("history") && now.date === koreaClock().date;
  const numbers = forecast && { tempByHour: forecast.tempByHour, chanceByHour: forecast.chanceByHour, chanceSource: forecast.chanceSource };
  return {
    ...result, ...conditions, ...numbers, venueEvidence,
    ...(closed ? { closedIds: ["history"], closureDate: now.date } : {}),
    note: conditions.note + " · " + (closed ? "서울역사박물관 당일 휴관 공지" : unverifiedClosure),
  };
}

async function plannerVenueEvidence(date) {
  try {
    const response = await fetch("/api/planner-evidence?date=" + encodeURIComponent(date),
      { signal: AbortSignal.timeout(4500) });
    if (!response.ok) return null;
    const evidence = await response.json();
    if (evidence?.id === "history" && Array.isArray(evidence.closedIds) &&
        ["closed", "no_match", "unknown"].includes(evidence.notices?.status)) return evidence;
  } catch {
    // Keep the regular-hours preview when the notice service is unavailable.
  }
  return null;
}

function plannerRainByHour(hourly, now) {
  const rainByHour = {};
  if (!Array.isArray(hourly?.time)) return rainByHour;
  const amounts = [hourly.precipitation_best_match, hourly.precipitation,
    hourly.precipitation_kma_seamless, hourly.precipitation_ecmwf_ifs025];
  const end = new Date(now.date + "T00:00:00Z");
  for (let hour = Number(now.time.slice(0, 2)); hour < 24; hour++) {
    // Open-Meteo timestamps mark the end of the preceding hour of precipitation.
    end.setUTCHours(hour + 1);
    const index = hourly.time.indexOf(end.toISOString().slice(0, 16));
    const mm = amounts.map((model) => model?.[index]).find((value) => Number.isFinite(value) && value >= 0);
    rainByHour[String(hour).padStart(2, "0") + ":00"] = mm === undefined ? null : mm > 0;
  }
  return rainByHour;
}

// Temperature at each hour and the chance of rain in the hour after it, from now to midnight.
// Each value comes from the first model that has it (KMA, then Open-Meteo, then ECMWF); a missing value stays out.
function plannerHourlyNumbers(hourly, now) {
  const tempByHour = {}, chanceByHour = {};
  let chanceSource = "";
  if (!Array.isArray(hourly?.time)) return { tempByHour, chanceByHour, chanceSource };
  const models = [["_kma_seamless", "kma"], ["_best_match", "open-meteo"], ["", "open-meteo"], ["_ecmwf_ifs025", "ecmwf"]];
  const value = (field, index) => index < 0 ? null :
    models.map(([suffix, source]) => [hourly[field + suffix]?.[index], source]).find(([number]) => Number.isFinite(number));
  const at = new Date(now.date + "T00:00:00Z");
  for (let hour = Number(now.time.slice(0, 2)); hour < 24; hour++) {
    const key = String(hour).padStart(2, "0") + ":00";
    at.setUTCHours(hour);
    const temp = value("temperature_2m", hourly.time.indexOf(at.toISOString().slice(0, 16)));
    // Like precipitation, the chance is stamped at the end of its hour.
    at.setUTCHours(hour + 1);
    const chance = value("precipitation_probability", hourly.time.indexOf(at.toISOString().slice(0, 16)));
    if (temp) tempByHour[key] = temp[0];
    if (chance && chance[0] >= 0 && chance[0] <= 100) {
      chanceByHour[key] = chance[0];
      chanceSource ||= chance[1];
    }
  }
  return { tempByHour, chanceByHour, chanceSource };
}

async function plannerWeather(now) {
  const sourceUrl = "https://open-meteo.com/en/docs";
  const query = new URLSearchParams({
    latitude: "37.57",
    longitude: "126.98",
    timezone: "Asia/Seoul",
    hourly: "temperature_2m,precipitation,precipitation_probability",
    models: "kma_seamless,ecmwf_ifs025,best_match",
    forecast_days: "2",
  });
  const endpoint = location.protocol === "file:"
    ? "https://api.open-meteo.com/v1/forecast?" + query
    : "/api/weather";
  const forecastAt = now.date + "T" + now.time.slice(0, 2) + ":00";

  try {
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(4000) });
    if (response.ok) {
      const { hourly } = await response.json();
      const rainByHour = plannerRainByHour(hourly, now);
      if (Object.values(rainByHour).some((value) => value !== null)) {
        const rain = rainByHour[forecastAt.slice(11)];
        return {
          rain, rainByHour, ...plannerHourlyNumbers(hourly, now),
          rainSource: "forecast",
          weatherDate: now.date,
          forecastAt,
          checkedAt: new Date().toISOString(),
          sourceUrl,
          note: "서울 " + forecastAt.slice(11) + " KST 기준 "
            + (rain === null ? "날씨 미확인" : rain ? "강수 예보 있음" : "강수 예보 없음")
            + " · Open-Meteo",
        };
      }
    }
  } catch {
    // A missing forecast must not prevent the itinerary preview.
  }

  return { sourceUrl, note: "오늘 해당 시간대 날씨 미확인" };
}
