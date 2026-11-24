"use strict";

let travelArea = "";
let locatingTravelArea = false;

function inferTravelStage() {
  const { date } = koreaClock();
  const { arrival, departure } = state.trip;
  if (date < arrival) return 0;
  if (date > departure) return 4;
  if (date === departure && date !== arrival) return 3;
  return date === arrival ? 1 : 2;
}

const travelAreaNames = {
  airport: ["인천공항 인근", "Near Incheon Airport"],
  market: ["광장시장 인근", "Near Gwangjang Market"],
  seoul: ["서울 도심 인근", "Near central Seoul"],
  other: ["서울 시안 지역 밖", "Outside the sample area"],
};

function travelAreaFor(latitude, longitude, accuracy) {
  // Broad demo areas only. No raw location is retained or sent to a server.
  const near = (lat, lon, radius) =>
    Math.hypot((latitude - lat) * 111, (longitude - lon) * 88) +
      accuracy / 1000 <= radius;
  if (near(37.468, 126.445, 6)) return "airport";
  if (near(37.57, 126.9996, 0.65)) return "market";
  if (near(37.5665, 126.978, 12)) return "seoul";
  return "other";
}

function travelNextStop() {
  const { date } = koreaClock();
  if (state.contextManualStage && state.stage === 2 &&
      (date < state.trip.arrival || date > state.trip.departure)) {
    return ordered().find((item) => item.date === localDate()) || nextTripStop();
  }
  return nextTripStop();
}

const travelPrompts = {
  flight: ["plane", "비행기 시간을 어떻게 확인해?", "How do I check my flight time?"],
  tmoney: ["card", "티머니를 어떻게 사고 써?", "How do I buy and use Tmoney?"],
  prepare: ["case", "한국 여행 전에 뭘 준비해?", "What should I prepare for Korea?"],
  transfer: ["train", "공항에서 숙소로 어떻게 가?", "How do I get from the airport to my hotel?"],
  hotel: ["pin", "숙소에 체크인할 때 뭐가 필요해?", "What do I need to check in at my hotel?"],
  next: ["calendar", "다음 일정은 뭐야?", "What’s my next stop?"],
  indoors: ["art", "실내에서 갈 만한 곳 있어?", "Where can I go indoors?"],
  menu: ["scan", "메뉴판 읽고 주문하는 걸 도와줘", "Help me read a menu and order"],
  stepfree: ["route", "계단 없이 이동하려면?", "How do I get around without stairs?"],
  airport: ["clock", "공항에 가려면 언제 출발해?", "When should I leave for the airport?"],
  refund: ["wallet", "남은 티머니 잔액은 어떻게 해?", "What can I do with my Tmoney balance?"],
  recap: ["book", "이번 여행을 정리해 줘", "Give me a trip recap"],
  spend: ["wallet", "여행에 얼마 썼어?", "How much did I spend on my trip?"],
  review: ["pen", "여행 후기를 남길래", "I’d like to leave a travel review"],
};

const travelSay = {
  hello: ["안녕하세요.", "[an.njʌŋ.ha.se.jo]", "Hello."],
  thankyou: ["감사합니다.", "[kam.sa.ham.ni.da]", "Thank you."],
  card: ["티머니 카드 주세요.", "[tʰi.mʌ.ni kʰa.dɯ tɕu.se.jo]", "A Tmoney card, please."],
  elevator: ["엘리베이터가 어디예요?", "[el.li.be.i.tʰʌ.ɡa ʌ.di.je.jo]", "Where is the elevator?"],
  checkin: ["체크인하려고요.", "[tɕʰe.kʰɯ.in.ha.ɾjʌ.ɡo.jo]", "I’d like to check in."],
  restroom: ["화장실이 어디예요?", "[hwa.dʑaŋ.ɕi.ɾi ʌ.di.je.jo]", "Where is the restroom?"],
  order: ["이거 하나 주세요.", "[i.ɡʌ ha.na tɕu.se.jo]", "One of these, please."],
  price: ["얼마예요?", "[ʌl.ma.je.jo]", "How much is it?"],
  help: ["도와주세요.", "[to.wa.dʑu.se.jo]", "Please help me."],
  gate: ["탑승구가 어디예요?", "[tʰap̚.s͈ɯŋ.ɡu.ɡa ʌ.di.je.jo]", "Where is the boarding gate?"],
  receipt: ["영수증 주세요.", "[jʌŋ.su.dʑɯŋ tɕu.se.jo]", "A receipt, please."],
  goodbye: ["또 만나요.", "[t͈o man.na.jo]", "See you again."],
};

function travelSuggestionSet() {
  const next = travelNextStop();
  const food = travelArea === "market" || directory[next?.place]?.type === "markets";
  const atAirport = travelArea === "airport";
  const stepfree = state.stepfree || atAirport;
  const exploreTopic = atAirport ? "flight" : food ? "menu" : "indoors";
  const exploreAction = stepfree ? "stepfree" : food ? "indoors" : "menu";
  return [
    [["flight", "tmoney", "prepare"], ["hello", "card"]],
    [["transfer", "tmoney", stepfree ? "stepfree" : "hotel"], ["card", stepfree ? "elevator" : "checkin"]],
    [["next", exploreTopic, exploreAction], food ? ["order", "price"] : ["restroom", stepfree ? "elevator" : "help"]],
    [["airport", "flight", "refund"], ["gate", "elevator"]],
    [["recap", "spend", "review"], ["thankyou", "goodbye"]],
  ][state.stage];
}

function travelQuestion(key) {
  const [, ko, en] = travelPrompts[key];
  return t(ko, en);
}

function contextPromptKey(question) {
  const exact = Object.keys(travelPrompts).find((key) => travelQuestion(key) === question);
  if (exact) return exact;
  const short = question.trim().replace(/[?.!？！。]+$/, "");
  if (/^(?:비행기|항공편)\s*시간(?:\s*확인)?$|^flight time$/i.test(short)) return "flight";
  if (/^티머니\s*(?:사는\s*방법|구매(?:\s*방법)?)$|^how to buy t-?money$/i.test(short)) return "tmoney";
}

function contextReply(key) {
  const info = (page, ko, en) => ({ ...localPage(page), text: t(ko, en) });
  switch (key) {
    case "flight": {
      const { flight, arrival, departure, arrivalTime, departureTime } = state.trip;
      const schedule = (label, day, time) => `${label} · ${dateLabel(day)}${time ? ` ${time} KST` : ""}`;
      return {
        ...localPage("trip"),
        text: [
          flight ? t("저장된 편명", "Saved flight") + " · " + flight : t("저장된 편명이 없어요.", "No flight number saved yet."),
          schedule(t("한국 도착", "Arrival in Korea"), arrival, arrivalTime),
          schedule(t("한국 출발", "Departure from Korea"), departure, departureTime),
          t(
            "전자 항공권에서 현지 출발·도착 시각과 터미널을 확인하세요. 지연이나 탑승구 변경은 항공사 안내에서 확인할 수 있어요.",
            "Check the local departure and arrival times and terminal on your e-ticket. Check airline notices for delays and gate changes.",
          ),
        ].join("\n"),
      };
    }
    case "tmoney":
      return info("card",
        "교통카드를 파는 편의점이나 공항 교통센터에서 티머니를 사세요. 충전할 원화를 준비하고 버스·지하철은 타고 내릴 때 모두 태그하세요.",
        "Buy Tmoney at a convenience store that sells transit cards or at the airport transport center. Have Korean won ready for top-ups, then tap on and off buses and the subway.");
    case "prepare":
      return info("trip",
        "여권과 국적에 맞는 입국 요건을 확인하세요. 여행 준비에 항공편·숙소를 저장하고, 도착 후 첫 이동과 통신 수단을 정해 두세요.",
        "Check your passport and the entry requirements for your nationality. Save your flight and hotel, then plan your first transfer and mobile data.");
    case "transfer":
      return {
        ...localPage(state.trip.hotel ? "transit" : "trip"),
        text: [
          state.trip.hotel ? t("도착지", "Destination") + " · " + state.trip.hotel : t("숙소 이름이나 주소를 먼저 입력하세요.", "Add your hotel name or address first."),
          t(
            "서울역이나 지하철로 이어가려면 공항철도를, 숙소 가까이에 정류장이 있으면 공항버스를 비교하세요. 짐이 많거나 환승이 어렵다면 택시도 살펴보세요.",
            "Compare the airport railway for Seoul Station or subway connections and airport buses for stops close to your hotel. Consider a taxi for heavy luggage or difficult transfers.",
          ),
        ].join("\n"),
      };
    case "hotel":
      return info("trip",
        "숙소 이름과 한글 주소, 예약자 이름, 체크인 시각을 확인하고 여권과 예약 확인서를 준비하세요. 일찍 도착하면 짐을 맡길 수 있는지 물어보세요.",
        "Check the hotel name, Korean address, booking name and check-in time. Have your passport and booking confirmation ready. If you arrive early, ask about luggage storage.");
    case "next": {
      const next = travelNextStop();
      return next
        ? { ...localPage("plan"), text: `${dateLabel(next.date)} · ${next.time} · ${nameOf(next)}` }
        : agendaReply();
    }
    case "indoors":
      return starterReply("indoor");
    case "menu":
      return info("scan",
        "메뉴판 사진을 올리면 읽고 주문 표현을 준비할 수 있어요. 메뉴를 가리키며 ‘이거 하나 주세요’라고 하면 됩니다.",
        "Add a menu photo to read it and prepare your order. Point at the dish and say ‘이거 하나 주세요’ (One of these, please).");
    case "stepfree":
      return info("access",
        "역마다 엘리베이터가 있는 출입구와 환승 경로가 달라요. 출발 전에 출입구, 승강장까지의 경로, 시설 운영 상태를 확인하세요.",
        "Elevator entrances and transfer routes differ by station. Check the entrance, the route to the platform and the elevator’s operating status before you leave.");
    case "airport":
      return airportReply();
    case "refund":
      return info("card",
        "마지막 이동까지 카드를 쓰고 잔액을 확인하세요. 환불 가능 장소, 한도와 수수료는 카드 종류에 따라 달라요.",
        "Use your card for your last ride, then check the balance. Refund locations, limits and fees depend on the card type.");
    case "recap":
      return starterReply("recap");
    case "spend":
      return expenseReply();
    case "review":
      return info("review",
        "다시 가고 싶은 장소, 좋았던 동선, 다른 여행자가 미리 알면 좋은 점을 기록해 보세요.",
        "Record places you’d return to, routes that worked well and tips for the next traveler.");
  }
}

function travelContextPanel({ inDialog = false } = {}) {
  const [prompts, phrases] = travelSuggestionSet();
  const next = state.stage === 2 && travelNextStop();
  const context = [
    pair(stageNames[state.stage]),
    travelArea && pair(travelAreaNames[travelArea]),
    next && `${next.time} ${nameOf(next)}`,
  ].filter(Boolean).join(" · ");
  const locationLabel = locatingTravelArea
    ? t("위치 확인 중", "Locating…")
    : travelArea ? t("위치 끄기", "Clear location") : t("내 위치 사용", "Use my location");
  return `
    <section class="ma-context-panel" aria-label="${esc(t("여행 추천", "Trip suggestions"))}">
      <header class="ma-context-head">
        <div>${inDialog ? "" : `<h2>${esc(t("지금 필요한 정보", "What you might need now"))}</h2>`}
          <p class="ma-context-source">${esc(context)}</p>
        </div>
        <div class="ma-context-actions">
          ${inDialog ? button("stages", t("여행 단계", "Travel stage"), "chip", "calendar") : ""}
          ${state.contextManualStage ? button("travel-context/auto", t("일정 기준으로", "Use trip dates"), "chip", "calendar") : ""}
          <button class="chip" type="button" data-action="travel-context/location"
            aria-disabled="${locatingTravelArea}" title="${esc(t("위치는 이 앱의 추천에만 사용해요.", "Location is used only for suggestions in this app."))}">
            ${icon("pin")}<span>${esc(locationLabel)}</span>
          </button>
        </div>
      </header>
      <div class="ma-context-grid">
        <section class="ma-context-suggestions">
          <h3>${esc(t("마중에게 물어보기", "Ask Majung"))}</h3>
          ${prompts.map((key) => `<button class="ma-context-prompt" type="button" data-action="travel-context/ask/${key}" ${studio.busy ? "disabled" : ""}>
            <i>${icon(travelPrompts[key][0])}</i><span>${esc(travelQuestion(key))}</span>${icon("chevron")}
          </button>`).join("")}
        </section>
        <section class="ma-context-phrases">
          <h3>${esc(t("지금 쓰는 한국어", "Korean for right now"))}</h3>
          ${phrases.map((key) => {
            const [ko, ipa, en] = travelSay[key];
            const meaning = state.lang === "ko" ? "" : t(ko, en);
            return `<button class="ma-context-phrase" type="button" data-action="travel-context/say/${key}" aria-label="${esc(t("한국어 듣기", "Play Korean") + " · " + ko + (meaning ? " · " + meaning : ""))}">
              <i>${icon("sound")}</i><span><b lang="ko">${esc(ko)}</b><small lang="und" dir="ltr">${esc(ipa)}</small>${meaning ? `<small>${esc(meaning)}</small>` : ""}</span>
            </button>`;
          }).join("")}
        </section>
      </div>
    </section>`;
}

function openTravelContext() {
  dialog(t("지금 필요한 정보", "What you might need now"), travelContextPanel({ inDialog: true }), "travel-context");
}

function refreshTravelContext() {
  const active = document.activeElement?.dataset.action;
  const opener = returnFocus?.dataset.action;
  render();
  if (layer.querySelector('dialog[data-kind="travel-context"]')) {
    if (opener) {
      const matches = shell.querySelectorAll(`[data-action="${CSS.escape(opener)}"]`);
      returnFocus = Array.from(matches).find((control) => control.getClientRects().length);
    }
    openTravelContext();
    const button = active && layer.querySelector(`[data-action="${CSS.escape(active)}"]`);
    (button || layer.querySelector('[data-action="travel-context/location"]'))?.focus();
  }
}

function useTravelLocation() {
  if (locatingTravelArea) return;
  if (travelArea) {
    travelArea = "";
    refreshTravelContext();
    return;
  }
  if (!navigator.geolocation) {
    notify(t("이 브라우저에서는 위치를 사용할 수 없어요.", "Location is unavailable in this browser."));
    return;
  }
  locatingTravelArea = true;
  // Start permission from the click, then update the panel while it resolves.
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      locatingTravelArea = false;
      travelArea = travelAreaFor(coords.latitude, coords.longitude, coords.accuracy);
      refreshTravelContext();
    },
    () => {
      locatingTravelArea = false;
      refreshTravelContext();
      notify(t("위치를 확인하지 못해 여행 일정으로 추천해요.", "Location unavailable. Suggestions use your trip details."));
    },
    { maximumAge: 60_000, timeout: 8_000 },
  );
  refreshTravelContext();
}

document.addEventListener("click", (event) => {
  const action = event.target.closest('[data-action^="travel-context/"]')?.dataset.action;
  if (!action) return;
  const [, command, key] = action.split("/");
  if (command === "open") openTravelContext();
  if (command === "auto") {
    state.contextManualStage = false;
    persist();
    refreshTravelContext();
  }
  if (command === "location") useTravelLocation();
  if (command === "ask" && Object.hasOwn(travelPrompts, key) && !studio.busy) {
    closeDialog(false);
    sendTurn(travelQuestion(key), key);
  }
  if (command === "say" && Object.hasOwn(travelSay, key) && !studio.busy) {
    const [text] = travelSay[key];
    if (voiceSession.phase !== "off") {
      voiceBeforeTurn();
      voiceSession.turn = null;
      voiceSpeak(text, "ko");
    } else {
      const original = ui.customPhrase;
      ui.customPhrase = text;
      try { dispatch("speak"); }
      finally { ui.customPhrase = original; }
    }
  }
});
