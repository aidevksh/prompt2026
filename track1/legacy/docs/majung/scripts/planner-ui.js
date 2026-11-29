"use strict";

const plannerCompanions = {
  any: ["미선택", "Any", "동행을 고르면 코스에 반영해요.", "Choose a companion to tailor the route."],
  solo: ["혼자", "Solo", "혼자 둘러보기 좋은 장소부터 살펴봐요.", "Look for stops to explore on your own."],
  couple: ["연인", "Partner", "둘이 함께 둘러볼 장소를 우선해요.", "Prioritize places to explore together."],
  friends: ["친구", "Friends", "일행과 함께 즐길 활동을 우선해요.", "Prioritize activities to enjoy as a group."],
  family: ["가족", "Family", "여러 세대가 함께 둘러볼 코스를 찾아요.", "Look for stops different generations can enjoy together."],
  parents: ["부모님", "Parents", "고른 취향을 살리면서 이동 사이에 여유를 둬요.", "Allow time between stops while keeping your interests."],
  kids: ["아이", "Children", "짧게 둘러보고 쉬어 갈 수 있는 코스를 찾아요.", "Look for short visits with breaks in between."],
};
const plannerInterests = {
  history: ["역사", "History"], nature: ["자연", "Nature"], view: ["전망·야경", "Views & nightscapes"],
  activity: ["체험", "Activities"], shopping: ["쇼핑", "Shopping"], art: ["미술", "Art"],
};
const plannerPreferences = { city: "seoul", companion: "any", pace: "easy", interests: [] };
const plannerCities = { seoul: ["서울", "Seoul"], busan: ["부산", "Busan"], jeju: ["제주", "Jeju"] };
let plannerSession = null;
const plannerDemoDay = "2026-11-28";

function plannerDayOffset(date, offset) {
  const day = new Date(date + "T12:00:00Z");
  day.setUTCDate(day.getUTCDate() + offset);
  return day.toISOString().slice(0, 10);
}

function plannerValidDate(date) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) && plannerDayOffset(date, 0) === date;
}

function plannerNamedCity(text, exact = false) {
  const names = {
    seoul: /서울|명동|성수|홍대|seoul|myeong-?dong|seongsu|hongdae|ソウル|首尔|首爾|明洞|弘大/i,
    busan: /부산|광안리|해운대|busan|gwangalli|haeundae|釜山|広安里|广安里|廣安里|海雲台|海云台/i,
    jeju: /제주도?|서귀포|jeju|seogwipo|済州島?|济州岛?|濟州島?|西帰浦|西归浦|西歸浦/i,
  };
  const matches = Object.keys(names).filter(city => {
    const match = (text || "").match(names[city]);
    return match && (!exact || match[0] === text);
  });
  return matches.length === 1 ? matches[0] : "";
}

function plannerTripCity() {
  return plannerNamedCity(state.trip.city) || plannerNamedCity(state.trip.hotel);
}

function plannerTransferQuestion(q) {
  if (!/공항\s*(?:이동|교통|픽업|샌딩)|\bairport\s+(?:transfers?|transport(?:ation)?)\b|空港(?:の|での)?(?:移動|送迎|アクセス)|[机機][场場](?:接送|交通)/i.test(q)) return null;
  const city = plannerNamedCity(q);
  const basis = itineraryClock().date;
  const mentions = q.match(/오늘|내일|모레|\b(?:day after tomorrow|today|tomorrow)\b|今日|今天|明後日|明日|明天|[后後]天|\d{4}-\d{2}-\d{2}|(?:\d{4}년\s*)?\d{1,2}월\s*\d{1,2}일/gi) || [];
  const dates = mentions.map(words => {
    if (/\d/.test(words)) return spokenDate(words, basis);
    const offset = /모레|day after|明後日|[后後]天/i.test(words) ? 2 : /내일|tomorrow|明日|明天/i.test(words) ? 1 : 0;
    return plannerDayOffset(basis, offset);
  });
  return { kind: "planner-transfers", params: city ? { city } : {}, basis, dates: [...new Set(dates.filter(plannerValidDate))] };
}

function plannerNextDate(baseDate, month, day) {
  const base = new Date(baseDate + "T12:00:00Z");
  for (let offset = 0; offset < 48; offset++) {
    const candidate = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + offset, day, 12));
    const date = candidate.toISOString().slice(0, 10);
    if (date >= baseDate && candidate.getUTCDate() === day && (!month || candidate.getUTCMonth() + 1 === month))
      return date;
  }
  return "";
}

function plannerArrivalVisit(q) {
  if (!/(?:공항|airport)/i.test(q) || !/(?:도착|입국|arriv|\bland(?:ed|ing|s)?\b)/i.test(q) ||
      !/(?:관광|둘러보|구경|sightsee|explore)/i.test(q)) return null;
  const dates = [...q.matchAll(/(?:(\d{1,2})\s*월\s*)?(\d{1,2})\s*일/g)];
  const legs = dates.map((match, index) => {
    const clause = q.slice(match.index + match[0].length, dates[index + 1]?.index).split(/[.!?。？！]/, 1)[0];
    const action = clause.match(/도착|입국|돌아가|돌아갈|귀국|출국/);
    const part = action && clause.slice(0, action.index).match(/새벽|아침|오전|오후|저녁|밤/);
    return { month: Number(match[1]), day: Number(match[2]), action: action?.[0], part: part?.[0] };
  });
  const arrival = legs.find(leg => ["도착", "입국"].includes(leg.action));
  const departure = legs.find(leg => ["돌아가", "돌아갈", "귀국", "출국"].includes(leg.action));
  const city = plannerNamedCity(q);
  if (!arrival || !departure || !city) return { kind: "arrival-visit", city };
  const basis = itineraryClock().date;
  const start = plannerNextDate(basis, arrival.month, arrival.day);
  const end = start && plannerNextDate(start, departure.month, departure.day);
  if (!end || end > plannerDayOffset(start, 98)) return { kind: "arrival-visit", city };
  const params = { scope: "request", basis, start, end, city };
  if (["저녁", "밤"].includes(arrival.part)) params.lateArrival = "1";
  if (departure.part === "오후") params.afternoonReturn = "1";
  const hotel = q.match(/(?:숙소|호텔)(?:는|은|가|이)?\s*(홍대|명동|해운대|서귀포)/);
  if (hotel) params.stay = hotel[1];
  return { kind: "planner-link", params };
}

function plannerChatRequest(q) {
  const named = plannerNamedCity(q);
  const last = turns().at(-1);
  if (ui.page === "assistant" && last?.kind === "planner-city") {
    const location = q.trim().replace(/[.!?。？！]+$/, "").trim()
      .replace(/^(?:지금\s*|(?:(?:i['’]m|i am)\s+)?in\s+|今(?:は|、)?\s*|我(?:现在|現在)?在\s*)/i, "")
      .replace(/(?:이야|야|예요|이에요|입니다|에\s*있어(?:요)?|にいます|です)$/, "").trim();
    const city = plannerNamedCity(location, true);
    if (city) return { ...last.params, city };
  }
  const rainyAfternoon = named && /오후|afternoon|午後|下午/i.test(q) &&
    /비\s*(?:가|와|오|내)|\brain(?:ing|y)?\b|雨/i.test(q) && !/내일|어제|tomorrow|明天|明日/i.test(q);
  const localCourse = named && /(?:당일|여행|관광|하루|오늘).{0,12}(?:코스|추천)|코스.{0,8}(?:짜|추천)|(?:에서|인데)\s*뭐\s*(?:할까|하지)|what (?:can|should) (?:i|we) do in/i.test(q);
  const params = rainyAfternoon ? { scope: "today", report: "rain", replan: "1" } :
    plannerRequest(q) || (localCourse ? { scope: "today" } : null);
  if (!params) return null;
  if (params.report === "rain" && /오후|afternoon|午後|下午/i.test(q)) params.window = "afternoon";
  const currentDate = itineraryClock().date;
  if (params.report === "rain") params.reportDate = currentDate;
  const inTrip = currentDate >= state.trip.arrival && currentDate <= state.trip.departure;
  const activeCity = ui.page === "planner" && plannerSession?.cityChosen && !plannerSession.journey
    ? plannerPreferences.city : "";
  const city = named || activeCity || ((inTrip || params.scope !== "today") && plannerTripCity()) ||
    (params.report && plannerItineraryCity(params.reportDate));
  if (city) params.city = city;
  return params;
}

// Rain on a day whose saved visits are all in one city is rain in that city.
// Stops without a known place say nothing about the city.
function plannerItineraryCity(date) {
  const cities = new Set(state.itinerary.filter(row => row.date === date)
    .map(row => typeof plannerSavedCity === "function" ? plannerSavedCity(row.place) : null).filter(Boolean));
  return cities.size === 1 ? [...cities][0] : "";
}

function plannerRequest(q) {
  const words = q.trim().replace(/[.!?。？！]+$/g, "");
  const duration = words.match(/(?:plan|build|create)\s+(?:me\s+)?(?:a|my|our)\s+(\d{1,2})[ -]days?\b.*(?:trip|itinerary)/i) ||
    words.match(/(?:^|[^\d])(\d{1,2})\s*일\s*(?:간|동안|짜리)?\s*(?:(?:서울|부산|제주도?|한국)\s*)?(?:여행\s*)?(?:일정|계획|코스)(?:을|를)?\s*(?:짜|세워|만들|추천)/);
  const hasStart = /\b(?:from|starting|on the)\b|부터|오늘|내일|모레|어제|요일|이번\s*주|다음\s*주|\d\s*월|\d{4}-\d{2}-\d{2}/i.test(words);
  if (duration && !hasStart && Number(duration[1]) > 0) {
    const start = state.trip.arrival, basis = itineraryClock().date;
    if (plannerValidDate(start) && start >= basis)
      return { scope: "request", start, end: plannerDayOffset(start, Number(duration[1]) - 1), basis, fromArrival: "1" };
  }
  if (plannerNamedCity(words)) {
    if (/(?:비가|비\s*(?:오|와|온|내)|rain(?:ing)?)/i.test(words) &&
        /오후|실내|다시|대신|재계획|afternoon|indoors|replan/i.test(words))
      return { scope: "today", report: "rain", replan: "1" };
    if (/오늘\s*뭐\s*(?:할까|하지)|what (?:should|can) (?:i|we) do today/i.test(words))
      return { scope: "today" };
  }
  if (/^(?:나\s*)?오늘\s*뭐\s*(?:할까|하지)(?:요)?$|^what (?:should|can|could|shall) (?:i|we) do today$|^what to do today$/i.test(words))
    return { scope: "today" };
  if (!/내일|모레|어제/.test(words) && /비\s*(?:가\s*)?(?:와|오|내려)/.test(words) &&
      /(?:다시|새로)\s*(?:세워|짜|잡아)|재계획/.test(words))
    return { scope: "today", report: "rain", replan: "1" };
  if (/rain(?:ing|ed|y)?.*(?:replan|new plan|plan.*(?:fell apart|ruined))|(?:replan|plan.*(?:ruined|fell apart)).*rain/i.test(words))
    return { scope: "today", report: "rain", replan: "1" };
  if (!/오후|afternoon/i.test(words) &&
      /(?:계획|일정|코스).*(?:다시\s*(?:짜|세워)|새로\s*(?:짜|세워))|(?:replan|redo|rebuild) (?:my |our |the )?(?:plan|day|itinerary)/i.test(words))
    return { scope: "today", replan: "1" };

  const period = words.match(/(?:(\d{1,2})\s*월\s*)?(\d{1,2})\s*일\s*부터\s*(?:\d{1,2}\s*박\s*)?(?:(\d{1,2})\s*일|(하루|이틀|사흘|나흘|닷새|엿새|이레))(?:\s*(?:간|동안))?/);
  if (!period) return null;
  const asks = /(일정|계획|코스)/.test(words) && /(짜|세워|만들|추천)/.test(words);
  // "27일부터 사흘 서울 여행" ends on the trip itself, so the itinerary is the answer.
  const trip = /여행(?:\s*(?:일정|코스|계획))?\s*(?:이야|이에요|예요|입니다|이요|요|해|해요|가|가요|갈래|갈\s*거야|갈\s*거예요|가려고(?:\s*해(?:요)?)?)?$/
    .test(words.slice(period.index + period[0].length));
  // "4일부터 4일간 서울, 짜 줘": the period plus a bare "plan it" is enough.
  const bare = /(?:짜|세워)\s*(?:줘|주세요|줄래|봐)/.test(words.slice(period.index + period[0].length));
  if (!asks && !trip && !bare) return null;
  const month = Number(period[1]), day = Number(period[2]);
  // A written count keeps its value, so "0일" is rejected below instead of falling through.
  const count = period[3] !== undefined ? Number(period[3]) :
    { 하루: 1, 이틀: 2, 사흘: 3, 나흘: 4, 닷새: 5, 엿새: 6, 이레: 7 }[period[4]];
  if (day < 1 || day > 31 || count < 1 || (period[1] && (month < 1 || month > 12))) return null;
  const today = itineraryClock().date;
  const start = plannerNextDate(today, month, day);
  return start ? { scope: "request", start, end: plannerDayOffset(start, count - 1), basis: today } : null;
}

function plannerEntry(scope, dates = "") {
  const today = scope === "today";
  return '<a class="planner-entry" href="#planner?scope=' + scope + '">' + icon("route") +
    '<span>' + esc(today ? t("오늘 뭐 할까?", "What should I do today?") :
      t("여행 기간 전체 코스 짜기", "Plan my whole trip")) +
    (dates ? '<small>' + esc(dates) + '</small>' : '') + '</span>' + icon("chevron") + '</a>';
}

// A chat card passes its row id: the session then draws into that card instead of the planner page.
function enterPlanner(params, chat = "") {
  const city = params.get("city");
  const chosen = Object.hasOwn(plannerCities, city);
  plannerPreferences.city = chosen ? city : plannerTripCity() || "seoul";
  const report = params.get("report") === "rain";
  const reportDate = plannerValidDate(params.get("reportDate")) ? params.get("reportDate") :
    itineraryDemo ? itineraryClock().date : null;
  const reportCity = chosen || itineraryDemo ? plannerPreferences.city : null;
  const start = params.get("start"), end = params.get("end");
  const requested = params.get("scope") === "request" && plannerValidDate(start) &&
    plannerValidDate(end) && end >= start && end <= plannerDayOffset(start, 98);
  plannerSession = {
    scope: requested ? "request" : params.get("scope") === "trip" ? "trip" : "today",
    requested: requested ? { start, end, basis: params.get("basis"), fromArrival: params.get("fromArrival") === "1",
      lateArrival: params.get("lateArrival") === "1", afternoonReturn: params.get("afternoonReturn") === "1",
      stay: ["홍대", "명동", "해운대", "서귀포"].includes(params.get("stay")) ? params.get("stay") : "" } : null,
    report, reportDate, reportCity,
    replan: params.get("replan") === "1" || report,
    demo: false, scenario: "", details: false, options: false, sources: false,
    journey: ["arrival", "departure"].includes(params.get("journey")),
    afternoon: params.get("window") === "afternoon", cityChosen: chosen, stepfree: !!state.stepfree, revision: 0,
    chat, exclude: [],
  };
  generatePlanner();
}
// The draft in the home conversation stays live while the chat is on screen.
function leavePlanner() {
  if (!(plannerSession?.chat && (ui.page === "home" || ui.page === "assistant"))) plannerSession = null;
}

function plannerDates(session, now) {
  if (session.scope === "today") return [now.date];
  const { start, end } = session.scope === "request" ? session.requested :
    { start: state.trip.arrival, end: state.trip.departure };
  if (!plannerValidDate(start) || !plannerValidDate(end) || end < start) return [];
  const length = Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
  return Array.from({ length }, (_, index) => plannerDayOffset(start, index));
}

function plannerDrawResult(focusStatus = false) {
  if (plannerSession?.chat) {
    chatPlanDraw(plannerSession, focusStatus);
    return;
  }
  const host = shell.querySelector("#planner-result");
  if (ui.page === "planner" && host) {
    plannerSession.sources = !!host.querySelector(".planner-sources[open]");
    plannerSession.earlier = !!host.querySelector(".planner-earlier[open]");
    const status = host.querySelector('[role="status"]');
    const keepFocus = status && status === document.activeElement;
    // A redraw must not drop focus from the quick choice the traveler just used.
    const quick = host.contains(document.activeElement) && document.activeElement.dataset?.group;
    host.innerHTML = plannerResult(plannerSession);
    if (focusStatus || keepFocus) host.querySelector('[role="status"]')?.focus({ preventScroll: !focusStatus });
    else if (quick) host.querySelector('[data-planner="quick"][data-group="' + quick + '"]')?.focus({ preventScroll: true });
    const change = shell.querySelector(".planner-companion-change");
    if (change) change.textContent = plannerChange(plannerSession.previous, plannerSession.preview.days, plannerSession.undo?.group);
  }
}

function plannerVisitPreview(input, session) {
  if (!input.dates.length) return { mode: "rules", days: [] };
  if (session.afternoon && (session.scope === "today" || input.conditions.rainSource === "reported")) {
    const now = { ...input.now, time: input.now.time < "12:00" ? "12:00" : input.now.time };
    const preview = planPreview({ ...input, now });
    for (const day of preview.days) {
      const visits = day.stops.filter(s => s.end <= "18:00");
      if (day.stops.length && !visits.length)
        day.reason = t("오후 6시까지 마칠 수 있는 방문지가 없어요.", "No suggested visit finishes by 6 pm.");
      day.stops = visits;
    }
    return preview;
  }
  const period = session.scope === "request" && session.requested;
  if (!period || (!period.lateArrival && !period.afternoonReturn)) return planPreview(input);
  const dates = input.dates.filter(date => !period.lateArrival || date !== period.start);
  const preview = planPreview({ ...input, dates });
  if (period.lateArrival && input.dates.includes(period.start)) preview.days.unshift({ date: period.start, stops: [],
    reason: t("저녁 도착 · 이날은 공항에서 숙소로 이동해요.", "Evening arrival · this day is for the trip from the airport to your stay.") });
  if (period.afternoonReturn && input.dates.includes(period.end)) {
    const last = preview.days.at(-1);
    const flightNote = t("오후 귀국 · 오전 코스는 항공편 시각을 확인한 뒤 결정하세요.",
      "Afternoon return · check your flight time before committing to a morning visit.");
    const defaultNote = t("출발 시각 미정 · 오전 가정", "Departure time unknown · morning assumed");
    last.reason = last.reason?.includes(defaultNote) ? last.reason.replace(defaultNote, flightNote) :
      [flightNote, last.reason].filter(Boolean).join(" · ");
  }
  return preview;
}

function plannerPreviewExpired(session) {
  if (session.demo || itineraryDemo) return false;
  const now = itineraryClock();
  if (now.date !== session.input.now.date) return true;
  if (now.time === session.input.now.time) return false;
  const started = row => row.date === now.date && row.time < now.time;
  return session.replacing.some(started) || session.preview.days.some(day =>
    day.date === now.date && day.stops.some(stop => stop.time < now.time));
}

async function generatePlanner(previous) {
  const session = plannerSession;
  const revision = ++session.revision;
  const current = () => session === plannerSession && revision === session.revision;
  const now = session.demo ? { date: plannerDemoDay, time: "13:30" } : itineraryClock();
  const city = plannerPreferences.city;
  const scopedRain = session.report && !session.scenario && !session.demo;
  const reported = scopedRain && session.reportDate === now.date && session.reportCity === city;
  const scenario = session.scenario || (reported ? "reported-rain" : "");
  session.displayDates = plannerDates(session, now);
  const dates = scopedRain ? session.displayDates.filter(date => reported && date === session.reportDate) : session.displayDates;
  const unknown = { city, rain: reported ? true : null, closedIds: [], sample: false,
    weatherDate: reported ? now.date : null, rainSource: reported ? "reported" : undefined };
  const key = [city, now.date, now.time, scenario, !!dates.length].join("/");
  if (key !== session.conditionsKey) {
    session.conditionsKey = key;
    session.conditions = unknown;
    session.pendingConditions = dates.length ? plannerConditions(now, scenario, city).catch(() => unknown) : Promise.resolve(unknown);
  }
  const period = session.scope === "request" && session.requested;
  session.context = plannerSaveContext(dates, now, session.replan, scenario,
    session.demo || itineraryDemo ? null : period, { city, liveClock: !itineraryDemo });
  if (session.replan) {
    const outside = state.itinerary.filter(row => session.context.replaceIds.includes(row.id) &&
      (plannerLocation(row.place, nameOf(row), city)?.city !== city ||
       (session.afternoon && (session.scope === "today" || scopedRain) &&
        (row.time < "12:00" || row.time >= "18:00" || row.end > "18:00"))));
    const protectedIds = new Set(outside.map(row => row.id));
    session.context.replaceIds = session.context.replaceIds.filter(id => !protectedIds.has(id));
    session.context.anchors.push(...outside.map(row => ({ ...row })));
  }
  session.saveResult = null;
  session.replacing = state.itinerary.filter(a => session.context.replaceIds.includes(a.id));
  const trip = { ...state.trip };
  if (period && (session.context.saveTripDates || period.lateArrival || period.afternoonReturn || period.stay)) {
    if (trip.arrival !== period.start) trip.arrivalTime = "";
    if (trip.departure !== period.end) trip.departureTime = "";
    trip.arrival = period.start;
    trip.departure = period.end;
    if (period.stay) trip.hotel = period.stay;
  }
  const hotelCity = plannerNamedCity(trip.hotel) || plannerNamedCity(trip.city);
  if (hotelCity && hotelCity !== city) trip.hotel = "";
  const input = { ...plannerPreferences, interests: [...plannerPreferences.interests],
    dates: session.context.dates, itineraryDates: session.context.itineraryDates, now, anchors: session.context.anchors,
    trip, stepfree: session.stepfree, conditions: session.conditions, exclude: session.exclude || [] };
  if (session.journey && session.scope === "request") input.trip = plannerJourney.tripForPreview(input.trip, city);
  session.input = input;
  session.previous = previous;
  session.awaitingConditions = true;
  session.pending = true;
  session.preview = plannerVisitPreview(input, session);
  plannerDrawResult();
  const conditions = await session.pendingConditions;
  if (!current()) return;
  session.awaitingConditions = false;
  session.conditions = input.conditions = conditions;
  session.preview = plannerVisitPreview(input, session);
  plannerDrawResult();
  try {
    const order = input.dates.length ? await plannerOrder(input) : null;
    if (current() && order?.length) session.preview = plannerVisitPreview({ ...input, order }, session);
  } catch {
    // The regular-hours preview remains usable when model ordering is unavailable.
  } finally {
    if (current()) {
      session.pending = false;
      plannerDrawResult();
    }
  }
}

function plannerChoice(group, value, label, active) {
  return '<button type="button" data-planner="' + group + '" data-value="' + value +
    '" aria-pressed="' + active + '">' + esc(label) + '</button>';
}
function plannerGroup(label, buttons) {
  return '<fieldset class="planner-group"><legend>' + esc(label) + '</legend><div>' +
    buttons.join("") + '</div></fieldset>';
}

function plannerControls(session) {
  const scope = [["today", t("오늘", "Today")], ["trip", t("저장된 여행 전체", "Saved trip")]];
  if (session.requested) scope.push(["request", t("말한 기간", "Requested dates")]);
  const companions = Object.entries(plannerCompanions).filter(([value]) => value !== "any");
  const selected = plannerCompanions[plannerPreferences.companion];
  return plannerGroup(t("누구와 가세요?", "Who's coming?"), companions.map(([v, words]) =>
      plannerChoice("companion", v, pair(words), v === plannerPreferences.companion))) +
    '<p class="planner-hint">' + esc(t(selected[2], selected[3])) + '</p>' +
    '<output class="planner-companion-change">' + esc(plannerChange(session.previous, session.preview.days, session.undo?.group)) + '</output>' +
    '<details class="planner-details"' + (session.details ? ' open' : '') + '><summary>' +
    esc(t("속도 · 취향 · 시연 설정", "Pace, interests & demo settings")) + '</summary>' +
    plannerGroup(t("여행 속도", "Pace"), [["easy", t("여유", "Relaxed")], ["full", t("알참", "Full")]].map(([v, label]) =>
      plannerChoice("pace", v, label, plannerPreferences.pace === v))) +
    plannerGroup(t("관심 있는 것", "Interests"), Object.entries(plannerInterests).map(([v, words]) =>
      plannerChoice("interest", v, pair(words), plannerPreferences.interests.includes(v)))) +
    plannerGroup(t("이동 조건", "Access"), [plannerChoice("access", "stepfree",
      t("계단 없이", "Step-free"), session.stepfree)]) +
    plannerGroup(t("시연 조건", "Demo conditions"), [
      ["", t("시연 끄기", "No simulation")], ["rain", t("비 예시", "Sample rain")],
      ...(plannerPreferences.city === "seoul" ? [["closure", t("덕수궁 임시휴무 예시", "Sample Deoksugung closure")]] : []),
    ].map(([v, label]) => plannerChoice("scenario", v, label, v === session.scenario))) +
    plannerChoice("demo", "clock", t("낮 시간으로 시연", "Try a daytime demo"), session.demo) + '</details>' +
    plannerGroup(t("도시", "City"), Object.entries(plannerCities).map(([v, words]) =>
      plannerChoice("city", v, pair(words), v === plannerPreferences.city))) +
    plannerGroup(t("기간", "Dates"), scope.map(([v, label]) =>
      plannerChoice("scope", v, label, v === session.scope))) +
    '<button type="button" class="planner-show-result" data-planner="show-result">' +
    esc(t("코스 보기", "View itinerary")) + '</button>';
}

function plannerStopName(id) {
  return pair(plannerPlaceNames(id));
}
function plannerChange(previous, days, group = "companion") {
  if (!previous) return "";
  for (const [i, day] of days.entries()) {
    const before = previous.days[i]?.stops || [];
    for (let j = 0; j < Math.max(before.length, day.stops.length); j++) {
      const old = before[j], stop = day.stops[j];
      if (old?.id === stop?.id && old?.time === stop?.time && old?.end === stop?.end) continue;
      const describe = (s) => s.time + '–' + s.end + ' ' + plannerStopName(s.id);
      if (old && stop) return describe(old) + " → " + describe(stop);
      return stop ? t("추가된 방문", "Added visit") + " · " + describe(stop) :
        t("빠진 방문", "Removed visit") + " · " + describe(old);
    }
  }
  if (!days.some(day => day.stops.length)) return group === "pace" ? t("이 속도로는 가능한 방문지가 없어요.", "No visits fit this pace.")
    : t("새 동행 조건에서도 가능한 방문지가 없어요.", "No visits fit the new companion choice either.");
  return group === "pace" ? t("속도를 바꿔도 방문 장소와 시간은 같아요.", "The stops and times stay the same at this pace.")
    : t("동행을 바꿔도 방문 장소와 시간은 같아요.", "The stops and times also fit this companion choice.");
}

// `link: false` names the weather source as text; the chat card links it on its own full-size line.
function plannerEvidence(session, { link = true } = {}) {
  const c = session.conditions;
  if (c.sample && c.rain) return t("시연용 비 · 실내 우선", "Sample rain · indoors first");
  if (c.sample && c.closedIds.length) return t("시연용 임시휴무", "Sample closure") + ' · ' +
    c.closedIds.filter(id => directory[id]).map(id => pair(directory[id].names)).join(", ");
  if (c.rainSource === "reported") return t("여행자가 알려준 비 · 기상 관측 미확인 · 실내 우선",
    "Rain reported by you · unverified · indoors first");
  if (c.checkedAt && c.sourceUrl && /^https?:\/\//.test(c.sourceUrl)) {
    const checked = new Date(c.checkedAt);
    const time = Number.isFinite(checked.getTime()) ?
      checked.toLocaleTimeString(state.lang, { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit" }) + " KST" : "";
    const wetPeriods = [];
    for (const [start, wet] of Object.entries(c.rainByHour || {})) {
      if (!wet) continue;
      const end = String(Number(start.slice(0, 2)) + 1).padStart(2, "0") + ":00";
      const previous = wetPeriods.at(-1);
      if (previous?.end === start) previous.end = end;
      else wetPeriods.push({ start, end });
    }
    const periods = wetPeriods.map(({ start, end }) => start + "–" + end).join(", ");
    const current = c.rain === null ? t("날씨 미확인", "Weather unverified") :
      c.rain ? t("강수 예보", "Rain forecast") : t("강수 없는 예보", "Dry forecast");
    const outlook = [];
    if (!periods || c.rain !== true) outlook.push(current + " " + (c.forecastAt || "").slice(11, 16) + " KST");
    if (periods) outlook.push(t("강수 예보", "Rain forecast") + " " + periods + " KST");
    return (link ? '<a target="_blank" rel="noopener noreferrer" href="' + esc(c.sourceUrl) + '">Open-Meteo</a>' : 'Open-Meteo') + ' · ' +
      esc(outlook.join(" · ")) + ' · ' + esc(t("조회", "Checked") + " " + time);
  }
  return t("날씨 미확인", "Weather unverified");
}

function plannerEvidenceTime(stamp) {
  const date = new Date(stamp);
  if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(stamp) || !Number.isFinite(date.getTime()))
    return t("미확인", "Unverified");
  return new Intl.DateTimeFormat(state.lang, { timeZone: "Asia/Seoul", year: "numeric", month: "short",
    day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date) + " KST";
}

function plannerSources(session, notes = []) {
  const evidence = session.conditions.venueEvidence;
  let venue = "";
  if (evidence?.notices) {
    const { base, notices } = evidence;
    const statuses = {
      closed: t("휴관", "Closed"),
      no_match: t("조회한 공지에 일치 항목 없음", "No matching closure in the notices checked"),
      unknown: t("미확인", "Unverified"),
    };
    venue = '<p><strong>' + esc(t("서울역사박물관", "Seoul Museum of History")) + '</strong><br>' +
      esc(t("기본 정보 수집", "Catalog fetched") + ' · ' + plannerEvidenceTime(base?.fetchedAt)) + '<br>' +
      esc(t("당일 공지", "Same-day notices") + ' · ' + (statuses[notices.status] || statuses.unknown)) + '<br>' +
      esc(t("공지 조회", "Notices checked") + ' · ' + plannerEvidenceTime(notices.checkedAt)) +
      (/^https?:\/\//.test(notices.source) ? ' · <a target="_blank" rel="noopener noreferrer" href="' +
        esc(notices.source) + '">' + esc(t("공식 공지", "Official notices")) + '</a>' : '') + '<br>' +
      esc(t("다른 시설의 당일 공지는 미확인입니다.", "Same-day notices for other venues are unverified.")) + '</p>';
  }
  // Everything that explains the draft stays one tap away: clock, mode, hours,
  // weather, assumed arrival or departure times and the less common actions.
  const { input, scope, requested, conditions } = session;
  const demo = session.demo || (typeof itineraryDemo !== "undefined" && itineraryDemo);
  const basis = scope === "request" && plannerValidDate(requested?.basis) ? requested.basis : input.now.date;
  const clock = (demo ? t("시연 기준", "Demo clock") : t("한국 시각 기준", "Korea time")) +
    ' · ' + basis + (scope === "today" ? ' ' + input.now.time : '') +
    (input.trip?.hotel ? ' · ' + t("숙소", "Hotel") + ' ' + input.trip.hotel : '');
  const mode = session.preview?.mode === "llm" ? t("모델이 제안한 순서", "Model-assisted order") :
    t("규칙 기반 초안", "Rule-based draft");
  const hours = input.city && input.city !== "seoul" ? t("지역 시연 예시 · 당일 운영 미확인", "Regional demo · same-day hours unverified") :
    conditions.venueEvidence ? "" : t("정규시간 기준 / 당일 공지 미확인", "Regular hours / same-day notices unverified");
  return '<details class="planner-sources"' + (session.sources ? " open" : "") + '><summary>' +
    esc(t("사유·출처", "Reasons & sources")) + '</summary>' +
    '<p>' + esc(clock) + '</p><p>' + esc([mode, hours].filter(Boolean).join(' · ')) + '</p>' +
    '<p>' + plannerEvidence(session) + '</p>' +
    notes.map(note => '<p>' + esc(note) + '</p>').join("") + venue +
    '<div class="planner-options planner-more">' +
    '<button type="button" data-planner="replan">' + esc(t("계획 다시 짜기", "Replan my itinerary")) + '</button>' +
    '<button type="button" data-planner="indoors">' + esc(t("남은 시간 실내 위주 · 비 시연", "Spend the rest of today indoors · rain demo")) + '</button>' +
    '</div></details>';
}

// One action per step: save a new draft or apply a change. The dates are in the title.
// A chat card names its own save button, drops it once saved and offers undo instead.
function plannerActions(session, chat = null) {
  const hasStops = session.preview.days.some(day => day.stops.length);
  const result = session.saveResult;
  let feedback = "";
  if (result) {
    const link = result.ok ? ' <a href="#plan">' + esc(t("내 일정 보기", "View saved itinerary")) + '</a>' : "";
    feedback = '<p role="status" tabindex="-1">' + esc(result.message) + link + '</p>';
    if (result.reload) feedback += '<button type="button" data-planner="reload">' + esc(t("새로고침", "Refresh")) + '</button>';
  }
  if (!hasStops && !feedback) return "";
  const saveText = chat?.save || (session.replan ? t("변경안 적용", "Apply changes") :
    session.context.saveTripDates ? t("여행 날짜와 일정 저장", "Save trip dates and itinerary") :
    t("이 일정 저장", "Save this itinerary"));
  const done = !!chat && !!result?.ok;
  // Undo returns to the draft before the last companion or pace tap.
  const undo = session.undo && session.previous && !result?.ok ? '<button type="button" class="planner-undo" data-planner="undo" data-group="' +
    esc(session.undo.group) + '" data-value="' + esc(session.undo.value) + '">' + esc(t("바꾸기 전으로", "Undo change")) + '</button>' : "";
  return '<div class="planner-primary">' +
    (hasStops && !done ? '<button type="button" class="planner-save" data-planner="save"' +
      (session.awaitingConditions || result?.ok || result?.reload ? ' disabled' : '') + '>' + esc(saveText) + '</button>' : '') +
    undo + (session.replan && hasStops && !result?.ok ? '<button type="button" class="planner-keep" data-planner="keep">' +
      esc(t("원래대로 둘래", "Keep my plan")) + '</button>' : '') + feedback + (done ? chat.done || "" : "") + '</div>';
}

// The conversation keeps what was saved or applied, so the chat shows the result after the preview.
function plannerChatRecord(text) {
  if (!text || typeof turn !== "function") return;
  turn("assistant", "text", { text });
  persist();
}

function plannerSavedLine(session) {
  const stops = session.preview.days.flatMap(day => day.stops.map(s => ({ ...s, date: day.date })));
  if (!session.replan) {
    const dates = session.displayDates?.length ? session.displayDates : session.input.dates;
    return [t("일정을 저장했어요", "Itinerary saved"), dates.length && plannerDatesLabel(dates),
      t("방문 {n}곳", "{n} visits").replace("{n}", new Intl.NumberFormat(state.lang).format(stops.length))].filter(Boolean).join(" · ");
  }
  const places = new Set(stops.map(s => s.id));
  const before = new Set(session.replacing.map(a => a.place));
  const removed = session.replacing.filter(a => !places.has(a.place)).map(a => nameOf(a) + " " + t("빠짐", "Removed"));
  const added = stops.filter(s => !before.has(s.id)).map(s => s.time + " " + plannerStopName(s.id));
  // A visit that only changed time is part of what was applied too.
  const moved = stops.flatMap(s => {
    const old = session.replacing.find(a => a.place === s.id);
    return old && old.time !== s.time ? [t("{name} {time}로", "{name} to {time}").replace("{name}", plannerStopName(s.id)).replace("{time}", s.time)] : [];
  });
  const kept = session.input.anchors.filter(a => a.locked && session.input.dates.includes(a.date))
    .map(a => a.time + " " + nameOf(a) + " " + t("그대로", "Unchanged"));
  return [t("변경안을 적용했어요", "Changes applied"), ...removed, ...moved, ...added, ...kept].slice(0, 6).join(" · ");
}

// The first draft is tuned with one tap, like saying "with my parents"; the card updates in place.
// `extra` is the chat card's switch between what changed and the whole plan.
function plannerQuickChoices(session, extra = "") {
  if (session.replan || session.report || session.scope === "today" || session.saveResult?.ok ||
      !session.preview.days.some(day => day.stops.length)) return "";
  const quick = (group, value, label, active) => '<button type="button" data-planner="quick" data-group="' + group +
    '" data-value="' + value + '" aria-pressed="' + active + '">' + esc(label) + '</button>';
  const relaxed = plannerPreferences.pace === "easy";
  return '<div class="planner-options planner-quick" role="group" aria-label="' + esc(t("코스 고치기", "Adjust the plan")) + '">' +
    quick("companion", "parents", t("부모님과", "With parents"), plannerPreferences.companion === "parents") +
    quick("companion", "kids", t("아이와", "With kids"), plannerPreferences.companion === "kids") +
    quick("pace", relaxed ? "full" : "easy", relaxed ? t("더 알차게", "Fit more in") : t("더 여유롭게", "Slower pace"), false) + extra + '</div>';
}

// A day note can mix a hard limit ("leave for the airport at 20:35") with guesses
// about unknown flight times. The guesses go under the details while a day has stops.
function plannerDayNotes(day, hasEntries) {
  if (!day.reason || !hasEntries) return { shown: day.reason || "", folded: [] };
  const quote = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    t("도착 시각 미정 · 오후 가정", "Arrival time unknown · afternoon assumed"),
    t("출발 시각 미정 · 오전 가정", "Departure time unknown · morning assumed"),
    t("오후 귀국 · 오전 코스는 항공편 시각을 확인한 뒤 결정하세요.",
      "Afternoon return · check your flight time before committing to a morning visit."),
    t("지역 시연 예시 · 해당 도시 출발 가정 · 당일 운영 미확인",
      "Regional demo · assumes a local start · same-day hours unverified"),
  ].map(quote);
  patterns.push(quote(t("지역 시연 예시 · 공항 도착 ", "Regional demo · saved airport arrival ")) + "\\d{1,2}:\\d{2}" +
    quote(t(" 기준 · 당일 운영 미확인", " · same-day hours unverified")));
  const folded = [];
  let shown = day.reason;
  for (const pattern of patterns)
    shown = shown.replace(new RegExp(pattern), match => { folded.push(match); return ""; });
  shown = shown.replace(/(?:\s*·\s*){2,}/g, " · ").replace(/^\s*·\s*|\s*·\s*$/g, "").trim();
  return { shown, folded };
}

// After a companion or pace tap, the same card marks what moved against the draft before it.
function plannerPreviousStops(session, date) {
  return (session.previous?.days.find(day => day.date === date)?.stops || [])
    .map((s, i) => ({ id: "previous-" + i, place: s.id, time: s.time, end: s.end, date, name: plannerStopName(s.id) }));
}

function plannerDayChanged(session, day) {
  const key = stops => JSON.stringify(stops.map(s => [s.place ?? s.id, s.time, s.end]));
  return !session.replan && !!session.previous && key(plannerPreviousStops(session, day.date)) !== key(day.stops);
}

function plannerDayView(session, day, notes = []) {
  const byTime = (a, b) => (a.time || "").localeCompare(b.time || "");
  const compare = plannerDayChanged(session, day);
  const old = (compare ? plannerPreviousStops(session, day.date) : session.replacing.filter(a => a.date === day.date)).sort(byTime);
  const saved = session.input.anchors.filter(a => a.date === day.date);
  // A replan marks each row only when something on that day stays or goes.
  const diff = compare || (session.replan && day.stops.length > 0 && old.length + saved.length > 0);
  const reused = new Set();
  const unchanged = t("그대로", "Unchanged");
  const entries = day.stops.map(s => {
    // Saving keeps an old row for the same place and only moves its time.
    const before = diff && old.find(a => a.place === s.id && !reused.has(a.id));
    if (before) reused.add(before.id);
    const moved = before && before.time !== s.time;
    const tag = !diff ? "" : !before ? t("새 일정", "New stop") : !moved ? unchanged :
      s.time < before.time ? t("당김", "Moved earlier") : t("미룸", "Moved later");
    return { at: s.time, end: s.end, time: moved ? before.time + " → " + s.time : s.time + "–" + s.end, text: plannerStopName(s.id), tag, place: s.id };
  });
  if (!day.stops.length) saved.push(...old);
  for (const a of saved) entries.push({ at: a.time || "", end: a.end || a.time || "", time: a.time || "", text: nameOf(a), tag: diff ? unchanged : "",
    label: sampleStopLabel(a) || (a.locked ? t("고정 약속", "Fixed booking") : t("저장 일정", "Saved stop")),
    place: plannerBookedPlace(a) || "", name: a.name || "", locked: !!a.locked });
  if (diff) for (const a of old.filter(a => !reused.has(a.id)))
    entries.push({ at: a.time || "", time: a.time || "", text: nameOf(a), tag: t("빠짐", "Removed"), removed: true });
  entries.sort((a, b) => a.at.localeCompare(b.at) || !!b.removed - !!a.removed);
  const gap = session.replan && plannerFreeGap(session, day, entries);
  const label = plannerDatesLabel([day.date]);
  const { shown, folded } = plannerDayNotes(day, entries.length > 0);
  if (folded.length) notes.push(label + ' · ' + folded.join(' · '));
  return { date: day.date, label, shown, gap, entries };
}

// `kind` is "planner" for the live rows and "ma-plan" for a card kept in the conversation.
// Inside a chat card, the day headings sit under the card title (level 4).
function plannerDayHtml(view, heading = true, kind = "planner", level = 3) {
  return '<section class="' + kind + '-day">' + (heading ? '<h' + level + '>' + esc(view.label) + '</h' + level + '>' : '') +
    (view.shown ? '<p>' + esc(view.shown) + '</p>' : '') +
    (view.entries.length ? '<ol>' + view.entries.map(s => '<li' + (s.removed ? ' class="planner-removed"' : '') +
      '><div class="planner-when">' + (s.tag ? '<b class="planner-tag">' + esc(s.tag) + '</b>' : '') +
      '<time>' + esc(s.time) + '</time></div> <span>' + (s.removed ? '<del>' + esc(s.text) + '</del>' : esc(s.text)) +
      (s.label ? ' <small>' + esc(s.label) + '</small>' : '') + '</span></li>').join("") + '</ol>' : '') +
    (view.gap ? '<p class="planner-gap">' + esc(view.gap) + '</p>' +
      (kind === "planner" ? button("go/explore", t("실내 장소 찾기", "Find indoor places"), "chip", "compass") : '') : '') +
    '</section>';
}

function plannerDayResult(session, day, { heading = true, notes = [] } = {}) {
  return plannerDayHtml(plannerDayView(session, day, notes), heading);
}

// Only verified indoor places are suggested. When none is left, the freed hours are named instead.
// The free hours are the longest span no remaining visit covers, from the removal (or now) on.
function plannerFreeGap(session, day, entries) {
  const removed = entries.filter(s => s.removed).map(s => s.at).sort()[0];
  if (!removed || entries.some(s => s.tag === t("새 일정", "New stop"))) return "";
  const { now } = session.input;
  const minutes = clock => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
  let cursor = day.date === now.date && now.time > removed ? now.time : removed;
  let best = null;
  const busy = entries.filter(s => !s.removed && s.at).map(s => [s.at, s.end > s.at ? s.end : s.at])
    .sort((a, b) => a[0].localeCompare(b[0]));
  for (const [start, end] of busy) {
    if (start > cursor && (!best || minutes(start) - minutes(cursor) > minutes(best[1]) - minutes(best[0]))) best = [cursor, start];
    if (end > cursor) cursor = end;
  }
  // A short gap is travel time, not a freed slot.
  if (best && minutes(best[1]) - minutes(best[0]) < 30) best = null;
  const hours = best ? best[0] + "–" + best[1] : cursor < "18:00" ? t("{time}부터", "from {time}").replace("{time}", cursor) : "";
  if (!hours) return "";
  return t("실내로 바꿀 곳이 남아 있지 않아요 · {hours} 비어 있어요", "No indoor stop is left to swap in · {hours} is free")
    .replace("{hours}", hours);
}

function plannerEarlierDays(session, days, notes) {
  if (!days.length) return "";
  const start = days[0].date, end = days.at(-1).date;
  const { anchors, now } = session.input;
  const nextBooking = anchors.filter(a => a.locked && a.date >= start && a.date <= end &&
    (a.date > now.date || (a.date === now.date && a.time >= now.time)))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0];
  const booking = nextBooking ? '<small>' + esc((sampleStopLabel(nextBooking) || t("고정 약속", "Fixed booking")) + ' · ' +
    dateLabel(nextBooking.date) + ' ' + nextBooking.time + ' ' + nameOf(nextBooking)) + '</small>' : '';
  return '<details class="planner-earlier"' + (session.earlier ? ' open' : '') + '><summary>' +
    esc(t("앞선 날짜 보기", "View earlier dates")) + ' · ' + esc(plannerDatesLabel(days.map(day => day.date))) +
    booking + '</summary>' + days.map(day => plannerDayResult(session, day, { notes })).join("") + '</details>';
}

// One short date style for the title and the days: "11월 27일 (금)~29일 (일)".
function plannerDatesLabel(dates) {
  const options = { month: "short", day: "numeric", weekday: "short", timeZone: "UTC" };
  const day = date => new Date(date + "T12:00:00Z");
  try {
    const format = new Intl.DateTimeFormat(state.lang, options);
    if (dates.length > 1 && ["ja", "zh"].includes(state.lang)) {
      // Intl writes ja/zh ranges as "11/27(金)～11/29(日)"; keep the day headings' "11月27日(金)" style.
      const [first, last] = [dates[0], dates.at(-1)];
      const end = first.slice(0, 7) === last.slice(0, 7)
        ? new Intl.DateTimeFormat(state.lang, { day: "numeric", weekday: "short", timeZone: "UTC" }).format(day(last)) : format.format(day(last));
      return format.format(day(first)) + (state.lang === "ja" ? "～" : "至") + end;
    }
    return dates.length > 1 ? format.formatRange(day(dates[0]), day(dates.at(-1))) : format.format(day(dates[0]));
  } catch {
    return dates.length > 1 ? dates[0] + " – " + dates.at(-1) : dates[0];
  }
}

function plannerDayCount(count) {
  const words = { ko: count + "일", ja: count + "日間", zh: count + "天" }[state.lang];
  if (words) return words;
  try {
    return new Intl.NumberFormat(state.lang, { style: "unit", unit: "day", unitDisplay: "long" }).format(count);
  } catch {
    return count + " days";
  }
}

// The title carries the dates, so the stops follow it directly.
function plannerTitle(session) {
  const { input, scope, requested } = session;
  const dates = session.displayDates;
  let period = "";
  if (scope === "trip" && state.trip.sampleDates) period = t("예시 여행 기간", "Sample trip dates");
  if (scope === "request" && requested.fromArrival) period = state.trip.sampleDates ?
    t("예시 도착일부터", "From the sample arrival date") : t("저장된 도착일부터", "From your saved arrival date");
  const when = !dates.length ? "" : scope === "today" ? t("오늘", "Today") + (state.lang === "ko" ? " " : " · ") + plannerDatesLabel(dates) :
    plannerDatesLabel(dates) + (dates.length > 1 ? " · " + plannerDayCount(dates.length) : "");
  return [period, when, pair(plannerCities[input.city])].filter(Boolean).join(" · ");
}

// What the draft is based on: sample or reported rain, a regional demo, or an update in progress (escaped HTML).
// A chat card that already gives the rain in its "Why" line leaves it out here (`rain: false`).
function plannerSituation(session, { rain = true } = {}) {
  const { input } = session;
  const showReport = session.report && !session.demo && !session.scenario;
  const conditions = session.conditions;
  const situation = [];
  const window = session.afternoon && showReport ? "12:00–18:00" : "";
  if (!rain) {
    if (window && conditions.rainSource === "reported") situation.push(window);
  } else if (conditions.sample && (conditions.rain || conditions.closedIds.length)) situation.push(plannerEvidence(session));
  else if (conditions.rainSource === "reported") situation.push(esc(t("여행자가 알려준 비 · 실내 우선",
    "Rain reported by you · indoors first") + (window ? " · " + window : "")));
  if (input.city !== "seoul") situation.push(esc(t("지역 시연 예시 · 당일 운영 미확인", "Regional demo · same-day hours unverified")));
  if (session.pending) situation.push(esc(t("추천 갱신 중…", "Updating…")));
  return situation;
}

// The days from the first visit on, with the days before it folded, plus the notes moved to the sources.
function plannerDaySections(session) {
  const { preview, scope, requested } = session;
  const dates = session.displayDates;
  const byDate = new Map(preview.days.map(day => [day.date, day]));
  const days = dates.map(date => byDate.get(date) || { date, stops: [],
    reason: t("이번 비 제보 범위 밖이라 저장한 일정을 유지해요.", "Your saved stops are kept outside this rain report.") });
  const firstVisitDay = Math.max(0, days.findIndex(day => day.stops.length));
  const firstShown = scope === "request" && requested.lateArrival ? 0 : firstVisitDay;
  const notes = [];
  const views = days.slice(firstShown).map(day => plannerDayView(session, day, notes));
  const shown = views.map(view => plannerDayHtml(view, dates.length > 1)).join("");
  const earlier = plannerEarlierDays(session, days.slice(0, firstShown), notes);
  return { shown, earlier, notes, views };
}

function plannerResult(session) {
  const { input, preview, scope } = session;
  const showReport = session.report && !session.demo && !session.scenario;
  const unconfirmed = showReport && (!session.reportDate || !session.reportCity);
  const dates = session.displayDates;
  // Rows carry the change tags; the sentence stays only when nothing on the card moved.
  const change = preview.days.some(day => plannerDayChanged(session, day)) ? ""
    : plannerChange(session.previous, preview.days, session.undo?.group);
  const emptyToday = scope === "today" && input.dates.length > 0 && !preview.days.some(d => d.stops.length);
  const { shown, earlier, notes } = plannerDaySections(session);
  return '<h2 class="planner-range">' + esc(plannerTitle(session)) + '</h2>' +
    '<p class="planner-source">' + plannerSituation(session).join(" · ") + '</p>' +
    (unconfirmed ? '<p>' + esc(t("이 링크로는 비가 온 날짜와 도시를 확인할 수 없어요.",
      "This link does not confirm when and where it rained.")) + '</p>' +
      '<button type="button" data-planner="confirm-rain">' + esc(pair(plannerCities[input.city]) + ' · ' +
        t("오늘 비가 와요", "It’s raining here today")) + '</button>' : '') +
    (change ? '<p class="planner-change planner-result-change">' + esc(change) + '</p>' : '') +
    (!dates.length ? '<p>' + esc(t("저장된 여행 기간을 확인해 주세요.", "Check the saved trip dates.")) + '</p>' : '') +
    shown +
    (emptyToday ? '<div class="planner-options">' + plannerChoice("scope", "trip", t("전체 여행 보기", "See the whole trip"), false) +
      (!session.demo ? plannerChoice("demo", "clock", t("낮 시간으로 시연", "Try a daytime demo"), false) : '') + '</div>' : '') +
    // Save comes first, as in the mockup; the tweaks follow it so the button stays on the first screen.
    plannerActions(session) + plannerQuickChoices(session) + earlier + plannerSources(session, notes);
}

function plannerControlPanel(session) {
  const summary = [pair(plannerCities[plannerPreferences.city]), pair(plannerCompanions[plannerPreferences.companion])];
  return '<details class="planner-settings"' + (session.options ? ' open' : '') + '><summary>' +
    esc(t("코스 조건", "Route options")) + ' <small>' + esc(summary.join(' · ')) + '</small></summary>' +
    plannerControls(session) + '</details>';
}
pages.planner = ["추천 코스 미리보기", "Itinerary preview", "route"];
// The itinerary comes first. Route options follow it, and an airport plan the
// traveler did not ask about stays folded below.
screens.planner = () => '<div class="planner">' + (plannerSession.journey ? plannerJourneyPanel() : '') +
  '<section id="planner-result" tabindex="-1" aria-live="polite">' + plannerResult(plannerSession) + '</section>' +
  '<section class="planner-controls">' + plannerControlPanel(plannerSession) + '</section>' +
  (!plannerSession.journey ? '<details class="planner-journey-fold"><summary>' +
    esc(t("공항 이동 계획", "Airport transfer plan")) + '</summary>' + plannerJourneyPanel() + '</details>' : '') + '</div>';
const assistantScreen = screens.assistant;
screens.assistant = () => {
  const beforeArrival = state.stage === 0;
  const dates = beforeArrival ? (state.trip.sampleDates ? t("예시 날짜", "Sample dates") + " · " : "") + tripDates() : "";
  return '<div class="planner-home">' + (beforeArrival ? plannerEntry("trip", dates) : "") +
    plannerEntry("today") + '</div>' + assistantScreen();
};

// A companion or pace change, from a chip, Route options or the traveler's words.
// It returns the draft before the change so the same card can mark what moved.
function plannerTune(session, group, value) {
  const previous = session.preview;
  session.full = false;
  session.undo = { group, value: group === "companion" ? plannerPreferences.companion : plannerPreferences.pace };
  if (group === "companion") plannerPreferences.companion = plannerPreferences.companion === value ? "any" : value;
  if (group === "pace") plannerPreferences.pace = value;
  return previous;
}

document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-planner]");
  if (!btn || !plannerSession) return;
  // A chat card answers only for its own session, and the planner page only for its own.
  if ((btn.closest("[data-chat-plan]")?.dataset.chatPlan || "") !== (plannerSession.chat || "")) return;
  plannerAct(btn, plannerSession);
});

async function plannerAct(btn, session) {
  const chat = session.chat;
  // Quick choices and undo in the result card act like the same option in Route options.
  const tuned = btn.dataset.planner === "quick" || btn.dataset.planner === "undo";
  const undoing = btn.dataset.planner === "undo";
  const group = tuned ? btn.dataset.group : btn.dataset.planner;
  const { value } = btn.dataset;
  if (group === "confirm-rain") {
    const params = { scope: "today", replan: "1", report: "rain", reportDate: itineraryClock().date, city: plannerPreferences.city };
    if (session.afternoon) params.window = "afternoon";
    route("planner", params);
    return;
  }
  if (group === "show-result") {
    session.options = false;
    shell.querySelector(".planner-settings").open = false;
    const result = shell.querySelector("#planner-result");
    result.focus({ preventScroll: true });
    result.scrollIntoView({ block: "start" });
    return;
  }
  if (group === "reload") {
    location.reload();
    return;
  }
  if (group === "keep") {
    if (chat) return chatPlanKeep(session);
    plannerChatRecord(t("원래 일정을 유지했어요.", "I kept your original plan."));
    route("home");
    return;
  }
  if (group === "undo-save") return chatPlanUndoSave(session);
  if (group === "view") {
    session.full = !session.full;
    plannerDrawResult();
    return;
  }
  if (group === "save") {
    if (session.awaitingConditions || session.saveResult?.ok) return;
    if (plannerPreviewExpired(session)) {
      generatePlanner();
      session.saveResult = { ok: false, message: t("시간이 지나 변경안을 새로 확인해 주세요.",
        "Time has passed. Review the updated preview.") };
      plannerDrawResult(true);
      return;
    }
    session.revision++;
    session.pending = false;
    btn.disabled = true;
    const context = session.context;
    // The chat card can undo the save: these are the records the save replaces.
    const before = { itinerary: state.itinerary, trip: state.trip };
    const result = await plannerCommitDraft(session.preview, context);
    if (result.ok && chat) chatPlanSaved(session, result, before);
    else if (result.ok) plannerChatRecord(plannerSavedLine(session));
    if (plannerSession === session && session.context === context) {
      if (result.refresh) generatePlanner();
      session.saveResult = result;
      plannerDrawResult(true);
    }
    return;
  }
  if (!chat) {
    session.options = !!shell.querySelector(".planner-settings[open]");
    session.details = !!shell.querySelector(".planner-details[open]");
  }
  const tuning = group === "companion" || group === "pace";
  let previous = null;
  if (tuning && undoing) {
    session.undo = null;
    if (group === "companion") plannerPreferences.companion = plannerPreferences.companion === value ? "any" : value;
    if (group === "pace") plannerPreferences.pace = value;
  } else if (tuning) previous = plannerTune(session, group, value);
  if (group === "scope") session.scope = value;
  if (group === "city") {
    plannerPreferences.city = value;
    session.cityChosen = true;
    if (session.scenario === "closure") session.scenario = "";
  }
  if (group === "interest") {
    const values = plannerPreferences.interests;
    plannerPreferences.interests = values.includes(value) ? values.filter(v => v !== value) : [...values, value];
  }
  if (group === "access") session.stepfree = !session.stepfree;
  if (group === "scenario") session.scenario = value;
  if (group === "demo") {
    session.demo = !session.demo;
    if (session.demo) session.scope = "today";
  }
  // "Something else" in the chat: new stops for today, or back to the first suggestion when none is left.
  if (group === "other") {
    const shown = session.preview.days.flatMap(day => day.stops.map(stop => stop.id));
    session.exclude = shown.length ? [...session.exclude, ...shown] : [];
  }
  if (group === "replan" || group === "indoors") {
    session.replan = true;
    session.conditionsKey = null;
    if (group === "replan" && session.report && !session.input.dates.length) {
      const params = new URLSearchParams(location.hash.split("?")[1]);
      for (const key of ["report", "reportDate", "window"]) params.delete(key);
      route("planner", { ...Object.fromEntries(params), scope: session.scope, city: plannerPreferences.city, replan: "1" });
      return;
    }
    if (group === "indoors") {
      session.scope = "today";
      session.scenario = "rain";
    }
  }
  generatePlanner(previous);
  // In the chat, a chip is said like a sentence: it joins the conversation and the card follows it.
  if (chat) return chatPlanTuned(session, tuned && !undoing ? btn.textContent : "", group);
  const controls = shell.querySelector(".planner-controls");
  controls.innerHTML = plannerControlPanel(session);
  if (group === "city") shell.querySelector("#planner-journey").outerHTML = plannerJourneyPanel();
  if (tuned) (shell.querySelector('#planner-result [data-planner="quick"][data-group="' + group + '"]') ||
    shell.querySelector("#planner-result"))?.focus({ preventScroll: true });
  else controls.querySelector('[data-planner="' + group + '"][data-value="' + value + '"]')?.focus({ preventScroll: true });
}
