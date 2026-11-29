"use strict";

// Airport transfers are independent of sightseeing stops. Keep choices per city and leg.
const plannerJourney = (() => {
  const airports = {
    icn: ["인천국제공항", "Incheon International Airport", /인천(?:국제)?공항|인천발|incheon(?: international)? airport|\bICN\b/i],
    gmp: ["김포국제공항", "Gimpo International Airport", /김포(?:국제)?공항|김포발|gimpo(?: international)? airport|\bGMP\b/i],
    pus: ["김해국제공항", "Gimhae International Airport", /김해(?:국제)?공항|gimhae(?: international)? airport|\bPUS\b/i],
    cju: ["제주국제공항", "Jeju International Airport", /제주(?:국제)?공항|jeju(?: international)? airport|\bCJU\b/i],
  };
  const localAirports = { seoul: ["icn", "gmp"], busan: ["pus"], jeju: ["cju"] };
  const areas = {
    seoul: {
      station: ["서울역", "Seoul Station", /서울역|seoul station/i],
      hongdae: ["홍대입구역", "Hongik Univ. Station", /홍대|hongdae|hongik/i],
      myeongdong: ["명동", "Myeongdong", /명동|myeong-?dong/i],
    },
    busan: {
      station: ["부산역", "Busan Station", /부산역|busan station/i],
      haeundae: ["해운대", "Haeundae", /해운대|haeundae/i],
    },
    jeju: {
      cityhall: ["제주시청", "Jeju City Hall", /제주시청|jeju city hall/i],
      seogwipo: ["서귀포", "Seogwipo", /서귀포|seogwipo/i],
    },
  };
  function region(value) {
    if (/부산|해운대|광안리|busan|haeundae|gwangalli/i.test(value)) return "busan";
    if (/제주|서귀포|jeju|seogwipo/i.test(value)) return "jeju";
    if (/서울|명동|홍대|seoul|myeong-?dong|hongdae/i.test(value)) return "seoul";
    return "";
  }
  const params = () => new URLSearchParams(location.hash.split("?")[1]);
  const direction = () => params().get("journey") === "departure" ? "departure" : "arrival";
  function city() {
    return (typeof plannerPreferences !== "undefined" && region(plannerPreferences.city)) || region(params().get("city")) ||
      region(state.trip.city) || region(state.trip.hotel) || region(state.trip.name) || "seoul";
  }
  function mentionedAirports(text) {
    return Object.keys(airports).filter(id => airports[id][2].test(text || ""));
  }
  function requestedAirport(text, leg, ids) {
    if (ids.length <= 1) return ids[0];
    if (/또는|혹은|아니면|공항(?:이나|과)|\bor\b|\//i.test(text)) return "";
    const matching = ids.filter(id => {
      const match = airports[id][2].exec(text);
      if (!match) return false;
      const before = text.slice(0, match.index), after = text.slice(match.index + match[0].length);
      return leg === "departure" ? /^\s*(?:으로|까지|행)/.test(after) || /\bto\s*$/i.test(before) :
        /^\s*(?:에서|에\s*도착)/.test(after) || /\bfrom\s*$/i.test(before);
    });
    // If the request still names competing airports, show the airport choices.
    return matching.length === 1 ? matching[0] : "";
  }
  function localPlace(text, cityId, outbound, explicitOnly = false) {
    const matches = [];
    if (outbound) {
      const lastStop = /마지막\s*(?:일정|방문지|경유지|장소)에서|\bfrom (?:my |our |the )?last (?:stop|visit|place)\b/i.exec(text);
      if (lastStop) matches.push({ place: "stop", atStop: true, index: lastStop.index });
    }
    const atEndpoint = (before, after) => outbound ?
      /^에서/.test(after) || /\bfrom\s*$/i.test(before) :
      /^(?:으로|로|까지)/.test(after) || /\bto\s*$/i.test(before);
    // A station or district can be part of the full name on the hotel booking.
    const hotel = state.trip.hotel?.trim();
    const start = hotel ? text.toLowerCase().lastIndexOf(hotel.toLowerCase()) : -1;
    if (start >= 0) {
      const end = start + hotel.length;
      if (atEndpoint(text.slice(0, start), text.slice(end)))
        matches.push({ place: "hotel", atStop: true, index: end - 1 });
    }
    for (const [id, [, , pattern]] of Object.entries(areas[cityId])) {
      for (const found of text.matchAll(new RegExp(pattern.source, "gi"))) {
        const before = text.slice(0, found.index);
        const after = text.slice(found.index + found[0].length);
        const atStop = atEndpoint(before, after.replace(/^(?:입구역|역)/, ""));
        const hotelMention = /^\s*(?:숙소|호텔|hotel|accommodation)/i.test(after) || /\bhotel (?:in|near)\s*$/i.test(before);
        const atHotel = hotelMention && hotel && (pattern.test(hotel) ||
          (typeof plannerLanguageAreas !== "undefined" && plannerLanguageAreas.some(([alias, area]) => pattern.test(area) && alias.test(hotel))));
        if (explicitOnly && !atStop && !atHotel) continue;
        matches.push({ place: atHotel ? "hotel" : id, atStop, index: found.index });
      }
    }
    // Later explicit endpoints take precedence over places mentioned as background.
    matches.sort((a, b) => Number(b.atStop) - Number(a.atStop) || b.index - a.index);
    if (matches.length) return matches[0].place;
    if (outbound && /(?:숙소|호텔)에서|\b(?:leave|leaving|from) (?:my |our |the )?(?:hotel|accommodation)\b/i.test(text)) return "hotel";
    return state.trip.hotel && /숙소|호텔|hotel|accommodation/i.test(text) ? "hotel" : "";
  }
  function arrivalHotel(text) {
    // Only take a name the traveler labels explicitly. Other descriptions can be entered on the card.
    const match = text.match(/\b(?:my|our|the)\s+(?:hotel|accommodation)\b\s*(?:[,：:]\s*|(?:is\s+)?(?:called|named)\s+)["“]?([^,;!?：。\n”"]+)/i);
    if (!match) return "";
    // A second sentence can ask about sightseeing. Keep punctuation within names such as “St. James”.
    const name = match[1].split(/(?<!\b(?:St|Mt|No|Univ))\.\s+|\s+(?:and\s+)?then\s+/i, 1)[0].trim().replace(/\.$/, "").trim();
    if (!name || name.length > 120 || /^(?:please|thanks?|can|could|would|how|when|where|which|if|near|next|by|in|at|on|after|before|and|but|not|I|we)\b/i.test(name)) return "";
    return name;
  }
  function requestedAccess(text) {
    if (/(?:don['’]t|do not|no longer) need (?:a )?step[- ]free|계단(?:을)?\s*(?:써도|이용해도)\s*(?:돼|괜찮)/i.test(text)) return "any";
    if (/step[- ]free|without (?:any )?(?:steps|stairs)|wheelchair[- ]accessible|계단\s*(?:없이|없는|피해)|무단차|階段(?:を使わず|なし|のない)|段差のない|バリアフリー|[无無]障[碍礙]|不走[楼樓]梯/i.test(text)) return "stepfree";
    return "";
  }
  function asksWhenToLeave(text) {
    return /\b(?:when|what time) (?:should|must|can|do) (?:I|we) (?:leave|depart|head out)\b/i.test(text) ||
      /(?:언제|몇\s*시).{0,15}(?:출발|나가|떠나)|(?:何時|いつ).{0,12}(?:出発|出れば|出たら|出る)|[几幾][点點].{0,12}(?:出[发發]|[离離][开開])/.test(text);
  }
  function flightClock(text, leg) {
    text = text.normalize("NFKC");
    const times = text.matchAll(/(오전|오후|아침|저녁|밤)?\s*(?<![\d:])(\d{1,2})(?:\s*시(?:\s*(\d{1,2})분)?|:(\d{2})(?![\d:]))/g);
    for (const match of times) {
      const before = text.slice(0, match.index).trimEnd();
      const after = text.slice(match.index + match[0].length);
      const flightNamed = /(?:비행기|항공편|귀국편|출국편|입국편)(?:\s*(?:출발|도착)(?:\s*시각)?)?[은는이가]?\s*$/.test(before) ||
        /^에?\s*(?:(?:출발|도착|타는)\s*)?(?:비행기|항공편|인천발|김포발)/.test(after);
      const landsAtAirport = leg === "arrival" && /공항에?$/.test(before) && /^에?\s*도착/.test(after);
      const askingTime = /^\s*(?:인가|인지|일까|아니|(?:야|예요|에요|에\s*(?:출발|도착)(?:해|하나요))?\s*[?？]|(?:가|이)?\s*맞(?:아|나|죠))/.test(after);
      if ((!flightNamed && !landsAtAirport) || askingTime) continue;
      const [, period, hourText, spokenMinute, ticketMinute] = match;
      if (ticketMinute !== undefined && plannerTicketClockUnclear(before, after)) continue;
      const rawHour = Number(hourText), minute = Number(ticketMinute ?? spokenMinute ?? 0);
      const is24Hour = ticketMinute !== undefined && hourText.length === 2;
      if (minute > 59 || rawHour > 23 || (period ? rawHour < 1 || rawHour > 12 : !is24Hour && rawHour >= 1 && rawHour <= 12)) continue;
      let hour = rawHour;
      if (period) {
        const afternoon = /오후|저녁|밤/.test(period) && !(period === "밤" && rawHour === 12);
        hour = rawHour % 12 + (afternoon ? 12 : 0);
      }
      return [hour, minute].map(n => String(n).padStart(2, "0")).join(":");
    }
    const spoken = text.match(/\b(?:my|our|the) flight (arrives|lands|departs|leaves|is) (?:(?:today|tomorrow|tonight) )?(?:at )?(\d{1,2})(?::(\d{2}))?(?:\s*([ap])\.?m\b)?(?![\w:])/i);
    if (spoken) {
      const [, verb, hourText, minuteText, period] = spoken;
      const after = text.slice(spoken.index + spoken[0].length);
      if (/^\s*(?:[?？]|,\s*(?:right|correct)\b|\bor\b)/i.test(after) ||
          (minuteText !== undefined && plannerTicketClockUnclear("", after))) return "";
      const correctLeg = /^is$/i.test(verb) || (/^(?:arrives|lands)$/i.test(verb) === (leg === "arrival"));
      const hour = Number(hourText), minute = Number(minuteText || 0);
      const validHour = period ? hour >= 1 && hour <= 12 : hourText.length === 2 && minuteText !== undefined && hour < 24;
      if (correctLeg && validHour && minute < 60) {
        const localHour = period ? hour % 12 + (/p/i.test(period) ? 12 : 0) : hour;
        return [localHour, minute].map(n => String(n).padStart(2, "0")).join(":");
      }
    }
    return "";
  }
  function journeyDate() {
    const query = params(), date = query.get("start");
    return query.get("journey") && query.get("scope") === "request" &&
      /^\d{4}-\d{2}-\d{2}$/.test(date) && query.get("end") === date ? date : "";
  }
  function requestedVisitDates(cityId) {
    const period = state.conversation?.findLast(row => {
      const p = row.params;
      return ["planner-link", "chat-plan"].includes(row.kind) && p?.scope === "request" && !p.journey && p.start < p.end;
    })?.params;
    if (period && !period.fromArrival && (!period.city || period.city === cityId) && period.end >= itineraryClock().date) {
      return t("요청한 관광 기간", "Requested dates") + " · " + period.start + " – " + period.end;
    }
    return "";
  }
  function choicesForDate(leg, date) {
    return date && date !== state.trip[leg] ? state.trip.datedJourneyChoices?.[date] : state.trip.journeyChoices;
  }
  function settings(leg, cityId, date) {
    return choicesForDate(leg, date)?.[cityId]?.[leg] || {};
  }
  function arrivalAirportName() {
    const cityId = city();
    const registered = mentionedAirports(state.trip.arrivalAirport);
    const airport = settings("arrival", cityId, state.trip.arrival).airport || (registered.length === 1 ? registered[0] : "");
    return localAirports[cityId].includes(airport) ? t(...airports[airport].slice(0, 2)) : "";
  }
  function tripForPreview(trip, cityId) {
    const date = journeyDate(), leg = direction();
    if (!date || date === state.trip[leg]) return trip;
    const selection = settings(leg, cityId, date);
    return { ...trip, [leg]: date, [leg + "Time"]: selection.clock || "",
      [leg + "Airport"]: selection.airport || "", [leg + "Flight"]: "", flight: "",
      journeyChoices: { [cityId]: { [leg]: selection } } };
  }
  function blockStaleWrite(title = t("공항 이동 계획", "Airport transfer plan")) {
    const message = plannerStorageConflict();
    if (!message) return false;
    dialog(title, "<p>" + esc(message) +
      '</p><button type="button" class="primary" data-journey-reload autofocus>' +
      esc(t("새로고침", "Refresh")) + "</button>", "journey-conflict");
    return true;
  }
  function save(leg, cityId, patch, date) {
    if (blockStaleWrite()) return false;
    if (!Object.keys(patch).length) return true;
    const group = choicesForDate(leg, date);
    const legs = group?.[cityId];
    const updated = { ...group, [cityId]: { ...legs, [leg]: { ...legs?.[leg], ...patch } } };
    const dated = date && date !== state.trip[leg];
    const key = dated ? "datedJourneyChoices" : "journeyChoices";
    const previous = state.trip[key];
    state.trip[key] = dated ? { ...previous, [date]: updated } : updated;
    if (persist()) return true;
    if (previous === undefined) delete state.trip[key];
    else state.trip[key] = previous;
    return false;
  }
  function placesFor(leg, cityId, departure = state.trip.departure) {
    const options = {};
    const hotel = state.trip.hotel?.trim();
    if (hotel && (!region(hotel) || region(hotel) === cityId)) options.hotel = hotel;
    if (leg === "departure") {
      const last = state.itinerary.filter(s => s.date === departure && (s.name || s.place))
        .sort((a, b) => String(b.time).localeCompare(String(a.time)))[0];
      if (last) {
        const known = typeof plannerRegional !== "undefined" && plannerRegional[last.place];
        const stopName = known && !last.name ? pair(known.names) : nameOf(last);
        const stopCity = known?.city || (typeof directory !== "undefined" && directory[last.place] ? "seoul" : region(stopName));
        if (!stopCity || stopCity === cityId) options.stop = stopName;
      }
    }
    for (const [key, words] of Object.entries(areas[cityId])) options[key] = t(words[0], words[1]);
    return options;
  }
  function previewOrigin(cityId, departure) {
    const session = typeof plannerSession !== "undefined" && plannerSession;
    const days = session?.preview?.days;
    if (session?.input?.city !== cityId || !days?.some(day => day.date === departure)) return null;
    const day = days.findLast(day => day.date <= departure && day.stops.length);
    if (!day) return null;
    const id = day.stops.at(-1).id;
    const name = visitName(id, cityId);
    return name ? { key: "visit-" + id, name, date: day.date } : null;
  }
  function visitName(id, cityId) {
    const names = cityId === "seoul" ? directory[id]?.names :
      plannerRegional[id]?.city === cityId && plannerRegional[id].names;
    return names ? t(...names) : "";
  }
  function originSignature(preview, savedStop) {
    return JSON.stringify([preview?.key, preview?.date, savedStop]);
  }
  function choices(label, key, options, selected) {
    return '<fieldset class="planner-group"><legend>' + esc(label) + '</legend><div class="choices">' +
      Object.entries(options).map(([id, name]) => '<button class="chip' + (id === selected ? ' active' : '') + '" type="button" data-journey="' +
        key + '" data-choice="' + id + '" aria-pressed="' + (id === selected) + '">' +
        esc(name) + '</button>').join("") + '</div></fieldset>';
  }
  function panelHtml() {
    const leg = direction(), arrival = leg === "arrival", cityId = city();
    const firstDay = params().get("pickDay");
    if (firstDay && plannerValidDate(firstDay)) {
      const nextDay = plannerDayOffset(firstDay, 1);
      return '<section class="panel planner-journey" id="planner-journey"><h2>' +
        esc(arrival ? t("입국 · 숙소로", "Arrival · to accommodation") : t("귀국 · 공항으로", "Departure · to airport")) + '</h2>' +
        choices(t("항공권에 적힌 날짜를 선택하세요.", "Choose the date on your ticket."), "date",
          { [firstDay]: firstDay, [nextDay]: nextDay }, "") + '</section>';
    }
    const trip = tripForPreview(state.trip, cityId);
    const selection = settings(leg, cityId, journeyDate());
    const access = selection.access || (state.stepfree ? "stepfree" : "any");
    const stepfree = access === "stepfree";
    const registered = mentionedAirports(trip[leg + "Airport"]);
    const candidates = (params().get("pickAirport") || "").split(",").filter(id => Object.hasOwn(airports, id));
    const airport = candidates.length ? "" : selection.airport ?? (registered.length === 1 && localAirports[cityId].includes(registered[0]) ? registered[0] : "");
    const options = placesFor(leg, cityId, trip.departure);
    if (selection.namedHotel) options.namedHotel = selection.namedHotel;
    const preview = !arrival && previewOrigin(cityId, trip.departure);
    if (preview) options[preview.key] = preview.name;
    if (!arrival && selection.place?.startsWith("visit-")) {
      const chosen = visitName(selection.place.slice(6), cityId);
      if (chosen) options[selection.place] = chosen;
    }
    const wantsHotel = !arrival && selection.place === "hotel";
    const endpoint = Object.hasOwn(options, selection.place) ? selection.place :
      selection.place === "stop" ? "" :
      wantsHotel ? (options.namedHotel ? "namedHotel" : "") :
      options.hotel ? "hotel" : options.stop ? "stop" : preview && preview.date === trip.departure ? preview.key : "";
    const place = options[endpoint];
    const hotelEndpoint = endpoint === "hotel" || endpoint === "namedHotel";
    const airportName = airport && airports[airport] ? t(...airports[airport].slice(0, 2)) : "";
    const mode = selection.mode || (cityId === "seoul" ? "rail" : "taxi");
    const rail = mode === "rail";
    const directions = { arrival: t("입국 · 숙소로", "Arrival · to accommodation"),
      departure: t("귀국 · 공항으로", "Departure · to airport") };
    const transit = { rail: t("철도", "Rail"), taxi: t("택시", "Taxi") };
    const airportOptions = {};
    for (const id of new Set([...localAirports[cityId], ...candidates, airport])) {
      if (airports[id]) airportOptions[id] = t(airports[id][0], airports[id][1]);
    }
    const placeOptions = { ...options };
    if (options.hotel) placeOptions.hotel = t("숙소", "Hotel") + " · " + options.hotel;
    if (options.stop) placeOptions.stop = [t("마지막 일정", "Last stop"), trip.departure, options.stop].join(" · ");
    const previewTitle = t("마지막 추천 장소", "Last suggested stop");
    if (preview) placeOptions[preview.key] = [previewTitle, preview.date, preview.name].join(" · ");
    const requestDay = journeyDate();
    const visitDates = requestDay ? "" : requestedVisitDates(cityId);
    const sampleDay = trip.sampleDates && !requestDay;
    const demo = typeof itineraryDemo !== "undefined" && itineraryDemo;
    const showDay = trip[leg] && (!sampleDay || demo || !visitDates);
    const legLabel = arrival ? t("입국일", "Arrival") : t("귀국일", "Departure");
    const day = showDay ? [legLabel, sampleDay && t("예시 날짜", "Sample dates"), trip[leg]].filter(Boolean).join(" · ") : "";
    const clock = selection.clock || trip[leg + "Time"];
    const flight = trip[leg + "Flight"] || trip.flight;
    const metadata = [day, clock ? t("한국 시각", "Korea time") + " " + clock : "",
      flight ? t("등록 편명", "Saved flight number") + " " + flight : ""].filter(Boolean);
    const airportLabel = airportName || t("공항 선택", "Select airport");
    const placeLabel = place || (wantsHotel ? t("숙소", "Hotel") : arrival ? t("도착지 선택", "Select destination") : t("출발지 선택", "Select origin"));
    let routeSteps = [airportLabel, placeLabel];
    let detail = "";
    let link = "";
    if (airportName && place && !localAirports[cityId].includes(airport)) {
      detail = t("다른 지역의 공항입니다. 도시 간 이동 구간과 연결편을 확인하세요.", "This airport serves another region. Check the intercity leg and the onward connection.");
    } else if (airportName && place && !stepfree) {
      const seoulRail = cityId === "seoul" && ["icn", "gmp"].includes(airport);
      if (!hotelEndpoint && rail && seoulRail) {
        const hub = areas.seoul.hongdae[2].test(place) ? t("홍대입구역", "Hongik Univ. Station") : t("서울역", "Seoul Station");
        routeSteps = [airportLabel, t("공항철도 일반열차", "AREX all-stop train"), hub];
        if (place !== hub) routeSteps.push(place);
        detail = t("일반열차 시간표와 역에서 숙소·경유지까지의 이동을 확인하세요.", "Check the all-stop timetable and the connection between the station and your local stop.");
        link = external("journey-rail", "https://www.arex.or.kr/", t("공항철도 시간표", "AREX timetable"));
      } else if (!hotelEndpoint) {
        routeSteps.splice(1, 0, transit[mode]);
        detail = rail ? t("이 구간의 철도 연결과 환승은 미확인입니다.", "Rail connections and transfers for this leg are unverified.") :
          t("택시 승차 위치와 예상 요금을 출발 전에 확인하세요.", "Check the pickup point and fare estimate before leaving.");
      }
      const from = arrival ? airportLabel : place, to = arrival ? place : airportLabel;
      const mapParams = new URLSearchParams({ api: "1", origin: from, destination: to, travelmode: rail ? "transit" : "driving" });
      const mapLabel = hotelEndpoint ? t("구글 지도에서 경로 확인", "Check route in Google Maps") : t("지도에서 구간 확인", "Check this leg on the map");
      link += external("journey-map", "https://www.google.com/maps/dir/?" + mapParams, mapLabel);
    } else if (!airportName || !place) {
      detail = !airportName ? t("항공권에 적힌 공항을 선택하세요.", "Choose the airport on your ticket.") :
        t("숙소나 경유할 지역을 선택하세요.", "Choose your accommodation or a local stop.");
    }
    if (stepfree) link = '<a href="#access">' + esc(t("계단 없는 동선 확인", "Check the step-free route")) + '</a>';
    if (!arrival) routeSteps.reverse();
    const airportChoices = choices(arrival ? t("도착 공항", "Arrival airport") : t("귀국편 출발 공항", "Departure airport"), "airport", airportOptions, airport);
    const hotelForm = arrival || wantsHotel || endpoint === "namedHotel" ? '<form class="fields" data-journey-hotel><label>' + esc(t("숙소 이름·주소", "Hotel name or address")) +
      '<input name="hotel" type="text" maxlength="120" required value="' + esc(endpoint === "namedHotel" ? place : "") +
      '"></label><button type="submit" class="chip">' + esc(t("확인", "Confirm")) + '</button></form>' : "";
    const placeChoices = choices(arrival ? t("도착지", "Destination") : t("출발지", "Origin"), "place", placeOptions, endpoint) + hotelForm;
    const firstChoice = !airportName ? airportChoices : !place ? placeChoices : "";
    const controls = (firstChoice !== airportChoices ? airportChoices : "") + (firstChoice !== placeChoices ? placeChoices : "") +
      choices(t("이동 수단", "Transport"), "mode", cityId === "jeju" ? { taxi: transit.taxi } : transit, mode) +
      choices(t("이동 조건", "Access"), "access", { any: t("미선택", "Any"), stepfree: t("계단 없이", "Step-free") }, access);
    const late = arrival && clock && (clock >= "22:00" || clock < "05:00");
    let advice = "";
    if (late) {
      advice = t("늦은 도착이에요. 입국·수하물 수령 후에도 탈 수 있는 막차인지 확인하세요.", "Late arrival. Check the last service after immigration and baggage claim.");
    } else if (!arrival) {
      advice = params().get("leaveTime") === "1" ?
        t("공항에 몇 시까지 도착하고 싶은지, 거기까지 몇 분 걸리는지 알려주면 출발 시각을 계산해요.",
          "Tell me when you want to reach the airport and how many minutes the trip takes so I can calculate when to leave.") :
        t("탑승권의 터미널과 수속 마감을 기준으로 출발 시각을 정하세요.", "Plan your departure around the terminal and check-in deadline on your ticket.");
    }
    const previewTag = originSignature(preview, options.stop);
    return '<section class="panel planner-journey" id="planner-journey" data-preview-origin="' + esc(previewTag) + '"><h2>' +
      esc(t("공항 이동 계획", "Airport transfer plan")) + '</h2>' + choices(t("이동 방향", "Direction"), "leg", directions, leg) +
      '<div aria-live="polite"><h3>' + esc(routeSteps.join(" → ")) + '</h3>' +
      (metadata.length ? '<p>' + esc(metadata.join(" · ")) + '</p>' : '') +
      (visitDates ? '<p>' + esc(visitDates) + '</p>' : '') +
      (preview && endpoint === preview.key ? '<small>' + esc(previewTitle + " · " + preview.date) + '</small>' : "") +
      (detail ? '<p>' + esc(detail) + '</p>' : '') +
      (stepfree ? '<p><strong>' + esc(t("무단차 경로 확인 필요", "Step-free route unverified")) + '</strong></p><p>' +
        esc(t("직원에게 물어보기", "Ask staff")) + '</p><p lang="ko">계단 없이 목적지까지 갈 수 있나요? 이용할 수 있는 엘리베이터는 어디에 있나요?</p>' : "") +
      (advice ? '<p>' + esc(advice) + '</p>' : "") + '<small>' +
      esc(t("소요시간·시간표·요금 미확인", "Travel time, timetable and fare unverified")) +
      '</small></div>' + firstChoice + '<details><summary>' +
      esc(t("이동 계획 조정", "Adjust transfer")) + '</summary>' + controls +
      '</details><div class="actions">' + link + '</div></section>';
  }
  function legText(request) {
    // A prior leg can be background: “입국은 인천이었고 귀국은 서울역에서 김포공항으로”.
    const clauses = request.split(/(?=(?:귀국|입국|출국)(?:편)?[은는]|\b(?:for (?:my |the )?return|but now)\b)/i);
    const lastClause = clauses.at(-1);
    return mentionedAirports(lastClause).length ? lastClause : request;
  }
  function handle(q, beforeOpen, original = q) {
    const text = legText(String(q || "").trim());
    if (!/공항|인천발|김포발|입국|귀국|출국|airport|\b(?:ICN|GMP|PUS|CJU)\b|\b(?:my|our) flight (?:lands|arrives|home)\b/i.test(text)) return false;
    // An airport mentioned as background in a sightseeing request is not a transfer request.
    if (/둘러보|관광.*추천|여행\s*일정.*(?:짜|추천)|sightseeing itinerary/i.test(text)) return false;
    const outbound = /공항\s*(?:으로|까지|에?\s*가|언제|몇\s*시)|(?:숙소|서울역|호텔|경유지)(?:에서|\s*→).{0,15}공항|인천발|김포발|(?:to|for) (?:the |incheon |gimpo |jeju |gimhae )?(?:international )?airport|to (?:ICN|GMP|PUS|CJU)\b|flight home/i.test(text) ||
      /공항(?:에(?:는)?|엔)\s*(?:언제|몇\s*시)(?:까지|쯤|에)?\s*(?:가야|도착해야|출발해야|(?:가|도착하|출발하)면\s*(?:돼|되|될))/.test(text) ||
      /귀국|출국|체크아웃/.test(text) && /이동|공항|택시|철도|출발/.test(text);
    const inbound = /공항.{0,28}(?:숙소|호텔|명동|홍대|서울역|부산역|해운대|제주시청|서귀포)|(?:숙소|호텔).{0,8}(?:까지|로|가는)|from (?:the |incheon |gimpo |jeju |gimhae )?(?:airport|ICN|GMP|PUS|CJU).{0,22}\bto\b|to (?:my |the |our )?(?:hotel|accommodation)/i.test(text);
    if (!outbound && !inbound) return false;
    const requestParams = prepareLeg(text, original, outbound ? "departure" : "arrival");
    if (!requestParams) return true;
    if (typeof plannerPreferences !== "undefined") plannerPreferences.city = requestParams.city;
    if (beforeOpen) beforeOpen(requestParams);
    else if (requestParams.pickDay) recordPlannerJourney(original, requestParams);
    route("planner", requestParams);
    return true;
  }
  // The conversation can offer the transfer and sightseeing links without opening either one yet.
  function prepareArrival(q, cityHint) {
    return prepareLeg(String(q), q, "arrival", cityHint || "", true);
  }
  function prepareLeg(text, original, leg, cityHint = "", mixed = false, selectedDate = "") {
    const outbound = leg === "departure";
    let ids = mentionedAirports(text);
    if (mixed && typeof plannerLanguageAirportNames === "function") {
      ids = mentionedAirports([text, ...plannerLanguageAirportNames(text)].join(" "));
    }
    const code = requestedAirport(text, leg, ids);
    const namedHotel = !outbound && arrivalHotel(String(original));
    const cityId = region(namedHotel) || region(cityHint) || region(text) || (code === "pus" ? "busan" : code === "cju" ? "jeju" : "") ||
      (typeof ui !== "undefined" && ui.page !== "planner" && region(state.trip.hotel)) || city();
    const patch = {};
    if (code) patch.airport = code;
    if (namedHotel) {
      patch.namedHotel = namedHotel;
      patch.place = "namedHotel";
    } else {
      const place = localPlace(text, cityId, outbound, mixed);
      if (place) patch.place = place;
    }
    if (/택시|taxi/i.test(text)) patch.mode = "taxi";
    else if (cityId !== "jeju" && /철도|전철|지하철|train|rail/i.test(text)) patch.mode = "rail";
    const clock = flightClock(text, leg);
    if (clock) patch.clock = clock;
    const dateWords = String(original);
    const access = requestedAccess(dateWords);
    if (access) patch.access = access;
    const today = /오늘|\btoday\b|今日|今天/i.test(dateWords);
    const tomorrow = /내일|\btomorrow\b|明日|明天/i.test(dateWords);
    const alternatives = /오늘\s*(?:이나|또는|혹은|아니면)\s*내일|내일\s*(?:이나|또는|혹은|아니면)\s*오늘|\b(?:today or tomorrow|tomorrow or today)\b|(?:今日|明日)\s*(?:か|または|又は)\s*(?:今日|明日)|(?:今天|明天)\s*(?:或(?:者)?|[还還]是)\s*(?:今天|明天)/i;
    if (!selectedDate && today && tomorrow && alternatives.test(dateWords)) {
      if (blockStaleWrite()) return null;
      return { scope: "trip", journey: leg, city: cityId, pickDay: itineraryClock().date };
    }
    let date = selectedDate;
    if (!date && today !== tomorrow) {
      const base = itineraryClock().date;
      date = tomorrow ? plannerDayOffset(base, 1) : base;
    } else if (!date && !today && !/\d{1,2}\s*(?:월|일)|\d{4}-\d{2}-\d{2}/.test(dateWords) &&
        direction() === leg && params().get("city") === cityId) {
      date = journeyDate();
    }
    if (!save(leg, cityId, patch, date)) return null;
    const period = date ? { scope: "request", start: date, end: date, basis: date } : { scope: "trip" };
    const result = { ...period, journey: leg, city: cityId };
    if (outbound && asksWhenToLeave(dateWords)) result.leaveTime = "1";
    if (ids.length > 1 && !code) result.pickAirport = ids.join(",");
    return result;
  }
  document.addEventListener("submit", event => {
    const form = event.target;
    if (!form.matches("#planner-journey form[data-journey-hotel]")) return;
    event.preventDefault();
    const input = form.elements.hotel, name = input.value.trim();
    if (!name) {
      input.value = "";
      input.reportValidity();
      return;
    }
    if (!save(direction(), city(), { place: "namedHotel", namedHotel: name }, journeyDate())) return;
    form.closest("#planner-journey").outerHTML = panelHtml();
    const nextPanel = document.getElementById("planner-journey");
    (nextPanel.querySelector('[data-external="journey-map"], a[href="#access"]') || nextPanel.querySelector('[data-journey="airport"]')).focus();
  });
  document.addEventListener("click", event => {
    if (event.target.closest?.('dialog[data-kind="journey-conflict"] [data-journey-reload]')) {
      location.reload();
      return;
    }
    const button = event.target.closest?.("#planner-journey [data-journey]");
    if (!button) return;
    const { journey, choice } = button.dataset;
    const panel = button.closest("#planner-journey");
    const adjusting = !!button.closest("details");
    const query = params();
    if (journey === "date") {
      const firstDay = query.get("pickDay");
      if (!plannerValidDate(firstDay) || ![firstDay, plannerDayOffset(firstDay, 1)].includes(choice)) return;
      const row = state.conversation?.find(item => item.role === "user" && item.id === query.get("source"));
      const original = row?.text || "";
      const mixed = query.get("mixed") === "1";
      const text = !mixed && typeof plannerLanguageCanonical === "function" ? plannerLanguageCanonical(original) || original : original;
      const next = prepareLeg(legText(text), original, direction(), city(), mixed, choice);
      if (next) route("planner", next);
      return;
    }
    query.set("city", city());
    if (journey === "leg" && journeyDate() && choice !== direction()) {
      route("planner", { scope: "trip", journey: choice, city: city() });
      return;
    }
    if (journey === "airport" || (journey === "leg" && choice !== direction())) query.delete("pickAirport");
    if (journey === "leg" && choice !== direction()) query.delete("leaveTime");
    if (journey === "leg") query.set("journey", choice);
    else if (!save(direction(), city(), { [journey]: choice }, journeyDate())) return;
    history.replaceState(history.state, "", "#planner?" + query);
    panel.outerHTML = panelHtml();
    const nextPanel = document.getElementById("planner-journey");
    if (adjusting) nextPanel.querySelector("details").open = true;
    const selected = nextPanel.querySelector('[data-journey="' + journey + '"][aria-pressed="true"]');
    const focus = selected?.closest("details:not([open])") ?
      nextPanel.querySelector(":scope > fieldset:not(:first-of-type) button, summary") : selected;
    focus?.focus({ preventScroll: true });
  });
  function refreshPreview() {
    const node = document.getElementById("planner-journey");
    if (!node || params().has("pickDay") || direction() !== "departure") return;
    const departure = journeyDate() || state.trip.departure;
    const preview = previewOrigin(city(), departure);
    if (node.dataset.previewOrigin === originSignature(preview, placesFor("departure", city(), departure).stop)) return;
    const open = node.querySelector("details").open;
    const active = node.contains(document.activeElement) ? document.activeElement : null;
    node.outerHTML = panelHtml();
    const updated = document.getElementById("planner-journey");
    updated.querySelector("details").open = open;
    if (active) {
      const button = [...updated.querySelectorAll("button")].find(b => b.dataset.journey === active.dataset.journey &&
        b.dataset.choice === active.dataset.choice);
      (button || updated.querySelector("summary")).focus({ preventScroll: true });
    }
  }
  // The result section is replaced on navigation and updated in place as conditions arrive.
  const observed = new WeakSet();
  function watchResult() {
    const host = document.getElementById("planner-result");
    if (!host || observed.has(host)) return;
    new MutationObserver(refreshPreview).observe(host, { childList: true });
    observed.add(host);
    refreshPreview();
  }
  return { panelHtml, handle, prepareArrival, watchResult, tripForPreview, blockStaleWrite, arrivalAirportName };
})();

function plannerJourneyPanel() {
  if (typeof MutationObserver !== "undefined") queueMicrotask(plannerJourney.watchResult);
  return plannerJourney.panelHtml();
}
function handlePlannerJourneyRequest(q, beforeOpen, original) { return plannerJourney.handle(q, beforeOpen, original); }

function recordPlannerJourney(q, params) {
  const user = turn("user", "text", { text: q });
  if (params.pickDay) params.source = user.id;
  turn("assistant", "planner-link", { params });
  studio.draft = "";
  studio.follow = true;
  persist();
}

function submitPlannerJourney(q) {
  return handlePlannerJourneyRequest(q, params => recordPlannerJourney(q, params), q);
}
