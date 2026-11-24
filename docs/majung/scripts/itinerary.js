"use strict";

const itineraryDemo = new URLSearchParams(location.search).get("demo") === "itinerary";
const itineraryClock = () => itineraryDemo ? { date: "2026-11-28", time: "13:30" } : koreaClock();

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
  return stop.date === now.date && !stop.locked &&
    stop.time >= "12:00" && stop.time < "18:00" && stop.time >= now.time;
}

function manualAfternoon(stop, now) {
  return !stop.place && !!stop.name && flexibleAfternoon(stop, now);
}

function outdoorAfternoon(stop, now) {
  return flexibleAfternoon(stop, now) &&
    ["seoulForestWalk", "market", "palace", "chang", "deok"].includes(stop.place);
}

function afternoonChange() {
  const now = itineraryClock();
  const rows = ordered().filter((stop) => stop.date === now.date);
  const target = rows.find((stop) => outdoorAfternoon(stop, now));
  if (!target && rows.some(stop => manualAfternoon(stop, now))) {
    const reply = itineraryToday(t(
      "직접 등록한 장소는 실내인지 알 수 없어요. 바꿀 오후 일정을 골라 새 장소를 입력한 뒤 저장해 주세요.",
      "I can’t tell whether your manually added stops are indoors. Choose an afternoon stop, enter your new place, and save it."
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
    kind: "itinerary-change", text: t("오후에는 실내에서 보내는 건 어때요?", "How about an indoor afternoon?"),
    date: now.date, target: { ...target }, place: choice.place, duration: choice.minutes,
    anchor: anchor && { ...anchor }, original: JSON.stringify(rows),
  };
}

function applyAfternoon(row) {
  const current = afternoonChange();
  if (row.saved || row.dismissed || current.kind !== row.kind || current.original !== row.original ||
      current.target.id !== row.target.id || current.place !== row.place)
    return itineraryToday(t("일정이 달라졌어요. 현재 일정에서 다시 골라주세요.", "The itinerary has changed. Choose again from the current plan."));
  const stop = getItem(state.itinerary, row.target.id);
  const before = { ...stop };
  const previousChange = state.lastRoute;
  delete stop.sampleItinerary;
  Object.assign(stop, { place: row.place, name: "", cost: places[row.place][3] });
  state.lastRoute = { before, after: JSON.stringify(stop) };
  row.saved = true;
  if (!persist()) {
    Object.assign(stop, before);
    state.lastRoute = previousChange;
    row.saved = false;
    return { kind: "text", text: t("저장하지 못했어요. 기기 저장 공간을 확인해 주세요.", "Could not save the change. Check your device storage.") };
  }
  return itineraryToday(t("오후 일정을 바꿨어요.", "Your afternoon plan is saved.") + " " + stop.time + " · " + nameOf(stop));
}

function itineraryRequest(q, pending) {
  const words = q.trim().replace(/[.!?。]+$/g, "");
  if (pending?.kind === "itinerary-change" && !pending.saved && !pending.dismissed) {
    if (/^(그걸로\s*(해|할게|바꿔줘)|그대로\s*적용|적용|확인|저장해\s*줘|use it|apply|confirm|save it)$/i.test(words))
      return applyAfternoon(pending);
    if (/^(원래대로\s*둘래|취소|그냥\s*둘래|keep my plan|cancel)$/i.test(words)) {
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
    return afternoonChange();
  return null;
}

function itineraryCard(row) {
  const text = '<h3>' + esc(row.text) + '</h3>';
  const date = '<small class="ma-day-label">' + icon("calendar") + esc(dateLabel(row.date, { weekday: "long", month: "long", day: "numeric" })) +
    (itineraryDemo ? ' · ' + t("시연", "Demo") : '') + '</small>';
  const open = '<div class="ma-response-card ma-day-card">' + date + text;
  if (row.chooseManual) {
    const now = itineraryClock();
    const choices = row.rows.filter(stop => manualAfternoon(stop, now));
    const bookings = row.rows.filter(stop => stop.locked).map(stop =>
      '<p class="ma-day-anchor">' + icon("lock") + esc(stop.time + " · " + nameOf(stop)) + '</p>'
    ).join("");
    return open + (choices.length ? agendaRows(choices) : "") + bookings + linkPage("plan", "ma-link") + "</div>";
  }
  if (row.kind === "itinerary-day") {
    return open + (row.rows.length ? agendaRows(row.rows) : "") + '<div class="ma-day-actions">' +
      (row.canChange ? button("chat/rain-plan", t("비 와. 오후만 바꿔줘", "Change my afternoon plan"), "chip", "cloud") : "") +
      linkPage("mytrip", "ma-link") + "</div></div>";
  }
  const diff = '<div class="ma-day-diff"><time>' + esc(row.target.time) + '</time><div><del>' + esc(nameOf(row.target)) +
    '</del><strong>' + esc(nameOf({place:row.place})) + '</strong></div></div>';
  const anchor = row.anchor ? '<p class="ma-day-anchor">' + icon("lock") + esc(row.anchor.time + " · " + nameOf(row.anchor)) + '</p>' : "";
  const controls = row.saved || row.dismissed
    ? '<small>' + (row.saved ? t("적용한 변경", "Applied change") : t("취소한 제안", "Dismissed suggestion")) + '</small>'
    : button("chat/save-plan/" + row.id, t("이 일정으로 변경", "Apply change"), "primary", "check") +
      button("chat/keep-plan/" + row.id, t("원래대로 둘래", "Keep my plan"), "ma-link");
  return open + diff + '<small>' + esc(t("이동·관람 예상", "Estimated visit with travel") + " · " + row.duration + t("분", " min")) +
    '</small>' + anchor + '<div class="ma-day-actions">' + controls + '</div></div>';
}
