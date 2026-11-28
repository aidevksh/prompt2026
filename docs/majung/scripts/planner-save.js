"use strict";

function plannerSaveSignature(snapshot = state) {
  return JSON.stringify([snapshot.itinerary, snapshot.trip, !!snapshot.stepfree,
    (snapshot.expenses || []).map((expense) => expense.item).filter(Boolean)]);
}

// The existing edit form updates records in place. An edited planner stop becomes an anchor.
function plannerSavedFields(row) {
  return JSON.stringify([row.place, row.date, row.time, row.end, row.name, row.cost]);
}

// Older drafts saved the translated label in both name and plannerOriginal.
// Compare just the place and name here: changing a time does not rename a stop.
function plannerDefaultLabel(row) {
  if (row.source !== "majung-planner" || row.plannerCustomName) return "";
  try {
    const original = JSON.parse(row.plannerOriginal);
    if (Array.isArray(original) && original.length === 6 &&
        original[0] === row.place && original[4] === row.name) {
      const names = plannerPlaceNames(row.place);
      if (names[0]) return pair(names);
    }
  } catch {
    // Without an original label, the saved name may have been entered by the traveler.
  }
  return "";
}

function plannerEditedName(row, input) {
  const name = input.trim();
  if (row?.source !== "majung-planner") return { name };
  if (name === nameOf(row)) return { name: row.name };
  return { name, plannerCustomName: true };
}

function plannerSavedCity(place) {
  return plannerRegional[place]?.city ||
    (Object.hasOwn(directory, place) || place === "seoulForestWalk" ? "seoul" : null);
}

function plannerSaveContext(dates, now, replan, scenario, requestedPeriod, { city, liveClock } = {}) {
  const linked = new Set((state.expenses || []).map((expense) => expense.item));
  const rain = scenario === "rain" || scenario === "reported-rain";
  const todayOnly = replan && (rain || scenario === "closure");
  const range = [...new Set(dates.filter(date => !todayOnly || date === now.date))];
  const anchors = [], replaceIds = [];
  for (const row of state.itinerary) {
    const upcoming = row.date > now.date || (row.date === now.date && row.time >= now.time);
    const generated = row.source === "majung-planner" && !row.plannerCustomName &&
      row.plannerOriginal === plannerSavedFields(row);
    const demoWalk = rain && row.date === now.date && row.id === "forest-walk" &&
      row.place === "seoulForestWalk" && !row.name && !row.source;
    if (replan && range.includes(row.date) && (!city || plannerSavedCity(row.place) === city) &&
        upcoming && !row.locked && !linked.has(row.id) &&
        (generated || demoWalk)) {
      replaceIds.push(row.id);
    } else {
      anchors.push({ ...row });
    }
  }
  const saveTripDates = state.trip.sampleDates === true && !replan && !scenario && range.length > 1 &&
    requestedPeriod?.start === range[0] && requestedPeriod.end === range.at(-1) && !requestedPeriod.fromArrival;
  const inTrip = date => date >= state.trip.arrival && date <= state.trip.departure;
  const itineraryDates = new Set(dates);
  if (replan && range.some(inTrip)) {
    for (const row of anchors) if (inTrip(row.date)) itineraryDates.add(row.date);
  }
  const live = koreaClock();
  return { dates: range, itineraryDates: [...itineraryDates], now: { ...now }, generatedOn: liveClock ? live.date : now.date,
    liveClock: liveClock ?? (live.date === now.date && live.time === now.time), city,
    anchors, replaceIds, saveTripDates, signature: plannerSaveSignature() };
}

function plannerStorageConflict(signature = plannerSaveSignature()) {
  const conflict = () => t("다른 탭에서 여행이 변경됐어요. 새로고침 후 다시 확인해 주세요.",
    "Your trip changed in another tab. Reload to see the latest itinerary.");
  try {
    if (typeof storageKey !== "undefined") {
      const raw = (typeof travelStorage === "function" ? travelStorage() : localStorage).getItem(storageKey);
      // persist() writes all settings, even when the traveler is only saving visits.
      if (typeof lastStoredState !== "undefined" && raw !== lastStoredState) return conflict();
      const saved = JSON.parse(raw);
      if (saved?.version === 1 && Array.isArray(saved.itinerary) &&
          (plannerSaveSignature({ ...initial, ...saved }) !== signature ||
           JSON.stringify(saved.expenses || []) !== JSON.stringify(state.expenses || []))) return conflict();
    }
  } catch {
    // restore() also tolerates unreadable storage; persist() reports write failures below.
  }
  return "";
}

function plannerSaveDraft(preview, ctx) {
  const changed = () => ({ ok: false, message: t("일정이 달라졌어요. 코스를 다시 확인해 주세요.",
    "Your plans have changed. Refresh the preview.") });
  const invalid = () => ({ ok: false, message: t("저장할 수 있는 방문 일정이 없어요.",
    "There are no visits to save from this preview.") });
  const already = () => ({ ok: true, message: t("이미 내 여행에 저장했어요.", "Already saved to your trip.") });
  if (!ctx || !Array.isArray(preview?.days)) return invalid();

  const signature = plannerSaveSignature();
  const draft = JSON.stringify(preview.days);
  const conflict = plannerStorageConflict(signature);
  if (conflict) return { ok: false, message: conflict, reload: true };
  if (ctx.savedSignature === signature && ctx.savedDraft === draft) return already();
  if (ctx.signature !== signature) return changed();

  const now = ctx.liveClock ? koreaClock() : ctx.now;
  if (ctx.liveClock && now.date !== ctx.generatedOn && (ctx.dates.includes(ctx.generatedOn) || ctx.dates.includes(now.date)))
    return { ...changed(), refresh: true };
  const visitedDates = new Set();
  const replace = new Set(ctx.replaceIds);
  const originals = state.itinerary;
  const additions = [];
  const keptIds = new Set();
  for (const day of preview.days) {
    if (!ctx.dates.includes(day.date) || visitedDates.has(day.date) || !Array.isArray(day.stops))
      return invalid();
    visitedDates.add(day.date);
    if (!day.stops.length) continue;
    const existing = originals.filter((row) => row.date === day.date);
    const busy = existing.filter((row) => !replace.has(row.id)).map((row) => {
      const start = plannerMinutes(row.time);
      const visit = plannerRegional[row.place] || plannerVisits[row.place];
      const duration = row.place === "seoulForestWalk" ? 60 : visit?.minutes;
      const end = plannerMinutes(row.end) ??
        (start !== null && duration && !row.locked ? start + duration : 1440);
      return { start: start ?? 0, end: start !== null && end > start ? end : 1440 };
    });
    for (const stop of day.stops) {
      const start = plannerMinutes(stop?.time), end = plannerMinutes(stop?.end);
      if (typeof stop?.id !== "string" || start === null || end === null || end <= start) return invalid();
      if (day.date < now.date) return { ok: false, message: t("이미 지난 날짜예요.", "This day has passed.") };
      if (day.date === now.date && stop.time < now.time) return changed();
      if (!Object.hasOwn(plannerRegional, stop.id) && !Object.hasOwn(directory, stop.id)) return invalid();
      if (ctx.city && plannerSavedCity(stop.id) !== ctx.city) return invalid();
      const names = plannerPlaceNames(stop.id);
      if (busy.some((slot) => start < slot.end && end > slot.start)) return changed();
      busy.push({ start, end });

      const previous = existing.find((row) => row.place === stop.id && replace.has(row.id) && !keptIds.has(row.id));
      const estimate = places[stop.id]?.[3];
      const row = { ...previous, ...stop, id: previous?.id ?? newRecordId(), place: stop.id,
        name: previous?.name ?? names[0], date: day.date, locked: false, source: "majung-planner",
        cost: Number.isFinite(estimate) ? estimate : null, costKnown: Number.isFinite(estimate) };
      row.plannerOriginal = plannerSavedFields(row);
      keptIds.add(row.id);
      additions.push(row);
    }
  }
  if (!additions.length || (ctx.saveTripDates && visitedDates.size !== ctx.dates.length)) return invalid();

  // A day without replacement visits keeps every original stop.
  const updatedDays = new Set(additions.map((row) => row.date));
  const removed = originals.filter((row) => replace.has(row.id) && updatedDays.has(row.date));
  if (removed.some((row) => row.date < now.date || (row.date === now.date && row.time < now.time))) return changed();
  const removedIds = new Set(removed.map((row) => row.id));
  const originalTrip = state.trip;
  if (ctx.saveTripDates && originalTrip.sampleDates === true && ctx.dates.length > 1) {
    state.trip = { ...originalTrip, arrival: ctx.dates[0], departure: ctx.dates.at(-1) };
    delete state.trip.sampleDates;
  }
  state.itinerary = [...originals.filter((row) => !removedIds.has(row.id)), ...additions];
  try {
    if (!persist()) throw new Error("Could not persist itinerary");
  } catch {
    state.trip = originalTrip;
    state.itinerary = originals;
    return { ok: false, message: t("일정을 저장하지 못했어요. 기기 저장 공간을 확인해 주세요.",
      "Could not save the itinerary. Check device storage.") };
  }
  ctx.savedSignature = plannerSaveSignature();
  ctx.savedDraft = draft;
  return { ok: true, message: t("내 여행에 일정을 저장했어요.", "Itinerary saved to your trip.") };
}

async function withPlannerWriteLock(write) {
  if (location.protocol === "file:" || !navigator.locks) return write();
  // Don't queue an old preview behind another tab's save. Its storage event can arrive later.
  try {
    return await navigator.locks.request(storageKey, { ifAvailable: true }, (lock) => lock
      ? write()
      : { ok: false, message: t("다른 탭에서 저장 중이에요. 잠시 뒤 다시 확인해 주세요.",
        "Another tab is saving. Check again in a moment.") });
  } catch {
    return { ok: false, message: t("일정을 저장하지 못했어요. 다시 시도해 주세요.", "Could not save. Try again.") };
  }
}

function plannerCommitDraft(preview, ctx) {
  return withPlannerWriteLock(() => plannerSaveDraft(preview, ctx));
}
