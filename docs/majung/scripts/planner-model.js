"use strict";
// Optional local-model ranking for the planner preview. The model only orders
// known place IDs; planPreview still checks dates, hours, anchors and closures.
// Saved itinerary rows, hotel and flight details are never sent to the model.
const plannerModelCache = new Map();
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

function plannerModelCandidates(input) {
  const dates = Array.isArray(input?.dates) && input.dates.length
    ? input.dates
    : [input?.now?.date].filter(Boolean);
  const closed = new Set(input?.conditions?.closedIds || []);
  // A city without known IDs gets no model request, so the planner keeps its
  // own regional course rules. Places from another city are never sent.
  const city = plannerModelCity(input?.city ?? input?.region ?? input?.trip?.city ?? input?.trip?.region);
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

async function plannerOrder(input) {
  // The static file preview has no local server, so the engine uses its rules.
  if (location.protocol === "file:") return null;
  const candidates = plannerModelCandidates(input);
  if (!candidates.length) return null;
  const body = JSON.stringify({
    candidates,
    days: Array.isArray(input?.dates) ? input.dates.length : 1,
    companion: input?.companion || "any",
    pace: input?.pace || "easy",
    interests: Array.isArray(input?.interests) ? input.interests : [],
    rain: typeof input?.conditions?.rain === "boolean" ? input.conditions.rain : null,
  });
  if (plannerModelCache.has(body)) return [...plannerModelCache.get(body)];

  // Only the latest preview needs an answer; an older pending request resolves to null.
  plannerModelRequest?.abort();
  const request = new AbortController();
  plannerModelRequest = request;
  const timer = setTimeout(() => request.abort(), 15000);
  try {
    const response = await fetch("/api/planner-order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal: request.signal,
    });
    if (!response.ok) return null;
    const data = await response.json();
    const allowed = new Set(candidates.map((place) => place.id));
    const order = Array.isArray(data?.order)
      ? [...new Set(data.order.filter((id) => typeof id === "string" && allowed.has(id)))]
      : [];
    if (!order.length) return null;
    if (plannerModelCache.size >= 12) plannerModelCache.delete(plannerModelCache.keys().next().value);
    plannerModelCache.set(body, order);
    return [...order];
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (plannerModelRequest === request) plannerModelRequest = null;
  }
}
