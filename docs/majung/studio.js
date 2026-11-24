"use strict";

const studio = {
  draft: "",
  busy: false,
  follow: false,
  inspector: true,
  scrollPositions: new Map(),
};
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
const orb = (cls = "") =>
  '<span class="ma-orb ' +
  cls +
  '" aria-hidden="true">' +
  icon("spark") +
  "</span>";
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
  const [primary, ...secondary] = starterKeys();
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
      "chat/start/" + primary,
      starterLabel(primary),
      "ma-hero-action",
      starterData[primary][0],
    ) +
    '</div></div><div class="ma-home-context ma-journey">' +
    journeyContext() +
    "</div>" +
    '<div class="ma-home-actions"><section><h2>' +
    esc(t("마중에게 물어보기", "Ask Majung")) +
    "</h2>" +
    prompts(secondary) +
    "</section><section><h2>" +
    esc(t("서울에서 이동하기", "Getting around")) +
    '</h2><div class="ma-home-tools">' +
    linkPage("transit", "ma-home-tool") +
    linkPage("weather", "ma-home-tool") +
    "</div></section></div>" +
    "</section>"
  );
}
function phaseControl() {
  return (
    '<button class="ma-phase" data-action="stages" aria-haspopup="dialog">' +
    esc(pair(stageNames[state.stage])) +
    '<i aria-hidden="true"></i></button>'
  );
}
function mapDirections(destination) {
  const url =
    "https://www.google.com/maps/dir/?" +
    new URLSearchParams({ api: "1", destination, travelmode: "transit" });
  return external("journey-directions", url, t("Google 지도", "Google Maps"));
}
function nextTripStop() {
  const now = koreaClock();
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
      ? mapDirections(state.trip.hotel)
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
          upcoming.locked
            ? t("다음 고정 예약", "Next fixed booking")
            : t("다음 일정", "Next stop"),
          dateLabel(upcoming.date),
        ].join(" · ")
      : pair(pages.plan);
    detail = upcoming ? upcoming.time + "  " + nameOf(upcoming) : tripDates();
    const coords = upcoming && places[upcoming.place]?.[4];
    action = coords
      ? mapDirections(coords)
      : linkPage("plan", "ma-journey-action");
  } else if (phase === 3) {
    label = t("숙소 출발 시각", "Leave your hotel at");
    const departure = airportDeparture();
    detail =
      (departure.previousDay ? t("전날 ", "Previous day ") : "") +
      departure.time;
    action = linkPage("depart", "ma-journey-action");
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
  return (
    '<div class="ma-section-heading"><h3>' +
    esc(label) +
    "</h3>" +
    glyphButton(
      action,
      label + " · " + t("자세히 보기", "View details"),
      "chevron",
    ) +
    "</div>"
  );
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
            }) + (i.locked ? " · " + t("고정 예약", "Locked booking") : ""),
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
function composer() {
  const label = t("마중에게 메시지", "Message Majung");
  return (
    '<div class="ma-compose-wrap">' +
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
  home: ["home", "scan", "phrases", "showcard", "settings"],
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
function drawWorkspace(focus, activeCommand) {
  const chat = ui.page === "home",
    hasThread = chat && turns().length;
  const tripPage = ui.page === "mytrip";
  const showInspector = studio.inspector && !tripPage;
  const label = t("대화", "Conversation"),
    myTrip = pair(pages.mytrip);
  const destination =
    Object.keys(destinationRoutes).find((key) =>
      destinationRoutes[key].includes(ui.page),
    ) || "home";
  const previous = shell.querySelector(".ma-scroll");
  if (previous)
    studio.scrollPositions.set(previous.dataset.route, previous.scrollTop);
  const routeKey = location.hash || "#home";
  const sideY = shell.querySelector(".ma-inspector")?.scrollTop || 0;
  const inputFocus = document.activeElement?.name === "request",
    caret = inputFocus ? document.activeElement.selectionStart : 0;
  const title = chat ? label : pair(pages[ui.page]);
  const brand =
    '<button type="button" class="ma-brand" data-action="go/home" aria-label="' +
    esc("마중 Majung · " + label) +
    '">' +
    orb("micro") +
    wordmark +
    "</button>";
  document.title = title + " · 마중 Majung";
  const content = chat
    ? screens.home()
    : '<div class="task-body' +
      (tripPage ? " ma-trip-page" : "") +
      '"><div class="ma-task-title">' +
      (destination === ui.page
        ? ""
        : button(
            "go/" + destination,
            destination === "home" ? label : pair(pages[destination]),
            "ma-back",
            "back",
          )) +
      "<h1>" +
      esc(title) +
      "</h1></div>" +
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
      "grid",
      "ma-mobile-tools",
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
    composer() +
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
  const scroll = shell.querySelector(".ma-scroll");
  if (hasThread && (studio.follow || !studio.scrollPositions.has(routeKey))) {
    const answer = scroll.querySelector(".ma-assistant-msg:last-child");
    scroll.scrollTop =
      answer && answer.offsetHeight > scroll.clientHeight - 40
        ? scroll.scrollTop +
          answer.getBoundingClientRect().top -
          scroll.getBoundingClientRect().top -
          12
        : scroll.scrollHeight;
  } else scroll.scrollTop = studio.scrollPositions.get(routeKey) ?? 0;
  const inspector = shell.querySelector(".ma-inspector");
  if (inspector) inspector.scrollTop = sideY;
  const toggle = shell.querySelector(".ma-trip-toggle");
  if (toggle) {
    toggle.setAttribute("aria-expanded", String(showInspector));
    if (inspector) toggle.setAttribute("aria-controls", inspector.id);
  }
  studio.follow = false;
  const input = shell.querySelector("[name=request]");
  if (input) sizeComposer(input);
  if (focus) document.querySelector("#content").focus({ preventScroll: true });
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
