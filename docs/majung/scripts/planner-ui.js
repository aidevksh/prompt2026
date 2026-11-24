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

function plannerRequest(q) {
  const words = q.trim().replace(/[.!?。？！]+$/g, "");
  if (/^(?:나\s*)?오늘\s*뭐\s*(?:할까|하지)(?:요)?$|^what (?:should|can|could|shall) (?:i|we) do today$|^what to do today$/i.test(words))
    return { scope: "today" };
  if (/오늘/.test(words) && /비\s*(?:가\s*)?(?:와|오|내려)/.test(words) &&
      /(?:다시|새로)\s*(?:세워|짜|잡아)|재계획/.test(words))
    return { scope: "today", report: "rain", replan: "1" };
  if (/rain(?:ing|ed|y)?.*(?:replan|new plan|plan.*(?:fell apart|ruined))|(?:replan|plan.*(?:ruined|fell apart)).*rain/i.test(words))
    return { scope: "today", report: "rain", replan: "1" };
  if (!/오후|afternoon/i.test(words) &&
      /(?:계획|일정|코스).*(?:다시\s*(?:짜|세워)|새로\s*(?:짜|세워))|(?:replan|redo|rebuild) (?:my |our |the )?(?:plan|day|itinerary)/i.test(words))
    return { scope: "today", replan: "1" };

  const period = words.match(/(?:(\d{1,2})\s*월\s*)?(\d{1,2})\s*일\s*부터\s*(\d{1,2})\s*일(?:간|동안)?/);
  if (!period || !/(일정|계획|코스)/.test(words) || !/(짜|세워|만들|추천)/.test(words)) return null;
  const month = Number(period[1]), day = Number(period[2]), count = Number(period[3]);
  if (day < 1 || day > 31 || count < 1 || (period[1] && (month < 1 || month > 12))) return null;
  const today = itineraryClock().date;
  const base = new Date(today + "T12:00:00Z");
  for (let offset = 0; offset < 48; offset++) {
    const candidate = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + offset, day, 12));
    const start = candidate.toISOString().slice(0, 10);
    if (start >= today && candidate.getUTCDate() === day && (!month || candidate.getUTCMonth() + 1 === month))
      return { scope: "request", start, end: plannerDayOffset(start, count - 1), basis: today };
  }
  return null;
}

function plannerEntry(scope) {
  const today = scope === "today";
  return '<a class="planner-entry" href="#planner?scope=' + scope + '">' + icon("route") +
    '<span>' + esc(today ? t("오늘 뭐 할까?", "What should I do today?") :
      t("여행 기간 전체 코스 짜기", "Plan my whole trip")) + '</span>' + icon("chevron") + '</a>';
}

function enterPlanner(params) {
  if (Object.hasOwn(plannerCities, params.get("city"))) plannerPreferences.city = params.get("city");
  const start = params.get("start"), end = params.get("end");
  const requested = params.get("scope") === "request" && plannerValidDate(start) &&
    plannerValidDate(end) && end >= start && end <= plannerDayOffset(start, 98);
  plannerSession = {
    scope: requested ? "request" : params.get("scope") === "trip" ? "trip" : "today",
    requested: requested ? { start, end, basis: params.get("basis") } : null,
    report: params.get("report") === "rain", replan: params.get("replan") === "1" || params.get("report") === "rain",
    demo: false, scenario: "", details: false, options: false, sources: false,
    journey: ["arrival", "departure"].includes(params.get("journey")),
    stepfree: !!state.stepfree, revision: 0,
  };
  generatePlanner();
}
function leavePlanner() { plannerSession = null; }

function plannerDates(session, now) {
  if (session.scope === "today") return [now.date];
  const { start, end } = session.scope === "request" ? session.requested :
    { start: state.trip.arrival, end: state.trip.departure };
  if (!plannerValidDate(start) || !plannerValidDate(end) || end < start) return [];
  const length = Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
  return Array.from({ length }, (_, index) => plannerDayOffset(start, index));
}

function plannerDrawResult() {
  const host = shell.querySelector("#planner-result");
  if (ui.page === "planner" && host) {
    plannerSession.sources = !!host.querySelector(".planner-sources[open]");
    plannerSession.earlier = !!host.querySelector(".planner-earlier[open]");
    host.innerHTML = plannerResult(plannerSession);
    const change = shell.querySelector(".planner-companion-change");
    if (change) change.textContent = plannerChange(plannerSession.previous, plannerSession.preview.days);
  }
}

async function generatePlanner(previous) {
  const session = plannerSession;
  const revision = ++session.revision;
  const current = () => session === plannerSession && revision === session.revision;
  const now = session.demo ? { date: plannerDemoDay, time: "13:30" } : itineraryClock();
  const scenario = session.scenario || (session.report ? "reported-rain" : "");
  const reported = scenario === "reported-rain";
  const unknown = { rain: reported ? true : null, closedIds: [], sample: false,
    weatherDate: reported ? now.date : null, rainSource: reported ? "reported" : undefined };
  const city = plannerPreferences.city;
  const key = [city, now.date, now.time, scenario].join("/");
  if (key !== session.conditionsKey) {
    session.conditionsKey = key;
    session.conditions = unknown;
    session.pendingConditions = plannerConditions(now, scenario, city).catch(() => unknown);
  }
  const dates = plannerDates(session, now);
  session.context = plannerSaveContext(dates, now, session.replan, scenario);
  session.saveResult = null;
  session.replacing = state.itinerary.filter(a => session.context.replaceIds.includes(a.id));
  const input = { ...plannerPreferences, interests: [...plannerPreferences.interests],
    dates, now, anchors: session.context.anchors,
    trip: state.trip, stepfree: session.stepfree, conditions: session.conditions };
  session.input = input;
  session.previous = previous;
  session.awaitingConditions = true;
  session.pending = true;
  session.preview = planPreview(input);
  plannerDrawResult();
  const conditions = await session.pendingConditions;
  if (!current()) return;
  session.awaitingConditions = false;
  session.conditions = input.conditions = conditions;
  session.preview = planPreview(input);
  plannerDrawResult();
  try {
    const order = await plannerOrder(input);
    if (current() && order?.length) session.preview = planPreview({ ...input, order });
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
    '<output class="planner-companion-change">' + esc(plannerChange(session.previous, session.preview.days)) + '</output>' +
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
function plannerChange(previous, days) {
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
  if (!days.some(day => day.stops.length)) return t("새 동행 조건에서도 가능한 방문지가 없어요.", "No visits fit the new companion choice either.");
  return t("동행을 바꿔도 방문 장소와 시간은 같아요.", "The stops and times also fit this companion choice.");
}

function plannerEvidence(session) {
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
    return '<a target="_blank" rel="noopener noreferrer" href="' + esc(c.sourceUrl) + '">Open-Meteo</a> · ' +
      esc(c.rain ? t("강수 예보", "Rain forecast") : t("강수 없는 예보", "Dry forecast")) +
      ' · ' + esc(t("조회", "Checked") + " " + time);
  }
  return t("날씨 미확인", "Weather unverified");
}

function plannerSources(session) {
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
      esc(t("기본 정보 수집", "Catalog fetched") + ' · ' + (base?.fetchedAt || statuses.unknown)) + '<br>' +
      esc(t("당일 공지", "Same-day notices") + ' · ' + (statuses[notices.status] || statuses.unknown)) + '<br>' +
      esc(t("공지 조회", "Notices checked") + ' · ' + (notices.checkedAt || statuses.unknown)) +
      (/^https?:\/\//.test(notices.source) ? ' · <a target="_blank" rel="noopener noreferrer" href="' +
        esc(notices.source) + '">' + esc(t("공식 공지", "Official notices")) + '</a>' : '') + '<br>' +
      esc(t("다른 시설의 당일 공지는 미확인입니다.", "Same-day notices for other venues are unverified.")) + '</p>';
  }
  return '<details class="planner-sources"' + (session.sources ? " open" : "") + '><summary>' +
    esc(t("정보 출처", "Sources")) + '</summary><p>' + esc(session.input.now.date) + ' · ' +
    plannerEvidence(session) + '</p>' + venue + '</details>';
}

function plannerActions(session) {
  const hasStops = session.preview.days.some(day => day.stops.length);
  const saveText = session.replan ? t("변경안 적용", "Apply changes") : t("이 일정 저장", "Save this itinerary");
  return '<div class="planner-options">' +
    (hasStops && !session.saveResult?.ok ? '<button type="button" class="planner-save" data-planner="save"' +
      (session.awaitingConditions ? ' disabled' : '') + '>' + esc(saveText) + '</button>' : '') +
    '<button type="button" data-planner="replan">' + esc(t("계획 다시 짜기", "Replan my itinerary")) + '</button>' +
    '<button type="button" data-planner="indoors">' + esc(t("남은 시간 실내 위주 · 비 시연", "Spend the rest of today indoors · rain demo")) + '</button></div>' +
    (session.saveResult ? '<p role="status">' + esc(session.saveResult.message) + ' · <a href="#plan">' +
      esc(t("내 일정 보기", "View saved itinerary")) + '</a></p>' : '');
}

function plannerDayResult(session, day) {
  const old = session.replacing.filter(a => a.date === day.date).sort((a,b) => a.time.localeCompare(b.time));
  const entries = day.stops.map(s => ({ time: s.time, text: plannerStopName(s.id), end: s.end }));
  const saved = session.input.anchors.filter(a => a.date === day.date);
  if (!day.stops.length) saved.push(...old);
  for (const a of saved) entries.push({ time: a.time || "", text: nameOf(a), saved: true, locked: a.locked });
  entries.sort((a, b) => a.time.localeCompare(b.time));
  return '<section class="planner-day"><h3>' + esc(dateLabel(day.date, { month: "long", day: "numeric", weekday: "short" })) +
    '</h3>' + (day.reason ? '<p>' + esc(day.reason) + '</p>' : '') +
    (day.stops.length && old.length ? '<p class="planner-change">' +
      esc(old.map(a => a.time + ' ' + nameOf(a)).join(', ')) + ' → ' +
      esc(day.stops.map(s => s.time + ' ' + plannerStopName(s.id)).join(', ')) + '</p>' : '') +
    '<ol>' + entries.map(s => '<li><time>' + esc(s.time + (s.end ? '–' + s.end : '')) +
      '</time><span>' + esc(s.text) + (s.saved ? ' <small>' +
        esc(s.locked ? t("고정 약속", "Fixed booking") : t("저장 일정", "Saved stop")) + '</small>' : '') +
      '</span></li>').join("") + '</ol></section>';
}

function plannerEarlierDays(session, days) {
  if (!days.length) return "";
  const start = days[0].date, end = days.at(-1).date;
  const { anchors, now } = session.input;
  const nextBooking = anchors.filter(a => a.locked && a.date >= start && a.date <= end &&
    (a.date > now.date || (a.date === now.date && a.time >= now.time)))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0];
  const booking = nextBooking ? '<small>' + esc(t("고정 약속", "Fixed booking") + ' · ' +
    dateLabel(nextBooking.date) + ' ' + nextBooking.time + ' ' + nameOf(nextBooking)) + '</small>' : '';
  return '<details class="planner-earlier"' + (session.earlier ? ' open' : '') + '><summary>' +
    esc(t("앞선 날짜 보기", "View earlier dates")) + ' · ' + esc(start === end ? start : start + ' – ' + end) +
    booking + '</summary>' + days.map(day => plannerDayResult(session, day)).join("") + '</details>';
}

function plannerResult(session) {
  const { input, preview, scope, requested } = session;
  const { now, dates } = input;
  const range = dates.length ? [dates[0], dates.length > 1 ? dates.at(-1) : ""].filter(Boolean).join(" – ") : "";
  const period = scope === "request" ? t("말한 기간", "Requested dates") : scope === "trip" ?
    t("저장된 여행 기간", "Saved trip dates") : t("오늘 남은 시간", "Rest of today");
  const basis = scope === "request" && plannerValidDate(requested.basis) ? requested.basis : now.date;
  const change = plannerChange(session.previous, preview.days);
  const emptyToday = scope === "today" && !preview.days.some(d => d.stops.length);
  const firstVisitDay = Math.max(0, preview.days.findIndex(day => day.stops.length));
  const earlierDays = preview.days.slice(0, firstVisitDay);
  const mode = preview.mode === "llm" ? t("모델이 제안한 순서", "Model-assisted order") :
    t("규칙 기반 초안", "Rule-based draft");
  const source = input.city !== "seoul" ? t("지역 시연 예시 · 당일 운영 미확인", "Regional demo · same-day hours unverified") :
    session.conditions.venueEvidence ? t("정규시간 기준 · 박물관 공지 조회 결과는 정보 출처에서 확인", "Regular hours · see Sources for the museum notice check") :
    t("정규시간 기준 / 당일 공지 미확인", "Regular hours / same-day notices unverified");
  return '<h2>' + esc(period) + '</h2><p class="planner-range">' + esc(range) + '</p>' +
    '<p>' + esc((session.demo || itineraryDemo ? t("시연 기준", "Demo clock") : t("한국 시각 기준", "Korea time")) +
      ' · ' + basis + (scope === "today" ? ' ' + now.time : '')) +
      (state.trip.hotel ? ' · ' + esc(t("숙소", "Hotel") + ' ' + state.trip.hotel) : '') + '</p>' +
    '<p class="planner-source">' + esc(mode) + (session.pending ? ' · ' + t("추천 갱신 중…", "Updating…") : '') +
      '<br>' + esc(source) + (session.conditions.sample || session.conditions.rainSource === "reported" ?
      '<br>' + plannerEvidence(session) : '') + '</p>' +
    (change ? '<p class="planner-change planner-result-change">' + esc(change) + '</p>' : '') +
    (!dates.length ? '<p>' + esc(t("저장된 여행 기간을 확인해 주세요.", "Check the saved trip dates.")) + '</p>' : '') +
    preview.days.slice(firstVisitDay).map((day,index) => plannerDayResult(session,day) + (index === 0 ?
      (emptyToday ? '<div class="planner-options">' + plannerChoice("scope", "trip", t("전체 여행 보기", "See the whole trip"), false) +
        (!session.demo ? plannerChoice("demo", "clock", t("낮 시간으로 시연", "Try a daytime demo"), false) : '') + '</div>' : '') +
      plannerActions(session) : '')).join("") +
    plannerEarlierDays(session, earlierDays) + plannerSources(session);
}

function plannerControlPanel(session) {
  const summary = [pair(plannerCities[plannerPreferences.city]), pair(plannerCompanions[plannerPreferences.companion])];
  return '<details class="planner-settings"' + (session.options ? ' open' : '') + '><summary>' +
    esc(t("코스 조건", "Route options")) + ' <small>' + esc(summary.join(' · ')) + '</small></summary>' +
    plannerControls(session) + '</details>';
}
pages.planner = ["추천 코스 미리보기", "Itinerary preview", "route"];
screens.planner = () => '<div class="planner">' + (plannerSession.journey ? plannerJourneyPanel() : '') +
  '<section class="planner-controls">' + plannerControlPanel(plannerSession) + '</section><section id="planner-result" tabindex="-1" aria-live="polite">' +
  plannerResult(plannerSession) + '</section>' + (!plannerSession.journey ? plannerJourneyPanel() : '') + '</div>';
const plannerHomeScreen = screens.home;
screens.home = () => '<div class="planner-home">' + plannerEntry("today") + '</div>' + plannerHomeScreen();

document.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-planner]");
  if (!btn || !plannerSession) return;
  const session = plannerSession;
  const { planner: group, value } = btn.dataset;
  if (group === "show-result") {
    session.options = false;
    shell.querySelector(".planner-settings").open = false;
    const result = shell.querySelector("#planner-result");
    result.focus({ preventScroll: true });
    result.scrollIntoView({ block: "start" });
    return;
  }
  if (group === "save") {
    if (session.awaitingConditions || session.saveResult?.ok) return;
    session.revision++;
    session.pending = false;
    btn.disabled = true;
    const context = session.context;
    const result = await plannerCommitDraft(session.preview, context);
    if (plannerSession === session && session.context === context) {
      session.saveResult = result;
      plannerDrawResult();
    }
    return;
  }
  session.options = !!shell.querySelector(".planner-settings[open]");
  session.details = !!shell.querySelector(".planner-details[open]");
  const previous = group === "companion" ? session.preview : null;
  if (group === "scope") session.scope = value;
  if (group === "city") {
    plannerPreferences.city = value;
    if (session.scenario === "closure") session.scenario = "";
  }
  if (group === "companion") plannerPreferences.companion = plannerPreferences.companion === value ? "any" : value;
  if (group === "pace") plannerPreferences.pace = value;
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
  if (group === "replan" || group === "indoors") {
    session.replan = true;
    session.conditionsKey = null;
    if (group === "indoors") {
      session.scope = "today";
      session.scenario = "rain";
    }
  }
  generatePlanner(previous);
  const controls = shell.querySelector(".planner-controls");
  controls.innerHTML = plannerControlPanel(session);
  if (group === "city") shell.querySelector("#planner-journey").outerHTML = plannerJourneyPanel();
  controls.querySelector('[data-planner="' + group + '"][data-value="' + value + '"]')?.focus({ preventScroll: true });
});
