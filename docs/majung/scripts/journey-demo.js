"use strict";

const sampleJourneySteps = {
  images: ["점심과 계산", "Lunch and bill"],
  transit: ["박물관 가는 길", "Route to the museum"],
  weather: ["날씨와 최종 경로", "Weather and final route"],
};

function readSampleJourney(page, params) {
  if (!Object.hasOwn(sampleJourneySteps, page) || params.get("journey") !== "1") return null;
  const dish = imageDemoDishes.find((item) => item.id === params.get("dish"));
  const quantity = ["1", "2"].includes(params.get("qty")) ? Number(params.get("qty")) : null;
  const routeId = transitSample.routes.find((item) => item.id === params.get("route"))?.id || transitSample.routes[0].id;
  const weather = params.get("weather") === "clear" ? "clear" : "rain";
  const final = params.get("final");
  const finalRoute = page === "weather" && (final === routeId || final === weatherDemoPlan(weather).id)
    ? transitSample.routes.find((item) => item.id === final) : null;
  return { dish: quantity && dish ? dish : null, quantity, routeId, weather, finalRoute };
}

function sampleJourneyHref(page, overrides = {}) {
  const { dish, quantity, routeId, weather, finalRoute } = { ...ui.sampleJourney, ...overrides };
  const params = new URLSearchParams({ journey: "1" });
  if (dish && quantity) {
    params.set("dish", dish.id);
    params.set("qty", quantity);
  }
  if (page !== "images" && routeId) params.set("route", routeId);
  if (page !== "images" && weather) params.set("weather", weather);
  if (page === "weather" && finalRoute) params.set("final", finalRoute.id);
  return `#${page}?${params}`;
}

function sampleJourneyHeader() {
  const done = !!ui.sampleJourney.finalRoute;
  const index = Object.keys(sampleJourneySteps).indexOf(ui.page);
  const title = done ? t("박물관에 갈 준비를 마쳤어요", "You're ready for the museum")
    : t("경복궁에서 국립중앙박물관까지", "From Gyeongbokgung to the National Museum of Korea");
  return `<header class="ma-journey-demo-header">
    <div class="ma-journey-demo-top"><span class="ma-sample-tag">${esc(t("여행 예시 체험", "Sample journey"))}</span>
      <a href="#images">${esc(t("체험 나가기", "Exit experience"))}</a></div>
    <h1 id="sample-journey-title" tabindex="-1">${esc(title)}</h1>
    <ol class="ma-journey-demo-steps" aria-label="${esc(t("여행 체험 진행 단계", "Journey progress"))}">
      ${Object.entries(sampleJourneySteps).map(([page, label], number) => `<li${ui.page === page && !done ? ' aria-current="step"' : ""}${number < index || done ? ' class="is-complete"' : ""}>
        <span>${number + 1}</span> ${esc(pair(label))}</li>`).join("")}
    </ol>
    ${ui.page === "images" && imageDemo.step === "intro" ? `<p>${esc(t(
      "경복궁 근처에서 점심을 먹고 14시 박물관 일정에 가요. 주문을 확인한 뒤, 날씨에 맞는 이동 경로를 골라보세요.",
      "Have lunch near Gyeongbokgung and reach the museum for a 14:00 visit. Check your order, then pick a route for the weather."))}</p>` : ""}
  </header>`;
}

function sampleJourneySummary() {
  const { dish, quantity, finalRoute, weather } = ui.sampleJourney;
  const expectedAmount = dish.price * quantity;
  const receipt = imageDemoReceipt(dish, quantity);
  const rows = [
    [t("점심 주문", "Lunch order"), `${t(dish.original, dish.english)} × ${quantity} · ${money(expectedAmount)}`],
    [t("예시 영수증에서 확인한 차이", "Difference found on the sample receipt"), money(receipt.cost - expectedAmount)],
    [t("최종 경로", "Final route"), `${pair(finalRoute.label)} · ${travelMinutes(finalRoute.minutes)} · ${finalRoute.arrival}`],
    [t("도착 때 날씨와 실외 도보", "Arrival weather and outdoor walking"),
      `${pair(weatherDemoCases[weather].label)} · ${travelMinutes(finalRoute.outdoorMinutes)}`],
  ];
  return `<section class="panel ma-journey-demo-summary" aria-labelledby="sample-journey-summary-title">
    <h2 id="sample-journey-summary-title">${esc(t("오늘의 선택", "Your choices"))}</h2>
    <dl>${rows.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>
    <div class="ma-sample-actions">
      <a class="ma-sample-link" href="${esc(sampleJourneyHref("weather", { finalRoute: null }))}">${esc(t("경로 다시 고르기", "Choose a route again"))}</a>
      ${button("samplejourney-restart", t("처음부터 다시", "Start again"), "chip")}
    </div>
  </section>`;
}
