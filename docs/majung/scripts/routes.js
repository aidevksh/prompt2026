"use strict";
Object.assign(pages, {
  map: ["여행 지도", "Trip map", "pin"],
  builder: ["찜으로 일정 만들기", "Plan from saved places", "route"],
  access: ["이동 접근성", "Access details", "sliders"],
});
places.museum = [
  ["국립중앙박물관 특별전", "National Museum special exhibition"],
  ["박물관 · 용산", "Museum · Yongsan"],
  [
    "예시 회차 15:00 · 12월 7일 특별전 휴관",
    "Sample slot 15:00 · Exhibition closed Dec 7",
  ],
  20000,
  "37.5239,126.9806",
  "art",
];
const mapSites = {
  palace: [22, 28],
  gallery: [49, 33],
  rest: [50, 60],
  market: [78, 69],
  show: [81, 25],
  museum: [29, 82],
  fan: [13, 65],
};
function mapScreen() {
  const selected = ui.mapPlace || "palace",
    p = places[selected];
  return panel(
    t("서울 장소 지도", "Seoul place map"),
    "<p>" +
      t(
        "위치는 대략적인 안내도예요. 아래 목록에서도 같은 장소를 고를 수 있어요.",
        "Schematic locations. Select the same places from the list below.",
      ) +
      '</p><div class="map-board" role="group" aria-label="' +
      t("장소 핀", "Place pins") +
      '">' +
      Object.entries(mapSites)
        .map(
          ([id, pos]) =>
            '<button style="left:' +
            pos[0] +
            "%;top:" +
            pos[1] +
            '%" class="map-pin ' +
            (id === selected ? "picked" : "") +
            '" data-action="marker/' +
            id +
            '" aria-label="' +
            esc(pair(places[id][0])) +
            '">' +
            icon(places[id][5]) +
            "</button>",
        )
        .join("") +
      '</div><div class="choices">' +
      Object.keys(mapSites)
        .map((id) =>
          button(
            "marker/" + id,
            pair(places[id][0]),
            id === selected ? "active" : "",
          ),
        )
        .join("") +
      '</div><div class="route-option"><div><h3>' +
      esc(pair(p[0])) +
      "</h3><p>" +
      esc(pair(p[1])) +
      "</p></div>" +
      button("place/" + selected, t("상세 보기", "Place details"), "primary") +
      "</div>" +
      (p[4]
        ? external(
            "map",
            "https://www.google.com/maps/search/?api=1&query=" + p[4],
            t("Google 지도에서 열기", "Open in Google Maps"),
          )
        : pill(t("시안용 장소", "Illustrative place"))),
  );
}
function accessScreen() {
  const selected = activeTransitRoute(), rides = selected?.rides || [];
  const first = rides[0], last = rides.at(-1);
  const compare = new URLSearchParams({ compare: "1", ...(ui.travelStopId ? { stop: ui.travelStopId } : {}) });
  const stages = [
    [t("출발역 승강기", "Departure station lift"),
      t("입구부터 승강장까지 엘리베이터 동선 확인", "Verify lift access from the entrance to the platform"), first?.from],
    [t("환승 통로", "Transfer passage"),
      t("구간 사이 무단차 연결과 운행 여부 확인", "Verify step-free connections and lift operation")],
    [t("도착역 출구", "Destination exit"),
      t("이용할 출구와 엘리베이터 가동 여부 확인", "Verify the exit and whether lifts are in service"), last?.to],
    [t("건물 입구", "Building entrance"),
      t("보도와 건물 입구의 단차 확인", "Verify curb and building entrance access")],
  ];
  return panel(
    t("계단 없는 동선 확인", "Check the step-free route"),
    note(t("교통 경로에는 승강기 운행과 계단 여부가 확인되지 않아요. 아래 항목을 운영사에 확인하세요.",
      "The route does not confirm elevator service or stairs. Verify these points with the operator.")) +
    '<ul class="ma-travel-rides ma-access-stages">' + stages
      .map(
        ([name, check, stop]) => `<li><div class="line"><b>${esc(name)}</b>
          ${pill(t("현장 확인 필요", "Needs verification"))}</div>
          ${stop ? `<span dir="auto">${esc(stop)}</span>` : ""}<small>${esc(check)}</small></li>`,
      )
      .join("") + "</ul>" +
      '<div class="actions">' +
      button(
        "phrase/3",
        t("직원에게 물어보기", "Ask staff"),
        "primary",
        "sound",
      ) +
      linkPage("settings", "chip") +
      `<a class="chip" href="#transit?${esc(compare.toString())}">${icon("route")}${esc(t("내 일정 경로 비교", "Compare itinerary routes"))}</a>` +
      external("lift", "https://data.seoul.go.kr/dataList/OA-22523/L/1/datasetView.do",
        t("서울교통공사 편의시설 정보", "Seoul Metro facility information")) +
      "</div>",
  );
}
function asClock(min) {
  return (
    String(Math.floor(min / 60)).padStart(2, "0") +
    ":" +
    String(min % 60).padStart(2, "0")
  );
}
function buildCandidate(
  date = ui.buildDate || localDate(),
  start = ui.buildTime || "13:00",
) {
  const [h, m] = start.split(":").map(Number);
  let minute = h * 60 + m;
  const occupied = state.itinerary.filter((i) => i.date === date);
  // Sample service windows and dwell times, not live routing.
  const windows = {
    palace: [540, 960, 1020, 55],
    market: [600, 1050, 1080, 40],
    gallery: [600, 1020, 1080, 55],
    rest: [600, 1155, 1200, 25],
    museum: [900, 900, 1050, 65],
  };
  const result = [];
  for (const id of state.saved) {
    const h = directory[id] ? hoursFor(id, date) : null;
    const w =
      h && !h.closed ? [h.start, h.last ?? h.end, h.end, 55] : windows[id];
    let reason = "";
    if (h?.closed) reason = t("휴관", "Closed today");
    else if (!w)
      reason = t("티켓·참여 자격 확인 필요", "Check ticket or eligibility");
    else if (occupied.some((i) => i.place === id))
      reason = t("이미 일정에 포함", "Already scheduled");
    else if (id === "museum" && date === "2026-12-07")
      reason = t("특별전 휴관", "Exhibition closed");
    else if (state.stepfree)
      reason = t("무단차 경로 확인 필요", "Step-free route unverified");
    let begin = w ? Math.max(minute + 20, w[0]) : minute,
      end = w ? begin + w[3] : minute;
    if (
      !reason &&
      occupied.some((i) => {
        const [hour, mins] = i.time.split(":").map(Number),
          start = hour * 60 + mins;
        return begin < start + 45 && end + 20 > start - (i.locked ? 30 : 0);
      })
    )
      reason = t("기존 일정과 겹침", "Conflicts with itinerary");
    if (!reason && (begin > w[1] || end > w[2]))
      reason = t("입장·운영시간 초과", "Outside service hours");
    if (!reason) minute = end;
    result.push({ id, date, time: asClock(begin), reason });
  }
  return result;
}
function confirmCandidate(candidates, onComplete) {
  const rows = candidates.filter((r) => !r.reason);
  if (!rows.length) return;
  confirmChange(
    t("일정에 추가할까요?", "Add these stops?"),
    rows.map((r) => r.time + " " + pair(places[r.id][0])).join(" / "),
    () => {
      for (const r of rows)
        state.itinerary.push({
          id: newRecordId(),
          place: r.id,
          name: "",
          date: r.date,
          time: r.time,
          cost: places[r.id][3],
          locked: false,
        });
      if (onComplete) onComplete();
      else success("plan");
    },
  );
}
function builder() {
  const rows = buildCandidate();
  return panel(
    t("찜 목록에서 하루 코스 만들기", "Make a day from saved places"),
    form(
      "builder",
      field(
        "date",
        t("방문일", "Visit date"),
        "date",
        ui.buildDate || localDate(),
        "required",
      ) +
        field(
          "start",
          t("출발 시각", "Start time"),
          "time",
          ui.buildTime || "13:00",
          "required",
        ),
      t("코스 계산", "Calculate route"),
    ) +
      note(
        t(
          "찜 순서 기준 · 구간 이동 20분을 가정한 시안입니다. 고정 예약 30분 전부터는 비워 둡니다.",
          "Sample plan in saved order with 20 minutes between stops and 30 minutes before locked bookings.",
        ),
      ) +
      rows
        .map(
          (r) =>
            '<div class="line"><b>' +
            esc(pair(places[r.id][0])) +
            "</b><span>" +
            esc(r.reason || r.time + " · " + money(places[r.id][3])) +
            "</span></div>",
        )
        .join("") +
      (rows.some((r) => !r.reason)
        ? button(
            "commitplan",
            t("가능한 장소를 일정에 추가", "Add available stops"),
            "primary",
            "plus",
          )
        : note(
            t(
              "추가 가능한 찜이 없어요. 날짜나 장소를 바꿔 보세요.",
              "No available stops. Change your date or save another place.",
            ),
          )) +
      linkPage("saved", "text"),
  );
}
Object.assign(screens, { map: mapScreen, builder, access: accessScreen });
