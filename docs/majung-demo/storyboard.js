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
const walkSimulation = byId("demo-walk-simulation");
const walkCanvas = byId("demo-motion-map");
const walkPlayback = action("walk-playback");
const walkAnnouncement = byId("demo-walk-announcement");
const walkMap = createStoryboardWalkMap(walkCanvas);
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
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
const walkDuration = 6500;
const demoStart = [37.55462, 126.97064];
const routeGuides = {
  fast: [
    { title: "Walk to Seoul Station", instruction: "Cross the plaza toward the station entrance. Follow signs for Line 1.",
      sign: "서울역 입구 · 지하철 1호선", action: "I’m at the station", arrival: "Seoul Station",
      path: [demoStart, [37.55472, 126.97106], [37.55490, 126.97126], [37.555049, 126.9717005]] },
    { title: "Board Subway Line 1", instruction: "Take the train toward City Hall.",
      sign: "1호선 시청 방면", action: "I boarded" },
    { title: "Get off at Jongno 5-ga", instruction: "Check the station sign before leaving the train.",
      sign: "종로5가역", action: "I got off" },
    { title: "Walk to Gwangjang Market", instruction: "Follow the market signs from the station. This walk takes about 6 minutes.",
      sign: "광장시장", action: "I’ve arrived" },
  ],
  less: [
    { title: "Walk to the bus transfer center", instruction: "From Seoul Station Plaza, follow the bus transfer center signs. This walk takes about 1 minute.",
      sign: "서울역 버스환승센터", action: "I’m at the stop", arrival: "the bus transfer center",
      path: [demoStart, [37.55470, 126.97118], [37.55487, 126.97169], [37.55485, 126.97208], [37.5549002, 126.9722327]] },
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
let walkPlaying = false;
let walkFrame = null;
let lastWalkFrame = null;
let walkElapsed = 0;

function cancelWalkFrame() {
  if (walkFrame !== null) cancelAnimationFrame(walkFrame);
  walkFrame = null;
  lastWalkFrame = null;
}

function clearWalk() {
  walkPlaying = false;
  cancelWalkFrame();
  walkMap.clear();
  walkCanvas.dataset.progress = "0";
  walkAnnouncement.textContent = "";
}

function markWalk(progress) {
  walkMap.mark(progress);
  walkCanvas.dataset.progress = String(progress);
}

function finishWalk(automatic) {
  walkPlaying = false;
  cancelWalkFrame();
  markWalk(1);
  guideIndex = 1;
  showGuideStep();
  walkPlayback.textContent = "Replay walk";
  walkAnnouncement.textContent = `Arrived at ${guide[0].arrival}. Next: ${guide[1].title}.`;
  if (!automatic) guideTitle.focus();
}

function queueWalkFrame() {
  if (walkFrame === null && walkPlaying && !document.hidden) walkFrame = requestAnimationFrame(updateWalk);
}

function updateWalk(now) {
  walkFrame = null;
  if (!walkPlaying || step !== 3 || guideIndex !== 0 || tripProgress.hidden || document.hidden) return;
  if (lastWalkFrame !== null) walkElapsed += now - lastWalkFrame;
  lastWalkFrame = now;
  const progress = Math.min(1, walkElapsed / walkDuration);
  if (progress === 1) {
    finishWalk(true);
    return;
  }
  if (!reducedMotion.matches) markWalk(progress);
  queueWalkFrame();
}

function playWalk() {
  clearWalk();
  walkElapsed = 0;
  walkMap.show(guide[0].path);
  markWalk(0);
  walkPlayback.textContent = "Pause walk";
  walkPlaying = true;
  queueWalkFrame();
}

function showScene(next) {
  if (step === 3 && next !== 3) clearWalk();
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
  clearWalk();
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
  walkSimulation.hidden = guideIndex > 1;
}

function startGuide(route, fromOverview = false) {
  guide = routeGuides[route];
  guideIndex = 0;
  travelTitle.textContent = "Follow your route";
  rainOptions.hidden = true;
  tripProgress.hidden = false;
  showGuideStep();
  if (fromOverview) go(3);
  else guideTitle.focus();
  playWalk();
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
  startGuide("fast", true);
});
action("show-rain").addEventListener("click", () => {
  openRoutePicker();
  go(3);
});
routePicks.addEventListener("change", showRouteSelection);
action("use-route").addEventListener("click", () => {
  startGuide(routePicks.querySelector(":checked").value);
});
nextDirection.addEventListener("click", () => {
  if (guideIndex === 0) {
    finishWalk(false);
    return;
  }
  if (guideIndex === 1) clearWalk();
  if (guideIndex + 1 === guide.length) {
    go(4);
    return;
  }
  guideIndex++;
  showGuideStep();
  guideTitle.focus();
});
walkPlayback.addEventListener("click", () => {
  if (guideIndex === 1) {
    guideIndex = 0;
    showGuideStep();
    playWalk();
    return;
  }
  walkPlaying = !walkPlaying;
  walkPlayback.textContent = walkPlaying ? "Pause walk" : "Resume walk";
  if (walkPlaying) queueWalkFrame();
  else cancelWalkFrame();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) cancelWalkFrame();
  else queueWalkFrame();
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
