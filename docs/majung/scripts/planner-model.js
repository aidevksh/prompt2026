"use strict";
// Optional local-model ranking for the planner preview. The model only orders
// known place IDs; planPreview still checks dates, hours, anchors and closures.
// Saved itinerary rows, hotel and flight details are never sent to the model.
const plannerModelCache = new Map();
const plannerModelDelay = 250;
let plannerModelRequest = null;

// Directory entries without a city are the Seoul prototype catalog.
function plannerModelCity(value) {
  const city = String(value || "").trim().toLowerCase();
  if (!city || /^(서울|seoul)/.test(city)) return "seoul";
  if (/^(부산|busan)/.test(city)) return "busan";
  if (/^(제주|jeju)/.test(city)) return "jeju";
  return city;
}

// Known IDs are the Seoul catalog the engine scores and its regional demo places.
function plannerModelPool() {
  const pool = new Map();
  if (typeof directory === "object" && directory) {
    for (const [id, place] of Object.entries(directory)) {
      if (typeof plannerVisits === "object" && plannerVisits && !Object.hasOwn(plannerVisits, id)) continue;
      pool.set(id, { id, city: plannerModelCity(place.city), name: place.names?.[1] || id,
        type: place.type || "", area: place.area || "",
        indoor: { museums: true, palaces: false }[place.type] ?? null });
    }
  }
  if (typeof plannerRegional === "object" && plannerRegional) {
    for (const [id, place] of Object.entries(plannerRegional)) {
      if (pool.has(id)) continue;
      pool.set(id, { id, city: plannerModelCity(place.city), name: place.names?.[1] || id,
        type: (place.tags || []).join(" "), area: "",
        indoor: typeof place.outdoor === "boolean" ? !place.outdoor : null });
    }
  }
  return [...pool.values()];
}

function plannerModelDates(input) {
  return Array.isArray(input?.dates) && input.dates.length
    ? [...new Set(input.dates)]
    : [input?.now?.date].filter(Boolean);
}

function plannerModelInputCity(input) {
  return plannerModelCity(input?.city ?? input?.region ?? input?.trip?.city ?? input?.trip?.region);
}

function plannerModelCandidates(input) {
  const dates = plannerModelDates(input);
  const conditions = input?.conditions || {};
  // Same-day closures apply to one date, like planPreview. Only a trip made of
  // that date alone loses the place before ranking.
  const closureDate = conditions.closureDate ?? input?.now?.date;
  const closed = new Set(dates.length && dates.every((date) => date === closureDate)
    ? conditions.closedIds || [] : []);
  // A city without known IDs gets no model request, so the planner keeps its
  // own regional course rules. Places from another city are never sent.
  const city = plannerModelInputCity(input);
  const hours = typeof plannerHours === "function" ? plannerHours :
    typeof hoursFor === "function" ? hoursFor : null;
  return plannerModelPool()
    .filter((place) => place.city === city && !closed.has(place.id))
    .filter((place) => {
      // Skip places that are closed on every requested date.
      if (!hours || !dates.length) return true;
      return dates.some((date) => {
        try {
          return !hours(place.id, date).closed;
        } catch {
          return true;
        }
      });
    })
    .map(({ city: _city, ...place }) => place);
}

// Weather is known for one local date at most. Report how many requested days
// it covers instead of marking the whole trip as rainy or dry.
function plannerModelWeather(input) {
  const dates = plannerModelDates(input);
  const conditions = input?.conditions || {};
  const city = plannerModelInputCity(input);
  const local = conditions.city ? plannerModelCity(conditions.city) === city :
    city === "seoul" || conditions.sample || conditions.rainSource === "reported";
  if (!local || typeof conditions.rain !== "boolean") return { rain: null, rainDays: 0 };
  const weatherDate = conditions.weatherDate ?? input?.now?.date;
  const covered = dates.filter((date) => date === weatherDate).length;
  const everyDay = covered > 0 && covered === dates.length;
  return { rain: everyDay ? conditions.rain : null, rainDays: conditions.rain ? covered : 0 };
}

function plannerModelWait(signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, plannerModelDelay);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new Error("superseded"));
    }, { once: true });
  });
}

async function plannerOrder(input) {
  // The static file preview has no local server, so the engine uses its rules.
  if (location.protocol === "file:") return null;
  const candidates = plannerModelCandidates(input);
  if (!candidates.length) return null;
  const body = JSON.stringify({
    candidates,
    days: plannerModelDates(input).length || 1,
    companion: input?.companion || "any",
    pace: input?.pace || "easy",
    interests: Array.isArray(input?.interests) ? input.interests : [],
    ...plannerModelWeather(input),
  });
  if (plannerModelCache.has(body)) return [...plannerModelCache.get(body)];

  // Only the latest preview needs an answer. A short pause lets rapid taps
  // collapse into one request; an older pending request resolves to null.
  plannerModelRequest?.abort();
  const request = new AbortController();
  plannerModelRequest = request;
  const timer = setTimeout(() => request.abort(), 15000);
  try {
    await plannerModelWait(request.signal);
    const response = await fetch("/api/planner-order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal: request.signal,
    });
    if (!response.ok || request.signal.aborted) return null;
    const data = await response.json();
    const allowed = new Set(candidates.map((place) => place.id));
    const order = Array.isArray(data?.order)
      ? [...new Set(data.order.filter((id) => typeof id === "string" && allowed.has(id)))]
      : [];
    if (!order.length) return null;
    if (plannerModelCache.size >= 12) plannerModelCache.delete(plannerModelCache.keys().next().value);
    plannerModelCache.set(body, order);
    return request.signal.aborted ? null : [...order];
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (plannerModelRequest === request) plannerModelRequest = null;
  }
}
