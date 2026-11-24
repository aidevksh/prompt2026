"use strict";
function newRecordId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // Local Wi-Fi previews run over HTTP, where browsers expose getRandomValues.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}
const t = (ko, en, language = state.lang) =>
  language === "ko" ? ko : (localePacks[language]?.[en] ?? en);
const pair = (a) => t(a[0], a[1]);
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const icon = (key) =>
  '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  (iconPaths[key] || iconPaths.compass) +
  '"/></svg>';
const money = (n) =>
  new Intl.NumberFormat(state.lang, {
    style: "currency",
    currency: "KRW",
    maximumFractionDigits: 0,
  }).format(Number(n));
function button(id, label, style = "", symbol = "") {
  return (
    '<button type="button" data-action="' +
    esc(id) +
    '" class="' +
    style +
    '">' +
    (symbol ? icon(symbol) : "") +
    "<span>" +
    esc(label) +
    "</span></button>"
  );
}
const linkPage = (key, style = "") =>
  button("go/" + key, pair(pages[key]), style, pages[key][2]);
const head = (title, action = "") =>
  '<div class="row heading"><h2>' + esc(title) + "</h2>" + action + "</div>";
const panel = (title, body) =>
  '<section class="panel">' + head(title) + body + "</section>";
const note = (txt) => '<p class="note">' + esc(txt) + "</p>";
const pill = (txt) => '<span class="pill">' + esc(txt) + "</span>";
const field = (key, label, type = "text", val = "", attrs = "") =>
  "<label>" +
  esc(label) +
  '<input name="' +
  key +
  '" type="' +
  type +
  '" value="' +
  esc(val) +
  '" ' +
  attrs +
  "></label>";
const opts = (key, label, values, selected) =>
  "<label>" +
  esc(label) +
  '<select name="' +
  key +
  '">' +
  values
    .map(
      ([v, l]) =>
        '<option value="' +
        esc(v) +
        '" ' +
        (String(v) === String(selected) ? "selected" : "") +
        ">" +
        esc(l) +
        "</option>",
    )
    .join("") +
  "</select></label>";
const form = (id, fields, label) =>
  '<form data-form="' +
  id +
  '" class="fields">' +
  fields +
  '<button class="primary" type="submit">' +
  esc(label) +
  "</button></form>";
const localDate = () => {
  if (state.stage >= 3) return state.trip.departure;
  const d = new Date(state.trip.arrival + "T12:00:00Z");
  if (state.stage === 2) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10) > state.trip.departure
    ? state.trip.departure
    : d.toISOString().slice(0, 10);
};
const nameOf = (item) =>
  plannerDefaultLabel(item) || item.name ||
  (places[item.place] ? pair(places[item.place][0]) : t("새 일정", "New stop"));
const sum = (rows) => rows.reduce((total, row) => total + Number(row.cost), 0);
const costTotal = () =>
  sum(
    state.itinerary.filter((i) => !state.expenses.some((e) => e.item === i.id)),
  ) + sum(state.expenses);
const getItem = (rows, id) => rows.find((row) => row.id === id);
function sampleStopLabel(item) {
  if (!item.sampleItinerary) return "";
  return item.locked ? t("예시 예약", "Sample booking") : t("예시 방문", "Sample stop");
}
const ordered = () =>
  [...state.itinerary].sort((a, b) =>
    (a.date + a.time).localeCompare(b.date + b.time),
  );
function timeline(rows) {
  return rows.length
    ? '<div class="timeline">' +
        rows
          .map(
            (i) =>
              '<button class="stop" data-action="edit/' +
              i.id +
              '"><time>' +
              esc(i.time) +
              '</time><span class="dot"></span><span><b>' +
              esc(nameOf(i)) +
              "</b><small>" +
              esc(i.date) +
              " · " +
              (i.locked ? sampleStopLabel(i) || t("예약 고정", "Locked booking") :
                [sampleStopLabel(i), i.costKnown === false ? t("비용 미확인", "Cost unverified") : money(i.cost)].filter(Boolean).join(" · ")) +
              "</small></span>" +
              icon(i.locked ? "lock" : "pen") +
              "</button>",
          )
          .join("") +
        "</div>"
    : note(
        t(
          "아직 일정이 없어요. 첫 장소를 추가하세요.",
          "No stops yet. Add your first place.",
        ),
      );
}
function meter() {
  const pct = Math.min(
    100,
    Math.round((costTotal() / Math.max(1, state.trip.limit)) * 100),
  );
  return (
    '<div class="meter" aria-hidden="true"><i style="width:' +
    pct +
    '%"></i></div>'
  );
}
function placeView() {
  const p = places[ui.place] || places.gallery;
  return panel(
    pair(p[0]),
    pill(pair(p[1])) +
      "<p>" +
      esc(pair(p[2])) +
      "</p><p>" +
      t("예시 예상 비용", "Estimated sample cost") +
      " · " +
      money(p[3]) +
      "</p>" +
      note(
        t(
          "예시 장소 정보 · 계단 없는 입구 및 승강기 운행 여부는 방문 전 확인하세요.",
          "Sample place information · Confirm step-free access and lift service before visiting.",
        ),
      ) +
      '<div class="actions">' +
      button(
        "save/" + ui.place,
        state.saved.includes(ui.place)
          ? t("찜 해제", "Unsave")
          : t("찜하기", "Save"),
        "chip",
        "heart",
      ) +
      (ui.place === "fan"
        ? pill(t("신청 마감", "Applications closed"))
        : button(
            "fromplace/" + ui.place,
            t("일정에 추가", "Add to itinerary"),
            "primary",
            "plus",
          )) +
      linkPage("phrases", "chip") +
      linkPage("map", "chip") +
      linkPage("access", "chip") +
      (ui.place === "museum"
        ? external(
            "museum",
            "https://www.museum.go.kr/MUSEUM/contents/M0202020000.do?exhiSpThemId=3763678&schM=view",
            t("박물관 회차 확인", "Check museum sessions"),
          )
        : "") +
      (p[4]
        ? external(
            "map",
            "https://www.google.com/maps/search/?api=1&query=" + p[4],
            t("Google 지도 열기", "Open Google Maps"),
          )
        : "") +
      "</div>",
  );
}
function external(id, url, label) {
  return (
    '<a data-external="' +
    id +
    '" href="' +
    esc(url) +
    '" target="_blank" rel="noopener noreferrer">' +
    esc(label) +
    " ↗</a>"
  );
}
function plannerTransferLink(leg, params = {}, style = "chip") {
  const query = new URLSearchParams({ scope: "trip", ...params, journey: leg });
  const label = leg === "arrival" ? t("입국 · 숙소로", "Arrival · to accommodation") : t("귀국 · 공항으로", "Departure · to airport");
  return '<a class="' + style + '" href="#planner?' + esc(query.toString()) + '">' + esc(label) + '</a>';
}
function plannerTransferChoices(params = {}) {
  const day = params.start && dateLabel(params.start, { weekday: "short", month: "short", day: "numeric" });
  const label = [t("공항 이동 계획", "Airport transfer plan"), day].filter(Boolean).join(" · ");
  return '<nav class="planner-transfers" aria-label="' + esc(label) + '">' +
    (day ? '<time datetime="' + esc(params.start) + '">' + esc(day) + '</time>' : '') +
    plannerTransferLink("arrival", params) + plannerTransferLink("departure", params) + '</nav>';
}
function plan() {
  return plannerEntry("trip") + plannerTransferChoices() + panel(
    t("방문 순서", "Your stops"),
    '<div class="actions">' +
      button("new/entry", t("일정 추가", "Add a stop"), "primary", "plus") +
      (state.lastRoute &&
      JSON.stringify(getItem(state.itinerary, state.lastRoute.before.id)) ===
        state.lastRoute.after
        ? button(
            "undoRoute",
            t("경로 변경 되돌리기", "Undo route change"),
            "chip",
          )
        : "") +
      linkPage("rescue", "chip") +
      linkPage("trip", "chip") +
      "</div>" +
      timeline(ordered()) +
      (itineraryDemo ? "" : '<a class="chip" href="?demo=itinerary#home">' +
        esc(t("일정 변경 시연 보기", "Try the itinerary demo")) + "</a>"),
  );
}
function itemForm() {
  const old = getItem(state.itinerary, ui.edit),
    p = places[ui.place];
  const d = old || {
    name: p ? pair(p[0]) : "",
    date: ui.place ? ui.entryDay || ui.visitDay || localDate() : localDate(),
    time: "14:00",
    cost: livePlaces[ui.place] || ui.place === "lee" ? "" : p ? p[3] : 0,
    locked: false,
  };
  return panel(
    old ? nameOf(old) : t("새 일정", "New stop"),
    form(
      "item",
      field(
        "name",
        t("일정 이름", "Name"),
        "text",
        nameOf(d) === t("새 일정", "New stop") ? "" : nameOf(d),
        'required maxlength="80"',
      ) +
        field("date", t("방문일", "Visit date"), "date", d.date, "required") +
        field(
          "time",
          t("시작 시각", "Start time"),
          "time",
          d.time,
          "required",
        ) +
        field(
          "cost",
          t("예상 비용 (원)", "Estimated cost (KRW)"),
          "number",
          d.cost,
          'min="0" max="99999999" required',
        ) +
        opts(
          "locked",
          t("예약 시간 보호", "Protect reservation time"),
          [
            ["no", t("조정 가능", "Flexible")],
            ["yes", t("고정", "Locked")],
          ],
          d.locked ? "yes" : "no",
        ),
      t("일정 저장", "Save stop"),
    ) +
      (old
        ? button(
            "delete/item/" + old.id,
            t("일정 삭제", "Delete stop"),
            "danger",
          )
        : ""),
  );
}
function trip() {
  const d = state.trip;
  return panel(
    t("서울 여행", "Seoul trip"),
    form(
      "trip",
      field(
        "name",
        t("여행 이름", "Trip name"),
        "text",
        d.name,
        'maxlength="80"',
      ) +
        field(
          "arrival",
          t("입국일", "Arrival date"),
          "date",
          d.arrival,
          "required",
        ) +
        field(
          "departure",
          t("출국일", "Departure date"),
          "date",
          d.departure,
          "required",
        ) +
        field(
          "arrivalTime",
          t("한국 도착 시각 (현지)", "Arrival time in Korea (local)"),
          "time",
          d.arrivalTime,
        ) +
        field(
          "departureTime",
          t("한국 출발 시각 (현지)", "Departure time from Korea (local)"),
          "time",
          d.departureTime,
        ) +
        field(
          "hotel",
          t("숙소 이름·주소", "Hotel name or address"),
          "text",
          d.hotel,
        ) +
        field("flight", t("편명", "Flight number"), "text", d.flight) +
        field(
          "limit",
          t("여행 예산 한도 (원)", "Budget limit (KRW)"),
          "number",
          d.limit,
          'min="1" max="99999999" required',
        ),
      t("여행 정보 저장", "Save trip"),
    ),
  );
}
function transportView() {
  const a = transport[ui.mode];
  const journey = ui.transitQuery || {
    from: t("인천국제공항", "Incheon International Airport"),
    to: state.trip.hotel || "",
  };
  const directions =
    ui.transitQuery && ui.mode < 3
      ? external(
          "directions",
          "https://www.google.com/maps/dir/?" +
            new URLSearchParams({
              api: "1",
              origin: journey.from,
              destination: journey.to,
              travelmode: ui.mode === 2 ? "driving" : "transit",
            }),
          t("Google 지도에서 경로 확인", "Check route in Google Maps"),
        )
      : "";
  return (
    '<div class="choices">' +
    transport
      .map((r, i) =>
        button("mode/" + i, pair(r), i === ui.mode ? "active" : "", r[2]),
      )
      .join("") +
    "</div>" +
    panel(
      pair(a),
      "<h3>" +
        esc(t(a[3], a[4])) +
        "</h3><p>" +
        esc(t(a[5], a[6])) +
        "</p><p>" +
        t("숙소", "Hotel") +
        " · " +
        esc(state.trip.hotel || t("주소 미입력", "Address not entered")) +
        "</p>" +
        form(
          "transit",
          field("from", t("출발지", "From"), "text", journey.from, "required") +
            field(
              "to",
              t("목적지", "Destination"),
              "text",
              journey.to,
              "required",
            ),
          t("이 구간 선택", "Use this route"),
        ) +
        (ui.transitQuery && journey.from
          ? pill(journey.from + " → " + journey.to)
          : "") +
        note(
          state.stepfree
            ? t(
                "계단 회피 설정 중 · 역무원에게 엘리베이터 동선을 확인하세요.",
                "Step-free preference on · Ask station staff about lift access.",
              )
            : t(
                "예시 구간 · 실시간 운행 및 잔여석은 운영사에서 확인하세요.",
                "Sample route · Check live service and seats with the operator.",
              ),
        ) +
        '<div class="actions">' +
        linkPage("access", "chip") +
        button(
          "phrase/" + (ui.mode === 2 ? 2 : 3),
          t("현장 대화 카드", "Show Korean card"),
          "chip",
        ) +
        linkPage("map", "chip") +
        linkPage("trip", "chip") +
        directions +
        external("operator", a[7], t("운영사에서 확인", "Open operator")) +
        "</div>",
    )
  );
}
function rescueContext() {
  const target = state.itinerary.find(
    (i) => ["market", "gallery", "rest"].includes(i.place) && !i.locked,
  );
  const anchor =
    target &&
    ordered().find(
      (i) => i.locked && i.date === target.date && i.time >= target.time,
    );
  const mins = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
  return {
    target,
    anchor,
    available: anchor ? mins(anchor.time) - 30 - mins(target.time) : null,
  };
}
function rescue() {
  const { target, anchor, available } = rescueContext();
  const options = ["gallery", "rest"].filter(
    (id) => state.saved.includes(id) && id !== target?.place,
  );
  return panel(
    t("고정 예약을 지키는 경로", "Routes that protect your booking"),
    "<p>" +
      esc(
        target
          ? nameOf(target) + " · " + target.time
          : t(
              "변경할 시장·전시·쉼터 일정이 없어요.",
              "Add a flexible market, gallery or lounge stop first.",
            ),
      ) +
      "</p>" +
      (anchor
        ? pill(
            nameOf(anchor) +
              " · " +
              anchor.time +
              " · " +
              t("30분 전 도착", "Arrive 30 min early"),
          )
        : "") +
      form(
        "delay",
        field(
          "minutes",
          t("추가 이동 지연 (분)", "Additional delay (min)"),
          "number",
          ui.delay,
          'min="0" max="240" required',
        ),
        t("다시 계산", "Recalculate"),
      ) +
      options
        .map((id) => {
          const p = places[id],
            duration = (id === "gallery" ? 125 : 85) + ui.delay,
            left = available === null ? null : available - duration;
          return (
            '<div class="route-option"><div><h3>' +
            esc(pair(p[0])) +
            "</h3><p>" +
            duration +
            t("분 소요 · ", " min · ") +
            money(p[3]) +
            (target
              ? " (" +
                (p[3] - target.cost > 0 ? "+" : "") +
                money(p[3] - target.cost) +
                ")"
              : "") +
            "</p><b>" +
            (left === null
              ? t("같은 날 후속 예약 없음", "No later booking that day")
              : Math.abs(left) +
                t("분 ", " min ") +
                (left >= 0 ? t("여유", "spare") : t("초과", "late"))) +
            "</b></div>" +
            (target && (left === null || left >= 0)
              ? button("apply/" + id, t("이 안 선택", "Choose route"), "chip")
              : pill(t("보류", "On hold"))) +
            "</div>"
          );
        })
        .join("") +
      (!options.length
        ? note(
            t(
              "실내 전시나 쉼터를 찜 목록에 추가하세요.",
              "Save the gallery or lounge to compare alternatives.",
            ),
          )
        : "") +
      '<div class="actions">' +
      linkPage("saved", "chip") +
      linkPage("transit", "chip") +
      "</div>",
  );
}
