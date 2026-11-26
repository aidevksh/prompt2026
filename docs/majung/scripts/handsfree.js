"use strict";

function spokenDate(text, fallback = localDate()) {
  const explicit = text.match(
    /(?:\b(\d{4})[-./](\d{1,2})[-./](\d{1,2})\b)|(?:(?:(\d{4})\s*년\s*)?(\d{1,2})\s*월\s*(\d{1,2})\s*일)/,
  );
  if (explicit) {
    const year = explicit[1] || explicit[4] || fallback.slice(0, 4);
    const month = (explicit[2] || explicit[5]).padStart(2, "0");
    const day = (explicit[3] || explicit[6]).padStart(2, "0");
    const iso = [year, month, day].join("-");
    const date = new Date(iso + "T12:00:00Z");
    return Number.isFinite(date.valueOf()) &&
      date.toISOString().slice(0, 10) === iso
      ? iso
      : "";
  }
  const relative = text.match(
    /모레|내일|오늘|\b(?:day after tomorrow|tomorrow|today)\b/i,
  );
  if (!relative) return "";
  const today = new Date(koreaClock().date + "T12:00:00Z");
  const delta = /모레|day after/i.test(relative[0])
    ? 2
    : /내일|tomorrow/i.test(relative[0])
      ? 1
      : 0;
  today.setUTCDate(today.getUTCDate() + delta);
  return today.toISOString().slice(0, 10);
}

function spokenTrip(q) {
  if (
    !/(설정|등록|저장|기록|바꿔|수정|set up|save|change)/i.test(q) ||
    !/(숙소|편명|항공편|여행\s*정보|여행\s*설정|입국|출국|\bhotel\b|\bflight\b|\btrip\b)/i.test(
      q,
    )
  )
    return null;
  const values = {};
  const dates = [
    ...q.matchAll(
      /(?:\b\d{4}[-./]\d{1,2}[-./]\d{1,2}\b|(?:(?:\d{4})\s*년\s*)?\d{1,2}\s*월\s*\d{1,2}\s*일|모레|내일|오늘|\b(?:tomorrow|today)\b)/gi,
    ),
  ]
    .map((hit) => spokenDate(hit[0]))
    .filter(Boolean);
  if (dates.length >= 2) {
    const departureFirst =
      /(?:출국|departure|leaving).*?(?:입국|도착|arrival|arriving)/i.test(q);
    [values.arrival, values.departure] = departureFirst
      ? [dates[1], dates[0]]
      : dates;
  } else if (dates.length === 1) {
    if (/출국|departure|leaving/i.test(q) && !/입국|arrival|arriving/i.test(q))
      values.departure = dates[0];
    else if (/입국|도착|arrival|arriving/i.test(q)) values.arrival = dates[0];
  }
  const hotel = q.match(
    /숙소(?:는|를|가|:)\s*([^.,!?;]+?)(?=야(?:[,.!?]|$)|예요|이에요|에\s*묵|\s*(?:으로|로)\s*(?:설정|저장|기록|등록|바꿔)|\s+여행\s*설정|[.,!?;]|$)|\bhotel(?:\s+is|:)\s*([^.,!?;]+?)(?=\s+(?:and|save|set)|[.,!?;]|$)/i,
  );
  if (hotel) values.hotel = (hotel[1] || hotel[2]).trim();
  const flight = q.match(
    /(?:편명|항공편|flight)(?:은|는|이|:)?\s*([a-z]{1,3}\s?\d{2,5})/i,
  )?.[1];
  if (flight) values.flight = flight.replace(/\s/g, "").toUpperCase();
  if (/예산|budget/i.test(q)) {
    const budgetContext = q.match(
      /(?:예산|budget)(?:은|는|을|:|\s+of)?\s*([₩\d,.\s만원천]+|(?:KRW\s*)[\d,]+)/i,
    );
    const budget = budgetContext && readAmount(budgetContext[1]);
    if (budget?.value) values.limit = budget.value;
  }
  return Object.keys(values).length ? formReply("trip", values) : null;
}

function spokenMinutes(q, noun) {
  if (noun === "buffer" && /(?:여유\s*(?:시간)?\s*없이|\b(?:no|without (?:a|any)) (?:extra )?buffer\b)/i.test(q))
    return 0;
  const labels =
    noun === "travel"
      ? "이동(?:에|은|는|시간)?|걸려|교통|지하철로|택시로|travel(?: time)?|transit"
      : "여유(?:는|로)?|짐 찾기|준비(?:는|로)?|버퍼|buffer|luggage";
  const duration =
    "(-?\\d{1,2})\\s*(?:시간|hours?|hrs?)(?:\\s*(\\d{1,2})\\s*(?:분|minutes?|mins?))?|(-?\\d{1,3})\\s*(?:분|minutes?|mins?)";
  const before = q.match(
    new RegExp(
      "(?:" + labels + ")(?:\\s*(?:is|:|을|를|에))?\\s*(?:" + duration + ")",
      "i",
    ),
  );
  const after = q.match(
    new RegExp("(?:" + duration + ")\\s*(?:" + labels + ")", "i"),
  );
  const tripDuration = noun === "travel" && q.match(
    new RegExp("\\b(?:it takes|it will take|it['’]ll take)\\s+(?:" + duration +
      ")\\s+(?:to get (?:there|to (?:the )?airport)\\b|from (?:my|our|the) (?:hotel|accommodation)(?=\\s*(?:$|[.!?,;]|to (?:the )?airport\\b)))", "i"),
  );
  const result = before || after || tripDuration;
  if (!result) return undefined;
  return result[1]
    ? Number(result[1]) * 60 + Number(result[2] || 0)
    : Number(result[3]);
}

// Read alternatives attached to the arrival goal. A train or flight can have its own times.
function airportArrivalTargets(words) {
  const clock = /(?:午前|午後|上午|下午)?\d{1,2}(?::\d{2}|[時点點](?:\d{1,2}分)?)/;
  const options = '(' + clock.source + '(?:(?:か|または|或(?:者)?|[还還]是)' + clock.source + ')*)';
  const goal = words.match(new RegExp(options + '(?:まで)?に(?:金浦|仁川)?空港(?:へ|に)(?:着きたい|到着したい)')) ||
    words.match(new RegExp('(?:我)?(?:想|希望|需要)(?:明天|今天)?(?:在)?' + options + '(?:前)?(?:到[达達]?|抵[达達])(?:金浦|仁川)?[机機][场場]'));
  if (!goal) return null;
  const after = words.slice(goal.index + goal[0].length);
  if (plannerTicketClockUnclear(words.slice(0, goal.index), after)) return null;
  const times = goal[1].match(new RegExp(clock, 'g'));
  const next = after.match(new RegExp('^(?:です)?(?:が|けど|けれども)?[、,。]?(?:それとも|または)?(' + clock.source + ')(?:にするか|にしようか|も検討)')) ||
    after.match(new RegExp('^[,、。]?(?:但|但是|不过|不過)?(?:也|[还還])?(?:在)?考[虑慮](' + clock.source + ')(?=[,、。!?！？]|$)'));
  if (next) times.push(next[1]);
  const targets = [];
  for (const time of times) {
    const [, period, hourText, clockMinute, spokenMinute] = time.match(/^(午前|午後|上午|下午)?(\d{1,2})(?::(\d{2})|[時点點](?:(\d{1,2})分)?)$/);
    let hour = Number(hourText);
    const minute = Number(clockMinute ?? spokenMinute ?? 0);
    if (minute > 59 || hour > 23 || (period ? hour < 1 || hour > 12 : !clockMinute && hour >= 1 && hour <= 12)) return null;
    if (period) hour = hour % 12 + (/午後|下午/.test(period) ? 12 : 0);
    targets.push(asClock(hour * 60 + minute));
  }
  return [...new Set(targets)];
}

const airportSpokenClock = /\b\d{1,2}:\d{2}(?:\s*[ap]m)?\b|(?:오전|오후|밤)?\s*\d{1,2}\s*시(?!간)(?:\s*(?:\d{1,2}\s*분|반))?|\b\d{1,2}\s*(?:am|pm)\b/i;

function spokenAirportInputs(q) {
  if (/空港|[机機][场場]/.test(q)) {
    const words = plannerLanguageAirportRule(q) || q.normalize("NFKC").replace(/\s+/g, "");
    const targets = airportArrivalTargets(words);
    const trip = words.match(/(?:ホテル|宿泊先)から(?:(?:金浦|仁川)?空港まで|そこまで)?(?:は|約)?(\d+)分/) ||
      words.match(/(?:从|從)酒店(?:到(?:金浦|仁川)?[机機][场場]|[过過]去)(?:需要|要|约|約)?(\d+)分/);
    if (!targets || !trip) return null;
    const buffer = words.match(/(?:余裕(?:時間)?[はを]?|[预預]留)(\d+)分/);
    const noBuffer = /余裕(?:時間)?(?:は)?(?:なし|不要)|(?:不用|无需|無需)[预預]留/.test(words);
    if (/余裕|[预預]留/.test(words) && !buffer && !noBuffer) return null;
    return { target: targets.length === 1 ? targets[0] : null, targets, travel: Number(trip[1]), extra: noBuffer ? 0 : buffer ? Number(buffer[1]) : undefined };
  }
  if (!/공항|\bairport\b/i.test(q)) return null;
  const clocks = [...q.matchAll(new RegExp(airportSpokenClock, "gi"))];
  for (let i = 1; i < clocks.length; i++) {
    const first = clocks[i - 1], next = clocks[i];
    const end = first.index + first[0].length;
    const between = q.slice(end, next.index).trim();
    const after = q.slice(next.index + next[0].length);
    const adjacent = /^(?:or(?:\s+(?:at|by))?|또는|아니면|혹은|이나)$/i.test(between);
    const considering = /^[.,;]?\s*(?:but\s+)?(?:I(?:['’]m|\s+am)\s+)?(?:also\s+)?considering$/i.test(between) &&
      /^\s*(?:[,.;!?]|$)/.test(after);
    const undecided = /^(?:에|까지)?\s*도착(?:하고\s*싶|하려)(?:어(?:요)?|은데|지만|고)?\s*[.,]?$/.test(between) &&
      /^(?:으?로\s*할지|도\s*(?:생각|고민)\s*중)/.test(after);
    if (!adjacent && !considering && !undecided) continue;
    // Both readings must change the airport goal. A choice between trains leaves that goal unchanged.
    const tail = adjacent ? after : q.slice(end);
    const options = [first[0], next[0]].map(time => airportGoalInput(q.slice(0, first.index) + time + tail));
    if (options[0]?.target && options[1]?.target && options[0].target !== options[1].target)
      return { ...options[0], target: null, targets: options.map(option => option.target) };
  }
  return airportGoalInput(q);
}

function airportGoalInput(q) {
  const desiredArrival = q.match(/\bI (?:want|need|have|would like) to (?:get to|be at|arrive at|reach) (?:the )?airport(?:\s+(?:today|tomorrow))?\s+(?:at|by)\s+([^,.;!?]+)/i)?.[1] ||
    q.match(new RegExp("(" + airportSpokenClock.source + ")\\s*까지\\s*공항에?\\s*(?:가고\\s*싶|도착)", "i"))?.[1] ||
    q.match(/공항(?:에는|엔|에)?\s*(?:오늘|내일)?\s*((?:오전|오후)?\s*\d{1,2}(?::\d{2}|\s*시(?:\s*(?:\d{1,2}\s*분|반))?))\s*(?:까지|에)?\s*도착(?:하고\s*싶|해야|하려고)/)?.[1];
  if (!desiredArrival && !/(몇\s*시|언제|도착|계산|target|\bwhen\b|airport\s+by\b|arriv)/i.test(q)) return null;
  const arrival = q.match(
    /([^,.;!?]*?(?:까지|목표|by))\s*(?:공항에?\s*)?(?:도착|arriv)|(?:공항\s*도착|arrival\s+target|airport\s+by\b)([^,.;!?]*)|공항(?:에|엔|까지)?\s+([^,.;!?]*?(?:까지|목표))/i,
  );
  const phrase = desiredArrival || (arrival && (arrival[1] || arrival[2] || arrival[3]));
  const clock = phrase?.match(airportSpokenClock);
  if (clock && plannerTicketClockUnclear(phrase.slice(0, clock.index), phrase.slice(clock.index + clock[0].length))) return null;
  return { target: clock && requestedTime(clock[0]), travel: spokenMinutes(q, "travel"), extra: spokenMinutes(q, "buffer") };
}

function spokenAirport(q, requireTarget = false) {
  const inputs = spokenAirportInputs(q);
  if (!inputs) return null;
  const { target, targets, travel, extra } = inputs;
  if (requireTarget && !target && !targets?.length) return null;
  if (requireTarget && travel === undefined && extra === undefined &&
      !/계산|calculate|(?:when|what time) should I (?:leave|depart)/i.test(q)) return null;
  if (!target && travel === undefined && extra === undefined) return airportReply();
  const minutes = travel ?? state.travelMinutes;
  const buffer = extra ?? state.extraMinutes;
  if (minutes < 1 || minutes > 900 || buffer < 0 || buffer > 300) {
    return {
      kind: "text",
      text: t(
        "이동 시간은 1~900분, 여유 시간은 0~300분으로 알려주세요.",
        "Give a travel time of 1–900 minutes and a buffer of 0–300 minutes.",
      ),
    };
  }
  if (targets?.length > 1) return {
    kind: "airport-targets", targets, minutes, buffer,
    text: t("공항 도착 목표 (현지)", "Airport arrival target (local)") + " · " +
      t("목록에서 값을 선택해 주세요.", "Choose an available option."),
  };
  if (!target || /(저장|기억|설정|save|remember|保存|記憶|[记記]住)/i.test(q))
    return formReply("depart", { target: target || state.departTarget, minutes, buffer });
  const calculation = { target, minutes, buffer };
  const departure = airportDeparture(calculation);
  const setting = " (" + t("계산기 설정", "Calculator setting") + ")";
  const text = [
    t("출발 시각 계산", "Calculate departure") + " · " +
      (departure.previousDay ? t("전날 ", "Previous day ") : "") + departure.time,
    t("공항 도착 목표 ", "Target airport arrival ") + target,
    t("이동 ", "Travel ") + minutes + t("분", " min") + (travel === undefined ? setting : ""),
    t("여유 ", "Buffer ") + buffer + t("분", " min") + (extra === undefined ? setting : ""),
  ].join("\n");
  return { ...actionReply("go/depart", text, pair(pages.depart), "plane"), calculation };
}

function spokenTransit(q) {
  const match =
    q.match(
      /(?:^|[,.!?]\s*)([^,!.?]{1,90}?)\s*에서\s*([^,!.?]{1,90}?)(?:\s*까지|\s*(?:로|으로)\s*가|\s+가는\s*(?:길|법)|\s+어떻게\s*가)/,
    ) ||
    q.match(
      /\bfrom\s+(.{1,90}?)\s+to\s+(.{1,90}?)(?=\s+(?:by|via|using|please|how|compare\b)|[,.!?]|$)/i,
    );
  if (!match) return null;
  const compare = /경로\s*비교|환승\s*비교|compare\s+(?:the\s+)?(?:transit\s+)?routes?/i.test(q);
  const mode = [
    [/지하철|subway|metro/i, 0],
    [/고속버스|express bus/i, 3],
    [/버스|\bbus\b/i, 1],
    [/택시|taxi|cab/i, 2],
    [/기차|열차|KTX|\btrain\b|\brail\b/i, 4],
    [/비행기|항공편|\bflight\b/i, 5],
  ].find(([pattern]) => pattern.test(q))?.[1] ?? 0;
  const cleaned = (text) =>
    text.trim().replace(/^(?:내가\s+|지금\s+|현재\s+|(?:길\s*찾기|경로\s*비교|환승\s*비교)[:\s]+)+/, "");
  const from = cleaned(match[1]);
  const to = cleaned(match[2]);
  const hotel = /^(?:숙소|호텔|my hotel|the hotel)$/i;
  if ((hotel.test(from) || hotel.test(to)) && !state.trip.hotel) {
    return {
      kind: "text",
      text: t(
        "아직 숙소를 몰라요. 숙소 이름이나 주소를 알려주세요.",
        "I don't have your hotel yet. Tell me its name or address.",
      ),
    };
  }
  const start = hotel.test(from) ? state.trip.hotel : from;
  const destination = hotel.test(to) ? state.trip.hotel : to;
  return {
    ...actionReply(
      "go/transit",
      start +
        " → " +
        destination +
        (compare ? "" : " · " + pair(transport[mode])) +
        "\n" +
        (compare ? t("추천 경로와 환승 구간을 확인할 수 있어요.", "See recommended routes and transfers.")
          : t("경로 화면을 열었어요. 실제 운행·운임은 지도 또는 운영사에서 확인할 수 있어요.",
            "Route details are open. Check the map or operator for live service and fares.")),
      pair(pages.transit),
      compare ? "route" : transport[mode][2],
    ),
    immediate: true,
    handsFree: { type: "transit", from: start, to: destination, mode, compare },
  };
}

function spokenSettings(q) {
  const change =
    /설정|바꿔|전환|로\s*(?:표시|말해|답해)|set|switch|change|use/i;
  if (change.test(q)) {
    if (/시스템\s*언어|system language/i.test(q))
      return {
        ...actionReply(
          "lang/system",
          t(
            "기기에서 정한 언어를 사용할게요.",
            "I’ll follow the device language.",
          ),
          t("시스템 언어", "System language"),
          "globe",
        ),
        immediate: true,
      };
    if (/언어|\blanguage\b|로\s*바꿔|switch to/i.test(q)) {
      const korean = new Intl.DisplayNames(["ko"], { type: "language" });
      const english = new Intl.DisplayNames(["en"], { type: "language" });
      const lowered = q.toLocaleLowerCase();
      const candidate = languageCodes
        .map((code) => [
          code,
          [korean.of(code), english.of(code), nativeName(code)],
        ])
        .find(([, names]) =>
          names.some((name) => {
            const token = name.toLocaleLowerCase();
            return token.length > 1 && lowered.includes(token);
          }),
        );
      if (candidate) {
        const [code] = candidate;
        return {
          ...actionReply("lang/" + code, "", nativeName(code), "globe"),
          immediate: true,
        };
      }
    }
  }
  const settings = [
    [
      "large",
      /큰\s*글씨|글(?:자|씨).{0,5}(?:크게|작게|크기)|larger text|text size/i,
      t("큰 글씨", "Larger text"),
    ],
    ["contrast", /고대비|high contrast/i, t("고대비", "High contrast")],
    [
      "stepfree",
      /계단\s*(?:회피|피하기)|무단차\s*(?:설정|선호)|step[- ]free preference/i,
      t("계단 회피", "Step-free"),
    ],
  ];
  const mentions = settings
    .flatMap(([key, condition, label]) => {
      const match = q.match(condition);
      return match ? [{ key, label, index: match.index }] : [];
    })
    .sort((a, b) => a.index - b.index);
  const changes = mentions.flatMap(({ key, label, index }, i) => {
    const clause = q.slice(i ? index : 0, mentions[i + 1]?.index);
    if (
      !/켜|꺼|끄|해제|활성|크게|작게|설정|바꿔|전환|turn|enable|disable|\bon\b|\boff\b/i.test(
        clause,
      )
    )
      return [];
    const desired = !/꺼|끄|해제|작게|비활성|disable|\boff\b/i.test(clause);
    return [{ key, label, desired }];
  });
  if (changes.length) {
    const status = changes
      .map(
        ({ label, desired }) =>
          label +
          (desired ? t("를 켰어요.", " on.") : t("를 껐어요.", " off.")),
      )
      .join(" ");
    return {
      ...actionReply(
        "toggle/" + changes[0].key,
        status,
        changes[0].label,
        "sliders",
      ),
      immediate: true,
      handsFree: { type: "preferences", changes },
    };
  }
  if (/단계|전환|이제|모드|stage|phase|switch/i.test(q)) {
    const stage = /출국\s*준비|공항\s*이동/.test(q)
      ? 3
      : stageNames.findIndex((names) => translatedMatch(q, names));
    if (stage >= 0) {
      return {
        ...actionReply("stage/" + stage, "", pair(stageNames[stage]), "route"),
        immediate: true,
      };
    }
  }
  return null;
}

function spokenCard(q) {
  const isCard = /티머니|교통카드|t.?money|transit card/i;
  const last = [...turns()].reverse().find((row) => row.role === "assistant");
  const step = [
    /구입|구매|판매처|\bbuy\b|seller/i,
    /충전|top up/i,
    /태그|탑승|하차|tap on|tap off/i,
    /환불|잔액\s*처리|refund/i,
  ].findIndex((needle) => needle.test(q));
  const done = /완료|했어|했어요|표시|done|finished|marked|uncheck/i;
  if (
    step !== -1 &&
    done.test(q) &&
    (isCard.test(q) ||
      last?.action === "go/card" ||
      last?.action?.startsWith("tick/"))
  ) {
    const desired = !/취소|되돌|미완료|uncheck/i.test(q);
    const labels = [
      t("교통카드 구매", "Buy a transit card"),
      t("교통카드 충전", "Top up"),
      t("승·하차 태그", "Tap on and off"),
      t("잔액 처리", "Check refund options"),
    ];
    return {
      ...actionReply("tick/" + step, "", labels[step], "card"),
      immediate: true,
      desired,
      handsFree: { type: "card-step", step, desired },
    };
  }
  return isCard.test(q) ? starterReply("card") : null;
}

function spokenVisit(q, day) {
  const place = matchPlace(q);
  const indoor = /실내|박물관|미술관|indoor|museum/i.test(q);
  const free = /무료|공짜|free(?:\s+entry)?/i.test(q);
  const opening =
    /열[어린]|운영|입장|몇 시까지|문\s*여|open|clos(?:e|ing)|hours/i.test(q);
  const ownSchedule =
    /일정.*(?:추가|넣어|잡아|삭제|변경|바꿔|옮겨)|(?:add|remove|change).*itinerary/i.test(
      q,
    );
  if (place && opening && !ownSchedule)
    return placeAnswer([place], day || localDate());
  if (
    (!indoor && !free && !(opening && day)) ||
    ownSchedule ||
    /후기|예약|찜|review|bookmark/i.test(q)
  )
    return null;
  const visitDay = day || localDate();
  const time = requestedTime(q);
  const [hour, minute] = time.split(":").map(Number);
  const visitTime = hour * 60 + minute;
  const ids = Object.entries(directory)
    .filter(
      ([, info]) =>
        (!indoor || info.type === "museums") && (!free || info.fee === 0),
    )
    .filter(([id]) => {
      const hours = hoursFor(id, visitDay);
      return (
        !hours.closed &&
        (!Number.isFinite(visitTime) ||
          (visitTime >= hours.start &&
            visitTime < hours.end &&
            (hours.last === null || visitTime <= hours.last)))
      );
    })
    .map(([id]) => id);
  const description = ids.length
    ? t(
        "이 시간에 방문할 수 있는 곳이에요.",
        "These places fit the requested visit time.",
      )
    : t(
        "이 조건으로 방문할 수 있는 등록 장소를 찾지 못했어요.",
        "No listed places match those visit conditions.",
      );
  return {
    ...placeAnswer(ids, visitDay),
    text: description,
    ...(time ? { visitTime: time } : {}),
  };
}

function spokenMenu(q, ctx) {
  if (/한국어/.test(q) && /고기/.test(q) && /육수/.test(q) && /주문|식당|가게/.test(q)) {
    const questions = ["이 메뉴에 고기나 고기 육수가 들어가나요?"];
    if (/멸치/.test(q)) questions.push("국물에 멸치도 쓰시나요?");
    if (/고명/.test(q)) questions.push("고명에도 고기가 있나요?");
    if (/달걀은\s*먹지만/.test(q)) questions.unshift("달걀은 먹어요.");
    const intro = t("가게마다 재료가 달라요. 주문 전에 이 문장을 보여주세요.",
      "Ingredients vary from shop to shop. Show this before ordering.");
    return { kind: "text", text: intro + "\n\n" + questions.join(" ") };
  }
  const order = /주문\s*카드|직원에게\s*보여|order card|show .*order/i.test(q);
  if (!order && !/번역|뜻|translate|meaning/i.test(q)) return null;
  if (!order && ctx?.page !== "scan" && !/메뉴|\bmenu\b/i.test(q)) return null;
  const samples = [
    ["비빔밥", "Mixed rice bowl", /비빔밥|bibimbap/i],
    ["김밥", "Seaweed rice roll", /김밥|gimbap|kimbap/i],
    ["떡볶이", "Rice cakes in sauce", /떡볶이|tteokbokki/i],
    ["만두", "Dumplings", /만두|mandu/i],
  ];
  const sample = samples.find(([, , match]) => match.test(q));
  const quoted = q.match(/[“"]([^”"\r\n]{1,80})[”"]/)?.[1]?.trim();
  const original = quoted || sample?.[0];
  if (!original || !/[가-힣]/.test(original)) return null;
  const translation = sample?.[0] === original ? t(sample[0], sample[1]) : "";
  if (order)
    return {
      ...actionReply(
        "go/showcard",
        original + " 하나 주세요.",
        pair(pages.showcard),
        "message",
      ),
      immediate: true,
      handsFree: { type: "typed-menu", original, translation },
    };
  return {
    kind: "menu",
    original,
    translation,
    text: translation
      ? ""
      : t(
          "이 메뉴의 번역을 확인하지 못했어요. 원문을 그대로 보여드릴 수 있어요.",
          "I couldn’t verify a translation for this item. I can show its original text.",
        ),
  };
}

function spokenKorean(q, ctx, prior) {
  const read = /^(?:다시\s*)?(?:읽어|들려|발음|say|read|pronounce)/i.test(q);
  const show = /^(?:직원에게\s*|기사님에게\s*)?(?:보여|show)/i.test(q);
  const previous = prior?.handsFree;
  const index =
    prior?.kind === "phrase"
      ? prior.index
      : previous?.type === "pronounce"
        ? previous.index
        : ctx?.page === "showcard"
          ? ui.phrase
          : undefined;
  const custom = ctx?.page === "showcard" ? ui.customPhrase : "";
  if (read && (expressions[index] || custom || prior?.kind === "menu")) {
    const korean =
      custom ||
      (prior?.kind === "menu" ? prior.original : expressions[index][2]);
    return {
      ...actionReply(
        "phrase/" + (index ?? 1),
        korean,
        pair(pages.showcard),
        "sound",
      ),
      immediate: true,
      handsFree: {
        type: "pronounce",
        index: index ?? 1,
        custom: custom || (prior?.kind === "menu" ? prior.original : ""),
      },
      ...(voiceSession.phase !== "off"
        ? { spoken: korean, voiceLang: "ko-KR" }
        : {}),
    };
  }
  if (show && expressions[index] && !custom)
    return {
      ...actionReply("phrase/" + index, "", pair(pages.showcard), "message"),
      immediate: true,
    };
  if (prior?.kind === "menu" && /보여|주문\s*카드|show/i.test(q))
    return {
      ...actionReply("go/showcard", "", pair(pages.showcard), "message"),
      immediate: true,
      handsFree: { type: "show-menu", rowId: prior.id },
    };
  if (!/한국어|표현|인사말|발음|how.*(?:say|ask)|in korean|phrase/i.test(q))
    return null;
  const choices = [
    [/이거\s*하나|하나\s*주세요|음식.*주문|one of these|restaurant order/i, 1],
    [/택시|taxi/i, 2],
    [/엘리베이터|elevator|lift/i, 3],
    [/안녕|인사|hello|greeting/i, 4],
    [/감사|고마워|thanks|thank you/i, 5],
    [/주문|order/i, 0],
  ];
  const match = choices.find(([pattern]) => pattern.test(q));
  return match ? { kind: "phrase", index: match[1] } : null;
}

function handsFreeReply(q, ctx) {
  const tripDraft = spokenTrip(q);
  if (tripDraft) return tripDraft;
  const day = spokenDate(q);
  const card = spokenCard(q);
  if (card) return card;
  const airport = spokenAirport(q);
  if (airport) return airport;
  if (/휠체어/.test(q) && /식당|테이블/.test(q) && /턱\s*없|옮겨\s*앉/.test(q)) {
    const intro = t("역에서 식당 테이블까지 턱 없이 갈 수 있는지 확인된 곳이 없어요. 예약 전에 식당에 이렇게 물어보세요.",
      "I haven’t verified a step-free route from the station to a restaurant table. Ask the restaurant before booking.");
    return { kind: "text", text: intro + "\n\n입구에 턱이나 계단이 있나요? 휠체어에 앉은 채로 테이블을 이용할 수 있나요?" };
  }
  if (/유모차/.test(q) && /계단|턱\s*없/.test(q) && /지하철|걸어|걷는|가는 길/.test(q)) {
    const intro = t("계단 없는 보행 경로와 엘리베이터 운영 여부를 확인할 수 없어 어느 쪽이 편할지 판단하기 어려워요. 현장에서 이렇게 물어보세요.",
      "I haven’t verified a step-free walking route or operating lifts to compare the options. Ask staff on site.");
    const changingTable = /기저귀/.test(q) ? " 가까운 기저귀 교환대는 어디에 있나요?" : "";
    return { kind: "text", text: intro + "\n\n유모차를 들지 않고 갈 수 있는 길이 있나요?" + changingTable };
  }
  if (/다음\s*(일정|예약)|\bnext\s+(stop|booking|appointment)\b/i.test(q) &&
      /가는\s*길|어떻게\s*가|언제\s*출발|이동|교통|날씨|비가?\s*오|directions|weather|leave|route|rain/i.test(q) &&
      !/바꿔|옮겨|수정|변경|삭제|취소|\b(?:change|move|delete|cancel|reschedule)\b/i.test(q)) {
    const stop = travelNextStop();
    if (stop) return { kind: "nextJourney", stopId: stop.id };
  }
  const tripRoutes = spokenTransit(q);
  if (tripRoutes) return tripRoutes;
  const setting = spokenSettings(q);
  if (setting) return setting;
  if (
    /(?:얼마(?:나)?\s*남았|예산\s*잔액|how much(?:\s+is|\s+do i have)?\s+left)/i.test(
      q,
    ) &&
    !/시간|까지|분\s|\btime\b|\bminutes?\b/i.test(q)
  )
    return expenseReply();

  const place = matchPlace(q);
  if (
    place &&
    /(?:라고|다고)\s*남겨|후기.*(?:남겨|써|작성|기록|저장)|review.*(?:write|leave)|(?:write|leave).*review/i.test(
      q,
    ) &&
    !/삭제|지워|수정|바꿔|삭제|delete|edit/i.test(q)
  ) {
    const rating =
      q.match(/(?:별(?:점)?\s*)?([1-5])\s*(?:점|stars?)/i)?.[1] || "5";
    let experience = q
      .replace(directory[place].names[0], "")
      .replace(directory[place].names[1], "");
    experience = experience
      .replace(/^[가-힣]+시장(?=\s)/, "")
      .replace(/^\s*(?:후기에?[:\s]*|은\s+|는\s+|at\s+)/i, "")
      .replace(/(?:별점?\s*)?[1-5]\s*(?:점|stars?)\s*[,;]?\s*/i, "")
      .replace(/다고\s*남겨.*$/, "다.")
      .replace(
        /(?:후기\s*(?:남겨|써|작성해|기록해|저장해)|(?:라고\s*)?남겨|기록해|저장해|(?:write|leave)\s+(?:a\s+)?review).*$/i,
        "",
      )
      .replace(/^[\s:;,.!?，。·]+/, "")
      .trim();
    return {
      ...formReply(
        "review",
        { place, stars: rating, text: experience },
        { place },
      ),
      text: experience
        ? ""
        : t(
            "후기에 어떤 경험을 남길까요?",
            "What would you like to say in the review?",
          ),
    };
  }

  const receipt = /영수증|\breceipt\b/i.test(q);
  const menu = /메뉴판|메뉴\s*사진|\bmenu\b/i.test(q);
  if (
    (receipt || menu) &&
    /찍|촬영|사진|첨부|읽|스캔|OCR|photo|picture|attach|scan/i.test(q) &&
    !(receipt && /[\d,.]+\s*(?:원|won|krw)|₩\s*\d/i.test(q))
  ) {
    return {
      ...actionReply(
        "scan/" + (receipt ? "receipt" : "menu"),
        t(
          "사진 화면을 열었어요. 새 사진은 기기에서 직접 선택하거나 촬영할 수 있어요.",
          "The photo screen is open. Choose or take the photo on your device.",
        ),
        receipt
          ? t("영수증 읽기", "Read a receipt")
          : t("메뉴판 읽기", "Read a menu"),
        "scan",
      ),
      immediate: true,
    };
  }

  const typedMenu = spokenMenu(q, ctx);
  if (typedMenu) return typedMenu;
  const prior = [...turns()].reverse().find((row) => row.role === "assistant");
  const korean = spokenKorean(q, ctx, prior);
  if (korean) return korean;
  if (
    /접근성|계단\s*없|엘리베이터|휠체어|무장애|accessibility|wheelchair|step[- ]free|elevator/i.test(
      q,
    ) &&
    /경로|길|확인|동선|정보|access|route|directions/i.test(q)
  ) {
    return {
      ...actionReply(
        "go/access",
        t(
          "현장 확인 방법을 열었어요. 엘리베이터 운영 여부는 역무원이나 운영사에 확인하세요.",
          "I opened the access checks. Confirm operating lifts with station staff or the operator.",
        ),
        pair(pages.access),
        "sliders",
      ),
      immediate: true,
    };
  }
  if (
    /날씨|기온|비\s*(?:가?\s*와|올까|와요)|강수|weather|temperature|will it rain/i.test(
      q,
    ) &&
    !/일정|대안|공연|우천|대신|replan|alternative/i.test(q)
  ) {
    if (day && day !== koreaClock().date)
      return {
        kind: "text",
        text: t(
          "지금 대화에서 확인할 수 있는 서울 예보는 현재 시간대예요.",
          "The Seoul forecast available in this conversation is for the current hour.",
        ),
      };
    return { kind: "weather" };
  }
  if (
    day &&
    /일정|itinerary|schedule/i.test(q) &&
    /알려|요약|뭐|어때|보여|what|brief|show/i.test(q) &&
    !/추가|넣어|잡아|삭제|변경|바꿔|옮겨|add|change|remove|replan/i.test(q)
  ) {
    const rows = ordered().filter((stop) => stop.date === day);
    return {
      kind: "agenda",
      rows,
      text:
        dateLabel(day) +
        " · " +
        (rows.length
          ? t("저장한 일정", "Saved stops")
          : t("저장한 일정이 없어요.", "No saved stops.")),
    };
  }
  const visit = spokenVisit(q, day);
  if (visit) return visit;
  if (
    day &&
    place &&
    /일정|itinerary/i.test(q) &&
    /추가|넣어|잡아|add|schedule/i.test(q)
  ) {
    const time = requestedTime(q);
    return formReply(
      "item",
      { date: day, ...(time ? { time } : {}) },
      { place },
    );
  }
  return null;
}

function applyHandsFreeReply(reply) {
  const data = reply.handsFree;
  if (!data) return false;
  if (data.type === "transit") {
    const { from, to, mode, compare } = data;
    if (compare) {
      if (!transitLookup.stop) {
        cancelTransitLookup();
        transitLookup.result = null;
      }
      ui.transitQuery = { ...transitDefaults(null), stopVersion: "", from, to };
      route("transit", { compare: 1, manual: 1 });
    } else {
      ui.mode = mode;
      ui.legacyTransitQuery = { from, to };
      route("transit");
    }
    return true;
  }
  if (data.type === "pronounce" && expressions[data.index]) {
    ui.customPhrase = data.custom || "";
    ui.phrase = data.index;
    if (voiceSession.phase === "off") dispatch("speak");
    return true;
  }
  if (data.type === "typed-menu") {
    state.lastMenu = { original: data.original, translation: data.translation };
    persist();
    route("showcard", { n: 1, order: 1 });
    return true;
  }
  if (data.type === "show-menu" && findTurn(data.rowId)?.kind === "menu") {
    route("showcard", { n: 1, menu: data.rowId });
    return true;
  }
  if (data.type === "preferences") {
    const dirty = data.changes.some(
      ({ key, desired }) => state[key] !== desired,
    );
    if (dirty) {
      for (const { key, desired } of data.changes) state[key] = desired;
      success(null, reply.text);
    }
    return true;
  }
  if (data.type === "card-step") {
    if (state.cardDone.includes(data.step) !== data.desired)
      dispatch("tick/" + data.step);
    return true;
  }
  return false;
}
