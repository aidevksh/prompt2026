"use strict";

// The itinerary card in the home conversation (mockup 6-1, 6-2, 8-1, 8-2).
// It is the planner's own session drawn as one card. One sentence opens a draft, today's
// suggestion or a rain preview; a chip or the traveler's words update the same card; saving
// or applying goes through the planner's checks, and undo puts back what the save replaced.
// The separate planner page (#planner) keeps working as before.

const chatPlanRows = () => turns().filter(row => row.kind === "chat-plan");
const chatPlanMode = session => session.replan ? "replan" : session.scope === "today" ? "today" : "draft";

function chatPlanOpen(row) {
  if (row.prefs) Object.assign(plannerPreferences, { companion: row.prefs.companion || "any", pace: row.prefs.pace || "easy" });
  enterPlanner(new URLSearchParams(row.params), row.id);
}

// A request in the chat starts a new card; the card before it stays as it was last shown.
function chatPlanStart(params) {
  if (ui.page !== "assistant") enterAssistant();
  for (const row of chatPlanRows()) if (row.status === "live") chatPlanFreeze(row, "replaced");
  const row = turn("assistant", "chat-plan", { params: { ...params }, status: "live",
    prefs: { companion: plannerPreferences.companion, pace: plannerPreferences.pace },
    ...(params.report ? { reportedAt: itineraryClock().time } : {}) });
  chatPlanOpen(row);
  // Voice reads one short line; the card holds the rest.
  row.spoken = chatPlanLead(plannerSession) || chatPlanKind(plannerSession) + " · " + plannerTitle(plannerSession);
  persist();
  studio.follow = true;
  render();
  const status = document.getElementById("chat-status");
  if (status) status.textContent = row.spoken;
}

function chatPlanReply(row) {
  let session = plannerSession?.chat === row.id ? plannerSession : null;
  // After a reload, the newest card that was still open plans again from its request.
  if (!session && row.status === "live" && chatPlanRows().at(-1) === row) {
    chatPlanOpen(row);
    session = plannerSession;
  }
  if (!session) return chatPlanFrozen(row);
  return '<div class="planner ma-plan" id="planner-result" tabindex="-1" data-chat-plan="' + esc(row.id) + '">' +
    chatPlanInner(session, row) + '</div>';
}

function chatPlanDraw(session, focusStatus = false) {
  const row = findTurn(session.chat);
  const host = [...shell.querySelectorAll("[data-chat-plan]")].find(node => node.dataset.chatPlan === session.chat);
  if (!row || !host) return;
  session.earlier = !!host.querySelector(".planner-earlier[open]");
  const active = host.contains(document.activeElement) ? document.activeElement : null;
  const group = active?.dataset?.planner === "quick" && active.dataset.group;
  host.innerHTML = chatPlanInner(session, row);
  if (focusStatus || active?.matches('[role="status"]')) host.querySelector('[role="status"]')?.focus({ preventScroll: !focusStatus });
  else if (group) host.querySelector('[data-planner="quick"][data-group="' + group + '"]')?.focus({ preventScroll: true });
}

// The fixed booking of the day after now: the card keeps it and says so.
function chatPlanBooking(session) {
  const { now } = session.input;
  return session.input.anchors.filter(a => a.locked && a.date === now.date && a.time >= now.time)
    .sort((a, b) => a.time.localeCompare(b.time))[0];
}

function chatPlanLead(session) {
  const mode = chatPlanMode(session);
  if (mode === "replan") return "";
  if (mode === "today") {
    const booking = chatPlanBooking(session);
    if (!booking || !session.preview.days.some(day => day.stops.length)) return "";
    return t("{time} {name}까지 여유 있게 마치는 하루예요.", "This day gets you to {name} at {time} with time to spare.")
      .replace("{time}", booking.time).replace("{name}", nameOf(booking));
  }
  // Without saved flight times the card and its chips say enough, and saving stays on the first screen.
  const { trip, dates } = session.input;
  const flights = (trip.arrivalTime && dates.includes(trip.arrival)) || (trip.departureTime && dates.includes(trip.departure));
  return flights ? t("초안이에요. 저장한 항공편 시각에 맞춰 첫날과 마지막 날은 가볍게 잡았어요.",
    "Here’s a first draft. I used your flights, so the first and last days are light.") : "";
}

// A short name for the plan from the kinds of places in it, or its first places.
function chatPlanTheme(session) {
  const ids = [...new Set(session.preview.days.flatMap(day => day.stops.map(stop => stop.id)))];
  const kinds = { palaces: ["궁궐", "Palaces"], markets: ["시장", "Markets"], museums: ["박물관", "Museums"] };
  const types = [...new Set(ids.map(id => directory[id]?.type).filter(type => kinds[type]))];
  if (types.length > 1) return types.map(type => t(...kinds[type])).join(" · ");
  const names = ids.slice(0, 3).map(plannerStopName);
  return names.join(" · ") + (ids.length > 3 ? " " + t("외 {n}곳", "+{n} more").replace("{n}", ids.length - 3) : "");
}

function chatPlanTitle(session) {
  const mode = chatPlanMode(session);
  if (mode === "replan") {
    const booking = chatPlanBooking(session);
    const rain = session.report || session.conditions.rain === true;
    if (booking) return rain ? t("{time} 예약은 그대로, 실내로 바꿔요", "Keep your {time} booking, go indoors").replace("{time}", booking.time)
      : t("{time} 예약은 그대로 두고 다시 짰어요", "Your {time} booking stays, the rest is new").replace("{time}", booking.time);
    return rain ? t("남은 일정을 실내 위주로 바꿔요", "Move the rest of today indoors") : t("남은 오늘 일정을 다시 짰어요", "The rest of today, replanned");
  }
  if (mode === "draft" && session.previous) {
    return session.preview.days.some(day => plannerDayChanged(session, day)) ? t("바뀐 점", "What changed")
      : plannerChange(session.previous, session.preview.days, session.undo?.group);
  }
  return chatPlanTheme(session);
}

function chatPlanBadge(session, row) {
  const mode = chatPlanMode(session);
  if (row.status === "kept") return t("그대로 둠", "Kept");
  if (row.status === "saved") return mode === "replan" ? t("적용함", "Applied") : t("저장함", "Saved to trip");
  const { conditions } = session;
  if ((mode !== "draft" && (session.report || conditions.rain === true))) return t("비", "Rain");
  if (mode === "today" && conditions.rain === false && conditions.rainSource === "forecast") return t("비 소식 없음", "No rain expected");
  if (mode === "draft") return session.previous ? t("바뀜", "Draft updated") : t("저장 안 함", "Not saved");
  return "";
}

function chatPlanKind(session) {
  return { draft: t("초안", "Draft"), today: t("추천", "Suggested"), replan: t("다시 짜기", "Replan") }[chatPlanMode(session)];
}

// Why the day changes, where the rain came from, and that the other days stay.
function chatPlanWhy(session, row) {
  if (chatPlanMode(session) !== "replan" || session.scope !== "today") return "";
  const c = session.conditions;
  if (c.sample && c.rain) return t("이유: 시연용 비 · 오늘 일정만 바뀌어요", "Why: sample rain · only today changes");
  if (c.rainSource === "reported") return t("이유: {time}에 알려준 비 · 오늘 일정만 바뀌어요", "Why: rain you reported at {time} · only today changes")
    .replace("{time}", row.reportedAt || session.input.now.time);
  if (c.rain === true) return t("이유: 비 예보 · 오늘 일정만 바뀌어요", "Why: rain in the forecast · only today changes");
  return t("오늘 일정만 바뀌어요", "Only today changes");
}

// For the booking of the day, the time to leave the stop before it (8-1). Only known places get one.
function chatPlanLeaveBy(session, views) {
  if (chatPlanMode(session) === "draft") return;
  const city = session.input.city;
  for (const view of views) {
    view.entries.forEach((entry, index) => {
      if (!entry.locked || !entry.at) return;
      const before = view.entries.slice(0, index).reverse().find(other => !other.removed && other.place && other.at < entry.at);
      const from = before && plannerLocation(before.place, before.name || "", city);
      const to = plannerLocation(entry.place, entry.name || entry.text, city);
      if (!from || !to || from.city !== city || to.city !== city) return;
      const leave = plannerMinutes(entry.at) - plannerTravel(from, to);
      if (!(leave > plannerMinutes(before.end || before.at))) return;
      entry.label = [entry.label, t("{place}에서 {time}까지 출발", "leave {place} by {time}")
        .replace("{place}", before.text).replace("{time}", asClock(leave))].filter(Boolean).join(" · ");
    });
  }
}

function chatPlanShortDay(date) {
  try {
    return new Intl.DateTimeFormat(state.lang, { weekday: "short", day: "numeric", timeZone: "UTC" }).format(new Date(date + "T12:00:00Z"));
  } catch {
    return "";
  }
}

function chatPlanSaveLabel(session) {
  const mode = chatPlanMode(session);
  if (mode === "replan") return t("변경안 적용", "Apply changes");
  if (mode === "today") return t("오늘 일정에 추가", "Add to today");
  // "11월 27일~29일", "Nov 27 – 29"; ja and zh keep the day headings' "11月27日～29日" style.
  const dates = session.displayDates;
  let range = dates[0] || "";
  try {
    const day = date => new Date(date + "T12:00:00Z");
    const format = new Intl.DateTimeFormat(state.lang, { month: "short", day: "numeric", timeZone: "UTC" });
    const [first, last] = [dates[0], dates.at(-1)];
    if (dates.length > 1 && ["ja", "zh"].includes(state.lang)) {
      const end = first.slice(0, 7) === last.slice(0, 7)
        ? new Intl.DateTimeFormat(state.lang, { day: "numeric", timeZone: "UTC" }).format(day(last)) : format.format(day(last));
      range = format.format(day(first)) + (state.lang === "ja" ? "～" : "至") + end;
    } else range = dates.length > 1 ? format.formatRange(day(first), day(last)) : format.format(day(first));
  } catch {
    // The plain dates stay readable without Intl ranges.
  }
  return (session.context.saveTripDates ? t("여행 저장 · {dates}", "Save trip · {dates}") : t("일정 저장 · {dates}", "Save itinerary · {dates}"))
    .replace("{dates}", range);
}

function chatPlanSources(session, notes) {
  const { input, conditions, preview } = session;
  const mode = preview?.mode === "llm" ? t("모델이 제안한 순서", "Model-assisted order") : t("규칙 기반 초안", "Rule-based draft");
  const hours = input.city !== "seoul" ? t("지역 시연 예시 · 당일 운영 미확인", "Regional demo · same-day hours unverified") :
    conditions.venueEvidence ? "" : t("정규시간 기준 / 당일 공지 미확인", "Regular hours / same-day notices unverified");
  const more = '<a class="ma-plan-more" href="#planner?' + esc(new URLSearchParams(findTurn(session.chat)?.params || {}).toString()) + '">' +
    esc(t("플래너에서 자세히", "Open in planner")) + '</a>';
  return '<p class="ma-plan-src">' + [mode, hours].filter(Boolean).map(esc).join(" · ") + ' · ' + plannerEvidence(session) +
    ' · ' + esc(t("이동 시간은 추정치", "Travel times are estimates")) + '</p>' +
    notes.map(note => '<p class="ma-plan-note">' + esc(note) + '</p>').join("") + more;
}

// The kind and dates above, then the title with the card's state beside it.
function chatPlanHead(kind, range, from, badge, title) {
  return '<small class="ma-day-label">' + icon("calendar") + '<span>' + esc(kind) + '</span> · ' +
    '<span class="planner-range">' + esc(range) + '</span>' + (from ? ' · <span>' + esc(from) + '</span>' : '') + '</small>' +
    '<div class="ma-plan-head">' + (title ? '<h3 class="ma-plan-title">' + esc(title) + '</h3>' : '') +
    (badge ? '<b class="ma-plan-badge">' + esc(badge) + '</b>' : '') + '</div>';
}

function chatPlanInner(session, row) {
  const mode = chatPlanMode(session);
  const { views, earlier, notes } = plannerDaySections(session);
  chatPlanLeaveBy(session, views);
  const multi = session.displayDates.length > 1;
  const from = mode === "replan" && session.scope === "today" ? t("{time}부터", "from {time}").replace("{time}", session.input.now.time) : "";
  // The opening line belongs to the first draft; after a change the card speaks for itself.
  const lead = session.previous ? "" : chatPlanLead(session);
  const why = chatPlanWhy(session, row);
  // A multi-day draft with nothing marked reads as a short table: one line per day (6-1).
  const compact = mode === "draft" && multi && !session.preview.days.some(day => plannerDayChanged(session, day));
  // The short table gives a short day and start times, as in the mockup ("Fri 4");
  // the rows with change tags keep the full date and hours.
  if (compact) for (const view of views) {
    view.label = chatPlanShortDay(view.date) || view.label;
    for (const entry of view.entries) if (entry.at) entry.time = entry.at;
  }
  const kept = row.status === "kept";
  const saved = !!session.saveResult?.ok;
  // Today's suggestion offers one other choice: new stops, or the first ones again when none is left.
  // A late-night day with nothing left can still be tried at a daytime clock, as on the planner page.
  const hasStops = session.preview.days.some(day => day.stops.length);
  const otherLabel = hasStops ? t("다른 추천", "Something else") : session.exclude.length ? t("처음 추천으로", "Back to the first idea") : "";
  const other = mode !== "today" || saved || session.pending ? "" :
    (otherLabel ? '<button type="button" class="planner-other" data-planner="other">' + esc(otherLabel) + '</button>' : '') +
    (!hasStops && !session.demo && !session.exclude.length && session.input.dates.length ?
      plannerChoice("demo", "clock", t("낮 시간으로 시연", "Try a daytime demo"), false) : '');
  const undo = session.chatBefore ? '<button type="button" class="planner-undo" data-planner="undo-save">' + esc(t("실행 취소", "Undo")) + '</button>' : "";
  const actions = kept ? '<div class="planner-primary"><p role="status" tabindex="-1">' + esc(row.statusText || "") + '</p></div>'
    : plannerActions(session, { save: chatPlanSaveLabel(session), done: undo }) + other;
  const empty = !session.displayDates.length ? '<p>' + esc(t("저장된 여행 기간을 확인해 주세요.", "Check the saved trip dates.")) + '</p>' : "";
  return (lead ? '<p class="ma-plan-lead">' + esc(lead) + '</p>' : '') +
    '<div class="ma-response-card ma-day-card ma-plan-card' + (compact ? ' ma-plan-compact' : '') + '">' +
    chatPlanHead(chatPlanKind(session), plannerTitle(session), from, chatPlanBadge(session, row), chatPlanTitle(session)) +
    '<p class="planner-source">' + plannerSituation(session).join(" · ") + '</p>' + empty +
    views.map(view => plannerDayHtml(view, multi, "planner", 4)).join("") + earlier +
    (why ? '<p class="ma-day-why">' + esc(why) + '</p>' : '') + actions + chatPlanSources(session, notes) + '</div>' +
    (kept ? "" : plannerQuickChoices(session));
}

// What the card showed, kept with the conversation so it reads the same after a reload.
function chatPlanSnapshot(session, row) {
  const { views } = plannerDaySections(session);
  chatPlanLeaveBy(session, views);
  return { kind: chatPlanKind(session), mode: chatPlanMode(session), range: plannerTitle(session), title: chatPlanTitle(session),
    multi: session.displayDates.length > 1, why: chatPlanWhy(session, row),
    days: views.map(view => ({ label: view.label, shown: view.shown, gap: view.gap,
      entries: view.entries.map(e => ({ time: e.time, text: e.text, tag: e.tag, label: e.label, removed: !!e.removed })) })) };
}

function chatPlanFreeze(row, status) {
  const session = plannerSession?.chat === row.id ? plannerSession : null;
  if (session) row.snap = chatPlanSnapshot(session, row);
  row.status = status;
}

function chatPlanFrozen(row) {
  const snap = row.snap;
  if (!snap) return '<p>' + esc(t("지난 일정 카드예요. 새로 물어보면 다시 짜 드려요.", "An earlier itinerary card. Ask again for a new one.")) + '</p>';
  const badge = row.status === "kept" ? t("그대로 둠", "Kept") : row.status === "saved" ?
    (snap.mode === "replan" ? t("적용함", "Applied") : t("저장함", "Saved to trip")) : t("지난 초안", "Earlier draft");
  return '<div class="ma-response-card ma-day-card ma-plan-card ma-plan-frozen">' + chatPlanHead(snap.kind, snap.range, "", badge, snap.title) +
    snap.days.map(day => plannerDayHtml(day, snap.multi, "ma-plan", 4)).join("") +
    (snap.why ? '<p class="ma-day-why">' + esc(snap.why) + '</p>' : '') +
    (row.statusText ? '<p class="ma-plan-done">' + esc(row.statusText) +
      (row.status === "saved" ? ' <a href="#plan">' + esc(t("내 일정 보기", "View saved itinerary")) + '</a>' : '') + '</p>' : '') + '</div>';
}

// Saving from the card: the result line replaces the button, and undo keeps what the save replaced.
function chatPlanSaved(session, result, before) {
  const row = findTurn(session.chat);
  result.message = plannerSavedLine(session);
  session.chatBefore = { ...before, signature: session.context.savedSignature };
  if (!row) return;
  row.statusText = result.message;
  chatPlanFreeze(row, "saved");
  persist();
}

async function chatPlanUndoSave(session) {
  const before = session.chatBefore;
  const row = findTurn(session.chat);
  if (!before || !row) return;
  const result = await withPlannerWriteLock(() => {
    const conflict = plannerStorageConflict();
    if (conflict) return { ok: false, message: conflict };
    if (plannerSaveSignature() !== before.signature)
      return { ok: false, message: t("저장한 뒤 일정이 바뀌어 되돌리지 않았어요.", "Your plans changed after saving, so nothing was undone.") };
    const saved = { itinerary: state.itinerary, trip: state.trip, status: row.status, text: row.statusText };
    state.itinerary = before.itinerary;
    state.trip = before.trip;
    row.status = "live";
    delete row.statusText;
    if (!persist()) {
      Object.assign(state, { itinerary: saved.itinerary, trip: saved.trip });
      Object.assign(row, { status: saved.status, statusText: saved.text });
      return { ok: false, message: t("되돌리지 못했어요. 기기 저장 공간을 확인해 주세요.", "Could not undo. Check your device storage.") };
    }
    return { ok: true };
  });
  if (plannerSession !== session) return;
  session.chatBefore = null;
  session.saveResult = result.ok ? { ok: false, message: chatPlanMode(session) === "replan"
    ? t("변경을 되돌렸어요. 일정은 적용 전으로 돌아갔어요.", "Change undone. Your day is back as it was.")
    : t("저장을 되돌렸어요. 일정은 저장 전으로 돌아갔어요.", "Save undone. Your itinerary is back as it was.") }
    : { ...session.saveResult, message: result.message };
  plannerDrawResult(true);
}

function chatPlanKeep(session) {
  const row = findTurn(session.chat);
  if (!row) return;
  row.statusText = t("원래 일정을 유지했어요.", "I kept your original plan.");
  chatPlanFreeze(row, "kept");
  persist();
  plannerDrawResult(true);
}

// Said or tapped, a change joins the conversation as the traveler's words and the card moves under them.
function chatPlanFollow(row, words) {
  const list = turns();
  const index = list.indexOf(row);
  if (index >= 0) list.splice(index, 1);
  turn("user", "text", { text: words });
  list.push(row);
  persist();
  studio.follow = true;
  render();
}

function chatPlanTuned(session, words, group) {
  const row = findTurn(session.chat);
  if (!row) return;
  row.prefs = { companion: plannerPreferences.companion, pace: plannerPreferences.pace };
  if (!words) {
    persist();
    return;
  }
  chatPlanFollow(row, words.trim());
  const host = [...shell.querySelectorAll("[data-chat-plan]")].find(node => node.dataset.chatPlan === row.id);
  host?.querySelector('[data-planner="quick"][data-group="' + group + '"]')?.focus({ preventScroll: true });
}

// "부모님이랑 가", "with my kids", "더 여유롭게": the open draft changes instead of a new answer (6-2).
const chatPlanSayings = [
  ["companion", "parents", /부모님|엄마|아빠|어머니|아버지|parents|\bmom\b|\bdad\b|両親|父母|爸妈/i],
  ["companion", "kids", /아이|애들|아기|자녀|\bkids?\b|children|\bchild\b|子ども|子供|孩子|小孩/i],
  ["companion", "couple", /연인|애인|여자\s*친구|남자\s*친구|partner|girlfriend|boyfriend|恋人|情侣/i],
  ["companion", "friends", /친구|friends?|友達|友人|朋友/i],
  ["companion", "family", /가족|family|家族|家人/i],
  ["companion", "solo", /혼자|\bsolo\b|alone|by myself|一人で|一个人/i],
  ["pace", "easy", /여유롭게|천천히|느긋하게|slower|more relaxed|easier pace|ゆっくり|ゆったり|轻松|慢一点/i],
  ["pace", "full", /알차게|빡빡하게|빽빽하게|fit more|pack (?:in )?more|more stops|詰め|紧凑|多安排/i],
];
const chatPlanTuneWords = /(?:이?랑|하고|과|와)\s*(?:같이\s*|함께\s*)?(?:가|갈|여행|다녀)|혼자\s*(?:가|갈|여행)|\bwith (?:my |the |our )?|\b(?:going |travel(?:l?ing)? )?(?:solo|alone)\b|と(?:一緒に)?(?:行|旅)|一人で|(?:和|跟|带)[^，。]{0,6}(?:去|一起|玩)|一个人去|여유롭게|천천히|느긋하게|알차게|빡빡하게|빽빽하게|slower|more relaxed|fit more|pack (?:in )?more|more stops|ゆっくり|ゆったり|詰め|轻松|紧凑|多安排/i;

function chatPlanSpoken(q) {
  const session = plannerSession?.chat ? plannerSession : null;
  const row = session && findTurn(session.chat);
  const words = q.trim();
  if (!row || row !== chatPlanRows().at(-1) || row.status !== "live" || chatPlanMode(session) !== "draft" ||
      session.saveResult?.ok || words.length > 40 || /\d/.test(words)) return false;
  const chips = { "부모님과": ["companion", "parents"], "아이와": ["companion", "kids"], "더 알차게": ["pace", "full"], "더 여유롭게": ["pace", "easy"] };
  const said = chips[words.replace(/[.!?。？！]+$/, "")] || (chatPlanTuneWords.test(words) && chatPlanSayings.find(([, , pattern]) => pattern.test(words)));
  if (!said) return false;
  const [group, value] = said;
  studio.draft = "";
  const current = group === "companion" ? plannerPreferences.companion : plannerPreferences.pace;
  if (current !== value) generatePlanner(plannerTune(session, group, value));
  chatPlanTuned(session, words, group);
  return true;
}

// The city question after a rain report: a tapped city is the same as saying it.
document.addEventListener("click", (e) => {
  const chip = e.target.closest("[data-chat-plan-city]");
  if (!chip) return;
  const asked = findTurn(chip.dataset.row);
  const city = chip.dataset.chatPlanCity;
  if (asked?.kind !== "planner-city" || !Object.hasOwn(plannerCities, city)) return;
  turn("user", "text", { text: pair(plannerCities[city]) });
  chatPlanStart({ ...asked.params, city });
});
