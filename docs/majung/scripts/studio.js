"use strict";

const studio = {
  draft: "",
  busy: false,
  follow: false,
  inspector: true,
  scrollPositions: new Map(),
};
function measureBarSpace() {
  const workspace = shell.querySelector(".ma-window");
  const main = workspace.querySelector(".ma-main");
  const composer = workspace.querySelector(".ma-compose-wrap");
  const frame = workspace.getBoundingClientRect();
  const content = main.getBoundingClientRect();
  const tabSpace = frame.bottom - content.bottom;
  main.style.setProperty("--top-bar-space", `${content.top - frame.top}px`);
  main.style.setProperty("--tab-bar-space", `${tabSpace}px`);
  main.style.setProperty("--bottom-bar-space", `${tabSpace + composer.offsetHeight}px`);
}
const barObserver = new ResizeObserver(measureBarSpace);
const turns = () => (state.conversation ??= []);
const tripTitle = () => state.trip.name || t("서울 여행", "Seoul getaway");
const dateLabel = (day, options = { month: "short", day: "numeric" }) =>
  new Intl.DateTimeFormat(state.lang, { timeZone: "UTC", ...options }).format(
    new Date(day + "T12:00:00Z"),
  );
function tripDates() {
  const f = new Intl.DateTimeFormat(state.lang, {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  return f.formatRange(
    new Date(state.trip.arrival + "T12:00:00Z"),
    new Date(state.trip.departure + "T12:00:00Z"),
  );
}
function glyphButton(action, label, glyph, cls = "") {
  return (
    '<button type="button" class="glyph-btn ' +
    cls +
    '" data-action="' +
    esc(action) +
    '" title="' +
    esc(label) +
    '" aria-label="' +
    esc(label) +
    '">' +
    icon(glyph) +
    "</button>"
  );
}
const orb = (size) =>
  `<span class="ma-orb ma-hanok-badge ${size}" aria-hidden="true">
    <svg class="ma-hanok-mark" viewBox="0 0 32 32" focusable="false">
      <path fill="currentColor" d="M2 12.1c4 .2 7.7-2.5 10-6.6h8c2.3 4.1 6 6.8 10 6.6l-2 3.1H4zM8.6 16.9h14.8v9.3h-2.2V19H10.8v7.2H8.6z"/>
      <path class="ma-hanok-tiles" d="M13.5 8.1a13 13 0 0 1-4.2 4.9m9.2-4.9a13 13 0 0 0 4.2 4.9M16 8.1V13" fill="none" stroke-width="1" stroke-linecap="round"/>
      <path class="ma-hanok-doors" d="m12.3 20.25 2.9 1.35v4.6h-2.9zm7.4 0-2.9 1.35v4.6h2.9z"/>
      <path d="M6.4 27.6h19.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
    </svg>
  </span>`;
const wordmark =
  '<span class="ma-wordmark" dir="ltr"><b lang="ko">마중</b> <span lang="en">Majung</span></span>';
const starterData = {
  day: ["calendar", "내 일정을 요약해 줘", "Brief me on my itinerary"],
  indoor: ["art", "실내에서 갈 만한 곳 찾아줘", "Find a museum to visit"],
  budget: ["wallet", "예산이 얼마나 남았어?", "How much of my budget is left?"],
  card: ["card", "교통카드는 어떻게 써?", "How do I use a transit card?"],
  depart: [
    "plane",
    "공항에 가려면 언제 출발해?",
    "When should I leave for the airport?",
  ],
  recap: ["book", "이번 여행을 정리해 줘", "Give me a trip recap"],
};
function starterLabel(key) {
  const [, ko, en] = starterData[key];
  return t(ko, en);
}
function starterKeys() {
  return [
    ["indoor", "day", "budget"],
    ["card", "day", "indoor"],
    ["indoor", "day", "budget"],
    ["depart", "day", "budget"],
    ["recap", "budget", "day"],
  ][state.stage];
}
function prompts(keys = starterKeys()) {
  return (
    '<div class="ma-prompts">' +
    keys
      .map(
        (k) =>
          '<button data-action="chat/start/' +
          k +
          '"><i class="ma-tile ' +
          k +
          '">' +
          icon(starterData[k][0]) +
          "</i><span>" +
          esc(starterLabel(k)) +
          "</span>" +
          icon("chevron") +
          "</button>",
      )
      .join("") +
    "</div>"
  );
}
function intro() {
  const headings = [
    ["서울 여행을 준비해 볼까요?", "Plan your Seoul escape"],
    ["서울에 오신 걸 환영해요", "Welcome to Seoul"],
    ["서울, 어디로 갈까요?", "Your day in Seoul"],
    ["서울에서 공항으로", "Airport departure"],
    ["서울에서 보낸 시간", "Your Seoul memories"],
  ];
  return (
    '<section class="ma-welcome">' +
    '<div class="ma-hero"><div class="ma-hero-meta"><span>' +
    icon("pin") +
    esc(t("서울", "Seoul") + ", " + t("대한민국", "South Korea")) +
    "</span>" +
    phaseControl() +
    '</div><div class="ma-hero-body">' +
    "<h1>" +
    esc(pair(headings[state.stage])) +
    "</h1>" +
    button(
      "ma-focus-ask",
      t("마중에게 물어보기", "Ask Majung"),
      "ma-hero-action",
      "chat",
    ) +
    "</div></div>" +
    travelContextPanel() +
    '<div class="ma-home-context ma-journey">' +
    journeyContext() +
    "</div></section>"
  );
}
function phaseControl() {
  return (
    '<button class="ma-phase" data-action="stages" aria-haspopup="dialog">' +
    esc(pair(stageNames[state.stage])) +
    '<i aria-hidden="true"></i></button>'
  );
}
function journeyDirections(stop) {
  return button(
    "ma-journey-route/" + stop,
    t("길찾기", "Find a route"),
    "ma-journey-action",
    "route",
  );
}
function nextTripStop() {
  const now = itineraryClock();
  return ordered().find(
    (i) =>
      i.date >= state.trip.arrival &&
      i.date <= state.trip.departure &&
      (i.date > now.date || (i.date === now.date && i.time >= now.time)),
  );
}
function journeyContext() {
  const phase = state.stage;
  let label, detail, action;
  if (phase === 0) {
    label = tripTitle();
    detail = tripDates();
    action = linkPage("trip", "ma-journey-action");
  } else if (phase === 1) {
    label = t("숙소", "Hotel");
    detail = state.trip.hotel || t("주소 미입력", "Address not entered");
    action = state.trip.hotel
      ? journeyDirections("hotel")
      : button(
          "hotel",
          t("숙소 입력", "Add hotel"),
          "ma-journey-action",
          "plus",
        );
  } else if (phase === 2) {
    const upcoming = nextTripStop();
    label = upcoming
      ? [
          sampleStopLabel(upcoming) || (upcoming.locked
            ? t("다음 고정 예약", "Next fixed booking")
            : t("다음 일정", "Next stop")),
          dateLabel(upcoming.date),
        ].join(" · ")
      : pair(pages.plan);
    detail = upcoming ? upcoming.time + "  " + nameOf(upcoming) : tripDates();
    action = upcoming
      ? journeyDirections("next")
      : linkPage("plan", "ma-journey-action");
  } else if (phase === 3) {
    label = state.trip.sampleDates ? t("예시 날짜", "Sample dates") : t("귀국일", "Departure");
    detail = dateLabel(state.trip.departure);
    action = plannerTransferLink("departure", {}, "ma-journey-action");
  } else {
    label = t("기록한 지출", "Recorded spending");
    detail = money(sum(state.expenses));
    action = linkPage("journal", "ma-journey-action");
  }
  return (
    '<div class="ma-moment"><small>' +
    esc(label) +
    "</small><b>" +
    esc(detail) +
    "</b></div>" +
    action
  );
}
function refreshJourneyClock() {
  if (state.stage !== 2 || document.hidden) return;
  const content = journeyContext();
  for (const bar of shell.querySelectorAll(".ma-journey")) {
    if (bar.innerHTML === content) continue;
    const focused = bar.contains(document.activeElement);
    bar.innerHTML = content;
    if (focused) bar.querySelector("button, a")?.focus({ preventScroll: true });
  }
}
window.setInterval(refreshJourneyClock, 60000);
document.addEventListener("visibilitychange", refreshJourneyClock);
function inspectorHeading(label, action) {
  return '<h3 class="ma-section-heading"><button type="button" data-action="' + esc(action) +
    '" aria-label="' + esc(label + " · " + t("자세히 보기", "View details")) + '"><span>' +
    esc(label) + '</span>' + icon("chevron") + '</button></h3>';
}
function agendaRows(rows) {
  if (!rows.length)
    return button(
      "go/entry",
      t("첫 일정 추가", "Add your first stop"),
      "ma-link",
      "plus",
    );
  return (
    '<div class="ma-agenda">' +
    rows
      .map(
        (i) =>
          '<button data-action="edit/' +
          esc(i.id) +
          '"><time>' +
          esc(i.time) +
          '</time><i aria-hidden="true"></i><span><b>' +
          esc(nameOf(i)) +
          "</b><small>" +
          esc(
            dateLabel(i.date, {
              weekday: "short",
              month: "short",
              day: "numeric",
            }) + (i.sampleItinerary || i.locked ? " · " + (sampleStopLabel(i) || t("고정 예약", "Locked booking")) : ""),
          ) +
          "</small></span>" +
          (i.locked ? icon("lock") : "") +
          "</button>",
      )
      .join("") +
    "</div>"
  );
}
function budgetSummary() {
  const spent = sum(state.expenses),
    limit = Number(state.trip.limit);
  return (
    '<div class="ma-budget"><div><span>' +
    t("기록한 지출", "Recorded spending") +
    "</span><b>" +
    esc(money(spent)) +
    '</b></div><progress value="' +
    Math.min(spent, limit) +
    '" max="' +
    Math.max(1, limit) +
    '" aria-label="' +
    t("예산 사용률", "Budget used") +
    '"></progress><small>' +
    t("전체 예산", "Trip budget") +
    " " +
    esc(money(limit)) +
    "</small></div>"
  );
}
function inspectorContent() {
  const rows = ordered();
  const next = nextTripStop();
  const nextIndex = next ? rows.indexOf(next) : 0;
  const agenda = next ? rows.slice(nextIndex) : rows;
  return (
    '<div class="ma-trip-summary"><div class="ma-trip-cover"><button data-action="go/trip"><span class="ma-cover-icon">' +
    icon("case") +
    '</span><span class="ma-cover-caption"><b>' +
    esc(tripTitle()) +
    "</b><small>" +
    esc(tripDates()) +
    "</small></span>" +
    icon("chevron") +
    '</button></div><div class="ma-meta">' +
    phaseControl() +
    "</div>" +
    (state.trip.hotel || state.trip.flight
      ? '<div class="ma-trip-fields">' +
        [state.trip.hotel, state.trip.flight]
          .filter(Boolean)
          .map((x) => "<div>" + esc(x) + "</div>")
          .join("") +
        "</div>"
      : "") +
    (state.stage === 2
      ? ""
      : '<div class="ma-journey">' + journeyContext() + "</div>") +
    '</div><section class="ma-trip-agenda">' +
    inspectorHeading(pair(pages.plan), "go/plan") +
    agendaRows(agenda.slice(0, 3)) +
    '</section><div class="ma-trip-finances"><section>' +
    inspectorHeading(t("여행 예산", "Travel budget"), "go/wallet") +
    budgetSummary() +
    "</section>" +
    '<button class="ma-saved" data-action="go/saved">' +
    icon("heart") +
    "<span>" +
    esc(pair(pages.saved)) +
    "</span><b>" +
    state.saved.length.toLocaleString(state.lang) +
    "</b>" +
    icon("chevron") +
    "</button>" +
    '<small class="ma-demo">' +
    t("서울 여행 · 체험 데이터", "Seoul trip · Demo data") +
    "</small></div>"
  );
}
function composer(showRecommendations) {
  const label = t("마중에게 메시지", "Message Majung");
  return (
    '<div class="ma-compose-wrap">' +
    (showRecommendations
      ? button(
          "travel-context/open",
          t("상황별 질문·한국어", "Suggested questions & Korean"),
          "ma-recommendations-shortcut",
          "spark",
        )
      : "") +
    '<form id="askForm" class="ma-composer">' +
    glyphButton("ma-attach", t("사진 첨부", "Photo"), "plus", "ma-plus") +
    '<textarea rows="1" maxlength="800" name="request" aria-label="' +
    esc(label) +
    '" placeholder="' +
    esc(label) +
    '…">' +
    esc(studio.draft) +
    "</textarea>" +
    voiceControl() +
    '<button class="ma-send" type="submit" aria-label="' +
    t("보내기", "Send") +
    '" title="' +
    t("보내기", "Send") +
    '" ' +
    (studio.busy ? "disabled" : "") +
    ">" +
    icon("up") +
    "</button></form></div>"
  );
}
const destinationRoutes = {
  home: ["home", "phrases", "showcard", "settings"],
  explore: [
    "explore",
    "place",
    "map",
    "transit",
    "card",
    "weather",
    "access",
    "community",
    "review",
  ],
  images: ["images", "scan", "docent"],
  mytrip: [
    "mytrip",
    "trip",
    "plan",
    "entry",
    "wallet",
    "expense",
    "saved",
    "builder",
    "rescue",
    "depart",
    "journal",
  ],
};
function workspaceNav(destination) {
  const entries = [
    ["home", t("대화", "Conversation"), "chat"],
    ["explore", t("탐색", "Explore"), "compass"],
    ["images", pair(pages.images), pages.images[2]],
    ["mytrip", pair(pages.mytrip), "case"],
  ];
  return (
    '<nav class="ma-nav" aria-label="' +
    esc(t("주 메뉴", "Main navigation")) +
    '">' +
    entries
      .map(
        ([page, label, glyph]) =>
          '<button type="button" data-action="go/' +
          page +
          '" class="ma-nav-item"' +
          (page === destination
            ? ' aria-current="' + (ui.page === page ? "page" : "true") + '"'
            : "") +
          ">" +
          icon(glyph) +
          "<span>" +
          esc(label) +
          "</span></button>",
      )
      .join("") +
    "</nav>"
  );
}
function featureNavigation() {
  const home = ui.page === "home";
  const group = ui.page === "weather" ? "weather" : ["transit", "access"].includes(ui.page) ? "transit" : "";
  if (!group && !home) return "";
  const entries = home ? [
    ["images", "go/images", t("이미지", "Images"), "camera"],
    ["transit", "travel-transit", t("이동 · 교통과 날씨", "Getting around · Transit and weather"), "route"],
  ] : [
    ["transit", "travel-transit", t("교통", "Transit"), "train"],
    ["weather", ui.travelSample || ui.transitCompare || ui.routeWeather ? "travel-weather" : "go/weather", t("날씨", "Weather"), "cloud"],
  ];
  return `<nav class="ma-feature-nav ma-feature-pair" aria-label="${esc(home ? t("여행 도구 바로가기", "Travel feature shortcuts") : t("이동 도구", "Getting-around tools"))}">
    ${entries.map(([id, action, label, glyph]) =>
      `<button type="button" data-action="${action}"${id === group ? ' aria-current="page"' : ""}>
        ${icon(glyph)}<span>${esc(label)}</span></button>`).join("")}
  </nav>`;
}

function drawWorkspace(focus, activeCommand) {
  const chat = ui.page === "home",
    hasThread = chat && turns().length;
  const tripPage = ui.page === "mytrip";
  const sampleMode = ui.sampleJourney || ui.imageSample || ui.page === "demo";
  const showInspector = studio.inspector && !tripPage && !sampleMode;
  const label = t("대화", "Conversation"),
    myTrip = pair(pages.mytrip);
  const receiptReview = ui.page === "expense" && !ui.edit && !!ui.receipt?.receipt;
  const destination = ui.menuOrder || receiptReview ? "images" : (
    Object.keys(destinationRoutes).find((key) =>
      destinationRoutes[key].includes(ui.page),
    ) || "home"
  );
  const parent = ui.menuOrder || receiptReview ? "scan" : destination;
  const previous = shell.querySelector(".ma-scroll");
  if (previous)
    studio.scrollPositions.set(previous.dataset.route, previous.scrollTop);
  const routeKey = location.hash || "#home";
  const sideY = shell.querySelector(".ma-inspector")?.scrollTop || 0;
  const inputFocus = document.activeElement?.name === "request",
    caret = inputFocus ? document.activeElement.selectionStart : 0;
  let title = chat ? label : pair(pages[ui.page]);
  if (ui.page === "scan") title = ui.scan === "menu"
    ? t("메뉴판", "Menu", menuLanguage()) : t("영수증", "Receipt");
  const brand =
    '<button type="button" class="ma-brand" data-action="go/home" aria-label="' +
    esc("마중 Majung · " + label) +
    '">' +
    orb("micro") +
    wordmark +
    "</button>";
  document.title = title + " · 마중 Majung";
  const content = sampleMode
    ? '<div class="task-body ma-journey-demo-body">' + (ui.sampleJourney ? sampleJourneyHeader() : sampleDemoHeader(title)) + screens[ui.page]() + '</div>'
    : chat
    ? featureNavigation() + screens.home()
    : '<div class="task-body' +
      (tripPage ? " ma-trip-page" : "") +
      '"><div class="ma-task-title">' +
      (destination === ui.page
        ? ""
        : button(
            ui.menuOrder ? "scan/menu" : receiptReview ? "scan/receipt" : "go/" + parent,
            receiptReview ? t("영수증", "Receipt") : parent === "home" ? label : pair(pages[parent]),
            "ma-back",
            "back",
          )) +
      "<h1>" +
      esc(title) +
      "</h1></div>" + featureNavigation() +
      (tripPage
        ? '<div class="ma-trip-grid">' + inspectorContent() + "</div>"
        : screens[ui.page]()) +
      "</div>";
  const searchLabel = t("여행에서 찾기", "Search");
  const shortcut = /Mac|iPhone|iPad/.test(navigator.platform)
    ? "⌘ K"
    : "Ctrl K";
  shell.innerHTML =
    '<div class="ma-window' +
    (showInspector ? "" : " hide-inspector") +
    (sampleMode ? " ma-guided-journey" : "") +
    '"><div class="ma-rail"><div class="ma-rail-brand">' +
    brand +
    "</div>" +
    workspaceNav(destination) +
    '<div class="ma-rail-links"><span>' +
    esc(t("바로 가기", "Quick tools")) +
    "</span>" +
    ["plan", "wallet", "saved"]
      .map((key) => linkPage(key, "ma-rail-link"))
      .join("") +
    '</div><div class="ma-rail-bottom">' +
    button("all", t("여행 도구", "Travel tools"), "ma-rail-link", "grid") +
    linkPage("settings", "ma-rail-link") +
    "</div></div>" +
    '<header class="ma-top"><div class="ma-mobile-brand">' +
    brand +
    '</div><span class="ma-current-page">' +
    esc(title) +
    '</span><div class="ma-toolbar">' +
    '<button type="button" class="ma-search" data-action="ma-search" aria-haspopup="dialog" aria-label="' +
    esc(searchLabel) +
    '">' +
    icon("search") +
    "<span>" +
    esc(searchLabel) +
    "</span><kbd>" +
    shortcut +
    "</kbd></button>" +
    glyphButton(
      "all",
      t("여행 도구", "Travel tools"),
      "menu",
      "ma-mobile-tools",
    ) +
    glyphButton(
      "go/settings",
      pair(pages.settings),
      "sliders",
      "ma-mobile-settings",
    ) +
    (tripPage
      ? ""
      : glyphButton("chat/trip", myTrip, "sidebar", "ma-trip-toggle")) +
    "</div></header>" +
    '<main class="ma-main" id="content" tabindex="-1" aria-label="' +
    esc(title) +
    '"><div class="ma-scroll ' +
    (chat && !hasThread ? "welcome-scroll" : "") +
    '" data-route="' +
    esc(routeKey) +
    '" data-page="' +
    esc(ui.page) +
    '">' +
    content +
    "</div>" +
    composer(!chat || hasThread) +
    "</main>" +
    (showInspector
      ? '<aside class="ma-inspector" id="trip-inspector" aria-label="' +
        esc(myTrip) +
        '"><h2>' +
        esc(myTrip) +
        "</h2>" +
        inspectorContent() +
        "</aside>"
      : "") +
    "</div>";
  const input = shell.querySelector("[name=request]");
  sizeComposer(input);
  barObserver.disconnect();
  for (const bar of shell.querySelectorAll(".ma-window, .ma-main, .ma-top, .ma-rail, .ma-compose-wrap")) {
    barObserver.observe(bar);
  }
  measureBarSpace();
  const scroll = shell.querySelector(".ma-scroll");
  if (hasThread && (studio.follow || !studio.scrollPositions.has(routeKey))) {
    const answer = scroll.querySelector(".ma-assistant-msg:last-child");
    const topSpace = Number.parseFloat(getComputedStyle(scroll).scrollPaddingBlockStart) || 0;
    const bottomSpace = Number.parseFloat(getComputedStyle(scroll).scrollPaddingBlockEnd) || 0;
    scroll.scrollTop =
      answer && answer.offsetHeight > scroll.clientHeight - topSpace - bottomSpace - 40
        ? scroll.scrollTop +
          answer.getBoundingClientRect().top -
          scroll.getBoundingClientRect().top -
          topSpace -
          12
        : scroll.scrollHeight;
  } else scroll.scrollTop = focus && sampleMode ? 0 : studio.scrollPositions.get(routeKey) ?? 0;
  const inspector = shell.querySelector(".ma-inspector");
  if (inspector) inspector.scrollTop = sideY;
  const toggle = shell.querySelector(".ma-trip-toggle");
  if (toggle) {
    toggle.setAttribute("aria-expanded", String(showInspector));
    if (inspector) toggle.setAttribute("aria-controls", inspector.id);
  }
  studio.follow = false;
  if (focus) (document.getElementById("sample-journey-title") || document.querySelector("#content"))?.focus({ preventScroll: true });
  else if (inputFocus && input) {
    input.focus({ preventScroll: true });
    input.setSelectionRange(caret, caret);
  } else if (activeCommand)
    shell
      .querySelector('[data-action="' + CSS.escape(activeCommand) + '"]')
      ?.focus({ preventScroll: true });
}
function sizeComposer(input) {
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 116) + "px";
}
document.getElementById("skip").addEventListener("click", (e) => {
  e.preventDefault();
  document.getElementById("content")?.focus({ preventScroll: true });
});
shell.addEventListener("click", (e) => {
  const action = e.target.closest("[data-action]")?.dataset.action;
  if (action === "ma-focus-ask") {
    shell.querySelector("#askForm textarea")?.focus();
  }
  if (action === "ma-journey-route/hotel") {
    ui.mode = 0;
    ui.legacyTransitQuery = {
      from: t("인천국제공항", "Incheon International Airport"),
      to: state.trip.hotel,
    };
    route("transit");
  }
  if (action === "ma-journey-route/next") {
    const next = nextTripStop();
    if (!next) return;
    ui.mode = 0;
    ui.legacyTransitQuery = { from: "", to: nameOf(next) };
    route("transit");
  }
});
document.addEventListener("input", (e) => {
  if (e.target.name === "request") {
    studio.draft = e.target.value;
    sizeComposer(e.target);
  }
});
document.addEventListener("keydown", (e) => {
  if (
    e.target.name === "request" &&
    e.key === "Enter" &&
    !e.shiftKey &&
    !e.isComposing &&
    e.keyCode !== 229
  ) {
    e.preventDefault();
    e.target.form.requestSubmit();
  }
});
document.addEventListener("submit", (e) => {
  if (e.target.id === "askForm") {
    e.preventDefault();
    sendTurn(e.target.elements.request.value.trim());
  }
});

function fitWorkspaceToKeyboard() {
  const viewport = window.visualViewport;
  const keyboardOpen =
    matchMedia("(max-width: 899px)").matches &&
    viewport.scale === 1 &&
    window.innerHeight - viewport.height > 120;
  document.body.classList.toggle("ma-keyboard", keyboardOpen);
  if (keyboardOpen)
    document.documentElement.style.setProperty(
      "--ma-visible-height",
      viewport.height + "px",
    );
  else document.documentElement.style.removeProperty("--ma-visible-height");
}
window.visualViewport?.addEventListener("resize", fitWorkspaceToKeyboard);
