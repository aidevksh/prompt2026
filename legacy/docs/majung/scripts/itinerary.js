"use strict";

const itineraryDemo = new URLSearchParams(location.search).get("demo") === "itinerary";
const itineraryClock = () => globalThis.majungGuidedPreview?.clock() ??
  (itineraryDemo ? { date: "2026-11-28", time: "13:30" } : koreaClock());

// Sample activities and time budgets for the prototype.
Object.assign(places, {
  seoulForestWalk: [["서울숲 산책", "Seoul Forest walk"], ["산책 · 성수", "Walk · Seongsu"], ["시연 일정", "Sample stop"], 0, null, "pin"],
  seongsuExhibit: [["성수 실내 전시", "Seongsu indoor exhibition"], ["실내 · 성수", "Indoors · Seongsu"], ["시연 일정", "Sample stop"], 0, null, "art"],
  seongsuDinner: [["성수 저녁 약속", "Dinner in Seongsu"], ["저녁 · 성수", "Dinner · Seongsu"], ["사용자 약속", "Personal appointment"], 0, null, "lock"],
});

function itinerarySample() {
  const sample = structuredClone(initial);
  Object.assign(sample.trip, { arrival: "2026-11-27", departure: "2026-11-29", hotel: "명동", name: "서울 2박 3일" });
  Object.assign(sample, { lang: "ko", languageMode: "ko", stage: 2, contextManualStage: true });
  sample.itinerary = [
    { id: "forest-walk", place: "seoulForestWalk", date: "2026-11-28", time: "14:00", name: "", cost: 0, locked: false },
    { id: "dinner", place: "seongsuDinner", date: "2026-11-28", time: "18:00", name: "", cost: 0, locked: true },
  ];
  return sample;
}

function itineraryToday(message) {
  const now = itineraryClock();
  const rows = ordered().filter((stop) => stop.date === now.date);
  const next = rows.find((stop) => stop.time >= now.time);
  let text = message;
  if (!text) {
    if (next) text = t("다음 일정", "Up next") + " · " + next.time + " " + nameOf(next);
    else text = rows.length ? t("오늘 남은 일정이 없어요.", "Your day is clear from here.") : t("오늘 저장한 일정이 없어요.", "You have no stops saved today.");
  }
  return { kind: "itinerary-day", text, date: now.date, rows: rows.map((stop) => ({ ...stop })), canChange: rows.some((stop) => outdoorAfternoon(stop, now) || manualAfternoon(stop, now)) };
}

function flexibleAfternoon(stop, now) {
  return stop.date === now.date && !stop.locked && !state.expenses.some(expense => expense.item === stop.id) &&
    stop.time >= "12:00" && stop.time < "18:00" && stop.time >= now.time;
}

function manualAfternoon(stop, now) {
  return !stop.place && !!stop.name && flexibleAfternoon(stop, now);
}

function outdoorAfternoon(stop, now) {
  return flexibleAfternoon(stop, now) &&
    ["seoulForestWalk", "market", "palace", "chang", "deok"].includes(stop.place);
}

// A swap asked for from the home card names its stop; a spoken request takes the first outdoor one.
// `reason` is where the rain came from: the traveler ("reported") or the forecast.
function afternoonChange(targetId = "", reason = "") {
  const now = itineraryClock();
  const rows = ordered().filter((stop) => stop.date === now.date);
  const target = rows.find((stop) => outdoorAfternoon(stop, now) && (!targetId || stop.id === targetId));
  if (!target && rows.some(stop => manualAfternoon(stop, now))) {
    const reply = itineraryToday(t(
      "바꾸고 싶은 일정의 실내 대안을 확인해 보세요. 일정 이름을 누르면 직접 수정할 수 있어요.",
      "Preview an indoor alternative for the stop you choose, or tap its name to edit it yourself."
    ));
    return { ...reply, chooseManual: true };
  }
  if (!target) return itineraryToday(t("오늘 오후에 실내로 바꿀 야외 일정이 없어요.", "There is no remaining outdoor stop to replace this afternoon."));
  if (state.stepfree) return itineraryToday(t("계단 없는 이동 경로를 확인할 수 없어 이 변경은 보류했어요.", "I couldn't verify a step-free route for this change."));
  const next = rows[rows.indexOf(target) + 1];
  const anchor = rows.find((stop) => stop.locked && stop.time >= target.time);
  const mins = (v) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3));
  const until = next ? mins(next.time) : 24 * 60;
  const minutes = until - mins(target.time) - (next?.locked ? 30 : 0);
  const options = target.place === "seoulForestWalk"
    ? [{ place: "seongsuExhibit", minutes: 75 }]
    : [{ place: "gallery", minutes: 125 }, { place: "rest", minutes: 85 }].filter((o) => state.saved.includes(o.place));
  const choice = options.find((o) => o.minutes <= minutes && !rows.some((s) => s.place === o.place));
  if (!choice) return itineraryToday(t("오늘 일정 사이에 넣을 수 있는 실내 대안을 찾지 못했어요.", "No indoor alternative fits the available time."));
  return {
    kind: "itinerary-change", text: anchor ? t("{time} 예약은 그대로, 실내로 바꿔요", "Keep your {time} booking, go indoors")
      .replace("{time}", anchor.time) : t("오후에는 실내에서 보내는 건 어때요?", "How about an indoor afternoon?"),
    date: now.date, target: { ...target }, place: choice.place, duration: choice.minutes,
    anchor: anchor && { ...anchor }, original: JSON.stringify(rows), reason, reportedAt: now.time,
    ...(reason ? { outlook: homeRainOutlook() } : {}),
  };
}

// The chance of rain the home weather card already has for central Seoul, from this hour on.
// Without a forecast value nothing is kept, and the card says only where the rain came from.
function homeRainOutlook() {
  const sample = typeof chatWeatherSample === "function" ? chatWeatherSample() : null;
  if (sample?.status !== "ok" || !Number.isFinite(sample.rainChance)) return undefined;
  const now = currentHour();
  const hours = [{ ...sample, at: now }, ...(sample.hours || []).filter(hour => hour.at > now)]
    .map(hour => ({ hour: hour.at.slice(11, 16), chance: hour.rainChance }));
  return { source: sample.source === "kma" ? "kma" : sample.source === "ecmwf" ? "ecmwf" : "", hours };
}

function manualIndoorPreview(original, closedIds = []) {
  const now = itineraryClock();
  const rows = ordered().filter(stop => stop.date === now.date);
  const target = rows.find(stop => stop.id === original?.id);
  if (!target || !manualAfternoon(target, now) || JSON.stringify(target) !== JSON.stringify(original))
    return itineraryToday(t("일정이 달라졌어요. 현재 일정에서 다시 골라주세요.", "The itinerary has changed. Choose again from the current plan."));
  const tripCity = plannerTripCity();
  const city = plannerNamedCity(target.name) || tripCity;
  if (city !== "seoul" || (tripCity && tripCity !== city))
    return itineraryToday(t("이 실내 대안은 서울 일정에서만 확인할 수 있어요.", "These indoor alternatives are available for Seoul stops only."));
  const day = plannerDay(now.date, { now, trip: state.trip, stepfree: state.stepfree,
    anchors: rows.filter(stop => stop.id !== target.id) }, city);
  if (day.reason) return itineraryToday(day.reason);
  const start = plannerMinutes(target.time);
  const endLimit = plannerMinutes(target.end) ?? 18 * 60;
  for (const place of ["sema", "history", "national"]) {
    if (closedIds.includes(place) || rows.some(stop => stop.place === place)) continue;
    const hours = plannerHours(place, now.date);
    if (hours.closed) continue;
    const duration = plannerVisits[place].minutes;
    const slot = plannerSlot(day, plannerLocation(place), { ...hours, end: Math.min(hours.end, endLimit, 18 * 60) },
      duration, 0, start, []);
    if (slot?.start !== start) continue;
    return { kind: "itinerary-change", manual: true, text: t("오후에는 실내에서 보내는 건 어때요?", "How about an indoor afternoon?"),
      date: now.date, target: { ...target }, place, duration, end: asClock(slot.end), travel: slot.travel,
      anchor: rows.find(stop => stop.locked && stop.time >= target.time), closedIds,
      original: plannerSaveSignature() };
  }
  return itineraryToday(t("오늘 일정 사이에 넣을 수 있는 실내 대안을 찾지 못했어요.", "No indoor alternative fits the available time."));
}

async function pickIndoorAlternative(card, stopId) {
  const original = card?.chooseManual && card.rows.find(stop => stop.id === stopId);
  if (!original) return;
  const preview = manualIndoorPreview(original);
  let closedIds = [];
  if (preview.manual && !itineraryDemo && location.protocol !== "file:") {
    const evidence = await plannerVenueEvidence(preview.date);
    if (evidence?.notices.status === "closed") closedIds = evidence.closedIds;
  }
  const result = await withPlannerWriteLock(() => {
    const conflict = plannerStorageConflict();
    if (conflict) return { ok: false, message: conflict };
    postChatReply(manualIndoorPreview(original, closedIds));
    return { ok: true };
  });
  if (!result.ok) notify(result.message);
}

function applyAfternoon(row) {
  const current = row.manual ? manualIndoorPreview(row.target, row.closedIds) : afternoonChange(row.target.id, row.reason);
  if (row.saved || row.dismissed || current.kind !== row.kind || current.original !== row.original ||
      current.target.id !== row.target.id || current.place !== row.place || current.end !== row.end)
    return itineraryToday(t("일정이 달라졌어요. 현재 일정에서 다시 골라주세요.", "The itinerary has changed. Choose again from the current plan."));
  const index = state.itinerary.findIndex(stop => stop.id === row.target.id);
  const before = state.itinerary[index];
  const stop = { ...before, place: row.place, name: "", cost: places[row.place][3] };
  const previousChange = state.lastRoute;
  delete stop.sampleItinerary;
  if (row.manual) stop.end = current.end;
  state.itinerary[index] = stop;
  state.lastRoute = { before, after: JSON.stringify(stop) };
  row.saved = true;
  if (!persist()) {
    state.itinerary[index] = before;
    state.lastRoute = previousChange;
    row.saved = false;
    return { kind: "text", text: t("저장하지 못했어요. 기기 저장 공간을 확인해 주세요.", "Could not save the change. Check your device storage.") };
  }
  return itineraryToday(t("오후 일정을 바꿨어요.", "Your afternoon plan is saved.") + " " + stop.time + " · " + nameOf(stop));
}

function itineraryRequest(q, pending) {
  const words = q.trim().replace(/[.!?。]+$/g, "");
  if (pending?.kind === "itinerary-change" && !pending.saved && !pending.dismissed) {
    if (words === t("그걸로 해", "Use it") || /^(그걸로\s*(해|할게|바꿔줘)|그대로\s*적용|적용|확인|저장해\s*줘|use it|apply|confirm|save it)$/i.test(words))
      return applyAfternoon(pending);
    if (words === t("원래대로 둘래", "Keep my plan") || /^(원래대로\s*둘래|취소|그냥\s*둘래|keep my plan|cancel)$/i.test(words)) {
      pending.dismissed = true;
      return itineraryToday(t("원래 일정을 유지했어요.", "I kept your original plan."));
    }
  }
  if (/한복/.test(words) && /반납/.test(words) && /사진|촬영/.test(words) && /\d+\s*(?:분|시간)\s*(?:정도\s*)?남/.test(words)) {
    return { kind: "text", text: t(
      "반납 전까지 사진을 찍고 돌아올 수 있는지는 반납처와 왕복 도보 시간에 따라 달라요. 지금은 그 시간을 확인할 수 없어요. 대여점에 “반납 전에 걸어서 다녀올 만한 촬영 장소가 있나요?”라고 물어보세요.",
      "I can’t verify a photo stop within your return deadline without the rental shop location and round-trip walking time. You can ask the shop: “반납 전에 걸어서 다녀올 만한 촬영 장소가 있나요?” (Is there a nearby photo spot I can walk to and back before my return time?)"
    ) };
  }
  if (/^(?:나\s*)?오늘\s*뭐\s*(?:해|하지|할까)$|^오늘\s*(남은\s*)?일정\s*(다시\s*)?(보여\s*줘|알려\s*줘)?$|^what['’]?s on today$|^show (?:me )?today['’]?s (?:plan|itinerary)$/i.test(words))
    return itineraryToday();
  if (!/내일|모레|어제|tomorrow|yesterday|\d{4}-\d{2}-\d{2}/i.test(words) &&
      /오후.*(?:실내|바꿔|바꾸|다시)|(?:change|replan).*afternoon|afternoon.*indoors/i.test(words))
    return afternoonChange("", /비|rain|pour/i.test(words) ? "reported" : "");
  // "비 와서 망했어", "It's pouring. My walk is ruined.": rain reported now, plan in trouble.
  if (!/내일|모레|어제|tomorrow|yesterday|\d{4}-\d{2}-\d{2}/i.test(words) &&
      /비\s*(?:가\s*)?(?:와|오|온|내려|쏟)|소나기|폭우|장대비|pouring|raining|downpour|it rains/i.test(words) &&
      /망했|망쳤|못\s*(?:하|가|걷)|틀렸|어떡|어쩌|ruin|can['’]?t|cannot|no good|spoil|wash(?:ed)? out/i.test(words))
    return afternoonChange("", "reported");
  return null;
}

// "기상청 예보 강수확률 80% · 18:00까지": the chance of rain this hour and, while it stays at 50% or
// more, until when. Hours come in order from now ({ hour: "HH:00", chance }); without a value for
// this hour nothing is said, and a run that reaches the last known hour gives no end time.
function rainOutlook(hours, source) {
  if (!hours?.length || !Number.isFinite(hours[0].chance)) return "";
  const percent = value => new Intl.NumberFormat(state.lang, { style: "percent" }).format(value / 100);
  const name = { kma: t("기상청", "KMA"), ecmwf: "ECMWF", "open-meteo": "Open-Meteo" }[source] || t("예보", "Forecast");
  const run = [];
  for (const hour of hours) {
    if (!Number.isFinite(hour.chance) || hour.chance < 50) break;
    run.push(hour);
  }
  const value = run.length ? Math.max(...run.map(hour => hour.chance)) : hours[0].chance;
  const until = run.length && run.length < hours.length ? hours[run.length].hour : "";
  return (until ? t("{source} 예보 강수확률 {p} · {time}까지", "{source} forecast: {p} chance of rain until {time}")
    : t("{source} 예보 강수확률 {p}", "{source} forecast: {p} chance of rain"))
    .replace("{source}", name).replace("{p}", percent(value)).replace("{time}", until);
}

// "이유: 15:40에 알려준 비 · 기상청 예보 강수확률 80% · 18:00까지 · 오늘 일정만 바뀌어요"
function rainWhyLine(...parts) {
  const why = parts.filter(Boolean).join(" · ");
  return why ? t("이유: {why} · 오늘 일정만 바뀌어요", "Why: {why} · only today changes").replace("{why}", why) : "";
}

function itineraryCard(row) {
  const text = '<h3>' + esc(row.text) + '</h3>';
  const replan = row.kind === "itinerary-change" && row.reason ? t("다시 짜기", "Replan") + " · " : "";
  const from = replan && row.reportedAt ? " · " + t("{time}부터", "from {time}").replace("{time}", row.reportedAt) : "";
  const date = '<small class="ma-day-label">' + icon("calendar") + esc(replan + dateLabel(row.date, { weekday: "long", month: "long", day: "numeric" }) + from) +
    (itineraryDemo ? ' · ' + t("시연", "Demo") : '') + '</small>';
  const open = '<div class="ma-response-card ma-day-card">' + date + text;
  if (row.chooseManual) {
    const now = itineraryClock();
    const choices = row.rows.filter(stop => manualAfternoon(stop, now));
    const bookings = row.rows.filter(stop => stop.locked).map(stop =>
      '<p class="ma-day-anchor">' + icon("lock") + esc(stop.time + " · " + nameOf(stop)) + '</p>'
    ).join("");
    const options = choices.map(stop => agendaRows([stop]) + button("chat/indoor/" + row.id + "/" + stop.id,
      stop.time + " · " + nameOf(stop) + " · " + t("실내 대안 보기", "Preview indoor alternative"), "chip")).join("");
    return open + options + bookings + linkPage("plan", "ma-link") + "</div>";
  }
  if (row.kind === "itinerary-day") {
    return open + (row.rows.length ? agendaRows(row.rows) : "") + '<div class="ma-day-actions">' +
      (row.canChange ? button("chat/rain-plan", t("비 와. 오후만 바꿔줘", "Change my afternoon plan"), "chip", "cloud") : "") +
      linkPage("mytrip", "ma-link") + "</div></div>";
  }
  // Each line says what happens to it in words: the booking stays, one stop leaves, one arrives.
  const diff = '<div class="ma-day-diff"><time>' + esc(row.target.time) + '</time><div><span class="ma-day-change">' +
    '<b>' + esc(t("빠짐", "Removed")) + '</b><del>' + esc(nameOf(row.target)) + '</del></span><span class="ma-day-change">' +
    '<b>' + esc(t("새 일정", "New stop")) + '</b><strong>' + esc(nameOf({place:row.place})) + '</strong></span></div></div>';
  const anchor = row.anchor ? '<p class="ma-day-anchor">' + icon("lock") + esc(row.anchor.time + " · " + nameOf(row.anchor)) +
    ' <b>' + esc(t("예약 그대로", "Booking unchanged")) + '</b></p>' : "";
  const controls = row.saved || row.dismissed
    ? '<small>' + (row.saved ? t("적용한 변경", "Applied change") : t("취소한 제안", "Dismissed suggestion")) + '</small>'
    : button("chat/save-plan/" + row.id, t("이 일정으로 변경", "Apply change"), "primary", "check") +
      button("chat/keep-plan/" + row.id, t("원래대로 둘래", "Keep my plan"), "ma-link");
  const timing = row.manual ? row.target.time + "–" + row.end + " · " +
    t("이동 예상", "Estimated travel") + " " + row.travel + t("분", " min") + " · " +
    t("정규 관람시간 기준 · 당일 운영 미확인", "Based on regular hours · same-day opening unconfirmed")
    : t("이동·관람 예상", "Estimated visit with travel") + " · " + row.duration + t("분", " min");
  const source = row.manual && directory[row.place]?.source
    ? external(row.place, directory[row.place].source, t("공식 홈페이지", "Official website")) : "";
  // Why the plan changes, where the rain came from, what the forecast says, and that other days stay as they are.
  const outlook = row.outlook ? rainOutlook(row.outlook.hours, row.outlook.source) : "";
  const why = !row.reason ? "" : rainWhyLine(row.reason === "reported"
    ? t("{time}에 알려준 비", "rain you reported at {time}").replace("{time}", row.reportedAt || "")
    : outlook ? "" : t("비 예보", "rain in the forecast"), outlook);
  return open + diff + '<small>' + esc(timing) +
    '</small>' + anchor + (why ? '<p class="ma-day-why">' + esc(why) + '</p>' : '') + '<div class="ma-day-actions">' + controls + source + '</div></div>';
}
