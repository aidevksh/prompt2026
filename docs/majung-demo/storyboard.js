"use strict";

const scenes = [...document.querySelectorAll("[data-step]")];
const byId = (id) => document.getElementById(id);
const action = (name) => document.querySelector('[data-testid="' + name + '"]');
const back = byId("demo-back");
const locationPanel = byId("demo-location-panel");
const routeResult = byId("demo-route-result");
const rainOptions = byId("demo-rain-options");
const routePicks = byId("demo-route-picks");
const routeTradeoff = byId("demo-route-tradeoff");
const tripProgress = byId("demo-trip-progress");
const travelTitle = byId("demo-travel-title");
const guideTitle = byId("demo-guide-title");
const nextDirection = action("next-direction");
const dishPicks = byId("demo-dish-picks");
const orderResult = byId("demo-order-result");
const orderStatus = byId("demo-order-status");
const audio = byId("demo-order-audio");
const play = action("play-order");
const dishes = {
  bindaetteok: { phrase: "빈대떡 한 장 주세요.", translation: "One mung bean pancake, please." },
  gimbap: { phrase: "김밥 한 줄 주세요.", translation: "One seaweed rice roll, please." },
  tteokbokki: { phrase: "떡볶이 일 인분 주세요.", translation: "One serving of spicy rice cakes, please." },
};
const routeGuides = {
  fast: [
    { title: "Walk to Seoul Station", instruction: "Cross the plaza toward the station entrance. Follow signs for Line 1.",
      sign: "서울역 입구 · 지하철 1호선", action: "I’m at the station" },
    { title: "Board Subway Line 1", instruction: "Take the train toward City Hall.",
      sign: "1호선 시청 방면", action: "I boarded" },
    { title: "Get off at Jongno 5-ga", instruction: "Check the station sign before leaving the train.",
      sign: "종로5가역", action: "I got off" },
    { title: "Walk to Gwangjang Market", instruction: "Follow the market signs from the station. This walk takes about 6 minutes.",
      sign: "광장시장", action: "I’ve arrived" },
  ],
  less: [
    { title: "Walk to the bus transfer center", instruction: "From Seoul Station Plaza, follow the bus transfer center signs. This walk takes about 1 minute.",
      sign: "서울역 버스환승센터", action: "I’m at the stop" },
    { title: "Board at the transfer center", instruction: "Check that the sample bus is headed toward Gwangjang Market.",
      sign: "광장시장 방면", action: "I boarded" },
    { title: "Get off at Gwangjang Market", instruction: "Check the stop name before leaving the bus.",
      sign: "광장시장 정류장", action: "I got off" },
    { title: "Walk to Gwangjang Market", instruction: "Follow the signs into the market. This walk takes about 3 minutes.",
      sign: "광장시장", action: "I’ve arrived" },
  ],
};
const history = [];
let step = 1;
let guide = routeGuides.fast;
let guideIndex = 0;

function showScene(next) {
  if (next !== 4) {
    audio.pause();
    orderStatus.textContent = "";
  }
  step = next;
  for (const scene of scenes) scene.hidden = Number(scene.dataset.step) !== step;
  byId("demo-step-label").textContent = step + " / " + scenes.length;
  back.hidden = history.length === 0;
  window.scrollTo(0, 0);
  const heading = step === 3 && !tripProgress.hidden ? guideTitle : scenes[step - 1].querySelector("h1");
  heading.focus({ preventScroll: true });
}

function go(next) {
  history.push(step);
  showScene(next);
}

function showRouteSelection() {
  const walkLess = routePicks.querySelector('[value="less"]').checked;
  routeTradeoff.textContent = walkLess
    ? "Walk 5 min less. Arrive 5 min later."
    : "Arrive 5 min earlier. Walk 5 min more.";
}

function openRoutePicker() {
  travelTitle.textContent = "Walk less in the rain";
  rainOptions.hidden = false;
  tripProgress.hidden = true;
  showRouteSelection();
}

function showGuideStep() {
  const instruction = guide[guideIndex];
  byId("demo-guide-progress").textContent = "Direction " + (guideIndex + 1) + " of " + guide.length;
  guideTitle.textContent = instruction.title;
  byId("demo-guide-instruction").textContent = instruction.instruction;
  byId("demo-guide-sign").textContent = instruction.sign;
  nextDirection.textContent = instruction.action;
}

function startGuide(route) {
  guide = routeGuides[route];
  guideIndex = 0;
  travelTitle.textContent = "Follow your route";
  rainOptions.hidden = true;
  tripProgress.hidden = false;
  showGuideStep();
}

function reset() {
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
  history.length = 0;
  locationPanel.hidden = false;
  routeResult.hidden = true;
  routePicks.querySelector('[value="fast"]').checked = true;
  openRoutePicker();
  action("demo-photo").hidden = false;
  dishPicks.hidden = true;
  for (const input of dishPicks.querySelectorAll("input")) input.checked = false;
  orderResult.hidden = true;
  showScene(1);
}

back.addEventListener("click", () => {
  const previous = history.pop();
  if (previous) showScene(previous);
});
action("reset-demo").addEventListener("click", reset);
action("demo-start").addEventListener("click", () => go(2));
action("direct-menu").addEventListener("click", () => go(4));
action("demo-location").addEventListener("click", () => {
  locationPanel.hidden = true;
  routeResult.hidden = false;
  const map = byId("demo-station-map");
  if (!map.hasAttribute("src")) map.src = map.dataset.src;
  byId("demo-location-found").focus();
});
action("start-directions").addEventListener("click", () => {
  routePicks.querySelector('[value="fast"]').checked = true;
  startGuide("fast");
  go(3);
});
action("show-rain").addEventListener("click", () => {
  openRoutePicker();
  go(3);
});
routePicks.addEventListener("change", showRouteSelection);
action("use-route").addEventListener("click", () => {
  startGuide(routePicks.querySelector(":checked").value);
  guideTitle.focus();
});
nextDirection.addEventListener("click", () => {
  if (guideIndex + 1 === guide.length) {
    go(4);
    return;
  }
  guideIndex++;
  showGuideStep();
  guideTitle.focus();
});
byId("demo-change-route").addEventListener("click", () => {
  openRoutePicker();
  routePicks.querySelector(":checked").focus();
});
action("demo-photo").addEventListener("click", () => {
  action("demo-photo").hidden = true;
  dishPicks.hidden = false;
  byId("demo-dishes-title").focus();
});
dishPicks.addEventListener("change", ({ target }) => {
  const dish = dishes[target.value];
  if (!dish) return;
  audio.pause();
  audio.src = "majung-demo/audio/" + target.value + ".wav";
  action("order-phrase").textContent = dish.phrase;
  byId("demo-order-translation").textContent = dish.translation;
  orderStatus.textContent = "";
  orderResult.hidden = false;
});

play.addEventListener("click", async () => {
  if (!audio.src) return;
  try {
    audio.currentTime = 0;
    await audio.play();
  } catch {
    orderStatus.textContent = "Playback is unavailable. Show the phrase above to order.";
  }
});
audio.addEventListener("playing", () => { orderStatus.textContent = "Playing Korean order."; });
audio.addEventListener("ended", () => { orderStatus.textContent = "Playback complete."; });
