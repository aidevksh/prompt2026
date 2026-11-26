"use strict";
// Japanese, Simplified Chinese and English entry phrases for the planner.
// plannerLanguageCanonical(q) rewrites a recognised request into the Korean
// sentence that plannerRequest(), itineraryRequest() and the airport transfer
// handler already understand, so date handling, confirmations and saved
// choices stay in one place. Unknown or Korean input returns null.
// plannerLanguageInstall() runs once on DOMContentLoaded and passes the
// canonical sentence to those handlers and to plannerArrivalVisit() when it
// exists; the visible message keeps the traveler's original words.

const plannerKanjiDigits = { 〇: 0, 零: 0, 一: 1, 二: 2, 两: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

// "二十七" → 27, "十" → 10, "三" → 3. Only used on a matching copy of the input.
function plannerKanjiNumber(text) {
  if (!text.includes("十")) return [...text].reduce((n, c) => n * 10 + plannerKanjiDigits[c], 0);
  const [tens, ones] = text.split("十");
  return (tens ? plannerKanjiDigits[tens] : 1) * 10 + (ones ? plannerKanjiDigits[ones] : 0);
}

function plannerLanguageNormalize(q) {
  return String(q || "")
    .normalize("NFKC")
    .trim()
    .replace(/[〇零一二两兩三四五六七八九十]+(?=\s*(?:月|日|号|號|天|晚|泊|日間|日间))/g, plannerKanjiNumber)
    .replace(/[.!?。！？、，,~〜…]+$/g, "")
    .replace(/\s+/g, " ");
}

function plannerLanguagePeriod(month, day, count) {
  day = Number(day);
  count = Number(count);
  month = month ? Number(month) : 0;
  if (!(day >= 1 && day <= 31 && count >= 1 && count <= 30)) return null;
  if (month && !(month >= 1 && month <= 12)) return null;
  return (month ? month + "월 " : "") + day + "일부터 " + count + "일간 여행 일정 짜줘";
}

// Length without a start date ("3日間の旅行プラン", "帮我安排三天行程") goes to the screen's
// "plan a N-day trip" rule, which starts from the saved arrival date.
function plannerLanguageLength(count) {
  count = Number(count);
  return count >= 1 && count <= 30 ? "Plan a " + count + "-day trip" : null;
}

// "27日から3日間", "27日から29日まで", "2泊3日" / "27号开始玩三天", "27号到29号".
// A bare trip phrase with a start and a length ("27日から3日間のソウル旅行", "从27号开始首尔三天行程",
// "Seoul trip for three days from the 27th") is a request too; one that changes or cancels is not.
function plannerLanguageTrip(s) {
  const result = plannerLanguageTripPeriod(s);
  return result && /ソウル|首[尔爾]|\bseoul\b/i.test(s) ? result.replace("여행 일정", "서울 여행 일정") : result;
}

function plannerLanguageTripPeriod(s) {
  const ja = /[ぁ-んァ-ン]/.test(s);
  // Changing a plan or mentioning a booking inside the trip needs a request verb to count as a new plan.
  const edit = /変え|変更|キャンセル|取り消|削除|消して|予約|ディナー|フライト|便|改|取消|删除|刪除|预约|預約|预订|預訂|航班|晚饭|晚飯|晚餐|\b(?:cancel|change|delete|remove|move|dinner|lunch|reservation|booking|booked|flight)\b/i.test(s);
  const tripJa = /(旅行|日程|予定|プラン|スケジュール|コース|旅程|計画|観光)/.test(s);
  const asksJa = tripJa && /(作|立て|組|考え|練|お願い|ほしい|欲しい|提案|おすすめ)/.test(s);
  const asksZh = /(行程|日程|计划|計劃|攻略|路线|路線|安排)/.test(s) &&
    /(做|排|安排|规划|規劃|定|制定|帮|幫|推荐|推薦|设计|設計|给|給)/.test(s);
  const tripZh = !edit && /(行程|旅行|旅游|旅遊|游玩|遊玩|自由行|玩)/.test(s);
  const asksEn = /\b(?:itinerary|plan|schedule|trip)\b/i.test(s) &&
    /\b(?:plan|make|build|create|draft|put together|suggest)\b/i.test(s);
  const tripEn = !edit && /\b(?:itinerary|trip|tour|vacation|holiday)\b/i.test(s);

  if (ja && (asksJa || (tripJa && !edit))) {
    const start = s.match(/(?:(\d{1,2})\s*月\s*)?(\d{1,2})\s*日\s*(?:から|〜|~|より)/);
    if (!start) {
      if (!asksJa) return null;
      const length = s.match(/(\d{1,2})\s*泊\s*(\d{1,2})\s*日/)?.[2] || s.match(/(\d{1,2})\s*日間/)?.[1];
      return plannerLanguageLength(length);
    }
    const rest = s.slice(start.index + start[0].length);
    const nights = rest.match(/(\d{1,2})\s*泊\s*(\d{1,2})\s*日/) || s.slice(0, start.index).match(/(\d{1,2})\s*泊\s*(\d{1,2})\s*日/);
    const days = rest.match(/^\s*(\d{1,2})\s*日間/) || rest.match(/(\d{1,2})\s*日間/) || s.slice(0, start.index).match(/(\d{1,2})\s*日間/);
    const until = rest.match(/^\s*(?:(\d{1,2})\s*月\s*)?(\d{1,2})\s*日\s*(?:まで)?/);
    if (nights) return plannerLanguagePeriod(start[1], start[2], nights[2]);
    if (days) return plannerLanguagePeriod(start[1], start[2], days[1]);
    if (until && !until[1] && Number(until[2]) >= Number(start[2]))
      return plannerLanguagePeriod(start[1], start[2], Number(until[2]) - Number(start[2]) + 1);
    return null;
  }

  if (!ja && (asksZh || tripZh)) {
    const start = s.match(/(?:(\d{1,2})\s*月\s*)?(\d{1,2})\s*(?:日|号|號)/);
    // Without a request verb the date must read as a start: "从27号", "27号开始/起", "27号到29号".
    if (start && !asksZh && !/[从從]\s*$/.test(s.slice(0, start.index)) &&
        !/^\s*(?:开始|開始|起|到|至|-|~)/.test(s.slice(start.index + start[0].length))) return null;
    if (!start) {
      if (!asksZh) return null;
      const nights = s.match(/(\d{1,2})\s*晚/);
      return plannerLanguageLength(s.match(/(\d{1,2})\s*(?:天|日游|日遊)/)?.[1] || (nights && Number(nights[1]) + 1));
    }
    const rest = s.slice(start.index + start[0].length);
    const until = rest.match(/^\s*(?:开始|開始|起)?\s*(?:到|至|-|~)\s*(?:(\d{1,2})\s*月\s*)?(\d{1,2})\s*(?:日|号|號)/);
    const before = s.slice(0, start.index);
    const days = rest.match(/(\d{1,2})\s*(?:天|日游|日遊)/) || before.match(/(\d{1,2})\s*(?:天|日游|日遊)/);
    const nights = rest.match(/(\d{1,2})\s*晚/) || before.match(/(\d{1,2})\s*晚/);
    if (until && !until[1] && Number(until[2]) >= Number(start[2]))
      return plannerLanguagePeriod(start[1], start[2], Number(until[2]) - Number(start[2]) + 1);
    if (days) return plannerLanguagePeriod(start[1], start[2], days[1]);
    if (nights) return plannerLanguagePeriod(start[1], start[2], Number(nights[1]) + 1);
    return null;
  }

  if (asksEn || tripEn) {
    const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
    const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
    const t = s.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/gi, (w) => words[w.toLowerCase()]);
    const month = (name) => /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/i.test(name || "")
      ? months.indexOf(name.slice(0, 3).toLowerCase()) + 1 : 0;
    // "Nov 27", "27 November", "the 27th", "from 27", "starting on the 27th".
    const found = (re, pick) => {
      for (const x of t.matchAll(new RegExp(re.source, "gi"))) {
        const v = pick(x);
        if (v) return { index: x.index, length: x[0].length, ...v };
      }
      return null;
    };
    const start =
      found(/\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i, (x) => month(x[1]) && { month: month(x[1]), day: x[2] }) ||
      found(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,9})\b/i, (x) => month(x[2]) && { month: month(x[2]), day: x[1] }) ||
      found(/\b(?:from|starting(?: on| from)?|beginning(?: on)?|arriving(?: on)?|on)\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\b(?!\s*(?:days?|nights?))|\bthe\s+(\d{1,2})(?:st|nd|rd|th)\b/i,
        (x) => ({ month: 0, day: x[1] || x[2] }));
    // Without a request verb, "on the 28th … my 3-day trip" is a booking inside the trip, not its start.
    if (!asksEn && (!start || !/^(?:from|starting|beginning|[a-z]{3,9}\.?\s+\d|\d)/i.test(t.slice(start.index)))) return null;
    if (!start) {
      const nights = t.match(/\b(\d{1,2})[\s-]*nights?\b/i);
      return plannerLanguageLength(t.match(/\b(\d{1,2})[\s-]*days?\b/i)?.[1] || (nights && Number(nights[1]) + 1));
    }
    const rest = t.slice(start.index + start.length);
    const until = rest.match(/^\s*(?:to|until|till|through|thru|-|–|—)\s*(?:the\s+)?(?:[a-z]{3,9}\.?\s+)?(\d{1,2})(?:st|nd|rd|th)?\b/i);
    const without = t.slice(0, start.index) + " " + rest;
    const days = without.match(/\b(\d{1,2})[\s-]*days?\b/i);
    const nights = without.match(/\b(\d{1,2})[\s-]*nights?\b/i);
    if (until && Number(until[1]) >= Number(start.day))
      return plannerLanguagePeriod(start.month, start.day, Number(until[1]) - Number(start.day) + 1);
    if (days) return plannerLanguagePeriod(start.month, start.day, days[1]);
    if (nights) return plannerLanguagePeriod(start.month, start.day, Number(nights[1]) + 1);
  }
  return null;
}

const plannerLanguageAirports = [
  [/仁川|インチョン|\bICN\b/i, "인천공항"], [/金浦|キンポ|\bGMP\b/i, "김포공항"],
  [/金海|キメ|\bPUS\b/i, "김해공항"], [/[济濟済]州|チェジュ|\bCJU\b/i, "제주공항"],
];
function plannerLanguageAirportNames(s) {
  return plannerLanguageAirports.filter(([pattern]) =>
    [...s.matchAll(new RegExp(pattern.source, "gi"))].some(match => {
      if (/^(?:ICN|GMP|PUS|CJU)$/i.test(match[0])) return true;
      const after = s.slice(match.index + match[0].length).trimStart();
      return /^(?:(?:国際|國際|国际)?(?:空港|[机機][场場])|か(?!ら)|または|或|[还還]是)/.test(after);
    })
  ).map(([, name]) => name);
}
const plannerLanguageAreas = [
  [/ソウル駅|首[尔爾]站|首[尔爾]火[车車]站|\bseoul station\b/i, "서울역"], [/明洞|ミョンドン|\bmyeong-?dong\b/i, "명동"],
  [/弘大|ホンデ|\bhongdae\b/i, "홍대"], [/釜山駅|釜山站|\bbusan station\b/i, "부산역"],
  [/海[雲云]台|ヘウンデ|\bhaeundae\b/i, "해운대"], [/西[帰归歸]浦|ソギポ|\bseogwipo\b/i, "서귀포"],
];

// Ticket times are displayed in Korea time. Keep alternatives and other time zones unresolved.
function plannerTicketClockUnclear(before, after) {
  const another = /^\s*(?:또는|아니면|혹은|이나|か|または|或(?:者)?|[还還]是|or\b|[/~–-])\s*(?:午前|午後|朝|夜|夕方|凌晨|上午|早上|中午|下午|晚上|傍晚|夜里|夜裡)?\s*\d{1,2}\s*[:時时点點]/i;
  const prior = /\d{1,2}\s*(?::\d{2}|[時时点點](?:\s*(?:\d{1,2}\s*分|半))?)\s*(?:또는|아니면|혹은|이나|か|または|或(?:者)?|[还還]是|or|[/~–-])\s*$/i;
  if (another.test(after) || prior.test(before)) return true;
  const zone = after.match(/^\s*\(?\s*((?:UTC|GMT)\s*(?:[+-]\d{1,2}(?::?\d{2})?)?|[+-]\d{2}:?\d{2}|Z\b|[PMCE][SD]T\b|CES?T\b)/i);
  return !!zone && !/^(?:(?:UTC|GMT)\s*)?\+0?9(?::?00)?$/i.test(zone[1].trim());
}

// Keep ground transport and hotel times out of the flight field.
function plannerLanguageFlightClock(s, outbound) {
  // The ticket may say 凌晨两点 or 午前二時. Keep the traveler's displayed words intact.
  s = s.replace(/[〇零一二两兩三四五六七八九十]+(?=\s*[時时点點分])/g, plannerKanjiNumber);
  const times = /(午前|午後|朝|夜|夕方|凌晨|上午|早上|中午|下午|晚上|傍晚|夜里|夜裡)?\s*(?<![\d:])(\d{1,2})(?:\s*(?:時|时|点|點)\s*(?:(\d{1,2})\s*分|(半))?|:(\d{2})(?![\d:]))/g;
  for (const match of s.matchAll(times)) {
    const before = s.slice(0, match.index).trimEnd();
    const after = s.slice(match.index + match[0].length).trimStart();
    const datedTakeoff = /(?:航班|[飞飛][机機])(?:今天|明天)$/.test(before) && /^起[飞飛]/.test(after);
    const flight = datedTakeoff || /(?:飛行機|フライト|航空便|の便|航班|[飞飛][机機])(?:は|が|在|将于|將於|是|的?(?:起飞|起飛|到达|到達)时间是)?$/.test(before) ||
      /^(?:の(?:便|飛行機|フライト)|的(?:航班|班机|班機|飞机|飛機))/.test(after);
    const landing = !outbound && (/(?:空港[にへ]|[机機][场場])$/.test(before) && /^(?:に)?(?:到着|着[くきい]|到[达達]|抵[达達]|落地)/.test(after) ||
      /^(?:に\s*[^、，。,.\d]{0,10}空港に(?:到着|着[くきい])|(?:到[达達]?|抵[达達])[^、，。,.\d]{0,8}[机機][场場])/.test(after));
    const askingTime = /^[^、，。,.!?？]{0,12}(?:ですか|ますか|でしょうか|かもしれ|[吗嗎]|[还還]是)/.test(after);
    if ((!flight && !landing) || askingTime) continue;
    const [, period, hourText, spokenMinute, half, ticketMinute] = match;
    if (plannerTicketClockUnclear(before, after)) continue;
    const hour = Number(hourText), minute = half ? 30 : Number(ticketMinute ?? spokenMinute ?? 0);
    const is24Hour = !period && ticketMinute !== undefined && hourText.length === 2;
    if (minute > 59 || (period ? hour < 1 || hour > 12 : hour > 23 || (!is24Hour && hour >= 1 && hour <= 12))) continue;
    if (is24Hour) return hourText + ":" + ticketMinute;
    const pm = /午後|夜|夕方|中午|下午|晚上|傍晚|夜里|夜裡/.test(period || "");
    const night = /^(?:夜|晚上|夜里|夜裡)$/.test(period || "");
    const clockPeriod = night ? "밤 " : pm ? "오후 " : period ? "오전 " : "";
    return clockPeriod + hour + "시" + (minute ? " " + minute + "분" : "");
  }
  return "";
}

const plannerLanguageParts = [
  [/早朝|明け方|凌晨|\bearly morning\b/i, "새벽"], [/夕方|傍晚|\bevening\b/i, "저녁"], [/夜|晚上|夜里|夜裡|\bnight\b/i, "밤"],
  [/午前|上午/, "오전"], [/午後|下午|\bafternoon\b/i, "오후"], [/朝|早上|\bmorning\b/i, "아침"],
];
const plannerLanguagePart = (text) => plannerLanguageParts.find(([re]) => re.test(text || ""))?.[1] || "";
const plannerLanguageCities = [[/ソウル|首[尔爾]|\bseoul\b/i, "서울"], [/釜山|\bbusan\b/i, "부산"], [/[济濟済]州|\bjeju\b/i, "제주"]];

// "仁川空港に着いたらすぐソウル観光したい" / "27号晚上到仁川机场，29号下午回国，想在首尔观光"
// → the Korean arrival-and-sightseeing sentence plannerArrivalVisit() reads, keeping dates, city and stay.
function plannerLanguageArrival(s) {
  if (!/空港|[机機][场場]|airport|仁川|金浦|\bincheon\b|\bgimpo\b/i.test(s) ||
      !/着|到着|到[达達]|抵[达達]|落地|下[飞飛][机機]|入国|入境|一到|到(?:了)?(?=\s*[^，,。.]{0,6}[机機][场場])|\bland(?:ed|ing|s)?\b|\btouch(?:ed|es)? down\b|\barriv/i.test(s) ||
      !/観光|見物|見て回|巡|观光|觀光|旅游|旅遊|逛|游览|遊覽|\bsightsee|\bexplore\b|\btour\b/i.test(s)) return null;
  const city = plannerLanguageCities.find(([re]) => re.test(s))?.[1] || "";
  const day = String.raw`(?:(\d{1,2})\s*月\s*)?(\d{1,2})\s*(?:日|号|號)\s*(?:の|的)?\s*`;
  const arrive = s.match(new RegExp(day + String.raw`([^\d、，,。.]{0,4}?)[^\d。.]{0,16}?(?:着|到着|到[达達]|抵[达達]|落地|入国|入境|到(?:了)?(?=\s*[^，,。.]{0,6}[机機][场場]))`)) ||
    s.match(/\b(?:arriv\w*|land\w*|touch(?:ed|es)? down)\b[^.]{0,30}?\b(?:on\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\b([^.]{0,20})/i);
  const leave = s.match(new RegExp(day + String.raw`([^\d、，,。.]{0,4}?)[^\d。.]{0,12}?(?:帰国|出国|帰る|[回归歸]国|[回歸]國|离开|離開|返回)`)) ||
    s.match(/\b(?:leav\w*|fly(?:ing)? (?:back|home)|depart\w*)\b[^.]{0,30}?\b(?:on\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\b([^.]{0,20})/i);
  const pick = (m) => m && (m.length > 3 ? { month: m[1], day: m[2], part: plannerLanguagePart(m[3]) || plannerLanguagePart(m[0]) }
    : { month: "", day: m[1], part: plannerLanguagePart(m[2]) || plannerLanguagePart(m[0]) });
  const a = pick(arrive), d = pick(leave);
  const stay = plannerLanguageAreas.find(([re]) => re.test(s.replace(/空港|[机機][场場]/g, "")))?.[1];
  const parts = [];
  if (a && d) {
    parts.push((a.month ? a.month + "월 " : "") + a.day + "일 " + (a.part ? a.part + " " : "") + "공항 도착.");
    parts.push((d.month ? d.month + "월 " : "") + d.day + "일 " + (d.part ? d.part + " " : "") + "귀국.");
  } else {
    parts.push("공항 도착하면 바로");
  }
  if (stay && ["명동", "홍대", "해운대", "서귀포"].includes(stay)) parts.push("숙소는 " + stay + ".");
  parts.push((city ? city + " " : "") + "관광하고 싶어");
  return parts.join(" ");
}

// Direction comes from explicit arrival/departure words first, then from word order:
// "空港からホテル" / "从机场到明洞" is arrival, "ホテルから空港" / "从酒店去机场" is departure.
function plannerLanguageJourney(s, { requireReturnFlight = false } = {}) {
  const airportAt = s.search(/空港|[机機][场場]|airport/i);
  if (airportAt < 0) return null;
  const airport = plannerLanguageAirportNames(s).join(" 또는 ") || "공항";
  const areaMatch = plannerLanguageAreas.find(([re]) => re.test(s));
  const area = areaMatch?.[1] || "";
  const district = areaMatch?.[0].exec(s);
  const atHotel = district && /^\s*(?:の|的)?\s*(?:ホテル|宿泊先|[酒饭飯]店|旅[馆館]|民宿)/.test(s.slice(district.index + district[0].length));
  // "最後の予定から" / "从最后一个行程" names the last saved stop, not the hotel.
  const lastStopAt = s.search(/最後の(?:予定|訪問(?:先|地)?|場所|行き先|スポット)|最后(?:一个|一個)?(?:行程|景点|景點|地点|地點|一站)|最後(?:一個)?(?:行程|景點|地點|一站)|\blast (?:stop|visit|place)\b/i);
  const endpoint = lastStopAt >= 0 ? "마지막 일정" : atHotel ? area + " 숙소" : area || "숙소";
  const placeAt = lastStopAt >= 0 ? lastStopAt : s.search(/ホテル|宿|[酒]店|住[处處]|民宿|旅[馆館]|hotel|accommodation|ソウル駅|首[尔爾]站|明洞|ミョンドン|弘大|ホンデ|釜山駅|釜山站|海[雲云]台|西[帰归歸]浦/i);
  const mode = /タクシー|出租|打[车車]|的士|taxi/i.test(s) ? " 택시로" :
    /電車|鉄道|AREX|[铁鐵]路|[机機][场場]快[线線]|地[铁鐵]|\btrain\b|\brail\b/i.test(s) ? " 철도로" : "";
  const leaving = /帰国|出国|空港[にへ](?:行く|向かう)|[回归歸]国|[回歸]國|出境|登[机機]|搭[机機]|flight home|\bto (?:the )?airport\b|\bleave for (?:the )?airport\b/i.test(s);
  const arriving = /到着|着いたら|着く|着いて|入国|落地|到[达達]|抵[达達]|入境|下[飞飛][机機]|\bfrom (?:the )?airport\b|\barriv/i.test(s);
  if (!leaving && !arriving && placeAt < 0) return null;
  const outbound = leaving && !arriving ? true : arriving && !leaving ? false : placeAt >= 0 && placeAt < airportAt;
  const clock = plannerLanguageFlightClock(s, outbound);
  if (requireReturnFlight && (!outbound || !clock)) return null;
  if (outbound) {
    return endpoint + "에서 " + airport + "으로" + mode + " 가야 해" + (clock ? ". 비행기는 " + clock : "");
  }
  return airport + (clock ? "에 " + clock + " 도착, " : "에서 ") + endpoint + "로" + mode + " 가는 방법";
}

// "韓服の返却まであと90分、写真を撮れる所は？" / "还有一个半小时要还韩服，哪里能拍照" → the Korean hanbok question.
function plannerLanguageHanbok(s) {
  if (!/韓服|ハンボク|[韩韓]服|\bhanbok\b/i.test(s) || !/返却|返す|返し|[还還][^\d]{0,4}|[归歸][还還]|\breturn/i.test(s) ||
      !/写真|撮|拍照|拍|\bphotos?\b|\bpictures?\b/i.test(s)) return null;
  const half = s.match(/(\d{1,2})\s*(?:時間|个?小[时時]|個小[时時])\s*半|(\d{1,2})\s*个?半\s*小[时時]|(\d{1,2})\s*(?:and a half|½)\s*hours?/i);
  const m = s.match(/(\d{1,3})\s*(?:分|分钟|分鐘|\s*min(?:ute)?s?\b)|(\d{1,2}(?:\.\d)?)\s*(?:時間|小时|小時|个小时|個小時|\s*hours?\b)|(?:一个?半|一個半)\s*小[时時]|一時間半|an hour and a half/i);
  if (!half && !m) return null;
  const minutes = half ? Number(half[1] || half[2] || half[3]) * 60 + 30 :
    m[1] ? Number(m[1]) : m[2] ? Math.round(Number(m[2]) * 60) : 90;
  return "한복 반납까지 " + minutes + "분 남았는데 사진 찍고 올 곳 있어?";
}

// Wheelchair and stroller questions → the Korean wording handsFreeReply() answers with
// "not verified" guidance and a Korean question to show staff. Place names are not needed there.
function plannerLanguageAccess(q) {
  const s = plannerLanguageNormalize(q);
  if (!s || /[가-힣]/.test(s)) return null;
  if (/車椅子|車いす|[轮輪]椅|wheelchair/i.test(s) &&
      /レストラン|食堂|飲食店|お店|店|席|テーブル|[餐饭飯][馆館厅廳]|[饭飯]店|桌|restaurant|table|cafe|café/i.test(s) &&
      /段差|移乗|乗り移|座ったまま|移れ|[台臺]阶|[门門]槛|坎|无障碍|無障礙|坐着|坐著|[换換]座|step|stair|transfer|stay seated/i.test(s))
    return "휠체어로 식당 테이블까지 턱 없이 갈 수 있어? 옮겨 앉기는 어려워";
  if (/ベビーカー|[婴嬰]儿?[车車]|[婴嬰]兒[车車]|推[车車]|stroller|pram|buggy/i.test(s) &&
      /階段|段差|楼梯|樓梯|[台臺]阶|stair|step/i.test(s) &&
      /地下鉄|駅|歩|行き方|道|地[铁鐵]|走|路|subway|metro|station|walk|route|way/i.test(s))
    return "유모차로 계단 없이 지하철에서 걸어가는 길 있어?" +
      (/おむつ|オムツ|尿布|diaper|nappy|changing table/i.test(s) ? " 기저귀 교환대도 알려줘" : "");
  return null;
}

// The on-device airport calculator reads "HH:MM" and "ホテルから空港までN分" / "从酒店到机场要N分钟".
// Rewrite the same facts said another way ("23時半", "空港まで1時間半", "去机场要一个小时") so the
// calculator can answer without the model. An hour of 1–12 without 午前/午後 stays as said: it is ambiguous.
function plannerLanguageAirportRule(q) {
  let s = String(q || "").normalize("NFKC").replace(/\s+/g, "");
  if (!s || /[가-힣]/.test(s) || !/空港|[机機][场場]/.test(s)) return null;
  const original = s;
  const pad = (n) => String(n).padStart(2, "0");
  // Clock: 午後/下午 + h時(半|m分) → 24h; bare 0 or 13–23 with 半 → HH:30.
  s = s.replace(/(午前|午後|上午|下午|晚上|夜)?(\d{1,2})[時点點](半|(\d{1,2})分)/g, (all, period, h, tail, m) => {
    let hour = Number(h);
    const minute = tail === "半" ? 30 : Number(m);
    if (minute > 59 || hour > 23) return all;
    if (period) { if (hour < 1 || hour > 12) return all; hour = hour % 12 + (/午後|下午|晚上|夜/.test(period) ? 12 : 0); }
    else if (hour >= 1 && hour <= 12) return all;
    return pad(hour) + ":" + pad(minute);
  });
  // Travel time in hours → minutes.
  const hanzi = { 一: 1, 两: 2, 兩: 2, 二: 2, 三: 3 };
  s = s.replace(/([一两兩二三]|\d{1,2})?(?:个|個)?半(?:个|個)?小[时時]|([一两兩二三]|\d{1,2})(?:个|個)?小[时時]半?|(\d{1,2})時間(半)?/g, (all, halfLead, h, jh, jhalf) => {
    if (jh) return (Number(jh) * 60 + (jhalf ? 30 : 0)) + "分";
    if (all.includes("半") && !h) return ((halfLead ? (hanzi[halfLead] ?? Number(halfLead)) : 0) * 60 + 30) + "分钟";
    return ((hanzi[h] ?? Number(h)) * 60 + (all.endsWith("半") ? 30 : 0)) + "分钟";
  });
  s = s.replace(/(\d+)分[钟鐘]/g, "$1分");
  // "想在前一天23点…到机场": the calculator reads the goal right after 想在; it works out the previous day itself.
  s = s.replace(/(想|希望|需要)(在)?前一天(?:晚上|夜里|夜裡)?(?=\d)/, "$1$2");
  // Travel phrased from the airport side only.
  if (!/(?:ホテル|宿泊先)から/.test(s)) s = s.replace(/(?<![\p{Script=Han}])(?:(金浦|仁川)?空港)まで(?:は)?(?:約)?(\d+)分/u, "ホテルから$1空港まで$2分");
  if (!/(?:从|從)酒店/.test(s)) s = s.replace(/(?:去|到)((?:金浦|仁川)?[机機][场場])(?:需要|要|约|約)?(\d+)分/, "从酒店到$1要$2分");
  return s === original ? null : s;
}

function plannerLanguageCanonical(q) {
  const s = plannerLanguageNormalize(q);
  if (!s || /[가-힣]/.test(s)) return null;

  // Confirm or dismiss a pending afternoon change ("그걸로 해" / "원래대로 둘래").
  if (/^(?:それ(?:で|に)(?:お願い|して|する)?|それでいい|それにします|就(?:这个|這個|用这个|用這個)|用这个|用這個|就这样|就這樣)$/.test(s))
    return "그걸로 해";
  if (/^(?:元のまま(?:で|にして)?|そのままで|変えないで|保持原(?:计划|計劃|行程)|不用改|还是原来的|還是原來的)$/.test(s))
    return "원래대로 둘래";

  const rain = /雨|\brain(?:ing|y|ed)?\b/i.test(s);
  const replan = /(?:立て直|組み直|作り直|考え直|練り直|やり直|再計画|もう一度.{0,6}(?:立て|組|作|考え)|重新|再(?:安排|规划|規劃|计划|計劃|排|做|定)|重排|重做|\b(?:re-?plan|redo|rebuild|re-?arrange|start over)\b|\bplan (?:it |my day |everything )?again\b)/i.test(s);
  const afternoonOnly = /(?:午後だけ|午後の予定(?:だけ)?|只(?:改|换|換)?下午|下午(?:的(?:行程|安排))?(?:改|换|換)|\b(?:just|only) (?:(?:change|replan|swap|redo) )?(?:the |my |this )?afternoon\b|\bchange (?:only |just )?(?:the |my |this )?afternoon\b|\bafternoon only\b)/i.test(s);
  if (rain && afternoonOnly) return "비 와. 오후만 바꿔줘";
  if (rain && replan) return "오늘 비 와서 다시 짜줘";

  const hanbok = plannerLanguageHanbok(s);
  if (hanbok) return hanbok;
  const arrival = plannerLanguageArrival(s);
  if (arrival) return arrival;
  const trip = plannerLanguageTrip(s);
  if (trip) return trip;
  // English transfer requests already reach the native handler with airport names intact.
  // A leave-time question can open a return card when the traveler has already given the flight time.
  const leaveTime = /何時に(?:ホテルを)?(?:出|出発)|いつ(?:ホテルを)?出(?:れ|発)|几点(?:[^，,。？?]{0,8})?(?:出发|出發|出门|出門|走|离开|離開)|什么时候(?:[^，,。？?]{0,8})?(?:出发|出發|走|离开|離開)|什麼時候(?:[^，,。？?]{0,8})?(?:出發|走|離開)/.test(s);
  // "00:20に空港に着きたい。ホテルから空港まで50分" gives an airport arrival target and a travel time:
  // that is a departure calculation, so the original words go on to the calculator and model.
  const travelTime = /\d{1,3}\s*(?:分|分钟|分鐘)|\d{1,2}(?:\.\d)?\s*(?:時間|个?小[时時]|個小[时時])|[一两兩二三]?个?半\s*小[时時]|半小[时時]|一個半小時/.test(s);
  const airportTarget = /(?:\d{1,2}:\d{2}|\d{1,2}\s*[時点點])[^。．.！!？?]{0,12}(?:空港|[机機][场場])|(?:空港|[机機][场場])[^。．.！!？?]{0,6}(?:\d{1,2}:\d{2}|\d{1,2}\s*[時点點])/.test(s);
  const departureCalc = airportTarget && /着|到|抵/.test(s) &&
    (travelTime || (leaveTime && /着きたい|到着したい|希望|想|需要/.test(s)));
  const journey = /[\u3040-\u30ff\u3400-\u9fff]/.test(s) && !departureCalc
    ? plannerLanguageJourney(s, { requireReturnFlight: leaveTime }) : null;
  if (journey) return journey;

  if (/^(?:私|僕|俺)?(?:は)?\s*今日(?:は|って)?\s*(?:何(?:を)?\s*(?:しよう(?:かな)?|する|したらいい|すればいい|しようか)|どこ(?:に|へ)?\s*行こう(?:かな)?)(?:か|かな)?$/.test(s) ||
      /^(?:我)?\s*今天\s*(?:我)?\s*(?:该|該|要|可以|能)?\s*(?:做|干|幹|玩)\s*(?:点|點)?\s*(?:什么|什麼|啥)(?:好|呢|吧)?$|^(?:我)?\s*今天\s*(?:该|該|要)?\s*去哪(?:儿|兒|里|裡)?\s*(?:玩)?(?:好|呢)?$/.test(s) ||
      /^what (?:should|can|could|shall) (?:i|we) do today$|^what to do today$|^any plans? for today$/i.test(s))
    return "오늘 뭐 할까";
  return null;
}

// Example chips per language; every entry is recognised by the planner.
function plannerLanguageExamples(lang) {
  const rows = {
    ko: ["오늘 뭐 할까?", "오늘 비 와서 다시 짜줘", "27일부터 3일간 여행 일정 짜줘"],
    en: ["What should I do today?", "It's raining today. Replan my day.", "Plan my trip from the 27th for 3 days."],
    ja: ["今日何しよう？", "雨で予定が崩れたので立て直して", "27日から3日間の旅行プランを作って"],
    zh: ["今天做什么好？", "下雨了，帮我重新安排行程", "27号开始玩三天，帮我安排行程"],
  }[lang] || [];
  return rows.map((text) => ({ text, canonical: lang === "ko" ? text : plannerLanguageCanonical(text) }));
}

// Wrap the global request handlers after every deferred script has run. Deferred scripts
// execute while readyState is already "interactive", so wait for DOMContentLoaded; handlers
// that are already wrapped are skipped, which makes repeated calls safe.
function plannerLanguageInstall() {
  for (const name of ["plannerArrivalVisit", "handlePlannerJourneyRequest", "plannerRequest", "itineraryRequest"]) {
    const original = globalThis[name];
    if (typeof original !== "function" || original.plannerLanguage) continue;
    const wrapped = function (q, ...rest) {
      const canonical = (typeof q === "string" && plannerLanguageCanonical(q)) || q;
      if (name === "handlePlannerJourneyRequest") return original.call(this, canonical, rest[0], rest[1] ?? q);
      return original.call(this, canonical, ...rest);
    };
    wrapped.plannerLanguage = true;
    globalThis[name] = wrapped;
  }
  // Keep the original traveler wording for all other requests.
  const reply = globalThis.handsFreeReply;
  if (typeof reply === "function" && !reply.plannerLanguage) {
    const wrapped = function (q, ...rest) {
      return reply.call(this, (typeof q === "string" && plannerLanguageAccess(q)) || q, ...rest);
    };
    wrapped.plannerLanguage = true;
    globalThis.handsFreeReply = wrapped;
  }
}
if (typeof document !== "undefined") {
  if (document.readyState === "complete") plannerLanguageInstall();
  else {
    document.addEventListener("DOMContentLoaded", plannerLanguageInstall, { once: true });
    globalThis.addEventListener?.("load", plannerLanguageInstall, { once: true });
  }
}
