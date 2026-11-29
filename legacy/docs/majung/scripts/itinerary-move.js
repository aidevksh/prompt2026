"use strict";
// Mockup 4-2: moving one stop is reversible, so a spoken move ("창덕궁 내일 11시로 옮겨줘",
// "Move the forest walk to tomorrow morning") is applied at once. The card shows the old and
// new date and time, the fixed bookings that stay, and Undo, which puts the stop back.
// A move that would overlap another stop or a fixed booking, fall outside opening hours or
// the trip, or land in the past is not applied. Fixed bookings themselves never move here.
// Replans that change several stops keep the preview-then-apply card (8-2).

const moveVerb = /옮겨|옮기|옮길|미뤄|미루|늦춰|당겨|당기|바꿔|변경|\b(?:move|push|shift|reschedule|postpone|bring|change)\b|移して|移動|ずらして|動かして|変更|遅らせ|早め|改到|挪到|移到|换到|換到|推迟|推遲|延后|延後|提前|调到|調到|改成/i;
const moveUndoWords = /^(?:(?:일정\s*)?(?:실행\s*취소|취소(?:해\s*줘)?|되돌려(?:\s*줘)?|원래대로\s*(?:돌려|해)\s*줘)|undo(?: (?:that|it))?|put it back|元に戻して|元に戻す|取り消して|撤销|撤銷|恢复原样|恢復原樣|改回来|改回來)$/i;
const moveWeekdays = [
  /일요일|\bsunday\b|日曜日?|周日|週日|星期日|星期天|礼拜天|禮拜天/i,
  /월요일|\bmonday\b|月曜日?|周一|週一|星期一/i,
  /화요일|\btuesday\b|火曜日?|周二|週二|星期二/i,
  /수요일|\bwednesday\b|水曜日?|周三|週三|星期三/i,
  /목요일|\bthursday\b|木曜日?|周四|週四|星期四/i,
  /금요일|\bfriday\b|金曜日?|周五|週五|星期五/i,
  /토요일|\bsaturday\b|土曜日?|周六|週六|星期六/i,
];
const moveMonths = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function moveShiftDate(date, days) {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function moveValidDate(year, month, day) {
  const iso = [year, String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-");
  const d = new Date(iso + "T12:00:00Z");
  return Number.isFinite(d.valueOf()) && d.toISOString().slice(0, 10) === iso ? iso : "";
}

// The day a sentence names, counted from today (or from the stop for "the next day").
function moveSpokenDay(s, today, from) {
  const year = Number(today.slice(0, 4));
  const iso = s.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (iso) return moveValidDate(iso[1], iso[2], iso[3]);
  const md = s.match(/(\d{1,2})\s*(?:월|月)\s*(\d{1,2})\s*(?:일|日|号|號)/) ||
    s.match(new RegExp("\\b(" + moveMonths.join("|") + ")[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b", "i"));
  if (md) {
    const month = /^\d/.test(md[1]) ? Number(md[1]) : moveMonths.indexOf(md[1].slice(0, 3).toLowerCase()) + 1;
    const date = moveValidDate(year, month, md[2]);
    return date && date < today ? moveValidDate(year + 1, month, md[2]) : date;
  }
  if (/다음\s*날|\bthe next day\b|翌日|次の日|第二天|隔天/i.test(s)) return moveShiftDate(from, 1);
  if (/전\s*날|\bthe day before\b|前日|前一天/i.test(s)) return moveShiftDate(from, -1);
  if (/모레|\bday after tomorrow\b|明後日|あさって|后天|後天/i.test(s)) return moveShiftDate(today, 2);
  if (/내일|\btomorrow\b|明日|あした|明天/i.test(s)) return moveShiftDate(today, 1);
  if (/오늘|\btoday\b|今日|今天/i.test(s)) return today;
  const day = s.match(/(\d{1,2})\s*(?:일(?!\s*(?:간|동안|부터))|日(?!間|间)|号|號)|\bthe\s+(\d{1,2})(?:st|nd|rd|th)\b/i);
  if (day) {
    const n = Number(day[1] || day[2]);
    const [y, m] = today.split("-").map(Number);
    const date = moveValidDate(y, m, n);
    if (date && date >= today) return date;
    return m === 12 ? moveValidDate(y + 1, 1, n) : moveValidDate(y, m + 1, n);
  }
  const weekday = moveWeekdays.findIndex(pattern => pattern.test(s));
  if (weekday >= 0) {
    const now = new Date(today + "T12:00:00Z").getUTCDay();
    return moveShiftDate(today, (weekday - now + 7) % 7);
  }
  return "";
}

// "30분 미뤄줘", "push it back an hour", "1時間早めて", "推迟半小时": minutes to shift, signed.
function moveSpokenShift(s) {
  const count = (v) => ({ 한: 1, 두: 2, 세: 3, a: 1, an: 1, one: 1, two: 2, three: 3 })[String(v).toLowerCase()] ?? Number(v);
  const hours = s.match(/(\d{1,2}|한|두|세)\s*시간(\s*반)?|\b(\d{1,2}|an?|one|two|three)\s*(?:hours?|hrs?)\b|(\d{1,2})\s*(?:時間|个?小[时時]|個小[时時])(半)?/i);
  // Minutes after a clock hour ("3시 30분", "10時30分") are a time, not a shift.
  const minutes = s.match(/(?<![시時点點]\s*)(\d{1,3})\s*(?:분|\bmin(?:ute)?s?\b|分(?:钟|鐘)?)/i);
  let delta = (hours ? count(hours[1] || hours[3] || hours[4]) * 60 + (hours[2] || hours[5] ? 30 : 0) : 0) + (minutes ? Number(minutes[1]) : 0);
  if (/반\s*시간|half an hour|半小[时時]|半時間/i.test(s)) delta += 30;
  if (!delta) return 0;
  if (/당겨|당기|앞당|일찍|\bearlier\b|\bforward\b|早め|早く|前倒し|提前|早点|早點/i.test(s)) return -delta;
  if (/미뤄|미루|늦춰|늦게|뒤로|\blater\b|\bback\b|postpone|\bpush\b|遅らせ|後ろ|推迟|推遲|延后|延後|往后|往後|晚/i.test(s)) return delta;
  return 0;
}

// A clock time in any of the four languages; a part of the day stands for its usual start.
function moveSpokenTime(s) {
  const said = requestedTime(s);
  if (said) return said;
  const ja = s.match(/(午前|午後|朝|夜)?\s*(\d{1,2})\s*時(?:\s*(\d{1,2})\s*分|(半))?/);
  const zh = s.match(/(上午|早上|中午|下午|晚上)?\s*(\d{1,2})\s*[点點](?:\s*(\d{1,2})\s*分?|(半))?/);
  const hit = ja || zh;
  if (hit) {
    let hour = Number(hit[2]);
    const minute = hit[4] ? 30 : Number(hit[3] || 0);
    if (hour > 23 || minute > 59) return "";
    if (/午後|夜|下午|晚上/.test(hit[1] || "") && hour < 12) hour += 12;
    if (/中午/.test(hit[1] || "") && hour < 6) hour += 12;
    return asClock(hour * 60 + minute);
  }
  if (/아침|오전|\bmorning\b|午前|朝|早上|上午/i.test(s)) return "10:00";
  if (/점심|\bnoon\b|\blunch(?:time)?\b|昼|中午/i.test(s)) return "12:00";
  if (/오후|\bafternoon\b|午後|下午/i.test(s)) return "14:00";
  if (/저녁|\bevening\b|夕方|晚上/i.test(s)) return "18:00";
  return "";
}

// Every name a traveler might use for a saved stop, in their language or the one it was saved in.
function moveStopNames(row) {
  const names = [nameOf(row), row.name];
  if (row.place) {
    const [ko, en] = plannerPlaceNames(row.place)[0] ? plannerPlaceNames(row.place) : places[row.place]?.[0] || [];
    // "서울숲", "창덕궁": a leading word of three or more letters names the place on its own.
    const head = ko?.split(" ")[0];
    names.push(ko, en, head?.length >= 3 ? head : "", localePacks[state.lang]?.[en], ...(plannerBookingNames[row.place] || []));
    const lead = en?.split(" ")[0];
    if (lead && lead.length >= 6 && !/^(?:seoul|national)$/i.test(lead)) names.push(lead);
  }
  return names.filter(name => typeof name === "string" && name.trim().length >= 2);
}

// The longest name of the stop found in the sentence ("" when none is).
function moveNamed(s, row) {
  const said = s.toLocaleLowerCase();
  const hits = moveStopNames(row).filter(name => said.includes(name.toLocaleLowerCase()));
  if (hits.length) return hits.reduce((a, b) => (b.length > a.length ? b : a)).toLocaleLowerCase();
  const en = row.place ? (plannerPlaceNames(row.place)[1] || places[row.place]?.[0]?.[1]) : row.name;
  return itemWordsMatch(s, en) ? en.toLocaleLowerCase() : "";
}

// Minutes a stop holds on its day, by the planner's rule: a fixed booking without an end
// keeps the rest of its day.
function moveSpan(row, time = row.time) {
  const start = plannerMinutes(time);
  const visit = plannerRegional[row.place] || plannerVisits[row.place];
  const length = row.end && plannerMinutes(row.end) > plannerMinutes(row.time)
    ? plannerMinutes(row.end) - plannerMinutes(row.time)
    : row.place === "seoulForestWalk" ? 60 : visit?.minutes;
  if (start === null) return { start: 0, end: 1440 };
  if (!length) return { start, end: row.locked ? 1440 : start + 60 };
  return { start, end: start + length };
}

const moveWhen = (stop) => dateLabel(stop.date, { weekday: "short", month: "short", day: "numeric" }) + " " + stop.time;
const moveKey = (stop) => stop.date + " " + stop.time;

// Why the stop cannot go to date/time, or "" when it can.
function moveBlock(stop, date, time, now) {
  const span = moveSpan(stop, time);
  if (span.end > 1440) return { reason: "late" };
  if (date < now.date || (date === now.date && time < now.time)) return { reason: "past" };
  // Sample trip dates are a placeholder until the traveler sets their own.
  const { arrival, departure, sampleDates } = state.trip || {};
  if (arrival && departure && !sampleDates && date !== stop.date && (date < arrival || date > departure)) return { reason: "trip" };
  // The planner's slot rule (plannerSlot): enter between opening and last entry, and finish
  // the visit's own length before closing.
  if (directory[stop.place] || plannerRegional[stop.place]) {
    const hours = plannerHours(stop.place, date);
    if (hours.closed) return { reason: "closed" };
    if (span.start < hours.start || span.start >= hours.end || (hours.last != null && span.start > hours.last))
      return { reason: "hours", hours: asClock(hours.start) + "–" + asClock(hours.last ?? hours.end) };
    if (span.end > hours.end) return { reason: "closing", hours: asClock(hours.end) };
  }
  const other = ordered().find(row => row.id !== stop.id && row.date === date &&
    span.start < moveSpan(row).end && moveSpan(row).start < span.end);
  return other ? { reason: "overlap", other: { ...other } } : null;
}

// The nearest start that day where the stop fits under the same rules, five minutes at a time:
// the first later one, or else the latest earlier one (a visit that would run past closing).
function moveSuggest(stop, date, time, now) {
  const from = plannerMinutes(time);
  for (let minute = Math.ceil((from + 1) / 5) * 5; minute < 1440; minute += 5)
    if (!moveBlock(stop, date, asClock(minute), now)) return asClock(minute);
  for (let minute = Math.floor((from - 1) / 5) * 5; minute >= 0; minute -= 5)
    if (!moveBlock(stop, date, asClock(minute), now)) return asClock(minute);
  return "";
}

function moveBlockText(block, stop, date) {
  const name = nameOf(stop);
  const day = dateLabel(date, { weekday: "short", month: "short", day: "numeric" });
  switch (block.reason) {
    case "past": return t("이미 지난 시간이라 옮기지 않았어요.", "That time has already passed, so I didn't move it.");
    case "late": return t("그 시간에는 하루 안에 끝나지 않아 옮기지 않았어요.", "It wouldn't finish that day, so I didn't move it.");
    case "trip": return t("여행 기간 밖이라 옮기지 않았어요 · {range}", "That's outside your trip, so I didn't move it · {range}")
      .replace("{range}", tripDates());
    case "closed": return t("{day}에는 정기 휴무라 옮기지 않았어요 · {name}", "Closed on {day}, so I didn't move it · {name}")
      .replace("{day}", day).replace("{name}", name);
    case "hours": return t("입장 시간 밖이라 옮기지 않았어요 · {name} {hours}", "Outside entry hours, so I didn't move it · {name} {hours}")
      .replace("{name}", name).replace("{hours}", block.hours);
    case "closing": return t("폐관 전에 끝나지 않아 옮기지 않았어요 · {name} {time} 폐관", "It wouldn't end before closing, so I didn't move it · {name} closes at {time}")
      .replace("{name}", name).replace("{time}", block.hours);
    default: {
      const other = block.other;
      const until = other.end ? "–" + other.end : "";
      const text = other.locked
        ? t("고정 약속과 겹쳐서 옮기지 않았어요 · {when} {name}", "That overlaps a fixed booking, so I didn't move it · {when} {name}")
        : t("다른 일정과 겹쳐서 옮기지 않았어요 · {when} {name}", "That overlaps another stop, so I didn't move it · {when} {name}");
      return text.replace("{when}", moveWhen(other) + until).replace("{name}", nameOf(other));
    }
  }
}

const moveFailed = () => ({ kind: "text", text: t("저장하지 못했어요. 기기 저장 공간을 확인해 주세요.", "Could not save the change. Check your device storage.") });
const moveChanged = () => ({ kind: "text", text: t("일정이 달라졌어요. 현재 일정에서 다시 골라주세요.", "The itinerary has changed. Choose again from the current plan.") });
const moveSuggestLabel = (row) => t("{time} 시작으로 옮기기", "Move to {time}").replace("{time}", row.suggest);

// Fixed bookings on the days the move touches: they stay where they are.
function moveKept(stopId, dates) {
  return ordered().filter(row => row.locked && row.id !== stopId && dates.includes(row.date)).map(row => ({ ...row }));
}

function moveApply(stopId, date, time) {
  const conflict = plannerStorageConflict();
  if (conflict) return { kind: "text", text: conflict };
  const now = itineraryClock();
  const index = state.itinerary.findIndex(row => row.id === stopId);
  const before = state.itinerary[index];
  if (!before || before.locked) return moveChanged();
  if (before.date === date && before.time === time)
    return { kind: "text", text: t("이미 그 시간에 있어요 · {when} {name}", "It's already then · {when} {name}")
      .replace("{when}", moveWhen(before)).replace("{name}", nameOf(before)) };
  const block = moveBlock(before, date, time, now);
  if (block) {
    const suggest = ["overlap", "hours", "closing"].includes(block.reason) ? moveSuggest(before, date, time, now) : "";
    const text = moveBlockText(block, before, date);
    return { kind: "itinerary-move", state: "blocked", text, headline: text.split(" · ")[0], stop: before.id,
      before: { ...before }, date, time, suggest, other: block.other || null };
  }
  const after = { ...before, date, time };
  if (before.end && plannerMinutes(before.end) > plannerMinutes(before.time))
    after.end = asClock(plannerMinutes(time) + plannerMinutes(before.end) - plannerMinutes(before.time));
  delete after.sampleItinerary;
  state.itinerary[index] = after;
  if (!persist()) {
    state.itinerary[index] = before;
    return moveFailed();
  }
  return { kind: "itinerary-move", state: "moved", stop: before.id, before: { ...before }, after: { ...after },
    kept: moveKept(before.id, [...new Set([before.date, date])]),
    text: t("일정을 옮겼어요", "Stop moved") + " · " + nameOf(after) + " " + moveWhen(after) };
}

function moveUndo(row) {
  const conflict = plannerStorageConflict();
  if (conflict) return { kind: "text", text: conflict };
  const index = state.itinerary.findIndex(stop => stop.id === row.stop);
  const current = state.itinerary[index];
  // Like undoRoute: only a stop still exactly as this move left it goes back.
  if (!current || JSON.stringify(current) !== JSON.stringify(row.after)) return moveChanged();
  state.itinerary[index] = { ...row.before };
  row.state = "undone";
  if (!persist()) {
    state.itinerary[index] = current;
    row.state = "moved";
    return moveFailed();
  }
  return { kind: "text", text: t("되돌렸어요", "Undone") + " · " + nameOf(row.before) + " " + moveWhen(row.before) };
}

function itineraryMoveRequest(q, pending) {
  const s = String(q || "").normalize("NFKC").trim().replace(/[.!?。！？]+$/g, "");
  if (pending?.kind === "itinerary-move") {
    if (pending.state === "moved" && (s === t("실행 취소", "Undo") || moveUndoWords.test(s))) return moveUndo(pending);
    if (pending.state === "blocked" && pending.suggest && s === moveSuggestLabel(pending)) {
      pending.done = true;
      return moveApply(pending.stop, pending.date, pending.suggest);
    }
  }
  // Rain, indoor swaps and "instead of" requests replace a stop rather than move it.
  if (!moveVerb.test(s) || /비\s*(?:가\s*)?(?:와|오|온)|우천|실내|대신|\b(?:rain\w*|pouring|indoors?|instead)\b|雨|屋内|室内|代わり|代替|换成|換成/i.test(s)) return null;
  const now = itineraryClock();
  const named = state.itinerary.map(row => [row, moveNamed(s, row)]).filter(([, name]) => name);
  if (!named.length) return null;
  const best = named.reduce((a, b) => (b[1].length > a[1].length ? b : a))[1];
  const rows = named.filter(([, name]) => name === best).map(([row]) => row)
    .sort((a, b) => moveKey(a).localeCompare(moveKey(b)));
  // A second place in the sentence ("창덕궁 다음에 경복궁") is not a single move. Words inside the
  // matched name ("저녁" in "성수 저녁 약속") don't count as another place.
  const spots = new Set(named.filter(([, name]) => !best.includes(name)).map(([row]) => row.place || row.name));
  if (spots.size) return null;
  const stop = rows.find(row => moveKey(row) >= moveKey(now)) || rows.at(-1);
  const shift = moveSpokenShift(s);
  const date = moveSpokenDay(s, now.date, stop.date);
  const shifted = plannerMinutes(stop.time) + shift;
  const time = shift ? (shifted >= 0 && shifted < 1440 ? asClock(shifted) : "") : moveSpokenTime(s);
  if (shift && !time) return { kind: "text", text: moveBlockText({ reason: "late" }, stop, stop.date) };
  if (!date && !time) return null;
  if (stop.locked)
    return { kind: "text", text: t("고정한 약속이라 그대로 뒀어요 · {when} {name}", "That's a fixed booking, so it stays · {when} {name}")
      .replace("{when}", moveWhen(stop)).replace("{name}", nameOf(stop)) + " " +
      t("시간을 바꾸려면 예약 고정을 먼저 해제하세요.", "Unlock the reservation before moving its time.") };
  if (moveKey(stop) < moveKey(now))
    return { kind: "text", text: t("이미 지난 일정이라 옮기지 않았어요 · {when} {name}", "That stop has already passed, so I didn't move it · {when} {name}")
      .replace("{when}", moveWhen(stop)).replace("{name}", nameOf(stop)) };
  return moveApply(stop.id, date || stop.date, time || stop.time);
}

function itineraryMoveCard(row) {
  const lock = '<p class="ma-day-anchor">' + icon("lock");
  const label = { moved: t("일정 변경 · 완료", "Itinerary updated · Done"), undone: t("일정 변경 · 되돌림", "Itinerary updated · Undone"),
    blocked: t("일정 변경 · 옮기지 않음", "Itinerary · Not moved") }[row.state];
  const open = '<div class="ma-response-card ma-day-card ma-move-card" data-move="' + esc(row.state) + '">' +
    '<small class="ma-day-label">' + icon("calendar") + esc(label) + '</small>';
  if (row.state === "blocked") {
    // What stays: the stop itself and, when it was in the way, the other stop or booking.
    // Spaces between the parts keep each row readable as one sentence, also for screen readers.
    const stays = '<div class="ma-move-diff"><p class="ma-move-row" data-change="kept"><b>' + esc(t("그대로", "Unchanged")) +
      '</b> <time>' + esc(moveWhen(row.before)) + '</time> <strong>' + esc(nameOf(row.before)) + '</strong></p>' +
      (row.other ? '<p class="ma-move-row" data-change="' + (row.other.locked ? "fixed" : "other") + '"><b>' +
        esc(row.other.locked ? t("고정 약속", "Fixed booking") : t("겹치는 일정", "In the way")) + '</b> <time>' +
        esc(moveWhen(row.other) + (row.other.end ? "–" + row.other.end : "")) + '</time> <span>' + esc(nameOf(row.other)) + '</span></p>' : "") +
      '</div>';
    const detail = row.other ? "" : row.text.split(" · ").slice(1).join(" · ");
    const retry = row.suggest && !row.done ? button("chat/move/" + row.id, moveSuggestLabel(row), "chip", "clock") : "";
    return open + '<h3>' + esc(row.headline || row.text) + '</h3>' + (detail ? '<p class="ma-move-why">' + esc(detail) + '</p>' : "") +
      stays + '<div class="ma-day-actions">' + retry + linkPage("plan", "ma-link") + '</div></div>';
  }
  const name = nameOf(row.after);
  const later = (row.kept || []).find(stop => stop.date === row.after.date && stop.time > row.after.time);
  const diff = '<div class="ma-move-diff">' +
    '<p class="ma-move-row" data-change="before"><b>' + esc(t("옮기기 전", "Before")) + '</b> <time>' + esc(moveWhen(row.before)) +
    '</time> <del>' + esc(nameOf(row.before)) + '</del></p>' +
    '<p class="ma-move-row" data-change="after"><b>' + esc(t("옮긴 뒤", "After")) + '</b> <time>' + esc(moveWhen(row.after)) +
    '</time> <strong>' + esc(name) + '</strong>' + (later ? ' <small>' + esc(t("{time} 고정 약속 전", "Before your {time} booking")
      .replace("{time}", later.time)) + '</small>' : '') + '</p></div>';
  const kept = (row.kept || []).map(stop => lock + esc(moveWhen(stop) + " · " + nameOf(stop)) +
    ' <b>' + esc(t("예약 그대로", "Booking unchanged")) + '</b></p>').join("");
  const current = getItem(state.itinerary, row.stop);
  const undoable = row.state === "moved" && current && JSON.stringify(current) === JSON.stringify(row.after);
  const controls = undoable ? button("chat/undo-move/" + row.id, t("실행 취소", "Undo"), "chip", "back")
    : row.state === "moved" ? '<small>' + esc(t("이후에 일정이 바뀌어 여기서는 되돌릴 수 없어요.", "Your itinerary changed after this, so it can't be undone here.")) + '</small>' : "";
  const title = row.state === "undone" ? t("되돌렸어요", "Undone") : t("일정을 옮겼어요", "Stop moved");
  return open + '<h3>' + esc(title) + '</h3>' + diff + kept + '<div class="ma-day-actions">' + controls + linkPage("plan", "ma-link") + '</div></div>';
}
