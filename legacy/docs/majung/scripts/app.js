"use strict";
const storageKey = globalThis.majungJudgeWalk ? "majung.judge-market.v1"
  : globalThis.majungGuidedPreview ? "majung.guided-preview.v1"
  : itineraryDemo ? "majung.itinerary-demo.v1" : "majung.travel.v1";
function travelStorage() {
  return globalThis.majungJudgeWalk ? sessionStorage : localStorage;
}
let lastStoredState = null;
function restore() {
  try {
    lastStoredState = travelStorage().getItem(storageKey);
    const data = JSON.parse(lastStoredState);
    if (data?.version === 1 && Array.isArray(data.itinerary) && pages.home)
      return { ...structuredClone(initial), ...data };
  } catch {}
  const defaults = itineraryDemo ? itinerarySample() : structuredClone(initial);
  if (globalThis.majungGuidedPreview) defaults.itinerary = globalThis.majungGuidedPreview.itinerary();
  if (globalThis.majungJudgeWalk) defaults.itinerary = globalThis.majungTravelExample.itinerary();
  return defaults;
}
let state = restore();
if (!Object.hasOwn(themeModes, state.themeMode)) state.themeMode = "system";
const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
const browserThemeColor = document.querySelector('meta[name="theme-color"]');
function applyTheme() {
  const theme =
    state.themeMode === "system"
      ? systemTheme.matches
        ? "dark"
        : "light"
      : state.themeMode;
  document.documentElement.dataset.theme = theme;
  browserThemeColor.content = theme === "dark" ? "#20192b" : "#f8f7fc";
}
applyTheme();
systemTheme.addEventListener("change", () => {
  if (state.themeMode === "system") applyTheme();
});
state.lang =
  state.languageMode === "system"
    ? systemLanguage()
    : languageCodes.includes(state.languageMode)
      ? state.languageMode
      : systemLanguage();
for (const row of Object.values(state.catalogRecords || {})) importPlace(row);
const ui = {
  page: "home",
  place: "",
  edit: "",
  entryDay: "",
  mode: 0,
  legacyTransitQuery: null,
  delay: 0,
  scan: "menu",
  menuTransit: null,
  menuFromHome: false,
  query: "",
  age: "",
  country: "",
  transitCompare: false,
  transitWeatherOpen: false,
  routeWeather: false,
  receipt: null,
  phrase: 0,
  customPhrase: "",
  menuText: state.lastMenu?.original || "",
  menuTranslation: state.lastMenu?.translation || "",
  menuPrice: state.lastMenu?.price ?? "",
};
let messageTimer,
  confirmTask,
  returnFocus,
  modelReady = false,
  chatPhotoStatus = "off",
  imageProvider = "",
  menuProvider = "",
  docentProvider = "",
  receiptProvider = "";
const shell = document.getElementById("shell"),
  layer = document.getElementById("layer");
function notify(s) {
  const n = document.querySelector("#notice");
  n.textContent = s;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => (n.textContent = ""), 3500);
}
function persist() {
  try {
    const serialized = JSON.stringify(state);
    travelStorage().setItem(storageKey, serialized);
    lastStoredState = serialized;
    return true;
  } catch {
    notify(t("기기 저장 공간을 확인하세요.", "Device storage unavailable."));
    return false;
  }
}
function applyDisplayPreferences() {
  document.documentElement.classList.toggle("large", Boolean(state.large));
  document.documentElement.classList.toggle("contrast", Boolean(state.contrast));
}

function render(focus = false) {
  stopTransitMapWatch();
  if (transitLiveGuide.hash !== null) syncTransitLiveGuide();
  const activeCommand = document.activeElement?.dataset.action;
  if (!state.contextManualStage) state.stage = inferTravelStage();
  document.documentElement.lang = state.lang;
  document.documentElement.dir = ["ar", "he", "fa", "ur"].includes(state.lang)
    ? "rtl"
    : "ltr";
  document.body.dataset.page = ui.page;
  applyDisplayPreferences();
  document.title = pair(pages[ui.page]) + " · Majung";
  drawWorkspace(focus, activeCommand);
}
function route(key, params = {}) {
  const hash =
    "#" +
    key +
    (Object.keys(params).length ? "?" + new URLSearchParams(params) : "");
  if (location.hash === hash) {
    readRoute();
    return;
  }
  location.hash = hash;
}
function travelRouteParams(stop = ui.travelStopId) {
  if (stop) return { stop };
  const params = new URLSearchParams(location.hash.split("?")[1]);
  return params.get("manual") === "1" ? { manual: 1 } : {};
}
function menuTransitHref() {
  if (!ui.menuTransit) return "";
  return "#transit?" + new URLSearchParams({ compare: 1, ...ui.menuTransit });
}
function openMenuOrder() {
  const params = { n: 1, order: 1, from: "menu" };
  if (ui.menuTransit) Object.assign(params, { journey: "transit", ...ui.menuTransit });
  else if (ui.menuFromHome) params.journey = "home";
  route("showcard", params);
}
function readRoute() {
  globalThis.majungTravelExample?.stopOrder();
  closeDialog(false);
  if (pendingTravelPosition?.hash !== location.hash) pendingTravelPosition = null;
  if (travelPositionFeedback?.hash !== location.hash) travelPositionFeedback = null;
  resetItineraryPosition();
  const [raw, query] = location.hash.slice(1).split("?"),
    params = new URLSearchParams(query);
  ui.page = Object.hasOwn(pages, raw) ? raw : "home";
  if (ui.page !== "home" && ui.page !== "assistant") {
    chatMobilityLeave();
    chatPhotoLeave();
  }
  if (ui.page === "planner") enterPlanner(params);
  else leavePlanner();
  if (ui.page !== "weather") currentWeatherLocation = null;
  ui.transitCompare = ui.page === "transit" &&
    (params.get("compare") === "1" || params.get("manual") === "1" || !!params.get("stop"));
  ui.transitWeatherOpen = ui.transitCompare && params.get("weather") === "1";
  ui.routeWeather = ui.page === "weather" &&
    (params.get("journeyWeather") === "1" || !!params.get("stop") || Object.hasOwn(weatherPeriods, params.get("period")));
  if (!ui.routeWeather && !ui.transitCompare) tripWeatherOrigin = null;
  ui.travelStopId = "";
  if (ui.transitCompare || ui.routeWeather || ui.page === "access") {
    const stop = getItem(state.itinerary, params.get("stop"));
    if (stop) ui.travelStopId = stop.id;
    else if (ui.transitCompare && params.get("manual") !== "1") ui.travelStopId = upcomingTransitStops()[0]?.id || "";
  }
  ui.weatherPeriod = Object.hasOwn(weatherPeriods, params.get("period"))
    ? params.get("period") : ui.travelStopId ? "arrival" : "now";
  if (!ui.transitCompare || transitLookup.stop !== ui.travelStopId) cancelTransitLookup();
  if (transitLiveGuide.hash !== null && !transitLiveGuideIsCurrent(transitFollow.route)) clearTransitLiveGuide();
  ui.menuOrder = ui.page === "showcard" && params.get("from") === "menu" && params.get("order") === "1";
  ui.menuFromChat = ui.menuOrder && params.get("journey") === "chat";
  ui.menuTranslationLang = "";
  ui.edit = params.get("id") || "";
  ui.receipt = ui.page === "expense" && (ui.edit || params.get("source") === "receipt")
    ? getReceiptDraft(ui.edit) || null : null;
  ui.receiptDetails = false;
  ui.place = Object.hasOwn(places, params.get("place"))
    ? params.get("place")
    : "";
  const visitDay = params.get("day") || "";
  ui.entryDay =
    ui.page === "entry" && /^\d{4}-\d{2}-\d{2}$/.test(visitDay) ? visitDay : "";
  if (ui.page === "place" && !ui.place) ui.place = "palace";
  if (ui.page === "scan") ui.scan = params.get("mode") === "receipt" ? "receipt" : "menu";
  const menuScan = ui.page === "scan" && ui.scan === "menu";
  ui.menuFromHome = (menuScan && params.get("from") === "home") ||
    (ui.menuOrder && params.get("journey") === "home");
  ui.menuTransit = null;
  if ((menuScan && params.get("from") === "transit") ||
      (ui.menuOrder && params.get("journey") === "transit")) {
    const stop = getItem(state.itinerary, params.get("stop"));
    if (stop) ui.menuTransit = { stop: stop.id };
    else if (params.get("manual") === "1") ui.menuTransit = { manual: 1 };
  }
  if (ui.page === "showcard") {
    ui.phrase = Math.min(
      expressions.length - 1,
      Math.max(0, Number(params.get("n")) || 0),
    );
    const order = params.get("order") === "1";
    const menu = order ? state.lastMenu : findTurn(params.get("menu"));
    ui.customPhrase = "";
    if (menu?.original && (order || menu.kind === "menu")) {
      ui.menuText = menu.original;
      ui.menuTranslation = menu.translation || "";
      ui.menuPrice = menu.price ?? "";
      ui.menuTranslationLang = languageCodes.includes(menu.language) ? menu.language : "";
      ui.customPhrase = order ? menuOrderPhrase(menu) : menu.original;
    }
  }
  if (!(ui.page === "scan" && ui.scan === "menu") && !ui.menuOrder) {
    clearMenuPhoto();
  }
  if (ui.page !== "docent") clearDocentPhoto();
  if (ui.page !== "scan" || ui.scan !== "receipt") clearReceiptScan();
  render(true);
  if (ui.page === "trip" && params.get("focus") === "hotel")
    shell.querySelector('form[data-form="trip"] [name="hotel"]')?.focus();
  if (ui.page === "community" && location.protocol !== "file:")
    refreshReviews();
  if (ui.page === "weather") {
    if (ui.routeWeather) refreshWeather(weatherTarget());
    else if (shouldRefreshDefaultWeather()) refreshDefaultWeather();
  }
  if (ui.transitCompare) {
    startItineraryTransit();
    refreshTransitWeather();
  }
  window.scrollTo(0, 0);
}
function closeDialog(focus = true) {
  const d = layer.querySelector("dialog");
  if (d) {
    d.close();
    layer.innerHTML = "";
    if (focus) {
      const trigger = returnFocus?.isConnected ? returnFocus : returnFocus?.dataset.action ?
        shell.querySelector('[data-action="' + CSS.escape(returnFocus.dataset.action) + '"]') :
        d.dataset.kind === "accessibility" ? shell.querySelector('[data-action="accessibility"]') : null;
      (trigger || document.querySelector("#content"))?.focus();
    }
  }
}
function dialog(title, html, kind) {
  const existing = layer.querySelector("dialog");
  if (!existing) {
    returnFocus = document.activeElement;
    layer.innerHTML =
      '<dialog class="modal" aria-labelledby="dialogTitle"></dialog>';
  }
  const d = layer.querySelector("dialog");
  d.dataset.kind = kind;
  d.innerHTML =
    '<div class="row heading"><h2 id="dialogTitle">' +
    esc(title) +
    '</h2><button data-action="close" class="dialog-close" aria-label="' +
    t("닫기", "Close") +
    '">' +
    icon("close") +
    "</button></div>" +
    html;
  if (!d.open) d.showModal();
  d.oncancel = (e) => {
    e.preventDefault();
    closeDialog();
  };
}
function openAccessibilitySettings() {
  const options = [
    ["large", t("큰 글씨", "Larger text")],
    ["contrast", t("고대비", "High contrast")],
  ];
  dialog(t("화면 접근성", "Display accessibility"), `<div class="ma-display-options">
    ${options.map(([key, label]) => `<label>
      <span>${esc(label)}</span>
      <input type="checkbox" name="display-preference" value="${key}" ${state[key] ? "checked" : ""}>
    </label>`).join("")}
    ${button("close", t("완료", "Done"), "primary")}
  </div>`, "accessibility");
}
async function saveAccessibilityPreference(control) {
  const key = control.value;
  const checked = control.checked;
  const result = await withPlannerWriteLock(() => {
    const conflict = plannerStorageConflict();
    if (conflict) return { ok: false, message: conflict };
    const previous = state[key];
    state[key] = checked;
    if (persist()) return { ok: true };
    state[key] = previous;
    return { ok: false };
  });
  if (!result.ok) {
    control.checked = Boolean(state[key]);
    if (result.message) notify(result.message);
  }
  applyDisplayPreferences();
}
function confirmChange(title, details, run) {
  if (captureChatConfirmation) {
    captureChatConfirmation({ title, details, run });
    return;
  }
  confirmTask = run;
  dialog(
    title,
    "<p>" +
      esc(details) +
      '</p><div class="actions">' +
      button("confirm", t("확인", "Confirm"), "primary") +
      button("close", t("취소", "Cancel"), "chip") +
      "</div>",
    "confirm",
  );
}
function success(key, msg) {
  persist();
  closeDialog();
  if (key) route(key);
  else render();
  notify(msg || t("저장했어요.", "Saved."));
}
function speakKorean(phrase) {
  if (!window.speechSynthesis) {
    notify(t("이 기기는 음성 재생을 지원하지 않아요.", "Audio playback unavailable on this device."));
    return;
  }
  const utterance = new SpeechSynthesisUtterance(phrase);
  utterance.lang = "ko-KR";
  utterance.rate = 0.88;
  const koreanVoice = speechSynthesis.getVoices().find((voice) => /^ko(?:-|_|$)/i.test(voice.lang));
  if (koreanVoice) utterance.voice = koreanVoice;
  utterance.onerror = () => notify(t("한국어 음성을 확인하세요.", "Check Korean voice availability."));
  speechSynthesis.cancel();
  speechSynthesis.speak(utterance);
}
function dispatch(id, onComplete) {
  const [action, key, sub] = id.split("/");
  if (action.startsWith("judge-") && globalThis.majungJudgeWalk?.action(id)) return;
  if (action.startsWith("chat-") && (chatHomeAction(id) || chatMobilityAction(id) || chatPhotoAction(id))) return;
  if (action === "guided-preview-reset" && globalThis.majungGuidedPreview) {
    try { localStorage.removeItem(storageKey); } catch {}
    history.replaceState(null, "", "#home");
    location.reload();
    return;
  }
  if (action === "menu-preview-photo" && globalThis.majungGuidedPreview && ui.page === "scan" && ui.scan === "menu") {
    menuScan.result = globalThis.majungGuidedPreview.menu(menuLanguage());
    redrawMenu(true);
    return;
  }
  if (["menu-cancel", "receipt-cancel", "docent-cancel"].includes(action)) {
    cancelPhotoAnalysis(action.split("-")[0]);
    return;
  }
  if (action === "menu-camera" || action === "menu-file") {
    if (!menuScan.pending) document.getElementById(action)?.click();
    return;
  }
  if (action === "menu-retry") {
    readMenuPhoto();
    return;
  }
  if (action === "menu-bridge-send" && ui.page === "scan" && ui.scan === "menu") {
    readMenuPhoto(true);
    return;
  }
  if (action === "menu-bridge-discard" && ui.page === "scan" && ui.scan === "menu") {
    clearMenuPhoto();
    redrawMenu(true);
    return;
  }
  if (action === "menu-item") {
    selectMenuItem(Number(key));
    return;
  }
  if (action === "order-quantity") return adjustOrderQuantity(key);
  if (action === "record-order") {
    recordOrderItem();
    return;
  }
  if (action === "remove-order") {
    if (staleChatOrder()) return;
    state.orderItems = state.orderItems.filter((row) => row.id !== key);
    persist();
    render();
    return;
  }
  if (action === "clear-order") {
    confirmChange(
      t("이번 주문 기록을 비울까요?", "Clear the current order?"),
      t("저장된 영수증의 주문 기록은 그대로 유지돼요.", "Orders on saved receipts are kept."),
      () => {
        if (staleChatOrder()) return;
        state.orderItems = [];
        persist();
        render();
      },
    );
    return;
  }
  if (action === "receipt-camera" || action === "receipt-file") {
    if (!receiptScan.pending) document.getElementById(action)?.click();
    return;
  }
  if (action === "receipt-retry") {
    readReceiptPhoto();
    return;
  }
  if (action === "receipt-add" || action === "receipt-remove") {
    updateReceiptRows(action, key, Number(sub));
    return;
  }
  if (action === "docent-camera" || action === "docent-file") {
    if (!docentScan.pending) document.getElementById(action)?.click();
    return;
  }
  if (action === "docent-retry") {
    readDocentPhoto();
    return;
  }
  if (action === "docent-listen") {
    playDocentAudio(key);
    return;
  }
  if (action === "hotel") {
    route("trip", { focus: "hotel" });
    return;
  }
  if (action === "go") {
    if (!Object.hasOwn(pages, key)) return;
    if (key === "transit" || key === "weather") {
      dispatch(key === "weather" ? "travel-weather" : "travel-transit");
      return;
    }
    if (["entry", "expense", "review"].includes(key)) ui.receipt = null;
    route(key);
    return;
  }
  if (action === "back") {
    if (ui.page === "expense" && ui.receipt?.receipt && !ui.edit) {
      route("scan", { mode: "receipt" });
      return;
    }
    route(
      {
        entry: "plan",
        expense: "wallet",
        place: "explore",
        review: "community",
        scan: "images",
        docent: "images",
        showcard: ui.menuOrder ? "scan" : "phrases",
      }[ui.page] || "home",
    );
    return;
  }
  if (action === "close") {
    closeDialog();
    return;
  }
  if (action === "confirm") {
    const f = confirmTask;
    confirmTask = null;
    closeDialog(false);
    if (f) f();
    return;
  }
  if (action === "marker") {
    if (Object.hasOwn(places, key)) {
      ui.mapPlace = key;
      render();
    }
    return;
  }
  if (action === "undoRoute") {
    const last = state.lastRoute;
    const item = last && getItem(state.itinerary, last.before.id);
    if (!item || JSON.stringify(item) !== last.after) return;
    confirmChange(
      t("이전 일정으로 복원할까요?", "Restore the previous stop?"),
      nameOf(last.before),
      () => {
        const conflict = plannerStorageConflict();
        if (conflict) return notify(conflict);
        const index = state.itinerary.findIndex(row => row.id === last.before.id);
        if (JSON.stringify(state.itinerary[index]) !== last.after || state.expenses.some(expense => expense.item === item.id))
          return notify(t("일정이 달라졌어요. 현재 일정에서 다시 골라주세요.", "The itinerary has changed. Choose again from the current plan."));
        state.itinerary[index] = { ...last.before };
        delete state.lastRoute;
        if (onComplete) onComplete();
        else success("plan");
      },
    );
    return;
  }
  if (action === "commitplan") {
    confirmCandidate(buildCandidate(), onComplete);
    return;
  }
  if (action === "assistant") {
    route("assistant");
    return;
  }
  if (action === "accessibility") {
    openAccessibilitySettings();
    return;
  }
  if (action === "home-arrival-dismiss" && (ui.page === "home" || isChatHome())) {
    return dismissHomeMenu(key).then((result) => {
      if (result.ok && (ui.page === "home" || isChatHome())) render(true);
      else if (result.message) notify(result.message);
    });
  }
  if (action === "all") {
    openTools();
    return;
  }
  if (action === "stages") {
    dialog(
      t("여행 단계 선택", "Choose travel stage"),
      '<div class="choices">' +
        stageNames
          .map((s, i) =>
            button("stage/" + i, pair(s), i === state.stage ? "active" : ""),
          )
          .join("") +
        "</div>",
      "stages",
    );
    return;
  }
  if (action === "stage") {
    state.contextManualStage = true;
    state.stage = Number(key);
    success(ui.page === "assistant" ? "assistant" : "home", pair(stageNames[state.stage]));
    return;
  }
  if (action === "freeonly") {
    ui.freeOnly = !ui.freeOnly;
    render();
    return;
  }
  if (action === "category") {
    ui.category = key;
    ui.lookupState = "";
    ui.searchResults = [];
    render();
    return;
  }
  if (action === "refreshreviews") {
    refreshReviews();
    return;
  }
  if (action === "publish" || action === "unpublish") {
    const remove = action === "unpublish";
    const local = remove && state.reviews.find((r) => r.sharedId === key);
    const row = remove
      ? sharedReviews.find((r) => r.mine && r.id === key) ||
        (local && { ...local, id: key })
      : state.reviews.find((r) => r.id === key);
    if (row)
      confirmChange(
        remove
          ? t("게시 취소", "Unpublish")
          : t(
              "후기·선택한 국가·연령대를 공유할까요?",
              "Publish review and selected demographic tags?",
            ),
        row.text,
        () => writeShared(row, remove),
      );
    return;
  }
  if (action === "findlive") {
    findLive();
    return;
  }
  if (action === "refreshweather") {
    if (ui.routeWeather) refreshWeather(weatherTarget(), true);
    else refreshDefaultWeather();
    return;
  }
  if (action === "weather-later") return lookUpLaterWeatherRoute();
  if (action === "weather-move") return confirmWeatherMove(key);
  if (action === "weatherperiod" && Object.hasOwn(weatherPeriods, key)) {
    const place = weatherPlace();
    route("weather", { journeyWeather: 1, ...travelRouteParams(), ...(place ? { weatherPlace: place.id } : {}), period: key });
    return;
  }
  if (action === "journeystop") {
    openStopTransit(key);
    return;
  }
  if (["travel-weather", "travel-access", "travel-transit"].includes(action)) {
    const stop = key || ui.travelStopId;
    const params = travelRouteParams(stop);
    if (action === "travel-access") {
      route("access", params);
      return;
    }
    params.compare = 1;
    if (action === "travel-weather") params.weather = 1;
    route("transit", params);
    return;
  }
  if (action === "transit-location") return locateTransitOrigin();
  if (action === "transit-leave-now" || action === "transit-refresh") {
    return searchCurrentTransitTrip(action === "transit-leave-now");
  }
  if (action === "weather-location") return locateWeather();
  if (action === "travel-position-cancel") return cancelTravelPosition();
  if (action === "weather-location-clear") return clearWeatherLocation();
  if (action === "mode") {
    const mode = Number(key);
    if (Number.isInteger(mode) && mode >= 0 && mode < transport.length) {
      ui.mode = mode;
      render();
    }
    return;
  }
  if (action === "transit-cancel" && transitLookup.request) {
    cancelTransitLookup();
    transitLookup.result = { status: "cancelled" };
    render();
    document.querySelector('form[data-form="transit"] button[type="submit"]')?.focus();
    return;
  }
  if (action === "transit-follow") return changeTransitFollow(key);
  if (action === "transit-option" && chooseTransitAlternative(Number(key))) {
    render();
    refreshTransitWeather();
    return;
  }
  if (action === "selectdate") {
    document.querySelector("#discovery-date")?.focus();
    return;
  }
  if (["save", "fromplace", "place"].includes(action) && livePlaces[key])
    rememberPlace(key);
  if (action === "lang") {
    closeDialog(false);
    changeLanguage(key);
    return;
  }
  if (action === "toggle") {
    if (["large", "contrast", "stepfree"].includes(key)) {
      state[key] = !state[key];
      success(null);
    }
    return;
  }
  if (action === "save") {
    if (places[key]) {
      state.saved = state.saved.includes(key)
        ? state.saved.filter((k) => k !== key)
        : [...state.saved, key];
      success(null);
    }
    return;
  }
  if (action === "place") {
    route("place", { place: key });
    return;
  }
  if (action === "fromplace") {
    route("entry", sub ? { place: key, day: sub } : { place: key });
    return;
  }
  if (action === "new") {
    ui.receipt = null;
    route(key);
    return;
  }
  if (action === "edit") {
    route("entry", { id: key });
    return;
  }
  if (action === "expense" || action === "review") {
    route(action, { id: key });
    return;
  }
  if (action === "scan" && ["menu", "receipt"].includes(key)) {
    const params = { mode: key };
    if (key === "menu") {
      if (ui.menuOrder && ui.menuTransit) Object.assign(params, { from: "transit", ...ui.menuTransit });
      else if (ui.page === "home" || ui.menuFromHome) params.from = "home";
    }
    route("scan", params);
    return;
  }
  if (action === "phrase") {
    ui.customPhrase = "";
    route("showcard", { n: key });
    return;
  }
  if (action === "speak") {
    if (ui.menuOrder && ui.customPhrase && !updateOrderQuantity(true)) return;
    const phrase = ui.customPhrase ? koreanOrderSpeech(ui.customPhrase) : expressions[ui.phrase][2];
    if (ui.menuOrder) playMenuOrder(state.lastMenu, phrase);
    else speakKorean(phrase);
    return;
  }
  if (action === "tick") {
    const i = Number(key);
    state.cardDone = state.cardDone.includes(i)
      ? state.cardDone.filter((n) => n !== i)
      : [...state.cardDone, i];
    success(null);
    return;
  }
  if (action === "receipt") {
    if (key === "discard") {
      const id = ui.page === "expense" ? ui.edit : "";
      if (!getReceiptDraft(id)) return;
      confirmChange(
        t("영수증 초안을 삭제할까요?", "Discard this receipt draft?"),
        t("초안에 입력한 내용이 지워져요.", "The draft and its changes will be cleared."),
        () => {
          setReceiptDraft(null, id);
          if (!id) clearReceiptPreview();
          readRoute();
        },
      );
      return;
    }
    if (getReceiptDraft()) {
      route("expense", { source: "receipt" });
      return;
    }
    if (key === "manual") startReceiptReview({});
    return;
  }
  if (action === "apply") {
    const { target, available } = rescueContext();
    if (
      !target ||
      !["gallery", "rest"].includes(key) ||
      !state.saved.includes(key) ||
      (available !== null &&
        available < (key === "gallery" ? 125 : 85) + ui.delay)
    )
      return;
    confirmChange(
      t("일정을 변경할까요?", "Apply this change?"),
      nameOf(target) +
        " → " +
        pair(places[key][0]) +
        " · " +
        money(target.cost) +
        " → " +
        money(places[key][3]),
      () => {
        const before = { ...target };
        delete target.sampleItinerary;
        Object.assign(target, { place: key, name: "", cost: places[key][3] });
        state.lastRoute = { before, after: JSON.stringify(target) };
        if (onComplete) onComplete();
        else success("plan");
      },
    );
    return;
  }
  if (action === "delete") {
    const collection = {
      item: "itinerary",
      expense: "expenses",
      review: "reviews",
    }[key];
    const row = collection && getItem(state[collection], sub);
    if (!row) return;
    confirmChange(
      t("이 항목을 삭제할까요?", "Delete this item?"),
      [
        row.text || nameOf(row),
        row.date,
        row.time,
        row.cost !== undefined ? money(row.cost) : "",
      ]
        .filter(Boolean)
        .join(" · "),
      () => {
        state[collection] = state[collection].filter((r) => r.id !== sub);
        if (key === "expense") setReceiptDraft(null, sub);
        if (key === "item")
          state.expenses.forEach((e) => {
            if (e.item === sub) e.item = "";
          });
        if (onComplete) onComplete();
        else
          success(
            { item: "plan", expense: "wallet", review: "community" }[key],
          );
      },
    );
    return;
  }
}
function submitForm(f) {
  if (!f.reportValidity()) return;
  const d = Object.fromEntries(new FormData(f)),
    kind = f.dataset.form;
  const editId = ui.edit;
  const finish = (key) =>
    f.dataset.turn ? completeTurn(f.dataset.turn, d) : success(key);
  const upsert = (collection, obj) => {
    const old = getItem(state[collection], editId);
    if (old) Object.assign(old, obj);
    else state[collection].push({ id: newRecordId(), ...obj });
  };
  if (kind === "builder") {
    ui.buildDate = d.date;
    ui.buildTime = d.start;
    render();
    return;
  }
  if (kind === "transit") {
    if (ui.transitCompare) {
      const origin = f.querySelector('[name="from"]');
      const useCurrentLocation = origin?.dataset?.locatedOrigin === d.from.trim();
      submitTransit({ ...d, useCurrentLocation, gpsAcquiredAt: useCurrentLocation ? Number(origin.dataset.locatedAt) : undefined });
    } else {
      ui.legacyTransitQuery = { from: d.from.trim(), to: d.to.trim() };
      render();
    }
    return;
  }
  if (kind === "visitdate") {
    ui.visitDay = d.date;
    render();
    return;
  }
  if (kind === "search") {
    if (ui.page === "saved") {
      ui.savedQuery = d.query.trim();
      render();
      return;
    }
    ui.query = d.query.trim();
    ui.searchResults = [];
    ui.lookupState = "";
    ++liveLookup;
    render();
    if (ui.page === "explore" && ui.query) findLive();
    return;
  }
  if (kind === "delay") {
    ui.delay = Number(d.minutes);
    render();
    return;
  }
  if (kind === "filter") {
    ui.country = d.country;
    ui.age = d.age;
    render();
    return;
  }
  if (kind === "trip") {
    if (d.arrival > d.departure) {
      notify(
        t(
          "출국일을 입국일 이후로 선택하세요.",
          "Departure must be on or after arrival.",
        ),
      );
      return;
    }
    Object.assign(state.trip, d, { limit: Number(d.limit) });
    delete state.trip.sampleDates;
    finish("home");
    return;
  }
  if (kind === "item") {
    const old = getItem(state.itinerary, ui.edit);
    const place = old?.place || ui.place;
    if (directory[place]) {
      const hours = hoursFor(place, d.date);
      const [hour, minute] = d.time.split(":").map(Number);
      const arrival = hour * 60 + minute;
      if (
        hours.closed ||
        arrival < hours.start ||
        arrival >= hours.end ||
        (hours.last !== null && arrival > hours.last)
      ) {
        notify(
          hours.closed
            ? t("휴관", "Closed today")
            : t("입장 마감", "Last entry") +
                " · " +
                asClock(hours.last ?? hours.end),
        );
        return;
      }
    }
    if (
      (place === "museum" &&
        (d.date < "2026-11-27" ||
          d.date > "2027-04-18" ||
          d.date === "2026-12-07")) ||
      (place === "lee" && (d.date < "2026-11-26" || d.date > "2027-02-28"))
    ) {
      notify(t("특별전 휴관", "Exhibition closed"));
      return;
    }
    if (
      old?.locked &&
      d.locked === "yes" &&
      (old.time !== d.time || old.date !== d.date)
    ) {
      notify(
        t(
          "시간을 바꾸려면 예약 고정을 먼저 해제하세요.",
          "Unlock the reservation before moving its time.",
        ),
      );
      return;
    }
    if (old) delete old.sampleItinerary;
    upsert("itinerary", {
      ...d,
      place: old?.place || ui.place,
      ...plannerEditedName(old, d.name),
      locked: d.locked === "yes",
      cost: Number(d.cost),
    });
    finish("plan");
    return;
  }
  if (kind === "expense") {
    const detailed = f.querySelector("[data-receipt-check]") && ui.receipt?.receipt;
    const expense = detailed ? reviewedExpense(f) : { ...d, name: d.name.trim(), cost: Number(d.cost) };
    if (!expense.name) {
      f.elements.namedItem("name").focus();
      notify(t("가게명이나 품목을 입력하세요.", "Enter the merchant or item name."));
      return;
    }
    const save = () => {
      if (detailed) {
        if (expense.photoTurnId && plannerJourney.blockStaleWrite(pair(pages.expense))) return;
        const previous = state.expenses;
        const previousOrder = state.orderItems;
        const old = getItem(previous, editId);
        state.expenses = old
          ? previous.map((row) => row === old ? { ...row, ...expense } : row)
          : [...previous, { id: newRecordId(), ...expense }];
        if (!editId && d["receipt-finish-order"] === "yes" &&
            ui.receipt.receipt.orderRevision === orderRevision(previousOrder)) state.orderItems = [];
        if (!persist()) {
          state.expenses = previous;
          state.orderItems = previousOrder;
          return;
        }
        setReceiptDraft(null, editId);
        if (!editId) clearReceiptPreview();
        ui.receipt = null;
        route("wallet");
        notify(t("저장했어요.", "Saved."));
        return;
      }
      upsert("expenses", expense);
      ui.receipt = null;
      finish("wallet");
    };
    if (
      !editId &&
      state.expenses.some(
        (e) => e.name === expense.name && e.cost === expense.cost && e.item === expense.item &&
          (!e.receipt?.date || !expense.receipt?.date || e.receipt.date === expense.receipt.date),
      )
    ) {
      confirmChange(
        t("같은 내역이 이미 있어요", "Matching expense found"),
        t(
          "별도 결제라면 한 건 더 저장하세요.",
          "Confirm only if this is a separate payment.",
        ),
        save,
      );
      return;
    }
    save();
    return;
  }
  if (kind === "review") {
    upsert("reviews", { ...d, stars: Number(d.stars) });
    finish("community");
    return;
  }
  if (kind === "menu") {
    state.lastMenu = {
      original: d.original, translation: d.translation, language: menuLanguage(),
      quantity: 1, price: d.price ? Number(d.price) : null,
    };
    persist();
    ui.menuText = d.original;
    ui.menuTranslation = d.translation;
    ui.menuPrice = state.lastMenu.price ?? "";
    openMenuOrder();
    return;
  }
  if (kind === "depart") {
    if (plannerJourney.blockStaleWrite(pair(pages.depart))) return;
    Object.assign(state, {
      departTarget: d.target,
      travelMinutes: Number(d.minutes),
      extraMinutes: Number(d.buffer),
    });
    finish(ui.edit ? "depart" : null);
    return;
  }
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-action]");
  if (!b) return;
  const id = b.dataset.action;
  if (id === "sendAsk" || id.startsWith("offer:")) return;
  dispatch(id);
});
document.addEventListener("submit", (e) => {
  if (e.target.matches("form[data-form]")) {
    e.preventDefault();
    if (e.target.dataset.turn) submitTurn(e.target);
    else submitForm(e.target);
  }
});
document.addEventListener("change", (e) => {
  if (e.target.matches('dialog[data-kind="accessibility"] input[name="display-preference"]') &&
      ["large", "contrast"].includes(e.target.value)) {
    saveAccessibilityPreference(e.target);
    return;
  }
  if (
    e.target.matches('input[name="theme-mode"]:checked') &&
    Object.hasOwn(themeModes, e.target.value)
  ) {
    state.themeMode = e.target.value;
    applyTheme();
    persist();
  }
});
window.addEventListener("hashchange", readRoute);
window.addEventListener("DOMContentLoaded", () =>
  loadLanguage(state.lang)
    .catch(() => {
      state.lang = "en";
    })
    .then(() => Promise.allSettled([loadLanguage(menuLanguage()), loadLanguage(docentLanguage())]))
    .then(() => {
      if (itineraryDemo && !turns().length) {
        turn("user", "text", { text: t("오늘 뭐 해?", "What's on today?") });
        const reply = itineraryToday();
        turn("assistant", reply.kind, reply);
      }
      readRoute();
    }),
);
