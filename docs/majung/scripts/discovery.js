"use strict";
// Regular public hours in Seoul local time. Special exhibitions have their own rules.
const royal = (code, name) =>
  "https://royal.khs.go.kr/ENG/contents/E702000000.do?schGroupCode=" +
  code +
  "&schGroupCodeNm=" +
  name;
const directory = {
  palace: {
    names: ["경복궁", "Gyeongbokgung Palace"],
    area: "Jongno",
    type: "palaces",
    fee: 3000,
    coords: "37.5796,126.9770",
    address: "161 Sajik-ro, Jongno-gu",
    closed: 2,
    source: royal("gbg", "Gyeongbokgung"),
  },
  market: {
    names: ["광장시장 먹거리 골목", "Gwangjang Market"],
    area: "Jongno",
    type: "markets",
    fee: 0,
    coords: "37.5700,126.9996",
    address: "88 Changgyeonggung-ro, Jongno-gu",
    closed: null,
    source: "https://english.visitseoul.net/area/Gwangjang-Market/ENP000286",
  },
  national: {
    names: ["국립중앙박물관", "National Museum of Korea"],
    area: "Yongsan",
    type: "museums",
    fee: 0,
    coords: "37.5239,126.9806",
    address: "137 Seobinggo-ro, Yongsan-gu",
    closed: null,
    source: "https://www.museum.go.kr/ENG/contents/E0101000000.do",
  },
  chang: {
    names: ["창덕궁", "Changdeokgung Palace"],
    area: "Jongno",
    type: "palaces",
    fee: 3000,
    coords: "37.5794,126.9910",
    address: "99 Yulgok-ro, Jongno-gu",
    closed: 1,
    source: royal("cdg", "Changdeokgung"),
  },
  deok: {
    names: ["덕수궁", "Deoksugung Palace"],
    area: "Jung",
    type: "palaces",
    fee: 1000,
    coords: "37.5658,126.9751",
    address: "99 Sejong-daero, Jung-gu",
    closed: 1,
    source: royal("dsg", "Deoksugung"),
  },
  sema: {
    names: ["서울시립미술관 서소문본관", "Seoul Museum of Art"],
    area: "Jung",
    type: "museums",
    fee: 0,
    coords: "37.5641,126.9738",
    address: "61 Deoksugung-gil, Jung-gu",
    closed: 1,
    source: "https://sema.seoul.go.kr/en/visit/seosomun",
  },
  history: {
    names: ["서울역사박물관", "Seoul Museum of History"],
    area: "Jongno",
    type: "museums",
    fee: 0,
    coords: "37.5704,126.9706",
    address: "55 Saemunan-ro, Jongno-gu",
    closed: 1,
    source: "https://museum.seoul.go.kr/eng/visit/visInfo.jsp",
  },
};
const categories = {
  all: ["전체", "All"],
  palaces: ["궁궐", "Palaces"],
  museums: ["박물관·미술관", "Museums"],
  markets: ["시장", "Markets"],
  events: ["행사·공연", "Tickets"],
};
for (const [id, p] of Object.entries(directory)) {
  const old = places[id];
  places[id] = [
    p.names,
    [{ Jongno: "종로", Jung: "중구", Yongsan: "용산" }[p.area], p.area],
    ["공식 운영시간", "Official hours"],
    old?.[3] ?? p.fee,
    p.coords,
    p.type === "palaces" ? "temple" : p.type === "markets" ? "bag" : "art",
  ];
}
Object.assign(mapSites, {
  chang: [62, 17],
  deok: [26, 54],
  national: [28, 83],
  sema: [16, 58],
  history: [12, 45],
});
function koreaClock() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const f = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return {
    date: f.year + "-" + f.month + "-" + f.day,
    time: f.hour + ":" + f.minute,
  };
}
function hoursFor(id, date) {
  const d = new Date(date + "T12:00:00Z"),
    day = d.getUTCDay(),
    month = d.getUTCMonth() + 1,
    md = date.slice(5),
    p = directory[id];
  let start = 540,
    end = 1080,
    lead = 60;
  let closed = day === p.closed;
  if (id === "palace" || id === "chang")
    end =
      [11, 12, 1, 2].includes(month) && !(id === "chang" && month === 2)
        ? id === "palace"
          ? 1020
          : 1050
        : [6, 7, 8].includes(month)
          ? 1110
          : 1080;
  if (id === "deok") end = 1260;
  if (id === "market") {
    end = 1380;
    lead = null;
  }
  if (id === "national") {
    start = 570;
    end = [3, 6].includes(day) ? 1260 : 1050;
    lead = 30;
    closed =
      md === "01-01" ||
      ["2026-02-17", "2026-09-25"].includes(date) ||
      (day === 1 &&
        d.getUTCDate() <= 7 &&
        [3, 6, 9, 12].includes(month) &&
        date !== "2026-03-02");
  }
  if (id === "sema") {
    start = 600;
    end =
      day === 5
        ? 1260
        : [0, 6].includes(day)
          ? [3, 4, 5, 6, 7, 8, 9, 10].includes(month)
            ? 1140
            : 1080
          : 1200;
    closed = closed || md === "01-01";
  }
  if (id === "history") {
    end = day === 5 ? 1320 : 1080;
    lead = 30;
    closed = closed || md === "01-01";
  }
  return { start, end, last: lead === null ? null : end - lead, closed };
}
function feeLabel(id) {
  return directory[id].fee
    ? money(directory[id].fee)
    : t("입장 무료", "Free entry");
}
const livePlaces = Object.create(null);
let liveLookup = 0;
function importPlace(row) {
  if (
    !/^wiki-[a-z]+-\d+$/.test(row.id) ||
    typeof row.name !== "string" ||
    !/^https:\/\/[a-z]+\.wikipedia\.org\/wiki\//.test(row.url) ||
    !/^[-\d.]+,[-\d.]+$/.test(row.coords)
  )
    return;
  livePlaces[row.id] = row;
  places[row.id] = [
    [row.name, row.name],
    ["서울", "Seoul"],
    ["운영시간 미공개", "Hours not published"],
    0,
    row.coords,
    "pin",
  ];
}
function rememberPlace(id) {
  if (livePlaces[id]) {
    state.catalogRecords = { ...state.catalogRecords, [id]: livePlaces[id] };
    persist();
  }
}
const listings = {
  museum: {
    name: ["모던 아트의 탄생", "The Birth of Modern Art"],
    date: "2026.11.27 – 2027.04.18",
    image: "national",
    venue: "National Museum of Korea",
    rule: ["12월 7일 휴관 · 성인 20,000원", "Closed Dec 7 · Adult KRW 20,000"],
    source:
      "https://www.museum.go.kr/MUSEUM/contents/M0202020000.do?exhiSpThemId=3763678&schM=view",
  },
  lee: {
    name: ["이슬기 작가전: 요모조모", "YOMO JOMO · Seulgi Lee"],
    date: "2026.11.26 – 2027.02.28",
    image: "sema",
    venue: "Seoul Museum of Art",
    rule: ["회차·요금은 운영처 확인", "Check tickets and price with venue"],
    source: "https://sema.seoul.go.kr/en/visit/seosomun",
  },
  fan: {
    name: ["위버스 슈퍼팬 사옥 투어", "Weverse Superfan studio tour"],
    date: "2026.12.11",
    venue: "HYBE",
    rule: [
      "당첨자만 입장 · 응모 마감",
      "Lottery winners only · Applications closed",
    ],
    source: "https://weverse.io/bts/notice/40117?hl=ko",
  },
};
places.lee = [
  listings.lee.name,
  ["미술 전시", "Art exhibition"],
  listings.lee.rule,
  0,
  directory.sema.coords,
  "art",
];
for (const [id, event] of Object.entries(listings)) places[id][0] = event.name;
function eventCard(id, detail = false) {
  const e = listings[id],
    title = pair(e.name),
    art = e.image
      ? '<img src="assets/photos/' + e.image + '.webp" alt="">'
      : '<span class="event-ticket">' +
        icon("ticket") +
        "<b>12 / 11</b></span>";
  return (
    '<article class="destination ' +
    (detail ? "event-detail" : "") +
    '"><div class="dest-image"><button data-action="place/' +
    id +
    '" aria-label="' +
    esc(title) +
    '">' +
    art +
    '</button></div><div class="dest-copy"><small>' +
    e.date +
    " · " +
    esc(t(e.venue, e.venue)) +
    '</small><h3><button data-action="place/' +
    id +
    '">' +
    esc(title) +
    "</button></h3><p>" +
    esc(pair(e.rule)) +
    '</p><div class="actions">' +
    button(
      "save/" + id,
      state.saved.includes(id) ? t("찜 해제", "Unsave") : t("찜하기", "Save"),
      "chip",
      "heart",
    ) +
    (detail
      ? external(
          "eventsource",
          e.source,
          t("공식 홈페이지", "Official website"),
        ) +
        (id === "fan"
          ? ""
          : button(
              "fromplace/" + id,
              t("일정에 추가", "Add to itinerary"),
              "primary",
              "plus",
            ))
      : "") +
    "</div></div></article>"
  );
}
function discoveryCard(id) {
  if (listings[id]) return eventCard(id);
  const p = directory[id],
    ext = livePlaces[id],
    record = places[id],
    photo = p ? id : id === "museum" ? "national" : null,
    selected = state.saved.includes(id);
  const photoUrl = photo ? "assets/photos/" + photo + ".webp" : ext?.photo;
  const now = koreaClock(),
    day = hoursFor.bind(null, id),
    h = p ? day(ui.visitDay || now.date) : null;
  const time = now.time.split(":").map(Number),
    at = time[0] * 60 + time[1],
    today = !ui.visitDay || ui.visitDay === now.date;
  const badge = h
    ? h.closed
      ? t("휴관", "Closed today")
      : today
        ? at >= h.start && at < (h.last ?? h.end)
          ? t("입장 가능 시간", "Open now")
          : t("입장 시간 외", "Closed now")
        : t("운영시간", "Opening hours")
    : ext
      ? t("운영시간 미공개", "Hours not published")
      : t("시연 예시", "Demo trip data");
  return (
    '<article class="destination"><div class="dest-image"><button data-action="place/' +
    id +
    '" aria-label="' +
    esc(pair(record[0])) +
    '">' +
    (photoUrl
      ? '<img loading="lazy" referrerpolicy="no-referrer" src="' +
        esc(photoUrl) +
        '" alt="">'
      : '<span class="cover-icon">' + icon(record[5]) + "</span>") +
    '</button><button class="favorite" aria-pressed="' +
    selected +
    '" aria-label="' +
    esc(
      (selected ? t("찜 해제", "Unsave") : t("찜하기", "Save")) +
        " · " +
        pair(record[0]),
    ) +
    '" data-action="save/' +
    id +
    '">' +
    icon("heart") +
    '</button></div><div class="dest-copy"><small>' +
    esc(
      p ? pair(categories[p.type]) + " / " + pair(record[1]) : pair(record[1]),
    ) +
    '</small><h3><button data-action="place/' +
    id +
    '">' +
    esc(pair(record[0])) +
    '</button></h3><div class="card-facts"><span class="availability">' +
    esc(badge) +
    "</span><span>" +
    esc(h ? asClock(h.start) + "–" + asClock(h.end) : pair(record[2])) +
    "</span></div>" +
    (p
      ? '<div class="card-fee">' +
        esc(feeLabel(id)) +
        (h.last !== null
          ? " · " + esc(t("입장 마감", "Last entry")) + " " + asClock(h.last)
          : "") +
        "</div>"
      : "") +
    "</div></article>"
  );
}
function discover(savedOnly) {
  const group = ui.category || "all",
    q = (savedOnly ? ui.savedQuery || "" : ui.query).trim().toLocaleLowerCase(),
    now = koreaClock();
  const items = savedOnly
    ? state.saved
    : group === "events"
      ? Object.keys(listings)
      : Object.keys(directory);
  const keys = items.filter(
    (id) =>
      places[id] &&
      (savedOnly ||
        group === "events" ||
        !ui.freeOnly ||
        directory[id]?.fee === 0) &&
      (savedOnly ||
        group === "all" ||
        group === "events" ||
        directory[id]?.type === group) &&
      (!q ||
        [
          id,
          pair(places[id][0]),
          ...places[id][0],
          ...places[id][1],
          ...(directory[id] ? categories[directory[id].type] : []),
        ]
          .join(" ")
          .toLocaleLowerCase()
          .includes(q)),
  );
  const search =
    '<form class="finder" data-form="search">' +
    icon("compass") +
    '<input type="search" name="query" aria-label="' +
    esc(t("서울 장소 검색", "Search Seoul")) +
    '" placeholder="' +
    esc(t("장소, 동네, 박물관 검색", "Enter a place or neighborhood")) +
    '" value="' +
    esc(savedOnly ? ui.savedQuery || "" : ui.query) +
    '"><button type="submit">' +
    esc(t("검색", "Search")) +
    "</button></form>";
  const intro = savedOnly
    ? ""
    : '<header class="discovery-banner"><div><p>' +
      icon("pin") +
      t("서울", "Seoul") +
      " · " +
      t("대한민국", "South Korea") +
      "</p><h1>" +
      t("서울 탐색", "Discover Seoul") +
      "</h1>" +
      search +
      "</div></header>";
  const live =
    !savedOnly && q
      ? '<section class="live-results">' +
        head(
          t("서울 주변 검색", "Nearby search"),
          button(
            "findlive",
            t("더 많은 장소 검색", "Search more places"),
            "chip",
            "compass",
          ),
        ) +
        (ui.lookupState ? note(ui.lookupState) : "") +
        '<div class="dest-grid">' +
        (ui.searchResults || []).map(discoveryCard).join("") +
        "</div></section>"
      : "";
  return (
    intro +
    (savedOnly ? search : "") +
    '<div class="discovery-tools"><div class="filter-scroller">' +
    (savedOnly
      ? ""
      : Object.entries(categories)
          .map(([k, v]) =>
            button(
              "category/" + k,
              pair(v),
              k === group ? "filter selected" : "filter",
            ),
          )
          .join("")) +
    '</div><div class="explore-shortcuts">' +
    (!savedOnly && group !== "events"
      ? '<button class="chip" aria-pressed="' +
        Boolean(ui.freeOnly) +
        '" data-action="freeonly">' +
        icon(ui.freeOnly ? "check" : "ticket") +
        t("입장 무료", "Free entry") +
        "</button>"
      : "") +
    linkPage("map", "chip") +
    linkPage(savedOnly ? "builder" : "saved", "chip") +
    '</div></div><div class="discover-heading"><h2>' +
    esc(
      savedOnly
        ? t("찜한 곳", "Saved places")
        : q
          ? t("검색 결과", "Search results")
          : t("방문할 곳", "Places"),
    ) +
    " <em>" +
    keys.length +
    '</em></h2><form class="visit-date" data-form="visitdate"><label>' +
    t("방문일", "Visit date") +
    ' <input id="discovery-date" name="date" aria-label="' +
    esc(t("방문일", "Visit date")) +
    '" type="date" value="' +
    esc(ui.visitDay || now.date) +
    '"></label><button type="submit" class="date-apply">' +
    t("적용", "Apply") +
    '</button></form></div><div class="dest-grid">' +
    keys.map(discoveryCard).join("") +
    "</div>" +
    (keys.length
      ? ""
      : note(t("일치하는 장소가 없어요.", "No matching places."))) +
    live +
    '<details class="credits-list"><summary>' +
    t("사진 출처", "Photo credits") +
    "</summary>" +
    Object.entries(photoCredits)
      .map(
        ([id, c]) =>
          "<p>" +
          esc(pair(places[id][0])) +
          " · " +
          esc(c.creator) +
          " · " +
          external("photo-" + id, c.source, c.license) +
          " · WebP</p>",
      )
      .join("") +
    "</details>"
  );
}
async function findLive() {
  const q = ui.query.trim();
  if (!q) return;
  const seq = ++liveLookup;
  ui.lookupState = t("장소를 찾고 있어요", "Looking up places");
  ui.searchResults = [];
  render();
  const lang = state.lang === "tl" ? "tl" : state.lang;
  const qp = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: q.slice(0, 120) + " nearcoord:12km,37.5665,126.9780",
    gsrnamespace: "0",
    gsrlimit: "10",
    prop: "coordinates|info",
    inprop: "url",
    format: "json",
    origin: "*",
  });
  try {
    const res = await fetch(
      location.protocol === "file:"
        ? "https://" + lang + ".wikipedia.org/w/api.php?" + qp
        : "/api/places?" + new URLSearchParams({ lang, q: q.slice(0, 120) }),
      { signal: AbortSignal.timeout(10000) },
    );
    if (!res.ok) throw Error();
    const j = await res.json();
    if (j.error) throw Error();
    if (seq !== liveLookup || ui.query.trim() !== q) return;
    for (const page of Object.values(j.query?.pages || {}).sort(
      (a, b) => a.index - b.index,
    )) {
      const c = page.coordinates?.[0];
      if (!c) continue;
      const row = {
        id: "wiki-" + lang + "-" + page.pageid,
        name: page.title,
        coords: c.lat + "," + c.lon,
        url: page.fullurl,
        photo:
          page.photoCredit &&
          /^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(
            page.thumbnail?.source || "",
          )
            ? page.thumbnail.source
            : "",
        credit: page.photoCredit,
      };
      importPlace(row);
      if (places[row.id]) ui.searchResults.push(row.id);
    }
    ui.lookupState = ui.searchResults.length
      ? "Wikimedia · " + ui.searchResults.length
      : t("주변 검색 결과 없음", "No nearby results");
  } catch {
    if (seq !== liveLookup) return;
    ui.lookupState = t("네트워크 연결을 확인하세요", "Network unavailable");
  }
  if (ui.page === "explore") render();
}
function detailsPage() {
  const id = ui.place,
    p = directory[id],
    live = livePlaces[id];
  if (listings[id]) return eventCard(id, true);
  if (!p && !live) return placeView();
  const day = ui.visitDay || koreaClock().date,
    h = p ? hoursFor(id, day) : null;
  const credit = photoCredits[id] || live?.credit,
    closure =
      p?.closed === 1
        ? t("월요일 휴관", "Closed Mondays")
        : p?.closed === 2
          ? t("화요일 휴관", "Closed Tuesdays")
          : id === "market"
            ? t("먹거리 골목 매일 운영", "Open daily")
            : t("특정일 휴관 · 공식 안내 확인", "Check with venue");
  return (
    '<div class="place-detail">' +
    (p
      ? '<img class="detail-photo" src="assets/photos/' + id + '.webp" alt="">'
      : live?.photo
        ? '<img class="detail-photo" referrerpolicy="no-referrer" src="' +
          esc(live.photo) +
          '" alt="">'
        : "") +
    '<div class="detail-section"><small>' +
    esc(p ? pair(categories[p.type]) + " / " + pair(places[id][1]) : "Wikimedia") +
    "</small><h2>" +
    esc(pair(places[id][0])) +
    "</h2><p>" +
    esc(p?.address || live.coords) +
    '</p><div class="facts-grid">' +
    [
      [
        t("운영시간", "Opening hours"),
        h?.closed
          ? t("휴관", "Closed today")
          : h
            ? asClock(h.start) + "–" + asClock(h.end)
            : t("운영시간 미공개", "Hours not published"),
      ],
      [
        t("입장 마감", "Last entry"),
        h?.closed
          ? "—"
          : h?.last
            ? asClock(h.last)
            : t("운영처 확인", "Check with venue"),
      ],
      [
        t("휴무", "Closing days"),
        p ? closure : t("운영처 확인", "Check with venue"),
      ],
      [
        t("입장료", "Admission"),
        p ? feeLabel(id) : t("운영처 확인", "Check with venue"),
      ],
    ]
      .map(
        ([l, v]) =>
          "<div><small>" + esc(l) + "</small><b>" + esc(v) + "</b></div>",
      )
      .join("") +
    "</div>" +
    (p
      ? note(
          day +
            " · " +
            t(
              "정규 운영 기준 · 공휴일 및 특별전은 운영처 확인",
              "Standard hours; check holidays and special exhibitions with the venue.",
            ),
        )
      : "") +
    '<div class="actions">' +
    button(
      "fromplace/" + id,
      t("일정에 추가", "Add to itinerary"),
      "primary",
      "plus",
    ) +
    button(
      "save/" + id,
      state.saved.includes(id) ? t("찜 해제", "Unsave") : t("찜하기", "Save"),
      "chip",
      "heart",
    ) +
    external(
      "map",
      "https://www.google.com/maps/search/?api=1&query=" +
        encodeURIComponent(places[id][4]),
      t("지도 보기", "View map"),
    ) +
    external(
      "venue",
      p?.source || live.url,
      p ? t("공식 홈페이지", "Official website") : "Wikimedia",
    ) +
    linkPage("access", "chip") +
    linkPage("phrases", "chip") +
    "</div>" +
    (credit
      ? '<small class="credit">' +
        t("사진", "Photo") +
        " · " +
        esc(credit.creator) +
        " · " +
        external("credit", credit.source, credit.license) +
        (live ? "</small>" : " · WebP</small>")
      : "") +
    "</div></div>"
  );
}
document.addEventListener("change", (e) => {
  if (e.target.id === "discovery-date") {
    ui.visitDay = e.target.value;
    render();
  }
});
