"use strict";
let forecast = null,
  weatherState = "",
  weatherPending = false;
function forecastBody() {
  if (!forecast) return weatherState ? note(weatherState) : "";
  const from = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(forecast.checked));
  return (
    '<div class="forecast-main"><strong>' +
    esc(forecast.temp) +
    "°</strong><div><b>" +
    t("서울", "Seoul") +
    "</b><small>" +
    t("업데이트", "Updated") +
    " " +
    from +
    ' KST</small></div></div><div class="forecast-rows">' +
    forecast.rows
      .map(
        (r) =>
          "<div><b>" +
          esc(r[0]) +
          "</b><span>" +
          (Number.isFinite(r[1]) ? esc(r[1]) + " °C" : "—") +
          "</span><span>" +
          (Number.isFinite(r[2]) ? esc(r[2]) + " mm" : "—") +
          "</span></div>",
      )
      .join("") +
    "</div><small>" +
    t("강수량 · 시간대별 모델 예보", "Precipitation") +
    " · " +
    esc(forecast.hour) +
    " KST</small>"
  );
}
async function refreshWeather() {
  if (weatherPending) return;
  weatherPending = true;
  weatherState = t("날씨를 불러오고 있어요", "Update weather");
  render();
  try {
    const q = new URLSearchParams({
      latitude: "37.57",
      longitude: "126.98",
      timezone: "Asia/Seoul",
      hourly: "temperature_2m,precipitation",
      models: "kma_seamless,ecmwf_ifs025,best_match",
      forecast_days: "2",
    });
    const endpoint =
      location.protocol === "file:"
        ? "https://api.open-meteo.com/v1/forecast?" + q
        : "/api/weather";
    const r = await fetch(endpoint, { signal: AbortSignal.timeout(14000) });
    if (!r.ok) throw Error();
    const data = await r.json(),
      h = data.hourly,
      n = koreaClock(),
      idx = h.time.indexOf(n.date + "T" + n.time.slice(0, 2) + ":00");
    if (idx < 0) throw Error();
    const rows = [
      ["KMA", "kma_seamless"],
      ["ECMWF", "ecmwf_ifs025"],
      ["Open-Meteo", "best_match"],
    ].map(([label, k]) => [
      label,
      h["temperature_2m_" + k]?.[idx],
      h["precipitation_" + k]?.[idx],
    ]);
    const available = rows.filter((v) => Number.isFinite(v[1]));
    if (!available.length) throw Error();
    forecast = {
      temp: available[available.length - 1][1],
      rows,
      hour: h.time[idx],
      checked: Date.now(),
    };
    weatherState = "";
  } catch {
    weatherState = t("네트워크 연결을 확인하세요", "Network unavailable");
  } finally {
    weatherPending = false;
    if (["weather", "home"].includes(ui.page)) render();
  }
}
function weatherPage() {
  return panel(
    t("서울 날씨", "Live weather"),
    forecastBody() +
      (forecast && weatherState ? note(weatherState) : "") +
      '<div class="actions">' +
      button(
        "refreshweather",
        t("현재 예보 조회", "Update weather"),
        "primary",
        "cloud",
      ) +
      linkPage("rescue", "chip") +
      "</div>" +
      external(
        "provider",
        "https://open-meteo.com/en/docs",
        t("날씨 출처", "Weather source"),
      ),
  );
}
