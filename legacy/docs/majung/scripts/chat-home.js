"use strict";

function isChatHome() {
  return (ui.page === "home" || ui.page === "assistant") && !itineraryDemo && !globalThis.majungGuidedPreview;
}

// The traveler's own words become the chat bubble when a sentence opens a tool.
let chatToolWords = "";
function takeChatToolWords() {
  const words = chatToolWords;
  chatToolWords = "";
  return words;
}

const chatNameNoise = new Set(["seoul", "서울", "the", "walk", "산책", "near", "in", "at", "of"]);

function chatStopMatches(words, stop) {
  const names = [nameOf(stop), itineraryDestination(stop), ...(places[stop.place]?.[0] || [])]
    .filter(Boolean).map((name) => name.toLocaleLowerCase());
  const tokens = words.split(/[\s,.;:!?·]+/).map((word) => word.replace(/(?:에서|까지|으로|에|로|은|는|을|를)$/u, ""));
  return names.some((name) => name.split(/[\s·]+/).some((part) => part.length >= 2 && !chatNameNoise.has(part) && words.includes(part)) ||
    tokens.some((token) => token.length >= 2 && /\p{Script=Hangul}/u.test(token) && !chatNameNoise.has(token) && name.includes(token)));
}

// “시장 어떻게 가?” and “How do I get to the market?” name a saved stop; the stop is the destination.
function spokenRouteStop(words) {
  if (!/(?:어떻게\s*가|가는\s*(?:길|법|방법)|길\s*(?:좀\s*)?(?:알려|안내)|가려면|how (?:do|can|should) i get (?:to|there)|how to get to|directions? to|the way to|route to|行き方|への道|怎么去|怎麼去|如何去)/u.test(words)) return null;
  const stops = upcomingTransitStops();
  return stops.find((stop) => chatStopMatches(words, stop)) ||
    (/(?:다음\s*일정|거기|next stop|there)/u.test(words) ? stops[0] : null) || null;
}

function chatGuideCommand(words) {
  if (/^(?:탔어요?|내렸어요?|도착했어요?|다음(?:\s*단계)?|i boarded|i['’]?m on(?: the (?:train|bus|subway))?|i got off|i['’]?m (?:here|at the (?:stop|gate|station))|i['’]?ve arrived|i arrived|next(?: step)?)$/u.test(words)) return "next";
  if (/^(?:다시\s*말해\s*줘|다시|repeat|say (?:it|that) again)$/u.test(words)) return "repeat";
  if (/^(?:(?:길\s*)?안내\s*(?:그만|종료|끝)(?:내\s*줘)?|stop (?:the )?(?:guide|guiding|guidance|directions)|end (?:the )?guide)$/u.test(words)) return "stop";
  return "";
}

function requestedChatTool(message) {
  const words = message.trim().replace(/[.!?。！？]+$/, "").toLocaleLowerCase();
  const matches = (ko, en) => words === t(ko, en).toLocaleLowerCase();
  if (activeMobilityGuide()) {
    const command = chatGuideCommand(words);
    if (command) return "chat-guide/" + command;
  }
  const route = [...turns()].reverse().find((row) => row.kind === "chat-mobility" && row.tool === "route");
  if (route && chatMobilityResults.get(route.id)?.stage === "ready" && /^(?:시작|안내\s*시작|시작해\s*줘|start|let['’]?s go)$/u.test(words))
    return "chat-guide/start";
  if (matches("내 주변 날씨", "Weather near me") || /^(?:내 주변|현재 위치)\s*날씨(?:를?\s*알려\s*줘)?$|^(?:what's the weather (?:here|near me)|weather here)$/.test(words)) return "chat-weather";
  if (matches("길찾기", "Find a route") || matches("길 안내 받기", "Get directions") ||
      /^(?:현재 위치 길찾기|다음 일정(?:까지)?\s*길\s*안내(?:해\s*줘)?|directions (?:from here|to (?:my |the )?next stop))$/.test(words)) return "chat-route";
  if (matches("사진 읽기", "Read a photo") || /^(?:카메라\s*열어\s*줘|메뉴판\s*찍기|open (?:the )?camera|scan a menu)$/.test(words)) return "chat-photo";
  const stop = spokenRouteStop(words);
  if (stop) {
    chatToolWords = message.trim();
    return "chat-route/" + encodeURIComponent(stop.id);
  }
  return "";
}

function chatToolbar() {
  if (globalThis.majungJudgeWalk) return globalThis.majungJudgeWalk.toolbar();
  return '<div class="ma-toolbar ma-chat-tools"><button class="ma-trip-pill" type="button" data-action="chat-trip" aria-haspopup="dialog">' +
    icon("case") + '<span>' + esc(pair(pages.mytrip)) + '</span></button>' +
    glyphButton("chat-settings", pair(pages.settings), "sliders") + '</div>';
}

// ——— The “now” card: trip state, next stop, today, weather ———

const chatHour = (time) => time.slice(0, 2) + ":00";

function chatTripDay(day) {
  const { arrival, departure, sampleDates } = state.trip;
  if (sampleDates || !arrival || !departure || day < arrival || day > departure) return "";
  const days = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
  const number = new Intl.NumberFormat(state.lang);
  return chatFill(t("{total}일 중 {n}일째", "Day {n} of {total}"),
    { n: number.format(days(arrival, day) + 1), total: number.format(days(arrival, departure) + 1) });
}

function chatDayPart(time) {
  const hour = Number(time.slice(0, 2));
  return hour < 12 ? t("서울의 아침", "Morning in Seoul") : hour < 18 ? t("서울의 오후", "Afternoon in Seoul")
    : t("서울의 저녁", "Evening in Seoul");
}

function chatStageStrip() {
  // Without saved trip dates the stage is a guess, so the strip stays out of the way.
  if (state.trip.sampleDates) return "";
  return '<ol class="ma-stage-strip" aria-label="' + esc(t("여행 단계", "Trip stage")) + '">' +
    stageNames.map((label, index) => '<li' + (index === state.stage ? ' aria-current="step"' : "") + '>' + esc(pair(label)) + '</li>').join("") + '</ol>';
}

// Central Seoul without GPS: the home card never asks for a location on its own.
function chatWeatherSample(at = currentHour()) {
  const base = chatWeatherTarget();
  const current = cachedWeather(base);
  if (at === base.at) return current;
  const slot = current?.status === "ok" && current.hours?.find((hour) => hour.at === at);
  if (slot) return { ...current, ...slot, hours: [] };
  return cachedWeather({ ...base, at });
}

function chatLoadWeather(times) {
  const base = chatWeatherTarget();
  const wanted = [base.at, ...times].filter((at, index, list) => list.indexOf(at) === index);
  for (const at of wanted) {
    if (at !== base.at && (!cachedWeather(base) || chatWeatherSample(at))) continue;
    const pending = refreshWeather({ ...base, at });
    pending?.then(() => { if (isChatHome() && !studio.busy) render(); });
  }
}

function chatRainAt(date, time) {
  const at = date + "T" + chatHour(time);
  if (at < currentHour()) return null;
  const sample = chatWeatherSample(at);
  return routeRainLikely(sample) ? sample : null;
}

function chatOutdoorRain(day, next) {
  const now = itineraryClock();
  const guided = activeMobilityGuide()?.row.stop;
  return ordered().find((stop) => stop.date === day && stop !== next && stop.id !== guided && isTravelStop(stop) &&
    !hasTransitArrival(stop) && outdoorAfternoon(stop, now) && chatRainAt(stop.date, stop.time) &&
    // Offer the swap only when an indoor stop actually fits before the next booking.
    afternoonChange(stop.id).kind === "itinerary-change");
}

function chatNowCard({ kind, stop }) {
  if (kind === "next" || kind === "menu") {
    const arrived = kind === "menu";
    const place = stop.place === "museum" ? "national" : stop.place;
    const photo = Object.hasOwn(photoCredits, place) ? '<img src="assets/photos/' + esc(place) + '.webp" alt="">' : "";
    const local = places[stop.place]?.[0]?.[0];
    const today = stop.date === itineraryClock().date;
    const when = arrived ? t("도착했어요", "Arrived") :
      [t("다음", "Next"), !today && dateLabel(stop.date), stop.time].filter(Boolean).join(" · ");
    const rain = !arrived && chatRainAt(stop.date, stop.time);
    const glance = !arrived && chatRouteGlance(stop);
    const live = !arrived && activeMobilityGuide();
    const action = arrived ? chatPhotoShortcut(true) +
        button("home-arrival-dismiss/" + stop.id, t("주문 건너뛰기", "Skip ordering"), "ma-chat-skip")
      : live && live.row.stop === stop.id ? button("chat-mobility-focus/" + live.row.id, t("안내 이어보기", "Back to the guide"), "primary", "route")
        : button("chat-route", t("길 안내 받기", "Get directions"), "primary", "route");
    return '<section class="ma-chat-now">' + photo + '<div><small>' + esc(when) +
      (rain ? ' <span class="ma-chat-flag">' + icon("cloud") + esc(t("비 예상", "Rain likely")) + '</span>' : "") +
      '</small><h2 dir="auto">' + esc(nameOf(stop)) + '</h2>' +
      (local && state.lang !== "ko" && local !== nameOf(stop) ? '<span lang="ko">' + esc(local) + '</span>' : "") +
      (glance ? '<p class="ma-chat-glance">' + esc(glance) + '</p>' : "") + action + '</div></section>';
  }
  // The formula shows only once the traveler has entered their own airport times.
  const ownDeparture = ["departTarget", "travelMinutes", "extraMinutes"].some((key) => state[key] !== initial[key]);
  if (!state.trip.sampleDates && state.stage === 3 && ownDeparture) {
    // The formula is on screen so the traveler can check it: airport target − travel − buffer.
    const values = { target: state.departTarget, minutes: state.travelMinutes, buffer: state.extraMinutes };
    const leave = airportDeparture(values);
    const minutes = (n) => travelMinutes(Number(n));
    return '<section class="ma-chat-now ma-chat-depart"><div><small>' + esc(pair(stageNames[3]) + " · " + dateLabel(state.trip.departure)) +
      '</small><h2>' + esc(chatFill(t("공항으로 {time}까지 출발", "Leave for the airport by {time}"),
        { time: (leave.previousDay ? t("전날", "Previous day") + " " : "") + leave.time })) + '</h2>' +
      '<p class="ma-chat-glance">' + esc(values.target + " − " + minutes(values.minutes) + " − " + minutes(values.buffer) + " = " + leave.time) + '</p>' +
      '<p>' + esc(chatFill(t("공항 도착 목표 {target} · 이동 {travel} · 여유 {buffer}", "At the airport by {target} · travel {travel} · buffer {buffer}"),
        { target: values.target, travel: minutes(values.minutes), buffer: minutes(values.buffer) })) + '</p>' +
      '<div class="actions">' + plannerTransferLink("departure", {}, "primary") + button("go/depart", t("시각 바꾸기", "Change times"), "ma-link") + '</div></div></section>';
  }
  if (!state.trip.sampleDates && (state.stage === 1 || state.stage === 3)) {
    const departure = state.stage === 3;
    return '<section class="ma-chat-now"><div><small>' + esc(pair(stageNames[state.stage])) +
      '</small><h2>' + esc(dateLabel(departure ? state.trip.departure : state.trip.arrival)) +
      '</h2>' + plannerTransferLink(departure ? "departure" : "arrival") +
      (departure ? button("go/depart", t("출발 시각 계산", "Calculate departure"), "ma-link") : "") + '</div></section>';
  }
  return "";
}

function chatToday(day, next) {
  const rows = ordered().filter((stop) => stop.date === day && isTravelStop(stop));
  if (!rows.length) return "";
  const items = rows.map((stop) => {
    const rain = stop !== next && !hasTransitArrival(stop) && outdoorAfternoon(stop, itineraryClock()) && chatRainAt(stop.date, stop.time);
    // Every state is a word, so the list reads the same without color.
    const tag = hasTransitArrival(stop) ? t("다녀옴", "Visited") : stop === next ? t("다음", "Next")
      : stop.locked ? t("내 예약", "Your booking") : rain ? t("야외 · 비 예상", "Outdoor · rain likely") : "";
    return '<li' + (stop === next ? ' aria-current="true"' : "") + (hasTransitArrival(stop) ? ' data-done' : "") + '><time>' + esc(stop.time) +
      '</time><span dir="auto">' + esc(nameOf(stop)) + '</span>' + (tag ? '<small>' + esc(tag) + '</small>' : "") + '</li>';
  }).join("");
  return '<section class="ma-chat-today" aria-labelledby="chat-today-heading"><div class="ma-chat-row"><h2 id="chat-today-heading">' +
    esc(t("오늘", "Today")) + '</h2>' + button("go/plan", t("전체 일정", "Full trip"), "ma-link") + '</div><ol>' + items + '</ol></section>';
}

function chatWeatherCard(day, next) {
  const sample = chatWeatherSample();
  if (sample?.status !== "ok") return "";
  const hours = [{ ...sample, at: currentHour() }, ...(sample.hours || []).filter((hour) => hour.at > currentHour())].slice(0, 4);
  const percent = new Intl.NumberFormat(state.lang, { style: "percent" });
  const rainFrom = hours.find((hour) => routeRainLikely({ status: "ok", ...hour }));
  const condition = weatherConditions[sample.condition];
  const summary = [weatherTemperature(sample.temperature), condition && pair(condition),
    rainFrom && chatFill(t("{time}부터 비", "rain from {time}"), { time: rainFrom.at.slice(11, 16) })].filter(Boolean).join(" · ");
  const outdoor = chatOutdoorRain(day, next);
  const source = [sample.source === "kma" ? t("기상청", "KMA") : sample.source === "ecmwf" ? "ECMWF" : "",
    sample.checkedAt && travelTimeLabel(sample.checkedAt, false), t("서울 도심", "Central Seoul")].filter(Boolean).join(" · ");
  return '<section class="ma-chat-weather" aria-label="' + esc(t("날씨", "Weather")) + '"><p>' + icon("cloud") + '<strong>' + esc(summary) + '</strong></p>' +
    '<ol class="ma-chat-hours">' + hours.map((hour) => '<li><time datetime="' + esc(hour.at) + '">' + esc(hour.at.slice(11, 13)) + '</time><span>' +
      (Number.isFinite(hour.rainChance) ? esc(percent.format(hour.rainChance / 100)) : "—") + '</span></li>').join("") + '</ol>' +
    '<small class="ma-travel-source">' + esc(source) + (sample.stale ? " · " + esc(t("지난 예보", "Earlier forecast")) : "") + '</small>' +
    (outdoor ? '<p class="ma-chat-suggest">' + esc(chatFill(t("{time} {place}은 야외예요. 실내로 바꿀까요?", "Your {time} {place} is outdoors. Want an indoor swap?"),
      { time: outdoor.time, place: nameOf(outdoor) })) + '</p>' + button("chat-ask/swap/" + outdoor.id, t("실내로 바꾸기", "Swap indoors"), "chip", "cloud") : "") +
    '</section>';
}

function chatAskLabel(kind, stop) {
  if (kind === "route") return chatFill(t("{place} 어떻게 가?", "How do I get to {place}?"), { place: nameOf(stop) });
  if (kind === "swap") return chatFill(t("{place} 대신 실내로 바꿔줘", "Swap {place} for something indoors"), { place: nameOf(stop) });
  return t("오늘 일정 보여줘", "What's on today?");
}

function chatAsks(context, day) {
  const next = context.kind === "next" ? context.stop : null;
  const outdoor = chatOutdoorRain(day, next);
  const asks = [next && ["route", next], outdoor && ["swap", outdoor],
    ordered().some((stop) => stop.date === day && isTravelStop(stop)) && ["today", null]].filter(Boolean).slice(0, 3);
  if (!asks.length || turns().length > 6) return "";
  return '<div class="ma-chat-asks" aria-label="' + esc(t("이렇게 물어보세요", "Try asking")) + '">' +
    asks.map(([kind, stop]) => button("chat-ask/" + kind + (stop ? "/" + stop.id : ""), chatAskLabel(kind, stop), "chip", "chat")).join("") + '</div>';
}

function chatHomeView() {
  if (globalThis.majungJudgeWalk) return globalThis.majungJudgeWalk.view();
  const context = homeJourneyContext();
  const now = itineraryClock();
  const day = now.date;
  const next = context.kind === "next" ? context.stop : null;
  const todayStops = ordered().filter((stop) => stop.date === day && isTravelStop(stop));
  chatLoadWeather([next, ...todayStops].filter((stop) => stop?.date === day).map((stop) => day + "T" + chatHour(stop.time)));
  const date = dateLabel(day, { weekday: "short", month: "short", day: "numeric" });
  const heading = state.trip.sampleDates || state.stage === 2 ? chatDayPart(now.time) :
    [t("서울 여행을 준비해 볼까요?", "Plan your Seoul escape"), t("서울에 오신 걸 환영해요", "Welcome to Seoul"),
      chatDayPart(now.time), t("서울에서 공항으로", "Airport departure"), t("서울에서 보낸 시간", "Your Seoul memories")][state.stage];
  return '<div class="ma-chat-content">' + chatLiveBar() + '<div class="ma-home-flow ma-chat-intro" data-day="' + esc(day) + '" data-context="' + esc(context.key) +
    '"><div class="ma-chat-cover"><small>' + icon("pin") + esc([t("서울", "Seoul"), date, chatTripDay(day)].filter(Boolean).join(" · ")) +
    '</small><h1>' + esc(heading) + '</h1>' + chatStageStrip() + '</div>' + chatNowCard(context) +
    chatToday(day, next) + chatWeatherCard(day, next) + '</div>' +
    (turns().length || studio.busy ? threadView() :
      '<div class="ma-chat-hello">' + orb("tiny") + '<p>' + esc(t("무엇을 도와드릴까요?", "How can I help?")) + '</p></div>') +
    '<div class="ma-chat-choices" aria-label="' + esc(t("바로 가기", "Quick tools")) + '">' +
    (context.kind === "next" && !turns().length ? "" : button("chat-route", t("길찾기", "Find a route"), "chip", "route")) +
    button("chat-weather", t("내 주변 날씨", "Weather near me"), "chip", "cloud") +
    (context.kind === "menu" && !turns().length ? "" : chatPhotoShortcut()) +
    '</div>' + chatAsks(context, day) + '</div>';
}

// A suggested question is sent as the traveler's words and answered by the same rules as typing it.
async function chatAsk(kind, id) {
  const stop = id && getItem(state.itinerary, id);
  if (kind === "today") {
    // Answered by rule in every language, so the chip works without the model.
    turn("user", "text", { text: chatAskLabel("today") });
    return postChatReply(itineraryToday());
  }
  if (!stop) return;
  if (kind === "route") {
    chatToolWords = chatAskLabel("route", stop);
    return dispatch("chat-route/" + encodeURIComponent(stop.id));
  }
  if (kind !== "swap" || plannerJourney.blockStaleWrite(t("실내로 바꾸기", "Swap indoors"))) return;
  const result = await withPlannerWriteLock(() => {
    const conflict = plannerStorageConflict();
    if (conflict) return { ok: false, message: conflict };
    turn("user", "text", { text: chatAskLabel("swap", stop) });
    postChatReply(afternoonChange(stop.id, "forecast"));
    return { ok: true };
  });
  if (!result.ok) notify(result.message);
}

function chatHomeAction(action) {
  if (action.startsWith("chat-ask/")) {
    const [, kind, id = ""] = action.split("/");
    chatAsk(kind, id);
    return true;
  }
  if (action === "chat-trip") {
    const links = ["plan", "wallet", "saved", "journal", "trip", "explore"];
    dialog(pair(pages.mytrip), '<div class="ma-chat-sheet">' +
      (state.trip.sampleDates ? "" : '<p>' + esc(tripDates()) + '</p>') +
      '<div class="ma-chat-sheet-grid">' + links.map((key) => linkPage(key, "chip")).join("") +
      '</div>' + plannerEntry("today") + plannerEntry("trip") +
      button("travel-context/open", t("상황별 질문·한국어", "Suggested questions & Korean"), "chip", "chat") +
      button("all", t("여행 도구", "Travel tools"), "chip", "grid") + '</div>', "chat-trip");
    return true;
  }
  if (action === "chat-settings") {
    dialog(pair(pages.settings), '<div class="ma-chat-sheet">' + languageField() +
      button("accessibility", t("글자·대비", "Text & contrast"), "chip", "sliders") +
      appearanceOptions() + button("go/settings", t("전체 설정", "All settings"), "chip", "sliders") + '</div>', "chat-settings");
    return true;
  }
  return false;
}
