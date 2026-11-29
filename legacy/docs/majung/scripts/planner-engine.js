"use strict";

// Prototype visit lengths and preference weights. Opening hours come from discovery.js.
const plannerVisits = {
  palace:   { minutes: 65, tags: ["history", "activity"], companions: ["friends"] },
  chang:    { minutes: 65, tags: ["history", "nature"], companions: ["couple", "solo"] },
  deok:     { minutes: 50, tags: ["history", "view"], companions: ["couple", "friends"] },
  sema:     { minutes: 60, tags: ["art"], companions: ["solo", "parents"] },
  history:  { minutes: 55, tags: ["history"], companions: ["family", "parents"] },
  national: { minutes: 80, tags: ["history", "art"], companions: ["kids", "family"] },
  market:   { minutes: 45, tags: ["shopping"], companions: ["friends"] },
};

// Regional demo places. Times below are assumed visit windows, not venue hours.
const plannerRegional = {
  busanMuseum: { city: "busan", names: ["부산박물관", "Busan Museum"], point: [35.130, 129.093],
    minutes: 60, tags: ["history", "art"], companions: ["kids", "parents"], outdoor: false },
  busanHistory: { city: "busan", names: ["부산근현대역사관 본관", "Busan Modern and Contemporary History Museum"],
    point: [35.103, 129.032], minutes: 55, tags: ["history"], companions: ["solo", "family"], outdoor: false },
  busanBeach: { city: "busan", names: ["광안리해수욕장 산책", "Gwangalli Beach walk"], point: [35.154, 129.119],
    minutes: 45, tags: ["view", "nature"], companions: ["couple", "friends"], outdoor: true },
  busanPark: { city: "busan", names: ["부산시민공원", "Busan Citizens Park"], point: [35.168, 129.056],
    minutes: 50, tags: ["nature", "activity"], companions: ["family", "kids"], outdoor: true },
  jejuMuseum: { city: "jeju", names: ["국립제주박물관", "Jeju National Museum"], point: [33.514, 126.548],
    minutes: 60, tags: ["history", "art"], companions: ["solo", "parents"], outdoor: false },
  jejuFolklore: { city: "jeju", names: ["제주민속자연사박물관", "Jeju Folklore and Natural History Museum"],
    point: [33.506, 126.531], minutes: 55, tags: ["nature", "history"], companions: ["kids", "family"], outdoor: false },
  jejuCoast: { city: "jeju", names: ["용두암 전망 구간", "Yongduam coastal viewpoint"], point: [33.516, 126.511],
    minutes: 40, tags: ["view", "nature"], companions: ["couple", "friends"], outdoor: true },
  jejuMok: { city: "jeju", names: ["제주목 관아", "Jeju Mokgwana"], point: [33.513, 126.521],
    minutes: 50, tags: ["history", "activity"], companions: ["family", "friends"], outdoor: true },
};

function plannerPlaceNames(id) {
  if (id === "national") return ["국립중앙박물관 상설전시실", "National Museum of Korea · permanent galleries"];
  return plannerRegional[id]?.names || directory[id]?.names || ["", ""];
}

// Manual bookings keep their original text. These exact labels must also work
// after reopening in another language, when the original locale pack is absent.
const plannerBookingNames = {
  palace: ["景福宮", "景福宫"],
  chang: ["昌徳宮", "昌德宫"],
  deok: ["徳寿宮", "德寿宫"],
  sema: ["ソウル市立美術館 西小門本館", "首尔市立美术馆西小门本馆"],
  history: ["ソウル歴史博物館", "首尔历史博物馆"],
  national: ["国立中央博物館 常設展示室", "国立中央博物馆常设展厅"],
  market: ["広蔵市場", "广藏市场"],
  busanMuseum: ["釜山博物館", "釜山博物馆"],
  busanHistory: ["釜山近現代歴史館 本館", "釜山近现代历史馆本馆"],
  busanBeach: ["広安里海水浴場の散歩", "广安里海水浴场散步"],
  busanPark: ["釜山市民公園", "釜山市民公园"],
  jejuMuseum: ["国立済州博物館", "国立济州博物馆"],
  jejuFolklore: ["済州民俗自然史博物館", "济州民俗自然史博物馆"],
  jejuCoast: ["龍頭岩の展望エリア", "龙头岩观景区"],
  jejuMok: ["済州牧官衙", "济州牧官衙"],
};

const plannerPlaceIds = [...Object.keys(plannerVisits), ...Object.keys(plannerRegional)];
function plannerBookedPlace(row) {
  if (row.place || !row.name) return row.place;
  const typed = row.name.trim().toLowerCase();
  return plannerPlaceIds.find(id => {
    const names = plannerPlaceNames(id);
    const labels = [...names, pair(names), ...(plannerBookingNames[id] || [])];
    return labels.some(label => label.toLowerCase() === typed);
  });
}

function plannerHours(id, date) {
  if (plannerRegional[id]) {
    // Regular hours; holiday substitutions and same-day notices still need a venue check.
    // museum.busan.go.kr/busan/bsview · busan.go.kr/mmch/mdview · jeju.museum.go.kr/html/kr/sub01/sub01_010201.html
    if (["busanMuseum", "busanHistory", "jejuMuseum"].includes(id)) {
      const monday = new Date(date + "T12:00:00Z").getUTCDay() === 1;
      const closed = monday || date.endsWith("-01-01") ||
        (id === "jejuMuseum" && ["2026-02-17", "2026-09-25"].includes(date));
      return { start: 540, end: 1080, last: id === "jejuMuseum" ? 1050 : 1020, closed };
    }
    const end = id === "busanBeach" ? 1260 : 1020;
    return { start: 600, end, last: end - 60, closed: false };
  }
  const hours = hoursFor(id, date);
  if (id === "history" && hours.end > 1260) {
    return { ...hours, end: 1260, last: 1230 }; // Seoul Museum of History Friday cutoff.
  }
  return hours;
}

function plannerMinutes(clock) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)) return null;
  const [hour, minute] = clock.split(":").map(Number);
  return hour * 60 + minute;
}

// Station exits and neighborhood centers used by saved activities and the airport card.
const plannerAreas = [
  { city: "seoul", id: "ichon", match: /^(?:이촌역(?:\s*2번\s*출구)?|ichon station(?: exit 2)?)$/i, point: [37.522, 126.974] },
  { city: "seoul", match: /명동|myeong-?dong/i, point: [37.561, 126.986] },
  { city: "seoul", places: ["seoulForestWalk", "seongsuExhibit", "seongsuDinner"],
    match: /성수|서울숲|seongsu|seoul forest/i, point: [37.545, 127.048] },
  { city: "seoul", match: /서울역|seoul station/i, point: [37.555, 126.971] },
  { city: "seoul", match: /홍대|hongdae|hongik/i, point: [37.557, 126.924] },
  { city: "busan", id: "daeyeon", match: /^(?:대연역(?:\s*3번\s*출구)?|daeyeon station(?: exit 3)?)$/i, point: [35.135, 129.092] },
  { city: "busan", match: /부산역|busan station/i, point: [35.115, 129.042] },
  { city: "busan", match: /해운대|haeundae/i, point: [35.163, 129.159] },
  { city: "busan", match: /광안리|gwangalli|広安里|广安里|廣安里/i, point: plannerRegional.busanBeach.point },
  { city: "jeju", id: "seogwipo", match: /서귀포|seogwipo/i, point: [33.254, 126.509] },
];
const plannerCityHalls = {
  seoul: { city: "seoul", point: [37.565, 126.977] },
  busan: { city: "busan", point: [35.180, 129.076] },
  jeju: { city: "jeju", point: [33.499, 126.532] },
};

function plannerLocation(id, label = "", city = "seoul") {
  if (Object.hasOwn(plannerRegional, id)) return { ...plannerRegional[id], id };
  if (Object.hasOwn(directory, id)) return { id, city: "seoul", point: directory[id].coords.split(",").map(Number) };
  const area = plannerAreas.find(area => area.places?.includes(id)) ||
    plannerAreas.find(area => area.match.test(label) || (id && area.match.test(id)));
  if (area) return area;
  if (/시청|city hall/i.test(label)) {
    if (/부산|busan/i.test(label)) return plannerCityHalls.busan;
    if (/제주|jeju/i.test(label)) return plannerCityHalls.jeju;
    if (/서울|seoul/i.test(label)) return plannerCityHalls.seoul;
    if (/^시청(?:역|\s|$)|^city hall\b/i.test(label)) return plannerCityHalls[city];
  }
  return null;
}

function plannerTravel(from, to) {
  if (!from || !to) return 40;
  // Official walking directions: museum.go.kr/MUSEUM/contents/M0105000000.do and museum.busan.go.kr/busan/bsmap.
  const pair = [from.id, to.id].sort().join("/");
  if (pair === "ichon/national" || pair === "busanMuseum/daeyeon") return 10;
  const km = Math.hypot((from.point[0] - to.point[0]) * 111, (from.point[1] - to.point[1]) * 88);
  // Bus 281's 14:30 departure reaches Jeju City Hall at 16:01, before the local connection.
  // https://bus.jeju.go.kr/mobile/schedule/detailSchedule?scheduleId=2508
  if ((from.id === "seogwipo" || to.id === "seogwipo") && km > 25) return 115;
  if (km < 0.8) return 15;
  if (km < 2) return 25;
  return 30 + Math.ceil(km / 3) * 5;
}

function plannerAirportCity(airport = "") {
  if (/\b(?:ICN|GMP|incheon|gimpo)\b|인천|김포/i.test(airport)) return "seoul";
  if (/\b(?:PUS|gimhae)\b|김해/i.test(airport)) return "busan";
  if (/\b(?:CJU|jeju)\b|제주/i.test(airport)) return "jeju";
  return null;
}

function plannerFlight(trip, city, date, leg) {
  const tripDate = trip[leg] === date;
  const choices = tripDate ? trip.journeyChoices : trip.datedJourneyChoices?.[date];
  const saved = choices?.[city]?.[leg];
  if (!tripDate && !saved) return null;
  const airport = plannerAirportCity(saved?.airport || (tripDate ? trip[leg + "Airport"] : ""));
  const clock = plannerMinutes(saved?.clock) ?? (tripDate ? plannerMinutes(trip[leg + "Time"]) : null);
  // A dated arrival needs both a city and a time. Either detail identifies a dated departure.
  const datedLeg = leg === "arrival" ? airport && clock !== null : airport || clock !== null;
  if (!tripDate && !datedLeg) return null;
  return { airport, clock, viaHotel: saved?.place === "hotel", selected: !!(saved || airport) };
}

function plannerDay(date, input, city) {
  const { trip, now } = input;
  const today = date === now.date;
  const hotel = plannerLocation(null, trip.hotel, city);
  const day = { date, stops: [], busy: [], start: 540, end: 1260, hotel: hotel?.city === city ? hotel : null };
  if (date < now.date) {
    day.reason = t("이미 지난 날짜예요.", "This day has passed.");
    return day;
  }
  if (input.stepfree) {
    day.reason = t("계단 없는 전체 이동 경로를 확인할 수 없어요.", "A step-free route for the full journey is unverified.");
    return day;
  }
  const notes = [];
  const arrival = plannerFlight(trip, city, date, "arrival");
  const departure = plannerFlight(trip, city, date, "departure");
  if ([arrival, departure].some(flight => flight?.airport && flight.airport !== city)) {
    day.reason = t("이날 공항과 방문할 도시가 달라요. 도시 간 이동 시간을 먼저 확인해 주세요.",
      "The airport and the visit are in different cities. Check the transfer time first.");
    return day;
  }
  if (departure?.selected && departure.clock === null) {
    day.reason = t("한국 출발 시각 (현지)", "Departure time from Korea (local)") + " · " + t("미확인", "Unverified");
    return day;
  }
  const localArrival = arrival?.airport === city ? arrival.clock : null;
  if (city !== "seoul") {
    notes.push(localArrival === null ? t("지역 시연 예시 · 해당 도시 출발 가정 · 당일 운영 미확인",
      "Regional demo · assumes a local start · same-day hours unverified") :
      t("지역 시연 예시 · 공항 도착 ", "Regional demo · saved airport arrival ") + asClock(localArrival) +
      t(" 기준 · 당일 운영 미확인", " · same-day hours unverified"));
  }
  if (arrival) {
    day.start = arrival.clock === null ? 780 : Math.max(day.start, arrival.clock + 120);
    if (arrival.clock === null) notes.push(t("도착 시각 미정 · 오후 가정", "Arrival time unknown · afternoon assumed"));
  }
  const airportBuffer = 240;
  const tomorrow = new Date(Date.parse(date) + 86400000).toJSON()?.slice(0, 10);
  const next = plannerFlight(trip, city, tomorrow, "departure");
  const overnight = !departure && next?.clock != null && next.clock < airportBuffer;
  const flight = overnight ? next : departure;
  if (flight) {
    day.airportCutoff = flight.clock === null ? 720 : flight.clock - airportBuffer + (overnight ? 1440 : 0);
    day.returnToHotel = flight.viaHotel && !!trip.hotel;
    if (day.returnToHotel && hotel && hotel.city !== city) {
      day.reason = t("귀국 전에 들를 숙소가 다른 도시에 있어요. 이동 시간을 먼저 확인해 주세요.",
        "The hotel stop before your flight is in another city. Check the transfer time first.");
      return day;
    }
    if (flight.clock === null) notes.push(t("출발 시각 미정 · 오전 가정", "Departure time unknown · morning assumed"));
    if (overnight) notes.push(
      t("다음 날 ", "For tomorrow’s ") + asClock(flight.clock) +
      t(" 비행기라 오늘 ", " flight, allow time for the airport from ") + asClock(day.airportCutoff) +
      t("부터 공항 이동·수속 시간을 비워요.", " tonight."));
  }
  const clock = plannerMinutes(now.time);
  if (today) day.start = Math.max(day.start, clock);
  const arrivedHere = today && localArrival !== null && clock !== null && localArrival <= clock;
  day.note = notes.join(" · ");
  for (const anchor of input.anchors.filter((row) => row.date === date)) {
    const point = plannerLocation(plannerBookedPlace(anchor), anchor.name, city);
    const start = plannerMinutes(anchor.time);
    const explicitEnd = plannerMinutes(anchor.end);
    if (point && point.city !== city) {
      if (arrivedHere && start !== null && explicitEnd !== null && explicitEnd > start && explicitEnd < localArrival) continue;
      day.reason = t("다른 지역에 저장된 일정이 있어 도시 간 이동 시간 확인이 필요해요.",
        "A saved activity is in another city. Check travel time between the cities.");
      return day;
    }
    if (start === null) {
      day.reason = t("저장 일정의 시각을 확인해 주세요.", "Check the time of the saved activity.");
      return day;
    }
    const visit = (plannerRegional[anchor.place] || plannerVisits[anchor.place])?.minutes;
    // Open-ended bookings and unknown activities have no verified release time.
    const estimated = anchor.place === "seoulForestWalk" ? 60 : visit;
    const end = explicitEnd ?? (anchor.locked || !estimated ? 1440 : start + estimated);
    day.busy.push({ start, end: end > start ? end : 1440,
      point, buffer: anchor.locked ? 30 : 10 });
  }
  return day;
}

// Try every free interval, including the return leg to its next appointment.
function plannerSlot(day, point, hours, duration, rest, earliest, wetHours) {
  let cursor = day.start;
  let origin = day.hotel;
  let lastEnd = -1;
  const returnTravel = day.returnToHotel ? plannerTravel(point, day.hotel) : 0;
  const cutoff = Math.min(day.end, (day.airportCutoff ?? day.end) - returnTravel);
  const blocks = [...day.busy].sort((a, b) => a.start - b.start);
  blocks.push({ start: cutoff, buffer: 0, boundary: true });
  for (const block of blocks) {
    const travel = plannerTravel(origin, point);
    const onward = block.boundary ? 0 : plannerTravel(point, block.point);
    let start = Math.ceil(Math.max(cursor + travel, hours.start, earliest) / 5) * 5;
    for (const hour of wetHours) {
      if (start + duration <= hour) break;
      if (start < hour + 60) start = hour + 60;
    }
    const end = start + duration;
    if (start <= hours.last && end <= hours.end && end <= cutoff &&
        end + onward + block.buffer <= block.start) {
      return { start, end, travel: travel + onward };
    }
    if (block.boundary) break;
    if (block.end >= lastEnd) {
      lastEnd = block.end;
      cursor = Math.max(cursor, block.end + rest);
      origin = block.point;
    }
  }
  return null;
}

function planPreview(input) {
  const { now, conditions, interests, companion } = input;
  const city = input.city || "seoul";
  const visits = city === "seoul" ? Object.entries(plannerVisits) :
    Object.entries(plannerRegional).filter(([, place]) => place.city === city);
  const dates = [...new Set(input.dates)].sort();
  const days = dates.map((date) => plannerDay(date, input, city));
  const itineraryDates = input.itineraryDates || dates;
  const booked = input.anchors.filter(row => itineraryDates.includes(row.date));
  const used = new Set(booked.map(plannerBookedPlace));
  const order = [...new Set(input.order || [])].filter((id) => visits.some(([known]) => known === id));
  const localRain = conditions.city ? conditions.city === city :
    city === "seoul" || conditions.sample || conditions.rainSource === "reported";
  const hourly = conditions.rainSource === "forecast" && conditions.rainByHour;
  const wetHours = hourly ? Object.keys(hourly).filter(key => hourly[key] === true)
    .map(plannerMinutes).filter(Number.isInteger).sort((a, b) => a - b) : [];
  const rest = (input.pace === "full" ? 10 : 25) + (["parents", "kids"].includes(companion) ? 10 : 0);
  let mode = "rules";

  // Give each date a first visit before assigning second or third stops.
  for (let pass = 0; pass < (input.pace === "full" ? 3 : 2); pass++) {
    for (const day of days) {
      if (day.reason) continue;
      let best = null;
      for (const [id, visit] of visits) {
        const place = directory[id];
        // "Something else" in the chat leaves out the stops the traveler already saw.
        if (used.has(id) || input.exclude?.includes(id) || (city === "seoul" && !place?.source)) continue;
        if (day.date === (conditions.closureDate ?? now.date) && conditions.closedIds.includes(id)) continue;
        const outdoors = visit.outdoor ?? (place?.type === "palaces");
        const checkRain = outdoors && localRain && day.date === (conditions.weatherDate ?? now.date);
        if (checkRain && !hourly && conditions.rain) continue;
        const hours = plannerHours(id, day.date);
        if (hours.closed || !Number.isFinite(hours.last)) continue;
        const point = plannerLocation(id);
        // The catalog has no verified shop-specific hours. Keep a shopping-only request honest.
        if (interests.length === 1 && interests[0] === "shopping" && !visit.tags.includes("shopping")) continue;
        const nightView = ["deok", "busanBeach"].includes(id) && interests.includes("view");
        const duration = companion === "kids" ? Math.min(visit.minutes, 45) : visit.minutes;
        const slot = plannerSlot(day, point, hours, duration, rest, nightView ? 19 * 60 + 30 : 0,
          checkRain ? wetHours : []);
        if (!slot) continue;
        const matches = visit.tags.filter((tag) => interests.includes(tag)).length;
        const rank = order.indexOf(id);
        const hint = rank < 0 ? 0 : (order.length - rank) * 4;
        const score = matches * 200 + hint + (visit.companions.includes(companion) ? 22 : 0) - slot.travel;
        if (!best || score > best.score) best = { id, point, slot, score, rank };
      }
      if (!best) continue;
      const { id, point, slot, rank } = best;
      day.stops.push({ id, time: asClock(slot.start), end: asClock(slot.end) });
      day.busy.push({ start: slot.start, end: slot.end, point, buffer: rest });
      used.add(id);
      if (rank >= 0) mode = "llm";
    }
  }

  return { mode, days: days.map((day) => {
    const stops = day.stops.sort((a, b) => a.time.localeCompare(b.time));
    let reason = day.reason || day.note;
    if (!stops.length && !day.reason) {
      const empty = interests.length === 1 && interests[0] === "shopping"
        ? t("점포별 방문 가능 시간을 확인한 쇼핑 후보가 없어요.", "No shopping stop has verified store hours.")
        : t("운영시간·이동·저장 일정을 고려해 추가할 방문지가 없어요.",
          "No additional visit fits the opening hours, travel time and saved plans.");
      reason = [reason, empty].filter(Boolean).join(" · ");
    }
    return reason ? { date: day.date, stops, reason } : { date: day.date, stops };
  }) };
}
