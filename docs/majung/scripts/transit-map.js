"use strict";

const startedTransitMaps = new WeakSet();
const displayedTransitMaps = new WeakSet();
const liveTransitMaps = new WeakMap();
let transitMapLocation = null;
let transitMapsSdk;
let transitMapsAuthFailed = false;

function transitSampleEmbedUrl(value) {
  try {
    const source = new URL(value);
    const place = source.searchParams.get("pb");
    if (source.origin !== "https://www.google.com" || source.pathname !== "/maps/embed" || !place) return "";
    return "https://www.google.com/maps/embed?" + new URLSearchParams({ pb: place });
  } catch {
    return "";
  }
}

function transitMapFallbackUrl(value) {
  try {
    const url = new URL(value);
    return url.origin === "https://www.google.com" && url.pathname === "/maps/dir/" && !url.username && !url.password &&
      url.searchParams.get("api") === "1" && url.searchParams.has("destination") ? url.href : "";
  } catch {
    return "";
  }
}

function transitInlineMap({ origin, destination, polylines, preview = false, sampleEmbed, label, caption, fallbackUrl,
  liveLocation = false, open = false }) {
  const start = coordinatePair(origin?.point);
  const end = coordinatePair(destination?.point);
  const embed = preview ? transitSampleEmbedUrl(sampleEmbed) : "";
  if (preview ? !embed : !start && !end) return "";
  const tracksLocation = !preview && liveLocation;
  const data = preview ? { preview, embed } : {
    start, end, startLabel: origin?.label, endLabel: destination?.label, liveLocation: tracksLocation,
    polylines: Array.isArray(polylines) ? polylines.filter((path) => typeof path === "string" && path) : [],
  };
  const title = label || t("도보 지도 보기", "Show walking map");
  const pins = !preview && [start && origin?.label && `1. ${origin.label}`, end && destination?.label && `2. ${destination.label}`]
    .filter(Boolean).join(" · ");
  const fallback = transitMapFallbackUrl(fallbackUrl);
  return `<details class="ma-transit-map" data-transit-map="${esc(JSON.stringify(data))}"${tracksLocation ? " data-transit-live-map" : ""}${open ? " open" : ""}>
    <summary>${esc(title)}</summary>
    ${caption ? `<p class="ma-transit-map-caption">${esc(caption)}</p>` : ""}
    <p class="ma-transit-map-status" role="status" data-transit-map-status></p>
    ${pins ? `<p class="ma-transit-map-caption" data-transit-map-pins hidden>${esc(pins)}</p>` : ""}
    ${tracksLocation ? `<p class="ma-transit-map-caption" data-transit-map-live-pin hidden>${esc(t("파란 핀 · 현재 위치", "Blue pin · Your location"))}</p>` : ""}
    ${preview ? "" : `<p class="ma-transit-map-caption" data-transit-map-pins-only hidden>${esc(t("지도에는 위치 핀이 표시돼요. 이동 방법은 화면의 안내에서 확인할 수 있어요.", "The map shows location pins. Follow the written directions for your route."))}</p>`}
    <div class="ma-transit-map-frame" role="region" aria-label="${esc(title)}" hidden></div>
    ${fallback ? `<div data-transit-map-fallback hidden><a class="chip" href="${esc(fallback)}" target="_blank" rel="noopener noreferrer">${esc(t("Google 지도에서 길찾기", "Get directions in Google Maps"))}</a></div>` : ""}
  </details>`;
}

function transitMapFailure(details, preview) {
  const host = details.querySelector(".ma-transit-map-frame");
  const pins = details.querySelector("[data-transit-map-pins]");
  const pinsOnly = details.querySelector("[data-transit-map-pins-only]");
  const fallback = details.querySelector("[data-transit-map-fallback]");
  liveTransitMaps.get(details)?.(null);
  liveTransitMaps.delete(details);
  host.hidden = true;
  host.replaceChildren();
  if (pins) pins.hidden = true;
  if (pinsOnly) pinsOnly.hidden = true;
  if (fallback) fallback.hidden = false;
  details.querySelector("[data-transit-map-status]").textContent = preview
    ? t("시연 지도를 불러오지 못했어요. 화면의 도보 안내를 확인할 수 있어요.", "The sample map did not load. You can follow the written walking directions.")
    : t("앱 안의 지도를 불러오지 못했어요. 지도 앱에서 길찾기를 계속할 수 있어요.", "The map did not load here. You can continue in the Maps app.");
}

function updateTransitMapLocation(point) {
  const location = coordinatePair(point);
  if (!location && !transitMapLocation) return;
  transitMapLocation = location;
  for (const details of document.querySelectorAll("details[data-transit-live-map]")) {
    if (details.open || !transitMapLocation) liveTransitMaps.get(details)?.(transitMapLocation);
  }
}

async function fetchTransitMapConfig() {
  const controller = new AbortController();
  const expiry = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch("/api/maps-config", { cache: "no-store", signal: controller.signal });
    if (!response.ok) throw new Error("Map configuration unavailable");
    const config = await response.json();
    if (typeof config.browserKey !== "string" || !config.browserKey) throw new Error("Map key unavailable");
    return config;
  } finally {
    clearTimeout(expiry);
  }
}

function loadTransitMapsScript(key) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const callback = "majungTransitMapsReady";
    const existingAuthFailure = globalThis.gm_authFailure;
    let finished = false;
    const finish = (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(expiry);
      delete globalThis[callback];
      if (error) {
        script.remove();
        if (globalThis.gm_authFailure === authFailure) globalThis.gm_authFailure = existingAuthFailure;
        reject(error);
      } else resolve();
    };
    const expiry = setTimeout(() => finish(new Error("Map SDK timed out")), 12000);
    globalThis[callback] = () => finish();
    const authFailure = () => {
      transitMapsAuthFailed = true;
      for (const details of document.querySelectorAll(".ma-transit-map[open]")) {
        if (!JSON.parse(details.dataset.transitMap).preview) transitMapFailure(details, false);
      }
      finish(new Error("Map authentication failed"));
      existingAuthFailure?.();
    };
    globalThis.gm_authFailure = authFailure;
    script.async = true;
    script.referrerPolicy = "strict-origin-when-cross-origin";
    script.src = "https://maps.googleapis.com/maps/api/js?" + new URLSearchParams({
      key, loading: "async", callback, auth_referrer_policy: "origin", region: "KR", language: state.lang,
    });
    script.onerror = () => finish(new Error("Map SDK unavailable"));
    document.head.append(script);
  });
}

function loadTransitMaps() {
  if (transitMapsAuthFailed) throw new Error("Map authentication failed");
  if (!transitMapsSdk) {
    transitMapsSdk = (async () => {
      const { browserKey } = await fetchTransitMapConfig();
      if (!globalThis.google?.maps?.importLibrary) await loadTransitMapsScript(browserKey);
      const maps = globalThis.google.maps;
      const [{ Map, Polyline }, { LatLngBounds }, { AdvancedMarkerElement, PinElement }, { encoding }] = await Promise.all([
        maps.importLibrary("maps"), maps.importLibrary("core"), maps.importLibrary("marker"), maps.importLibrary("geometry"),
      ]);
      return { Map, Polyline, LatLngBounds, AdvancedMarkerElement, PinElement, encoding };
    })().catch((error) => {
      transitMapsSdk = undefined;
      throw error;
    });
  }
  return transitMapsSdk;
}

function drawTransitMap(host, config, sdk, livePinLabel) {
  const { Map, Polyline, LatLngBounds, AdvancedMarkerElement, PinElement, encoding } = sdk;
  const point = ([lat, lng]) => ({ lat, lng });
  const map = new Map(host, {
    center: point(config.start || config.end), zoom: 17, maxZoom: 18, mapId: "DEMO_MAP_ID",
    gestureHandling: "cooperative", streetViewControl: false, mapTypeControl: false, fullscreenControl: false,
  });
  const bounds = new LatLngBounds();
  for (const [coordinate, title, glyphText] of [[config.start, config.startLabel, "1"], [config.end, config.endLabel, "2"]]) {
    if (!coordinate) continue;
    const position = point(coordinate);
    const marker = new AdvancedMarkerElement({ map, position, title, zIndex: Number(glyphText) });
    marker.append(new PinElement({ glyphText, scale: 1.12 }));
    bounds.extend(position);
  }
  let drewPath = false;
  for (const path of config.polylines) {
    let points;
    try { points = encoding.decodePath(path); } catch { continue; }
    if (points.length < 2) continue;
    new Polyline({ map, path: points, strokeColor: "#174ea6", strokeOpacity: 0.95, strokeWeight: 5 });
    drewPath = true;
    for (const position of points) bounds.extend(position);
  }
  let locationMarker;
  let followLocation = true;
  const setLocation = (coordinate, pan = true) => {
    livePinLabel.hidden = !coordinate;
    if (!coordinate) {
      if (locationMarker) locationMarker.map = null;
      return;
    }
    const position = point(coordinate);
    if (!locationMarker) {
      locationMarker = new AdvancedMarkerElement({ map, position, title: t("현재 위치", "Your location"), zIndex: 10 });
      locationMarker.append(new PinElement({ glyphText: "•", background: "#1459d9", borderColor: "#fff", glyphColor: "#fff", scale: 1.12 }));
    } else {
      locationMarker.position = position;
      if (!locationMarker.map) locationMarker.map = map;
    }
    const viewport = map.getBounds?.();
    if (pan && followLocation && viewport && !viewport.contains(position)) map.panTo(position);
  };
  if (config.liveLocation) {
    const stopFollowing = () => { followLocation = false; };
    host.addEventListener("pointerdown", stopFollowing, { once: true });
    host.addEventListener("keydown", stopFollowing, { once: true });
    if (transitMapLocation) {
      setLocation(transitMapLocation, false);
      bounds.extend(point(transitMapLocation));
    }
  }
  map.fitBounds(bounds, 34);
  return { drewPath, setLocation };
}

function drawTransitSampleMap(host, embed, title) {
  const frame = document.createElement("iframe");
  frame.title = title;
  frame.referrerPolicy = "no-referrer";
  frame.src = embed;
  host.append(frame);
}

document.addEventListener("toggle", async ({ target: details }) => {
  if (!details.isConnected || !details.matches?.("details[data-transit-map]") || !details.open || startedTransitMaps.has(details)) return;
  const config = JSON.parse(details.dataset.transitMap);
  if (!config.preview && transitMapsAuthFailed) {
    transitMapFailure(details, false);
    return;
  }
  if (displayedTransitMaps.has(details)) {
    liveTransitMaps.get(details)?.(transitMapLocation);
    return;
  }

  startedTransitMaps.add(details);
  const status = details.querySelector("[data-transit-map-status]");
  const host = details.querySelector(".ma-transit-map-frame");
  status.textContent = t("지도를 불러오고 있어요.", "Loading map…");
  try {
    const sdk = config.preview ? null : await loadTransitMaps();
    if (!details.isConnected || !details.open) return;
    if (!config.preview && transitMapsAuthFailed) throw new Error("Map authentication failed");
    host.hidden = false;
    if (config.preview) drawTransitSampleMap(host, config.embed, host.getAttribute("aria-label"));
    else {
      const { drewPath, setLocation } = drawTransitMap(host, config, sdk, details.querySelector("[data-transit-map-live-pin]"));
      if (config.liveLocation) liveTransitMaps.set(details, setLocation);
      if (transitMapsAuthFailed) throw new Error("Map authentication failed");
      details.querySelector("[data-transit-map-pins-only]").hidden = drewPath;
    }
    const pins = details.querySelector("[data-transit-map-pins]");
    const fallback = details.querySelector("[data-transit-map-fallback]");
    if (pins) pins.hidden = false;
    if (fallback) fallback.hidden = true;
    status.textContent = "";
    displayedTransitMaps.add(details);
  } catch {
    if (details.isConnected && details.open) transitMapFailure(details, config.preview);
  } finally {
    startedTransitMaps.delete(details);
  }
}, true);
