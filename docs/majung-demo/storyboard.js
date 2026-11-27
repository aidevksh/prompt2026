"use strict";

const scenes = [...document.querySelectorAll("[data-step]")];
const byId = (id) => document.getElementById(id);
const action = (name) => document.querySelector('[data-testid="' + name + '"]');
const back = byId("demo-back");
const locationPanel = byId("demo-location-panel");
const routeResult = byId("demo-route-result");
const routePicks = byId("demo-route-picks");
const routeTradeoff = byId("demo-route-tradeoff");
const tripProgress = byId("demo-trip-progress");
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
const history = [];
let step = 1;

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
  scenes[step - 1].querySelector("h1").focus({ preventScroll: true });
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
  routePicks.hidden = false;
  routeTradeoff.hidden = false;
  action("use-route").hidden = false;
  tripProgress.hidden = true;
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
  showRouteSelection();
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
action("show-rain").addEventListener("click", () => go(3));
routePicks.addEventListener("change", showRouteSelection);
action("use-route").addEventListener("click", () => {
  const walkLess = routePicks.querySelector('[value="less"]').checked;
  byId("demo-confirmed-summary").textContent = walkLess
    ? "Less walking · bus · arrive around 14:46"
    : "Fastest route · subway · arrive around 14:41";
  routePicks.hidden = true;
  routeTradeoff.hidden = true;
  action("use-route").hidden = true;
  tripProgress.hidden = false;
  byId("demo-confirmed-route").focus();
});
action("demo-arrive").addEventListener("click", () => go(4));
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
