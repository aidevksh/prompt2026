"use strict";

const sampleJourneySteps = {
  transit: ["박물관 가는 길", "Route to the museum"],
  weather: ["날씨와 최종 경로", "Weather and final route"],
};

function readSampleJourney(page, params) {
  if (!Object.hasOwn(sampleJourneySteps, page) || params.get("journey") !== "1") return null;
  const routeId = transitSample.routes.find((item) => item.id === params.get("route"))?.id || transitSample.routes[0].id;
  const weather = params.get("weather") === "clear" ? "clear" : "rain";
  const final = params.get("final");
  const finalRoute = page === "weather" && (final === routeId || final === weatherDemoPlan(weather).id)
    ? transitSample.routes.find((item) => item.id === final) : null;
  return { routeId, weather, finalRoute };
}

function sampleJourneyHref(page, overrides = {}) {
  const { routeId, weather, finalRoute } = { ...ui.sampleJourney, ...overrides };
  const params = new URLSearchParams({ journey: "1" });
  if (routeId) params.set("route", routeId);
  if (weather) params.set("weather", weather);
  if (page === "weather" && finalRoute) params.set("final", finalRoute.id);
  return `#${page}?${params}`;
}

function sampleDemoChooser() {
  return travelSampleEntry("#images?sample=1", "camera", t("이미지", "Images"),
    t("메뉴를 골라 한국어로 주문하고 영수증과 대조해 보세요.", "Order in Korean and check the bill against your order."),
    t("이미지 예시 시작", "Try the image example")) +
    travelSampleEntry("#transit?journey=1", "route", t("이동 · 교통과 날씨", "Getting around · Transit and weather"),
      t("박물관으로 가는 경로를 비교하고 도착 날씨에 맞춰 최종 경로를 골라보세요.", "Compare routes to the museum and choose one for the arrival weather."),
      t("이동 예시 시작", "Try the travel example"));
}

function sampleDemoHeader(title, details = "") {
  return `<header class="ma-journey-demo-header">
    ${ui.page === "demo" ? "" : `<div class="ma-journey-demo-top">
      <span class="ma-sample-tag">${esc(ui.imageSample ? t("이미지 예시", "Image example") : t("이동 예시", "Getting-around example"))}</span>
      <a class="ma-demo-index-link" href="#demo">${esc(t("체험 목록", "All examples"))}</a>
    </div>`}
    <h1 id="sample-journey-title" tabindex="-1">${esc(title)}</h1>${details}
  </header>`;
}

function sampleJourneyHeader() {
  const done = !!ui.sampleJourney.finalRoute;
  const index = Object.keys(sampleJourneySteps).indexOf(ui.page);
  const title = done ? t("박물관에 갈 준비를 마쳤어요", "You're ready for the museum")
    : t("경복궁에서 국립중앙박물관까지", "From Gyeongbokgung to the National Museum of Korea");
  return sampleDemoHeader(title, `
    <ol class="ma-journey-demo-steps" aria-label="${esc(t("여행 체험 진행 단계", "Journey progress"))}">
      ${Object.entries(sampleJourneySteps).map(([page, label], number) => `<li${ui.page === page && !done ? ' aria-current="step"' : ""}${number < index || done ? ' class="is-complete"' : ""}>
        <span>${number + 1}</span> ${esc(pair(label))}</li>`).join("")}
    </ol>`);
}

function sampleJourneySummary() {
  const { finalRoute, weather } = ui.sampleJourney;
  const rows = [
    [t("목적지 일정", "Destination appointment"), `${pair(transitSample.destination)} · ${transitSample.appointment}`],
    [t("최종 경로", "Final route"), `${pair(finalRoute.label)} · ${travelMinutes(finalRoute.minutes)} · ${finalRoute.arrival}`],
    [t("도착 때 날씨와 실외 도보", "Arrival weather and outdoor walking"),
      `${pair(weatherDemoCases[weather].label)} · ${travelMinutes(finalRoute.outdoorMinutes)}`],
  ];
  return `<section class="panel ma-journey-demo-summary" aria-labelledby="sample-journey-summary-title">
    <h2 id="sample-journey-summary-title">${esc(t("이동 계획", "Your travel plan"))}</h2>
    <dl>${rows.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>
    <div class="ma-sample-actions">
      <a class="ma-sample-link" href="${esc(sampleJourneyHref("weather", { finalRoute: null }))}">${esc(t("경로 다시 고르기", "Choose a route again"))}</a>
      ${button("samplejourney-restart", t("처음부터 다시", "Start again"), "chip")}
    </div>
  </section>`;
}
