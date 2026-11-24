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

function plannerHours(id, date) {
  if (plannerRegional[id]) {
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

// Neighborhood centers also work for a saved hotel or a named appointment.
function plannerPoint(id, label = "") {
  if (plannerRegional[id]?.point) return plannerRegional[id].point;
  if (Object.hasOwn(directory, id)) return directory[id].coords.split(",").map(Number);
  if (/명동|myeong-?dong/i.test(label)) return [37.561, 126.986];
  if (/성수|서울숲|seongsu|seoul forest/i.test(label + " " + (id || ""))) return [37.545, 127.048];
  if (/시청|city hall/i.test(label)) return [37.565, 126.977];
  return null;
}

function plannerTravel(from, to) {
  if (!from || !to) return 40;
  const km = Math.hypot((from[0] - to[0]) * 111, (from[1] - to[1]) * 88);
  if (km < 0.8) return 15;
  if (km < 2) return 25;
  return 30 + Math.ceil(km / 3) * 5;
}

function plannerDay(date, input, city) {
  const { trip, now } = input;
  const today = date === now.date;
  const hotel = city === "seoul" ? plannerPoint(null, trip.hotel) : null;
  const day = { date, stops: [], busy: [], start: 540, end: 1260, hotel };
  if (date < now.date) {
    day.reason = t("이미 지난 날짜예요.", "This day has passed.");
    return day;
  }
  if (input.stepfree) {
    day.reason = t("계단 없는 전체 이동 경로를 확인할 수 없어요.", "A step-free route for the full journey is unverified.");
    return day;
  }
  // Without flight times, show provisional afternoon/morning windows.
  const notes = [];
  if (city !== "seoul") notes.push(t("지역 시연 예시 · 해당 도시 출발 가정 · 당일 운영 미확인",
    "Regional demo · assumes a local start · same-day hours unverified"));
  if (date === trip.arrival) {
    const arrival = plannerMinutes(trip.arrivalTime);
    day.start = arrival === null ? 780 : Math.max(day.start, arrival + 120);
    if (arrival === null) notes.push(t("도착 시각 미정 · 오후 가정", "Arrival time unknown · afternoon assumed"));
  }
  if (date === trip.departure) {
    const departure = plannerMinutes(trip.departureTime);
    day.end = departure === null ? 720 : Math.min(day.end, departure - 240);
    if (departure === null) notes.push(t("출발 시각 미정 · 오전 가정", "Departure time unknown · morning assumed"));
  }
  if (today) day.start = Math.max(day.start, plannerMinutes(now.time));
  day.note = notes.join(" · ");
  for (const anchor of input.anchors.filter((row) => row.date === date)) {
    const point = plannerPoint(anchor.place, anchor.name);
    const anchorCity = plannerRegional[anchor.place]?.city || (point ? "seoul" : null);
    if (anchorCity && anchorCity !== city) {
      day.reason = t("다른 지역에 저장된 일정이 있어 도시 간 이동 시간 확인이 필요해요.",
        "A saved activity is in another city. Check travel time between the cities.");
      return day;
    }
    const start = plannerMinutes(anchor.time);
    if (start === null) {
      day.reason = t("저장 일정의 시각을 확인해 주세요.", "Check the time of the saved activity.");
      return day;
    }
    const explicitEnd = plannerMinutes(anchor.end);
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
function plannerSlot(day, point, hours, duration, rest, earliest) {
  let cursor = day.start;
  let origin = day.hotel;
  const blocks = [...day.busy].sort((a, b) => a.start - b.start);
  blocks.push({ start: day.end, point: null, buffer: 0, boundary: true });
  for (const block of blocks) {
    const travel = plannerTravel(origin, point);
    const onward = block.boundary ? 0 : plannerTravel(point, block.point);
    const start = Math.ceil(Math.max(cursor + travel, hours.start, earliest) / 5) * 5;
    const end = start + duration;
    if (start <= hours.last && end <= hours.end && end <= day.end &&
        end + onward + block.buffer <= block.start) {
      return { start, end, travel: travel + onward };
    }
    if (block.boundary) break;
    if (block.end + rest >= cursor) {
      cursor = block.end + rest;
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
  const used = new Set(input.anchors.filter((row) => dates.includes(row.date)).map((row) => row.place));
  const order = [...new Set(input.order || [])].filter((id) => visits.some(([known]) => known === id));
  const localRain = conditions.city ? conditions.city === city :
    city === "seoul" || conditions.sample || conditions.rainSource === "reported";
  const rest = (input.pace === "full" ? 10 : 25) + (["parents", "kids"].includes(companion) ? 10 : 0);
  let mode = "rules";

  // Give each date a first visit before assigning second or third stops.
  for (let pass = 0; pass < (input.pace === "full" ? 3 : 2); pass++) {
    for (const day of days) {
      if (day.reason) continue;
      let best = null;
      for (const [id, visit] of visits) {
        const place = directory[id];
        if (used.has(id) || (city === "seoul" && !place?.source)) continue;
        if (day.date === (conditions.closureDate ?? now.date) && conditions.closedIds.includes(id)) continue;
        const outdoors = visit.outdoor ?? (place?.type === "palaces");
        if (localRain && day.date === (conditions.weatherDate ?? now.date) && conditions.rain && outdoors) continue;
        const hours = plannerHours(id, day.date);
        if (hours.closed || !Number.isFinite(hours.last)) continue;
        const point = plannerPoint(id);
        // The catalog has no verified shop-specific hours. Keep a shopping-only request honest.
        if (interests.length === 1 && interests[0] === "shopping" && !visit.tags.includes("shopping")) continue;
        const nightView = ["deok", "busanBeach"].includes(id) && interests.includes("view");
        const duration = companion === "kids" ? Math.min(visit.minutes, 45) : visit.minutes;
        const slot = plannerSlot(day, point, hours, duration, rest, nightView ? 19 * 60 + 30 : 0);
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
