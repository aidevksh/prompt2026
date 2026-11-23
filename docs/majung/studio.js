"use strict";

// The conversation and the inspector both read the same trip.
const studio = { draft: "", busy: false, follow: false, inspector: true };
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
  '<span class="ma-orb ' + cls + '" aria-hidden="true"><i></i><b></b></span>';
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
    ["day", "indoor", "budget"],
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
          '</span><i aria-hidden="true" class="ma-bend">↗</i></button>',
      )
      .join("") +
    "</div>"
  );
}
function intro() {
  return (
    '<section class="ma-welcome">' +
    orb("big") +
    "<h1>" +
    t("무엇을 도와드릴까요?", "How can I help?") +
    "</h1>" +
    prompts() +
    "</section>"
  );
}
function mapDirections(destination) {
  const url =
    "https://www.google.com/maps/dir/?" +
    new URLSearchParams({ api: "1", destination, travelmode: "transit" });
  return external("journey-directions", url, t("Google 지도", "Google Maps"));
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
    const now = koreaClock();
    const upcoming = ordered().find(
      (i) =>
        i.date >= state.trip.arrival &&
        i.date <= state.trip.departure &&
        (i.date > now.date || (i.date === now.date && i.time >= now.time)),
    );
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
    '<button class="ma-phase" data-action="stages" aria-haspopup="dialog">' +
    esc(pair(stageNames[phase])) +
    '<i aria-hidden="true"></i></button><div class="ma-moment"><small>' +
    esc(label) +
    "</small><b>" +
    esc(detail) +
    "</b></div>" +
    action
  );
}
function refreshJourneyClock() {
  const bar = shell.querySelector(".ma-journey");
  if (!bar || state.stage !== 2 || document.hidden) return;
  const content = journeyContext();
  if (bar.innerHTML === content) return;
  const focusIndex = [...bar.querySelectorAll("button, a")].indexOf(
    document.activeElement,
  );
  bar.innerHTML = content;
  if (focusIndex >= 0)
    bar
      .querySelectorAll("button, a")
      [focusIndex]?.focus({ preventScroll: true });
}
window.setInterval(refreshJourneyClock, 60000);
document.addEventListener("visibilitychange", refreshJourneyClock);
function inspectorHeading(label, action, glyph = "arrow") {
  return (
    '<div class="ma-section-heading"><h3>' +
    esc(label) +
    "</h3>" +
    glyphButton(
      action,
      label + " · " + t("자세히 보기", "View details"),
      glyph,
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
  const rows = ordered(),
    today = rows.filter((i) => i.date >= localDate());
  const focusRows = today.length ? today : rows;
  return (
    '<div class="ma-trip-cover"><button data-action="go/trip"><span class="ma-cover-icon">' +
    icon("case") +
    '</span><span class="ma-cover-caption"><b>' +
    esc(tripTitle()) +
    "</b><small>" +
    esc(tripDates()) +
    '</small></span></button></div><div class="ma-meta">' +
    button("stages", pair(stageNames[state.stage]), "ma-stage", "pin") +
    button("go/trip", t("여행 정보", "Trip details"), "ma-link") +
    "</div>" +
    (state.trip.hotel || state.trip.flight
      ? '<div class="ma-trip-fields">' +
        [state.trip.hotel, state.trip.flight]
          .filter(Boolean)
          .map((x) => "<div>" + esc(x) + "</div>")
          .join("") +
        "</div>"
      : "") +
    "<section>" +
    inspectorHeading(pair(pages.plan), "go/plan") +
    agendaRows(focusRows.slice(0, 3)) +
    "</section>" +
    "<section>" +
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
    icon("arrow") +
    "</button>" +
    '<small class="ma-demo">' +
    t("서울 여행 · 체험 데이터", "Seoul trip · Demo data") +
    "</small>"
  );
}
function openTools() {
  const groups = [
    [
      t("여행 준비", "Trip details"),
      ["trip", "plan", "saved", "builder", "wallet"],
    ],
    [
      t("여행 중", "Exploring"),
      [
        "explore",
        "map",
        "transit",
        "card",
        "weather",
        "rescue",
        "access",
        "scan",
        "phrases",
      ],
    ],
    [
      t("출국·귀국 후", "Departure and return"),
      ["depart", "community", "journal"],
    ],
  ];
  dialog(
    t("여행 도구", "Travel tools"),
    '<div class="ma-attachments">' +
      [
        ["menu", t("메뉴판 읽기", "Read a menu"), "cup"],
        ["receipt", t("영수증 읽기", "Read a receipt"), "scan"],
      ]
        .map(
          ([mode, label, glyph]) =>
            "<label>" +
            icon(glyph) +
            "<span>" +
            esc(label) +
            '</span><input type="file" accept="image/*" data-chat-photo="' +
            mode +
            '" aria-label="' +
            esc(label) +
            '"></label>',
        )
        .join("") +
      '</div><div class="ma-tool-groups">' +
      groups
        .map(
          ([title, keys]) =>
            "<section><h3>" +
            esc(title) +
            "</h3><div>" +
            keys.map((k) => linkPage(k, "ma-tool")).join("") +
            "</div></section>",
        )
        .join("") +
      "</div>",
    "tools",
  );
}
function composer() {
  const label = t("마중에게 메시지", "Message Majung");
  const shortcuts =
    ui.page === "home"
      ? '<nav class="ma-shortcuts" aria-label="' +
        esc(t("여행 도구", "Travel tools")) +
        '">' +
        ["explore", "transit", "weather", "scan"]
          .map((key) => linkPage(key, "ma-shortcut"))
          .join("") +
        "</nav>"
      : "";
  return (
    '<div class="ma-compose-wrap">' +
    shortcuts +
    '<form id="askForm" class="ma-composer">' +
    glyphButton("all", t("여행 도구", "Travel tools"), "plus", "ma-plus") +
    '<textarea rows="1" maxlength="800" name="request" aria-label="' +
    esc(label) +
    '" placeholder="' +
    esc(label) +
    '…">' +
    esc(studio.draft) +
    "</textarea>" +
    glyphButton("voice", t("말하기", "Speak"), "mic") +
    '<button class="ma-send" type="submit" aria-label="' +
    t("보내기", "Send") +
    '" title="' +
    t("보내기", "Send") +
    '" ' +
    (studio.busy ? "disabled" : "") +
    ">" +
    icon("arrow") +
    "</button></form></div>"
  );
}
function drawWorkspace(focus, activeCommand) {
  const chat = ui.page === "home",
    label = t("대화", "Conversation"),
    myTrip = t("내 여행", "My trip");
  const previous = shell.querySelector(".ma-scroll"),
    prevPage = previous?.dataset.page;
  const scrollY = previous?.scrollTop || 0,
    sideY = shell.querySelector(".ma-inspector")?.scrollTop || 0;
  const inputFocus = document.activeElement?.name === "request",
    caret = inputFocus ? document.activeElement.selectionStart : 0;
  const title = chat ? label : pair(pages[ui.page]);
  document.title = title + " · 마중 Majung";
  const content = chat
    ? screens.home()
    : '<div class="task-body"><div class="ma-task-title">' +
      button("go/home", label, "ma-back", "back") +
      "<h1>" +
      esc(title) +
      "</h1></div>" +
      screens[ui.page]() +
      "</div>";
  shell.innerHTML =
    '<div class="ma-window' +
    (studio.inspector ? "" : " hide-inspector") +
    '"><header class="ma-top">' +
    '<button class="ma-brand" data-action="go/home">' +
    orb("micro") +
    wordmark +
    '<span class="ma-sr">' +
    esc(label) +
    '</span></button><span class="ma-top-divider"></span><span class="ma-app-label">' +
    esc(t("여행 비서", "Travel assistant")) +
    '</span><div class="ma-toolbar">' +
    button("chat/trip", myTrip, "ma-trip-toggle", "case") +
    glyphButton("go/settings", pair(pages.settings), "sliders") +
    "</div></header>" +
    '<main class="ma-main" id="content" tabindex="-1" aria-label="' +
    esc(title) +
    '"><div class="ma-scroll ' +
    (chat && !turns().length ? "welcome-scroll" : "") +
    '" data-page="' +
    esc(ui.page) +
    '">' +
    (chat ? '<div class="ma-journey">' + journeyContext() + "</div>" : "") +
    content +
    "</div>" +
    composer() +
    '</main><aside class="ma-inspector" aria-label="' +
    esc(myTrip) +
    '"><h2>' +
    esc(myTrip) +
    "</h2>" +
    inspectorContent() +
    "</aside></div>";
  const scroll = shell.querySelector(".ma-scroll");
  if (chat && turns().length && (studio.follow || prevPage !== ui.page))
    scroll.scrollTop = scroll.scrollHeight;
  else if (prevPage === ui.page) scroll.scrollTop = scrollY;
  shell.querySelector(".ma-inspector").scrollTop = sideY;
  const toggle = shell.querySelector(".ma-trip-toggle");
  if (matchMedia("(max-width: 899px)").matches)
    toggle.setAttribute("aria-haspopup", "dialog");
  else toggle.setAttribute("aria-expanded", String(studio.inspector));
  studio.follow = false;
  const input = shell.querySelector("[name=request]");
  sizeComposer(input);
  if (focus) document.querySelector("#content").focus({ preventScroll: true });
  else if (inputFocus) {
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
