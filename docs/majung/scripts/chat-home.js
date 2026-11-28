"use strict";

function isChatHome() {
  return (ui.page === "home" || ui.page === "assistant") && !itineraryDemo && !globalThis.majungGuidedPreview;
}

function requestedChatTool(message) {
  const words = message.trim().replace(/[.!?。！？]+$/, "").toLocaleLowerCase();
  const matches = (ko, en) => words === t(ko, en).toLocaleLowerCase();
  if (matches("내 주변 날씨", "Weather near me") || /^(?:내 주변|현재 위치)\s*날씨(?:를?\s*알려\s*줘)?$|^(?:what's the weather (?:here|near me)|weather here)$/.test(words)) return "chat-weather";
  if (matches("길찾기", "Find a route") || matches("길 안내 받기", "Get directions") ||
      /^(?:현재 위치 길찾기|다음 일정(?:까지)?\s*길\s*안내(?:해\s*줘)?|directions (?:from here|to (?:my |the )?next stop))$/.test(words)) return "chat-route";
  if (matches("사진 읽기", "Read a photo") || /^(?:카메라\s*열어\s*줘|메뉴판\s*찍기|open (?:the )?camera|scan a menu)$/.test(words)) return "chat-photo";
  return "";
}

function chatToolbar() {
  if (globalThis.majungJudgeWalk) return globalThis.majungJudgeWalk.toolbar();
  return '<div class="ma-toolbar ma-chat-tools"><button class="ma-trip-pill" type="button" data-action="chat-trip" aria-haspopup="dialog">' +
    icon("case") + '<span>' + esc(pair(pages.mytrip)) + '</span></button>' +
    glyphButton("chat-settings", pair(pages.settings), "sliders") + '</div>';
}

function chatNowCard({ kind, stop }) {
  if (kind === "next" || kind === "menu") {
    const arrived = kind === "menu";
    const place = stop.place === "museum" ? "national" : stop.place;
    const photo = Object.hasOwn(photoCredits, place) ? '<img src="assets/photos/' + esc(place) + '.webp" alt="">' : "";
    const local = places[stop.place]?.[0]?.[0];
    const when = arrived ? t("도착했어요", "Arrived") :
      [t("다음 일정", "Your next stop"), dateLabel(stop.date), stop.time].join(" · ");
    return '<section class="ma-chat-now">' + photo + '<div><small>' + esc(when) +
      '</small><h2 dir="auto">' + esc(nameOf(stop)) + '</h2>' +
      (local && state.lang !== "ko" && local !== nameOf(stop) ? '<span lang="ko">' + esc(local) + '</span>' : "") +
      (arrived ? chatPhotoShortcut(true) +
        button("home-arrival-dismiss/" + stop.id, t("주문 건너뛰기", "Skip ordering"), "ma-chat-skip")
        : button("chat-route", t("길 안내 받기", "Get directions"), "primary", "route")) + '</div></section>';
  }
  if (!state.trip.sampleDates && (state.stage === 1 || state.stage === 3)) {
    const departure = state.stage === 3;
    return '<section class="ma-chat-now"><div><small>' + esc(pair(stageNames[state.stage])) +
      '</small><h2>' + esc(dateLabel(departure ? state.trip.departure : state.trip.arrival)) +
      '</h2>' + plannerTransferLink(departure ? "departure" : "arrival") + '</div></section>';
  }
  return "";
}

function chatHomeView() {
  if (globalThis.majungJudgeWalk) return globalThis.majungJudgeWalk.view();
  const context = homeJourneyContext();
  const day = itineraryClock().date;
  const date = dateLabel(day, { weekday: "long", month: "long", day: "numeric" });
  const heading = state.trip.sampleDates ? t("서울, 어디로 갈까요?", "Your day in Seoul") :
    [t("서울 여행을 준비해 볼까요?", "Plan your Seoul escape"), t("서울에 오신 걸 환영해요", "Welcome to Seoul"),
      t("서울, 어디로 갈까요?", "Your day in Seoul"), t("서울에서 공항으로", "Airport departure"),
      t("서울에서 보낸 시간", "Your Seoul memories")][state.stage];
  return '<div class="ma-chat-content"><div class="ma-home-flow ma-chat-intro" data-day="' + esc(day) + '" data-context="' + esc(context.key) +
    '"><div class="ma-chat-cover"><small>' + icon("pin") + esc(t("서울", "Seoul") + " · " + date) +
    '</small><h1>' + esc(heading) + '</h1></div>' + chatNowCard(context) + '</div>' +
    (turns().length || studio.busy ? threadView() :
      '<div class="ma-chat-hello">' + orb("tiny") + '<p>' + esc(t("무엇을 도와드릴까요?", "How can I help?")) + '</p></div>') +
    '<div class="ma-chat-choices" aria-label="' + esc(t("바로 가기", "Quick tools")) + '">' +
    (context.kind === "next" && !turns().length ? "" : button("chat-route", t("길찾기", "Find a route"), "chip", "route")) +
    button("chat-weather", t("내 주변 날씨", "Weather near me"), "chip", "cloud") +
    (context.kind === "menu" && !turns().length ? "" : chatPhotoShortcut()) +
    '</div></div>';
}

function chatHomeAction(action) {
  if (action === "chat-trip") {
    const links = ["plan", "wallet", "saved", "journal", "trip", "explore"];
    dialog(pair(pages.mytrip), '<div class="ma-chat-sheet">' +
      (state.trip.sampleDates ? "" : '<p>' + esc(tripDates()) + '</p>') +
      '<div class="ma-chat-sheet-grid">' + links.map(key => linkPage(key, "chip")).join("") +
      '</div>' + plannerEntry("today") + plannerEntry("trip") +
      button("travel-context/open", t("상황별 질문·한국어", "Suggested questions & Korean"), "chip", "chat") +
      button("all", t("여행 도구", "Travel tools"), "chip", "grid") + '</div>', "chat-trip");
    return true;
  }
  if (action === "chat-settings") {
    dialog(pair(pages.settings), '<div class="ma-chat-sheet">' + languageField() +
      button("accessibility", t("글자·대비", "Text & contrast"), "chip", "sliders") +
      appearanceOptions() + button("go/settings", t("전체 설정", "All settings"), "chip", "sliders") + '</div>', "chat-settings");
    return true;
  }
  return false;
}
