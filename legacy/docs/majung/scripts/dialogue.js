"use strict";

function turn(role, kind, data = {}) {
  const row = { ...data, id: newRecordId(), role, kind };
  turns().push(row);
  return row;
}
function findTurn(id) {
  return turns().find((row) => row.id === id);
}
function withFormContext(ctx, work) {
  const original = {
    edit: ui.edit,
    place: ui.place,
    entryDay: ui.entryDay,
    receipt: ui.receipt,
  };
  Object.assign(ui, {
    edit: ctx.edit || "",
    place: ctx.place || "",
    entryDay: ctx.entryDay || "",
    receipt: ctx.receipt || null,
  });
  try {
    return work();
  } finally {
    Object.assign(ui, original);
  }
}
const formCollections = {
  item: "itinerary",
  expense: "expenses",
  review: "reviews",
};
const inlineForms = ["item", "expense", "trip", "depart", "review"];
function originalRecord(kind, ctx) {
  if (ctx.edit && formCollections[kind])
    return getItem(state[formCollections[kind]], ctx.edit);
  if (kind === "trip") return state.trip;
  if (kind === "depart")
    return [state.departTarget, state.travelMinutes, state.extraMinutes];
}
function formReply(kind, values, ctx = {}) {
  const original = originalRecord(kind, ctx);
  const host = document.createElement("div");
  host.innerHTML = withFormContext(ctx, () => screens[formPages[kind]]());
  const defaults = Object.fromEntries(new FormData(host.querySelector("form")));
  return {
    kind: "form",
    formKind: kind,
    ctx,
    values: { ...defaults, ...values },
    original: JSON.stringify(original),
  };
}
function inlineForm(row) {
  const host = document.createElement("div");
  host.innerHTML = withFormContext(row.ctx, () =>
    screens[formPages[row.formKind]](),
  );
  const f = host.querySelector("form");
  f.dataset.turn = row.id;
  for (const [name, value] of Object.entries(row.values)) {
    const el = f.elements.namedItem(name);
    if (!el || value == null) continue;
    el.value = String(value);
    if (el.tagName === "SELECT") {
      for (const o of el.options) o.toggleAttribute("selected", o.selected);
    } else if (el.tagName === "TEXTAREA") el.textContent = el.value;
    else el.setAttribute("value", el.value);
  }
  const compact = !row.editing && f.checkValidity();
  let summary = "";
  if (compact) {
    f.id = "proposal-" + row.id;
    f.hidden = true;
    const fields = controls(f).filter(
      (v) => v.value && !(v.key === "locked" && v.value === "no"),
    );
    const rows = fields
      .map((v) => {
        const value =
          v.options?.find((opt) => opt.value === v.value)?.label || v.value;
        return (
          "<div><dt>" +
          esc(v.label) +
          "</dt><dd>" +
          esc(["limit", "cost"].includes(v.key) ? money(value) : value) +
          "</dd></div>"
        );
      })
      .join("");
    summary =
      '<dl class="ma-facts">' +
      rows +
      '</dl><div class="ma-confirm-actions"><button class="primary" type="submit" form="' +
      f.id +
      '">' +
      esc(f.querySelector("[type=submit]").textContent) +
      "</button>" +
      button("chat/edit/" + row.id, t("수정", "Edit"), "ma-link", "pen") +
      "</div>";
  }
  return (
    '<div class="ma-response-card"><h3>' +
    esc(pair(pages[formPages[row.formKind]])) +
    "</h3>" +
    summary +
    f.outerHTML +
    '<small class="ma-reply-hint">' +
    esc(approvalHint()) +
    "</small>" +
    button("chat/cancel/" + row.id, t("취소", "Cancel"), "ma-link") +
    "</div>"
  );
}
function completeTurn(id, data = {}) {
  const row = findTurn(id);
  if (!row || row.done) return;
  row.done = true;
  row.receipt = [
    data.name || data.text,
    data.time,
    data.cost !== undefined ? money(data.cost) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  if (row.confirmedByMessage)
    turn("assistant", "text", {
      text: [t("저장했어요.", "Saved."), row.receipt].filter(Boolean).join(" "),
    });
  closeDialog(false);
  persist();
  studio.follow = true;
  render();
  notify(t("저장했어요.", "Saved."));
}
function submitTurn(f) {
  const row = findTurn(f.dataset.turn);
  if (!row || row.done || row.cancelled) return;
  if (row.original !== JSON.stringify(originalRecord(row.formKind, row.ctx))) {
    notify(
      t(
        "여행 정보가 변경됐어요. 다시 요청해 주세요.",
        "Trip details changed. Please ask again.",
      ),
    );
    return;
  }
  const extra = captureDecision(() =>
    withFormContext(row.ctx, () => submitForm(f)),
  );
  if (extra) postChatReply(extra);
}
document.addEventListener("input", (e) => {
  const id = e.target.form?.dataset.turn;
  if (id && e.target.name) {
    const row = findTurn(id);
    if (row && !row.done) row.values[e.target.name] = e.target.value;
  }
});
function placeAnswer(ids, day) {
  return { kind: "places", ids, day };
}
function placeCards(row) {
  const addLabel = t("일정에 추가", "Add to itinerary");
  const cards = row.ids
    .filter((id) => directory[id])
    .map((id, index) => {
      const hours = hoursFor(id, row.day);
      const name = pair(places[id][0]);
      const saved = state.saved.includes(id);
      const layout = index === 0 ? "ma-result-lead" : "ma-result-compact";
      const hoursLabel = hours.closed
        ? t("휴관", "Closed")
        : `${asClock(hours.start)}–${asClock(hours.end)}`;
      return `
        <article class="ma-result ${layout}">
          <button type="button" class="ma-place-main" data-action="place/${esc(id)}">
            <img class="ma-place-photo" src="assets/photos/${esc(id)}.webp" alt="" decoding="async">
            <span class="ma-place-copy">
              <b class="ma-place-name">${esc(name)}</b>
              <small class="ma-place-facts">
                <bdi class="ma-place-hours${hours.closed ? " is-closed" : ""}">${esc(hoursLabel)}</bdi>
                <span aria-hidden="true">·</span>
                <bdi class="ma-place-fee">${esc(feeLabel(id))}</bdi>
              </small>
            </span>
          </button>
          <div class="ma-place-actions">
            <button type="button" class="ma-place-add" data-action="fromplace/${esc(id)}/${esc(row.day)}"
              aria-label="${esc(`${addLabel} · ${name}`)}">
              ${icon("plus")}<span>${esc(addLabel)}</span>
            </button>
            <button type="button" class="ma-save${saved ? " selected" : ""}"
              data-action="save/${esc(id)}" aria-pressed="${saved}"
              aria-label="${esc(`${t("찜하기", "Save")} · ${name}`)}">
              ${icon("heart")}
            </button>
          </div>
        </article>`;
    })
    .join("");
  return `
    <div class="ma-results">
      <small class="ma-result-date">
        <time datetime="${esc(row.day)}">${esc(dateLabel(row.day))}</time> · ${esc(t("방문일", "Visit date"))}
      </small>
      ${cards}
      ${linkPage("explore", "ma-link")}
    </div>`;
}
function agendaReply() {
  const rows = ordered().map((i) => ({ ...i }));
  return {
    kind: "agenda",
    rows,
    text: rows.length
      ? t(
          "정해둔 일정을 방문 순서대로 정리했어요.",
          "Here are your planned stops in order.",
        )
      : t(
          "아직 일정이 없어요. 첫 장소를 추가하세요.",
          "No stops yet. Add your first place.",
        ),
  };
}
function expenseReply() {
  return {
    kind: "budget",
    limit: state.trip.limit,
    spent: sum(state.expenses),
    estimate: costTotal(),
  };
}
// Saved chat replies also contain standalone Korean questions to show local staff.
function replyParagraphs(text) {
  return String(text).split(/\n\s*\n/).map(paragraph => {
    const korean = /\p{Script=Hangul}/u.test(paragraph) &&
      /^[\p{Script=Hangul}\p{P}\p{N}\s]+$/u.test(paragraph);
    return (korean ? '<p lang="ko">' : '<p>') + esc(paragraph) + '</p>';
  }).join("");
}

function renderReply(row) {
  if (row.cancelled) return "<p>" + t("취소했어요.", "Cancelled.") + "</p>";
  if (row.done && row.confirmedByMessage)
    return (
      "<p>" +
      esc(pair(pages[formPages[row.formKind]])) +
      " · " +
      esc(row.receipt || t("확인", "Confirm")) +
      "</p>"
    );
  if (row.done)
    return (
      '<p class="ma-done">' +
      icon("check") +
      "<b>" +
      t("저장했어요.", "Saved.") +
      "</b></p><p>" +
      esc(row.receipt) +
      "</p>"
    );
  const msg = row.text ? replyParagraphs(row.text) : "";
  switch (row.kind) {
    case "chat-mobility":
      return chatMobilityReply(row);
    case "chat-photo":
      return chatPhotoReply(row);
    case "airport-targets":
      return msg + '<div class="actions airport-targets">' + row.targets.map(target =>
        '<a class="chip" href="#depart?' + esc(new URLSearchParams({ id: row.id, target }).toString()) +
        '">' + esc(target) + '</a>').join("") + '</div>';
    case "airport-departure":
      return msg + '<div class="actions">' + plannerTransferLink("departure") +
        button("go/depart", t("출발 시각 계산", "Calculate departure"), "chip") + '</div>';
    case "planner-transfers": {
      const choices = row.dates.length ? row.dates.map(day => plannerTransferChoices({
        ...row.params, scope: "request", start: day, end: day, basis: row.basis,
      })).join("") : plannerTransferChoices(row.params);
      return '<p>' + esc(t("공항 이동 계획", "Airport transfer plan")) + '</p>' + choices;
    }
    case "planner-city":
      return msg + '<div class="actions planner-city-links">' +
        Object.entries(plannerCities).map(([city, names]) => '<button type="button" class="chip" data-chat-plan-city="' + city +
          '" data-row="' + esc(row.id) + '">' + esc(pair(names)) + '</button>').join("") + '</div>';
    case "arrival-visit": {
      const transfer = new URLSearchParams(row.transfer || { scope: "trip", journey: "arrival" });
      if (!transfer.has("city") && row.city) transfer.set("city", row.city);
      const visits = new URLSearchParams(transfer.get("scope") === "request" ? transfer : { scope: "today" });
      visits.delete("journey");
      if (row.city) visits.set("city", row.city);
      return msg + '<div class="actions"><a class="chip" href="#planner?' + esc(transfer.toString()) + '">' +
        esc(t("공항에서 시내로", "From the airport to the city")) + '</a>' +
        (row.city ? '<a class="chip" href="#planner?' + esc(visits.toString()) + '">' +
          esc(t("시내 도착 뒤 코스 보기", "See stops after reaching the city")) + '</a>' : '') + '</div>';
    }
    case "rail-alternatives":
      return msg + '<div class="actions">' + external("rail", transport[4][7], t("코레일 열차 조회", "Check trains with KORAIL")) +
        external("express-bus", transport[3][7], t("고속버스 조회", "Check express buses")) + '</div>';
    case "planner-link":
      return '<a class="ma-inline-action" href="#planner?' +
        esc(new URLSearchParams(row.params).toString()) + '">' +
        esc(row.params?.journey === "departure" ? t("귀국 · 공항으로", "Departure · to airport") :
          row.params?.journey === "arrival" ? t("입국 · 숙소로", "Arrival · to accommodation") :
          t("추천 코스 미리보기", "Preview your suggested itinerary")) + "</a>";
    case "chat-plan":
      return chatPlanReply(row);
    case "itinerary-day": {
      const current = ordered().filter(item => item.date === row.date);
      const changed = current.length !== row.rows.length || current.some((item, i) =>
        ["id", "time", "end", "place", "name", "locked"].some(key => item[key] !== row.rows[i][key]));
      if (!changed) return itineraryCard(row);
      return '<p>' + esc(t("이 답변은 일정을 바꾸기 전에 받았어요.", "This reply shows your itinerary before it changed.")) +
        '</p>' + button("go/plan", t("내 일정 보기", "View saved itinerary"), "ma-link") +
        (row.chooseManual ? "" : itineraryCard({ ...row, canChange: false }));
    }
    case "itinerary-change":
      return itineraryCard(row);
    case "itinerary-move":
      return itineraryMoveCard(row);
    case "decision":
      return renderDecision(row);
    case "builder":
      return (
        msg +
        '<div class="ma-response-card"><h3>' +
        esc(pair(pages.builder)) +
        "</h3><small>" +
        esc(dateLabel(row.day)) +
        '</small><dl class="ma-facts">' +
        row.stops
          .map(
            (s) =>
              "<div><dt>" +
              esc(s.reason || s.time) +
              "</dt><dd>" +
              esc(pair(places[s.id][0])) +
              "</dd></div>",
          )
          .join("") +
        "</dl>" +
        (row.stops.some((s) => !s.reason)
          ? button(
              "chat/commit/" + row.id,
              t("일정에 추가", "Add to itinerary"),
              "ma-inline-action",
              "plus",
            )
          : "") +
        '<small class="ma-reply-hint">' +
        esc(approvalHint()) +
        "</small>" +
        linkPage("builder", "ma-link") +
        "</div>"
      );
    case "agenda":
      return msg + agendaRows(row.rows) + linkPage("plan", "ma-link");
    case "nextJourney": {
      const stop = getItem(state.itinerary, row.stopId);
      return msg + (stop ? nextTripTravelCard(stop) : linkPage("plan", "ma-link"));
    }
    case "budget":
      return (
        msg +
        '<div class="ma-response-card"><h3>' +
        t("지출 후 남은 예산", "Budget left after spending") +
        '</h3><strong class="ma-money">' +
        esc(money(row.limit - row.spent)) +
        "</strong><small>" +
        t("기록한 지출", "Recorded spending") +
        " " +
        esc(money(row.spent)) +
        " / " +
        esc(money(row.limit)) +
        "</small><p>" +
        t("일정 포함 예상 비용", "Estimated total including planned stops") +
        " · " +
        esc(money(row.estimate)) +
        "</p>" +
        linkPage("wallet", "ma-link") +
        "</div>"
      );
    case "places":
      return msg + placeCards(row);
    case "saved":
      return (
        msg +
        '<div class="ma-response-card">' +
        row.ids
          .filter((id) => places[id])
          .map((id) =>
            button(
              "place/" + id,
              pair(places[id][0]),
              "ma-inline-action",
              places[id][5],
            ),
          )
          .join(" ") +
        linkPage("builder", "ma-link") +
        "</div>"
      );
    case "events":
      return (
        msg +
        '<div class="ma-events">' +
        row.ids
          .filter((id) => listings[id])
          .map((id) => eventCard(id))
          .join("") +
        "</div>"
      );
    case "phrase": {
      const p = expressions[row.index];
      return (
        msg +
        '<div class="ma-response-card"><small>' +
        esc(pair(p)) +
        '</small><h3 lang="ko">' +
        esc(p[2]) +
        "</h3><small>" +
        esc(p[4]) +
        "</small><p>" +
        esc(t(p[2], p[3])) +
        "</p>" +
        button(
          "chat/pronounce/" + row.index,
          t("한국어 듣기", "Play Korean"),
          "ma-inline-action",
          "sound",
        ) +
        linkPage("phrases", "ma-link") +
        "</div>"
      );
    }
    case "menu":
      return (
        msg +
        '<div class="ma-response-card"><h3>' +
        t("메뉴 원문", "Original menu item") +
        '</h3><p lang="ko">' +
        esc(row.original) +
        "</p><p>" +
        esc(row.translation) +
        "</p>" +
        button(
          "chat/showmenu/" + row.id,
          pair(pages.showcard),
          "ma-inline-action",
          "message",
        ) +
        "</div>"
      );
    case "form":
      return msg + inlineForm(row);
    case "weather": {
      const forecast = row.weatherComparison || defaultForecast;
      return (
        msg +
        (forecast ? defaultForecastBody(forecast) : row.weatherSample
          ? forecastBody(chatWeatherTarget(), row.weatherSample)
          : defaultWeatherNotice() || note(t("날씨 화면에서 예보를 조회할 수 있어요.", "Open the weather page to check the forecast."))) +
        linkPage("weather", "ma-link")
      );
    }
    case "rescue":
      return (
        msg +
        '<div class="ma-response-card">' +
        (row.anchor
          ? "<small>" +
            t("고정 예약", "Locked booking") +
            " · " +
            esc(row.anchor) +
            "</small>"
          : "") +
        row.options
          .map(
            (o) =>
              '<div class="ma-option"><div><b>' +
              esc(pair(places[o.id][0])) +
              "</b><small>" +
              o.duration +
              t("분 소요 · ", " min · ") +
              esc(money(places[o.id][3])) +
              "</small></div>" +
              button(
                "chat/apply/" + row.id + "/" + o.id,
                t("이 안 선택", "Choose route"),
                "ma-link",
              ) +
              "</div>",
          )
          .join("") +
        '<small class="ma-reply-hint">' +
        esc(
          t(
            "“첫 번째 대안으로 바꿔줘”처럼 말하거나 입력하세요.",
            "Say or type “Choose the first option”.",
          ),
        ) +
        "</small>" +
        linkPage("rescue", "ma-link") +
        "</div>"
      );
    case "action":
      return (
        msg +
        button(
          "chat/run/" + row.id,
          row.label,
          "ma-inline-action",
          row.glyph || "arrow",
        )
      );
    case "external":
      return (
        msg +
        (/^https?:\/\//i.test(row.href || "")
          ? '<div class="actions">' +
            external("handoff", row.href, row.label) +
            "</div>"
          : "")
      );
    case "help":
      return msg + prompts();
    default:
      return msg;
  }
}
function threadView() {
  return (
    '<section class="ma-thread" aria-label="' +
    t("대화", "Conversation") +
    '"><h1 class="ma-sr">' +
    t("대화", "Conversation") +
    "</h1>" +
    turns()
      .map((row) =>
        row.role === "user"
          ? '<div class="ma-user-msg"><span class="ma-sr">' +
            t("나", "You") +
            "</span>" +
            esc(row.text) +
            "</div>"
          : '<article class="ma-assistant-msg"><div class="ma-speaker">' +
            orb("tiny") +
            wordmark +
            '</div><div class="ma-answer">' +
            renderReply(row) +
            "</div></article>",
      )
      .join("") +
    (studio.busy
      ? '<p role="status" class="ma-thinking">' +
        t("요청을 확인하는 중…", "Understanding your request…") +
        "</p>"
      : "") +
    "</section>"
  );
}
function actionReply(action, text, label, glyph) {
  return { kind: "action", action, text, label, glyph };
}
function localPage(key) {
  return actionReply("go/" + key, "", pair(pages[key]), pages[key][2]);
}
const airportReply = () => ({
  kind: "airport-departure",
  text: t("탑승권의 터미널과 수속 마감을 기준으로 출발 시각을 정하세요.",
    "Plan your departure around the terminal and check-in deadline on your ticket."),
});
function rescueReply() {
  const { target, anchor, available } = rescueContext();
  const options = ["gallery", "rest"]
    .filter((id) => state.saved.includes(id) && id !== target?.place)
    .map((id) => ({ id, duration: (id === "gallery" ? 125 : 85) + ui.delay }))
    .filter((o) => available === null || o.duration <= available);
  if (!target || !options.length)
    return {
      ...localPage("rescue"),
      text: t(
        "이 조건에 맞는 대안이 없어요.",
        "No alternative fits these constraints.",
      ),
    };
  return {
    kind: "rescue",
    target: JSON.stringify(target),
    anchor: anchor ? anchor.time + " " + nameOf(anchor) : "",
    options,
    text:
      target.time +
      " " +
      nameOf(target) +
      " → " +
      t("실내 대안", "Indoor alternatives"),
  };
}
function starterReply(key) {
  if (key === "day") return agendaReply();
  if (key === "budget") return expenseReply();
  if (key === "depart") return airportReply();
  if (key === "indoor") {
    const day = localDate(),
      ids = Object.keys(directory).filter(
        (id) => directory[id].type === "museums" && !hoursFor(id, day).closed,
      );
    return ids.length
      ? placeAnswer(ids, day)
      : {
          ...localPage("explore"),
          text: t(
            "방문일에 문을 여는 박물관을 찾지 못했어요.",
            "No listed museum is open on your visit date.",
          ),
        };
  }
  if (key === "card")
    return {
      ...localPage("card"),
      text: t(
        "카드를 구입하고 충전한 뒤, 버스나 지하철을 타고 내릴 때 단말기에 대세요.",
        "Buy and top up a transit card, then tap it when entering and leaving buses or the subway.",
      ),
    };
  if (key === "recap")
    return {
      ...localPage("journal"),
      text:
        pair(pages.plan) +
        " · " +
        state.itinerary.length +
        "\n" +
        t("기록한 지출", "Recorded spending") +
        " · " +
        money(sum(state.expenses)) +
        "\n" +
        pair(pages.community) +
        " · " +
        state.reviews.length,
    };
}
// "the forest walk" names "Seoul Forest walk": every distinctive word of the stop is in the sentence.
function itemWordsMatch(q, name) {
  const words = (name || "").toLocaleLowerCase().split(/[\s·]+/).filter(word => word.length > 2 && word !== "seoul");
  const said = q.toLocaleLowerCase();
  return words.length > 0 && words.every(word => said.includes(word));
}
function translatedMatch(q, names) {
  return names.some(
    (n) => n && q.toLocaleLowerCase().includes(n.toLocaleLowerCase()),
  );
}
function matchPlace(q) {
  return Object.keys(directory).find((id) =>
    translatedMatch(q, [
      ...directory[id].names,
      directory[id].names[0].split(" ")[0],
      pair(directory[id].names),
    ]),
  );
}
function requestedTime(q) {
  const clock = q.match(/\b([01]?\d|2[0-3]):([0-5]\d)(?:\s*(am|pm))?\b/i);
  if (clock) {
    let hour = Number(clock[1]);
    if (clock[3]) {
      if (hour < 1 || hour > 12) return "";
      hour = hour % 12 + (clock[3].toLowerCase() === "pm" ? 12 : 0);
    }
    return asClock(hour * 60 + Number(clock[2]));
  }
  const kr = q.match(
    /(오전|오후|밤)?\s*(\d{1,2})\s*시(?:\s*(?:(\d{1,2})\s*분|(반)))?/,
  );
  const en = q.match(/\b(\d{1,2})\s*(am|pm)\b/i);
  if (!kr && !en) return "";
  let hour = Number(kr ? kr[2] : en[1]);
  const period = kr ? kr[1] : en[2].toLowerCase(),
    minute = kr?.[4] ? 30 : Number(kr?.[3] || 0);
  if (hour > 23 || minute > 59 || (period && (hour < 1 || hour > 12)))
    return "";
  if (period) {
    const pm = ["오후", "pm"].includes(period) || (period === "밤" && hour !== 12);
    hour = (hour % 12) + (pm ? 12 : 0);
  }
  return asClock(hour * 60 + minute);
}
function savedRouteReply(
  day = ui.buildDate || localDate(),
  start = ui.buildTime || "13:00",
) {
  return { kind: "builder", day, start, stops: buildCandidate(day, start) };
}
function localAnswer(q, ctx) {
  if (
    /^(?:뭘|무엇을)\s*할\s*수\s*있|가능한\s*(?:명령|기능)|what can you do|what can i say/i.test(
      q,
    )
  )
    return {
      kind: "text",
      text: t(
        "숙소 등록, 장소 추천, 길찾기, 일정 변경, 영수증과 지출, 한국어 주문, 공항 출발 계산을 도와드려요. 예를 들어 ‘서울역에서 경복궁 가는 길’이라고 말해 보세요.",
        "I can help with trip details, places, directions, schedule changes, receipts and spending, ordering in Korean, and airport departure times. Try ‘How do I get from Seoul Station to Gyeongbokgung Palace?’",
      ),
    };
  const starter = Object.keys(starterData).find((k) =>
    [starterLabel(k), ...starterData[k].slice(1)].includes(q),
  );
  if (starter) return starterReply(starter);
  if (/찜.*(코스|경로|일정)|saved.*(route|itinerary)|route.*saved/i.test(q))
    return savedRouteReply(
      q.match(/\d{4}-\d{2}-\d{2}/)?.[0],
      requestedTime(q) || undefined,
    );
  if (/비.*(일정|대안|공연|대신)|우천|rain.*(plan|concert)|replan/i.test(q))
    return rescueReply();
  if (
    /팬미팅|아이돌|전시회|전시.*추천|행사.*(보여|추천)|k.?pop|exhibitions|fan event/i.test(
      q,
    )
  )
    return { kind: "events", ids: Object.keys(listings) };
  if (/식당.*(표현|말|주문)|how.*(order|say).*korean/i.test(q))
    return { kind: "phrase", index: 1 };
  const place = matchPlace(q);
  const prior = turns()
    .slice(-12)
    .reverse()
    .find((r) => r.kind === "places");
  const which = /(?:첫\s*번째|첫\s*곳|first)/i.test(q)
    ? 0
    : /(?:두\s*번째|second)/i.test(q)
      ? 1
      : /(?:세\s*번째|third)/i.test(q)
        ? 2
        : -1;
  const target = place || (prior?.kind === "places" ? prior.ids[which] : null);
  if (target && /찜|저장|save|bookmark/i.test(q) && !/일정|schedule/i.test(q)) {
    if (state.saved.includes(target) && !/해제|삭제|unsave|remove/i.test(q))
      return {
        ...localPage("saved"),
        text: pair(places[target][0]) + " · " + t("찜한 곳", "Saved places"),
      };
    return actionReply(
      "save/" + target,
      pair(places[target][0]),
      state.saved.includes(target)
        ? t("찜 해제", "Unsave")
        : t("찜하기", "Save"),
      "heart",
    );
  }
  if (target && /추가|넣어|잡아|add|schedule/i.test(q)) {
    const time = requestedTime(q);
    return formReply(
      "item",
      {
        date: q.match(/\d{4}-\d{2}-\d{2}/)?.[0] || prior?.day || localDate(),
        ...(time ? { time } : {}),
      },
      { place: target },
    );
  }
  const record = [
    ...state.itinerary.map((r) => ["item", r]),
    ...state.expenses.map((r) => ["expense", r]),
    ...state.reviews.map((r) => ["review", r]),
  ]
    .filter(([kind, r]) => translatedMatch(q, [r.text || nameOf(r)]) || (kind === "item" && itemWordsMatch(q, nameOf(r))))
    .sort(
      (a, b) =>
        (b[1].text || nameOf(b[1])).length - (a[1].text || nameOf(a[1])).length,
    )[0];
  if (record && /삭제|지워|취소|delete|remove/i.test(q))
    return actionReply(
      "delete/" + record[0] + "/" + record[1].id,
      record[1].text || nameOf(record[1]),
      t("삭제", "Delete"),
      "pen",
    );
  if (record && /변경|바꿔|수정|옮겨|move|change|edit/i.test(q)) {
    const time = requestedTime(q);
    const amount = readAmount(q);
    // "내일 10시로 옮겨줘" moves the day as well as the time.
    const date = record[0] === "item" ? spokenDate(q, record[1].date) : "";
    const fields = record[0] === "item" ? { ...(time ? { time } : {}), ...(date && date !== record[1].date ? { date } : {}) } : {};
    if (record[0] === "expense" && amount) fields.cost = amount.value;
    return formReply(record[0], fields, { edit: record[1].id });
  }
  if (target) return placeAnswer([target], localDate());
  if (
    /예산|budget/i.test(q) &&
    /변경|수정|바꿔|잡아|설정|change|set/i.test(q)
  ) {
    const amount = readAmount(q);
    return formReply("trip", amount ? { limit: amount.value } : {});
  }
  if (/박물관|미술관|실내|museum|indoor/i.test(q))
    return starterReply("indoor");
  if (
    /예산|잔액|budget|how much.*left/i.test(q) &&
    !/변경|수정|바꿔|설정|change|set/i.test(q)
  )
    return expenseReply();
  if (/날씨|기온|weather|forecast/i.test(q)) return { kind: "weather" };
  if (/공항.*(언제|몇 시)|when.*airport/i.test(q)) return airportReply();
  if (
    /어디.*(갈까|가면|갈지)|가\s*볼\s*만한|갈\s*만한|장소.*추천|서울.*(처음|추천)|what.*(visit|see in seoul)|where.*(should|can).*go|places to visit/i.test(
      q,
    )
  ) {
    const day = localDate();
    const ids = ["palace", "national", "market", "deok"]
      .filter((id) => !hoursFor(id, day).closed)
      .slice(0, 3);
    return {
      ...placeAnswer(ids, day),
      text: t(
        "여행일에 문을 여는 서울의 장소를 골랐어요.",
        "Here are places in Seoul that open on your travel date.",
      ),
    };
  }
  const result = matchLocal(q);
  if (result.offer) return replyForOffer(result.offer, result.values, "", ctx);
  return {
    kind: "help",
    text: t(
      "어떤 일정이나 장소를 말씀하시는지 조금 더 알려주세요.",
      "Tell me a little more about the stop or place you have in mind.",
    ),
  };
}
function replyForOffer(o, values, message, ctx) {
  const [action, key, sub] = o.id.split("/");
  if (action === "draft") {
    const draft = findTurn(key);
    if (draft && !draft.done && !draft.cancelled) {
      draft.cancelled = true;
      return {
        ...formReply(draft.formKind, { ...draft.values, ...values }, draft.ctx),
        text: message,
      };
    }
  }
  if (action === "form" && inlineForms.includes(key)) {
    const fields =
      o.current && ctx.formKind === key ? { ...ctx.fields, ...values } : values;
    return { ...formReply(key, fields, o.current ? ctx : {}), text: message };
  }
  if (
    action === "form" &&
    key === "menu" &&
    typeof values.original === "string" &&
    typeof values.translation === "string"
  ) {
    return {
      kind: "menu",
      original: values.original.slice(0, 800),
      translation: values.translation.slice(0, 800),
      text: message,
    };
  }
  if (action === "form" && readForms.has(key) && Object.keys(values).length)
    return { ...actionReply(o.id, message, o.label), values, immediate: true };
  if (action === "external" && /^https?:\/\//i.test(o.href || ""))
    return {
      kind: "external",
      href: o.href,
      label: o.label.replace(/\s*↗$/, ""),
      text: message,
    };
  if (action === "go") {
    const structured = {
      plan: agendaReply,
      builder: savedRouteReply,
      wallet: expenseReply,
      rescue: rescueReply,
      depart: airportReply,
      card: () => starterReply("card"),
      saved: () => ({ kind: "saved", ids: [...state.saved] }),
      phrases: () => ({ kind: "phrase", index: 0 }),
      weather: () => ({ kind: "weather" }),
      journal: () => starterReply("recap"),
    }[key];
    if (structured) {
      const r = structured();
      if (message) r.text = message;
      return r;
    }
  }
  if (action === "place" && directory[key])
    return { ...placeAnswer([key], localDate()), text: message };
  if (action === "place" && listings[key])
    return { kind: "events", ids: [key], text: message };
  if (action === "phrase" && expressions[key])
    return { kind: "phrase", index: Number(key), text: message };
  if (action === "transport" && transport[key])
    return {
      ...actionReply(
        o.id,
        t(transport[key][5], transport[key][6]),
        o.label,
        transport[key][2],
      ),
      ctx,
    };
  if (action === "fromplace")
    return {
      ...formReply("item", values, { place: key, entryDay: sub }),
      text: message,
    };
  if (["edit", "review", "expense"].includes(action)) {
    return {
      ...formReply(action === "edit" ? "item" : action, values, { edit: key }),
      text: message,
    };
  }
  return {
    ...actionReply(o.id, message, o.label, pages[key]?.[2]),
    values,
    ctx,
  };
}
async function sendTurn(q, starter, proposal) {
  if (!q || studio.busy) return;
  if (voiceStopRequested(q)) return;
  voiceBeforeTurn();
  try {
    await sendTravelRequest(q, starter, proposal);
  } finally {
    voiceAfterTurn();
  }
}

function postChatReply(reply) {
  if (reply) turn("assistant", reply.kind, reply);
  persist();
  studio.follow = true;
  if (ui.page === "assistant" || isChatHome()) render();
  document.getElementById("chat-status").innerHTML = replyParagraphs(
    reply?.text || t("마중의 답장이 도착했어요.", "Majung replied.")
  );
}

function applyConversationReply(q, reply) {
  const id = reply.action || "";
  if (
    /^(?:delete\/|apply\/|publish\/|unpublish\/|undoRoute$|commitplan$)/.test(
      id,
    )
  ) {
    postChatReply(
      decisionForAction(id) || {
        kind: "text",
        text: t(
          "변경할 항목이 있는지 다시 확인해 주세요.",
          "Check which record should be changed and try again.",
        ),
      },
    );
    return;
  }
  if (id.startsWith("save/")) {
    const place = id.split("/")[1];
    const desired =
      !/찜\s*해제|찜.*(?:취소|삭제)|unsave|remove.*bookmark/i.test(q);
    if (places[place] && state.saved.includes(place) !== desired) dispatch(id);
    postChatReply({
      kind: "text",
      text:
        nameOf({ place }) +
        " · " +
        (desired
          ? t("찜 목록에 있어요.", "Saved to your places.")
          : t("찜 목록에서 뺐어요.", "Removed from your saved places.")),
    });
    return;
  }
  const openRequested = /열어|띄워|화면으로|보여\s*줘|open|show me|go to/i.test(
    q,
  );
  if (reply.kind === "external") {
    postChatReply(reply);
    if (/열어|띄워|open|go to/i.test(q) && /^https?:\/\//i.test(reply.href))
      window.location.assign(reply.href);
    return;
  }
  const settingRequested =
    /바꿔|전환|설정|켜\s*줘|꺼\s*줘|switch|set|change/i.test(q);
  if (
    reply.immediate ||
    (openRequested && /^(go|place)\//.test(id)) ||
    (settingRequested && /^(lang|stage)\//.test(id))
  ) {
    postChatReply({ ...reply, kind: "text", text: reply.text || reply.label });
    if (id.startsWith("form/")) {
      const offer = offers.find((choice) => choice.id === id);
      if (offer && readForms.has(id.slice(5)))
        executeOffer({ ...offer, current: false }, reply.values);
    } else if (!applyHandsFreeReply(reply) && id) dispatch(id);
    return;
  }
  postChatReply(reply);
}

async function respondToProposal(q, pending) {
  const confirm = approved(q);
  const cancel = declined(q);
  if (!confirm && !cancel) return false;
  turn("user", "text", { text: q });
  studio.draft = "";
  studio.follow = true;
  if (ui.page !== "assistant") enterAssistant();
  let reply;
  const actionable = ["form", "decision", "builder", "rescue"].includes(
    pending?.kind,
  );
  if (!actionable) {
    reply = {
      kind: "text",
      text: t(
        "지금 확인하거나 취소할 요청이 없어요.",
        "There is no pending request to confirm or cancel.",
      ),
    };
  } else if (cancel) {
    pending.cancelled = true;
    if (pending.token) chatDecisionTasks.delete(pending.token);
    reply = {
      kind: "text",
      text: t("요청을 취소했어요.", "I cancelled the request."),
    };
  } else if (pending.kind === "form") {
    const f = shell.querySelector(
      'form[data-turn="' + CSS.escape(pending.id) + '"]',
    );
    const invalid =
      f &&
      [...f.elements].find(
        (element) => element.willValidate && !element.validity.valid,
      );
    if (invalid) {
      const label =
        controls(f).find((field) => field.key === invalid.name)?.label ||
        invalid.name;
      reply = {
        kind: "text",
        retryOf: pending.id,
        text:
          label + t(" 값을 알려주세요.", " is required. Tell me the value."),
      };
    } else if (f) {
      const turnsBefore = turns().length;
      pending.confirmedByMessage = true;
      document.getElementById("notice").textContent = "";
      submitTurn(f);
      if (!pending.done && turns().length === turnsBefore)
        reply = {
          kind: "text",
          retryOf: pending.id,
          text:
            document.getElementById("notice").textContent ||
            t(
              "저장 조건을 확인하고 값을 다시 알려주세요.",
              "Check the required values and try again.",
            ),
        };
    }
  } else if (pending.kind === "rescue") {
    reply = {
      kind: "text",
      retryOf: pending.id,
      text: t(
        "어느 대안으로 바꿀지 번호나 장소 이름을 말해 주세요.",
        "Tell me the option number or place name to use.",
      ),
    };
  } else {
    const decision =
      pending.kind === "builder" ? builderDecision(pending) : pending;
    if (decision) {
      studio.busy = true;
      try {
        reply = await resolveDecision(decision);
        pending.done = decision.done;
        pending.cancelled = decision.cancelled;
      } finally {
        studio.busy = false;
      }
    } else {
      reply = {
        kind: "text",
        text: t(
          "추가할 수 있는 일정이 없거나 기존 일정이 바뀌었어요. 코스를 다시 만들어 주세요.",
          "There are no available stops or the itinerary changed. Generate a new route.",
        ),
      };
    }
  }
  postChatReply(reply);
  return true;
}

function reviseProposal(q, pending, ctx) {
  if (pending?.kind !== "form") return null;
  if (
    !/^(아니|금액|정정|시간은|날짜는|actually|make that|change the amount|change the time)/i.test(
      q,
    )
  )
    return null;
  const amount = readAmount(q);
  const time = requestedTime(q);
  const date = q.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  const values =
    pending.formKind === "expense" && amount
      ? { cost: amount.value }
      : pending.formKind === "item" && (time || date)
        ? { ...(time ? { time } : {}), ...(date ? { date } : {}) }
        : null;
  return values
    ? replyForOffer({ id: "draft/" + pending.id }, values, "", ctx)
    : null;
}

function answerItinerary(q, pending) {
  if (pending?.manual) {
    const conflict = plannerStorageConflict();
    if (conflict) return { ok: false, message: conflict };
  }
  const reply = itineraryMoveRequest(q, pending) || itineraryRequest(q, pending);
  if (!reply) return null;
  if (reply.chooseManual) {
    const conflict = plannerStorageConflict();
    if (conflict) return { ok: false, message: conflict };
  }
  turn("user", "text", { text: q });
  studio.draft = "";
  studio.follow = true;
  if (ui.page !== "assistant") enterAssistant();
  postChatReply(reply);
  return { ok: true };
}

async function sendTravelRequest(q, starter, proposal) {
  if (plannerJourney.blockStaleWrite(pair(pages.assistant))) return;
  const tool = !starter && !proposal && isChatHome() && requestedChatTool(q);
  if (tool) {
    studio.draft = "";
    dispatch(tool);
    return;
  }
  if (!starter) {
    // "부모님이랑 가" while a draft is open in the chat changes that draft (mockup 6-2).
    if (chatPlanSpoken(q)) {
      studio.draft = "";
      return;
    }
    const arrival = plannerArrivalVisit(q);
    const params = arrival?.params || plannerChatRequest(q);
    let reply;
    if (/KTX|케이티엑스/i.test(q) && /매진|표가?\s*없|sold out|fully booked|満席|售罄/i.test(q)) {
      reply = { kind: "rail-alternatives", text: t(
        "코레일에서 같은 날의 다른 열차와 환승편을 확인해 보세요. 고속버스도 선택할 수 있어요. 저녁까지 도착하려면 도착역이나 터미널에서 숙소까지 가는 시간도 남겨 두세요. 잔여 좌석과 운행 시각은 예매처에서 확인할 수 있어요.",
        "Check other departures and connecting trains for that day with KORAIL, or compare express buses. Leave time to reach your hotel from the station or terminal before evening. Check live seats and departure times with the operator.") };
    } else if (/공항|\bairport\b|\bAREX\b|空港|[机機][场場]/i.test(q) &&
      /매표소|표\s*파는\s*곳|ticket (office|counter)|切符売り場|きっぷ売り場|售票[处處口窗]/i.test(q) &&
      /영업|운영|열[려렸]|몇\s*시|open|clos(?:e|ing)|hours|営業|開い|何時|[营營][业業]|[開开][门門]|[几幾]点/i.test(q)) {
      reply = { kind: "text", text: t("영업시간", "Opening hours") + " · " + t("미확인", "Unverified") +
        "\n\n" + t("직원에게 물어보기", "Ask staff") + "\n\n매표소가 지금 열려 있나요? 오늘은 몇 시까지 표를 살 수 있나요?" };
    } else if (arrival?.kind === "arrival-visit") {
      const transfer = plannerJourney.prepareArrival(q, arrival.city);
      if (!transfer) return;
      const firstDay = /첫\s*날|첫째\s*날|\b(?:first day|day one)\b|初日|[一1１]日目|第[一1１]天/i.test(q);
      if (firstDay && transfer.scope === "trip" && !transfer.pickDay) {
        const basis = itineraryClock().date;
        const statedDate = spokenDate(q, basis);
        const start = statedDate || state.trip.arrival;
        if (plannerValidDate(start)) {
          Object.assign(transfer, { scope: "request", start, end: start, basis });
          if (!statedDate) transfer.fromArrival = "1";
        }
      }
      reply = { ...arrival, transfer, text: arrival.city
        ? t("공항에서 시내로 가는 길과 시내에 도착한 뒤의 코스를 열어보세요.",
          "See your airport transfer and what to do after you reach the city.")
        : t("입국 심사와 수하물 수령을 마친 뒤 시내로 이동해요. 공항과 도착지를 고르면 첫 이동을 볼 수 있어요.",
          "After immigration and baggage claim, choose your airport and destination to see the transfer into the city.") };
    } else if (params?.report && !params.city) {
      reply = { kind: "planner-city", params, text: t("비가 오는 곳이 어느 도시예요? 고르면 그 도시의 실내 코스를 찾아볼게요.",
        "Which city are you in? Choose it to see an indoor route for the rain.") };
    }
    if (!reply && !arrival && !params)
      reply = spokenAirport(q, true);
    if (!reply && !arrival && submitPlannerJourney(q)) return;
    if (!reply && !params) reply = plannerTransferQuestion(q);
    if (reply || params) {
      const user = turn("user", "text", { text: q });
      if (reply?.transfer?.pickDay) Object.assign(reply.transfer, { source: user.id, mixed: "1" });
      studio.draft = "";
      studio.follow = true;
      if (reply) {
        if (ui.page !== "assistant") enterAssistant();
        postChatReply(reply);
      } else {
        // The draft, today's suggestion or the rain preview opens as a card in the conversation.
        chatPlanStart(params, q);
      }
      return;
    }
  }
  const ctx = {
    page: ui.page,
    edit: ui.edit,
    place: ui.place,
    entryDay: ui.entryDay,
  };
  const activeForm = shell.querySelector(".task-body form[data-form]");
  if (activeForm) {
    ctx.formKind = activeForm.dataset.form;
    ctx.fields = Object.fromEntries(new FormData(activeForm));
  }
  const pending = proposal || activeProposal();
  if (!starter) {
    const reply = pending?.manual
      ? await withPlannerWriteLock(() => answerItinerary(q, pending))
      : answerItinerary(q, pending);
    if (reply) {
      if (!reply.ok) notify(reply.message);
      return;
    }
  }
  if (!starter && (await respondToProposal(q, pending))) return;
  const choices = starter ? [] : catalog(),
    screen = shell.querySelector(".task-body")?.innerText.slice(0, 2200) || "";
  const history = turns()
    .slice(-8)
    .map((r) => ({
      role: r.role,
      text: r.text,
      kind: r.kind,
      values: r.values,
      action: r.action,
      places: r.ids,
      receipt: r.receipt,
    }));
  offers = choices;
  if (pending?.kind === "form" && !pending.done && !pending.cancelled) {
    const f = shell.querySelector('form[data-turn="' + pending.id + '"]');
    if (f)
      choices.unshift({
        id: "draft/" + pending.id,
        label: t("요청 내용 수정", "Revise the pending request"),
        fields: controls(f),
      });
  }
  studio.busy = true;
  studio.draft = "";
  studio.follow = true;
  turn("user", "text", { text: q });
  persist();
  if (ui.page !== "assistant") {
    enterAssistant();
  } else render();
  let reply;
  try {
    const exactStarter =
      starter ||
      contextPromptKey(q) ||
      Object.keys(starterData).find((key) => starterLabel(key) === q);
    const openSuggestion =
      pending?.kind === "action" &&
      /^(?:열어(?:\s*줘)?|보여(?:\s*줘)?|open it|show it)[.!?]*$/i.test(q) &&
      /^(?:go|place|scan)\//.test(pending.action);
    reply = exactStarter
      ? contextReply(exactStarter) || starterReply(exactStarter)
      : openSuggestion
        ? {
            ...actionReply(
              pending.action,
              pending.text,
              pending.label,
              pending.glyph,
            ),
            immediate: true,
          }
        : reviseProposal(q, pending, ctx) ||
          rescueSelection(q, pending) ||
          explicitRecordDecision(q) ||
          explicitExternalReply(q, choices) ||
          handsFreeReply(q, ctx);
    if (!reply && modelReady) {
      const response = await fetch("/api/intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: q,
          lang: state.lang,
          history,
          context: {
            page: ctx,
            screen,
            trip: state.trip,
            stage: pair(stageNames[state.stage]),
            itinerary: ordered().map((i) => ({ ...i, name: nameOf(i) })),
            expenses: state.expenses.slice(-30),
            saved: state.saved.map((id) =>
              places[id] ? pair(places[id][0]) : id,
            ),
          },
          catalog: choices.map(({ id, label, fields, fieldsFrom }) => ({
            id,
            label,
            fields,
            fieldsFrom,
          })),
        }),
        signal: AbortSignal.timeout(45000),
      });
      if (!response.ok) throw Error();
      const d = await response.json(),
        o = choices.find((v) => v.id === d.action);
      reply = o
        ? replyForOffer(o, d.values || {}, d.message, ctx)
        : { kind: "text", text: d.message };
      if (!o && !d.message) reply = localAnswer(q, ctx);
    }
    reply ||= localAnswer(q, ctx);
    if (reply.kind === "weather") {
      reply.weatherComparison = defaultForecast || await refreshDefaultWeather();
    }
  } catch {
    reply = handsFreeReply(q, ctx) || localAnswer(q, ctx);
    notify(
      t(
        "모델에 연결할 수 없어 기기 내 명령을 사용했어요.",
        "Model unavailable. Using on-device commands.",
      ),
    );
  } finally {
    studio.busy = false;
  }
  if (plannerJourney.blockStaleWrite(pair(pages.assistant))) {
    render();
    return;
  }
  applyConversationReply(q, reply);
}
function enterAssistant() {
  history.pushState(null, "", "#assistant");
  readRoute();
}
function runReply(row) {
  if (!row || row.done || row.cancelled) return;
  if (row.action === "go/depart" && row.calculation) {
    route("depart", { id: row.id });
    return;
  }
  if (row.action === "go/planner") {
    const index = turns().findIndex(turn => turn.id === row.id);
    const question = index > 0 ? turns().slice(0, index).reverse().find(turn => turn.role === "user")?.text : "";
    const requested = typeof question === "string" && (plannerArrivalVisit(question)?.params || plannerRequest(question));
    if (requested?.scope === "request") {
      const city = plannerNamedCity(question);
      route("planner", city ? { ...requested, city } : requested);
      return;
    }
  }
  if (row.action.startsWith("delete/")) {
    dispatch(row.action, () => completeTurn(row.id));
    return;
  }
  if (row.action.startsWith("save/")) {
    const key = row.action.split("/")[1],
      desired = row.wantSaved;
    if (desired === undefined || state.saved.includes(key) !== desired)
      dispatch(row.action);
    completeTurn(row.id, { name: pair(places[key][0]) });
    return;
  }
  if (row.ctx?.page && row.ctx.page !== "home") {
    const { page, edit, place, entryDay } = row.ctx;
    const params = new URLSearchParams();
    if (edit) params.set("id", edit);
    if (place) params.set("place", place);
    if (entryDay) params.set("day", entryDay);
    history.pushState(null, "", "#" + page + (params.size ? "?" + params : ""));
    readRoute();
  }
  const o = catalog().find((o) => o.id === row.action);
  if (o) executeOffer(o, row.values);
  else
    notify(
      t(
        "여행 정보가 변경됐어요. 다시 요청해 주세요.",
        "Trip details changed. Please ask again.",
      ),
    );
}
document.addEventListener("click", (e) => {
  const id = e.target.closest("[data-action]")?.dataset.action;
  if (!id?.startsWith("chat/")) return;
  const [, action, key, place] = id.split("/");
  if (action === "indoor") return pickIndoorAlternative(findTurn(key), place);
  if (action === "rain-plan") sendTurn(t("비 와. 오후만 바꿔줘", "It's raining. Change my afternoon plan."));
  if (action === "keep-plan" || action === "save-plan") {
    const row = findTurn(key);
    if (row?.kind === "itinerary-change" && !row.saved && !row.dismissed)
      sendTurn(action === "save-plan" ? t("그걸로 해", "Use it") : t("원래대로 둘래", "Keep my plan"), undefined, row);
  }
  if (action === "undo-move" || action === "move") {
    const row = findTurn(key);
    if (row?.kind === "itinerary-move" && (action === "undo-move" ? row.state === "moved" : row.state === "blocked" && row.suggest && !row.done))
      sendTurn(action === "undo-move" ? t("실행 취소", "Undo") : moveSuggestLabel(row), undefined, row);
  }
  if (action === "trip") {
    studio.inspector = !studio.inspector;
    render();
  }
  if (action === "start" && starterData[key]) sendTurn(starterLabel(key), key);
  if (action === "decision" || action === "decline") {
    const row = findTurn(key);
    if (row?.kind === "decision" && !row.done && !row.cancelled)
      sendTurn(
        action === "decision" ? t("확인", "Confirm") : t("취소", "Cancel"),
        undefined,
        row,
      );
  }
  if (action === "run") runReply(findTurn(key));
  if (action === "commit") {
    const row = findTurn(key);
    if (!row || row.done || row.kind !== "builder") return;
    const stops = buildCandidate(row.day, row.start);
    if (JSON.stringify(stops) !== JSON.stringify(row.stops)) {
      notify(
        t(
          "여행 정보가 변경됐어요. 다시 요청해 주세요.",
          "Trip details changed. Please ask again.",
        ),
      );
      return;
    }
    confirmCandidate(stops, () =>
      completeTurn(key, {
        name: stops
          .filter((s) => !s.reason)
          .map((s) => pair(places[s.id][0]))
          .join(" · "),
      }),
    );
  }
  if (action === "pronounce" && expressions[key]) {
    ui.customPhrase = "";
    ui.phrase = Number(key);
    dispatch("speak");
  }
  if (action === "showmenu" && findTurn(key)?.kind === "menu") {
    route("showcard", { n: 1, menu: key });
  }
  if (action === "cancel") {
    const r = findTurn(key);
    if (r && !r.done) {
      r.cancelled = true;
      persist();
      render();
    }
  }
  if (action === "edit") {
    const row = findTurn(key);
    if (row && !row.done && !row.cancelled) {
      row.editing = true;
      render();
      shell.querySelector('form[data-turn="' + row.id + '"] [name]')?.focus();
    }
  }
  if (action === "apply") {
    const r = findTurn(key);
    if (!r || r.done || !r.options?.some((o) => o.id === place)) return;
    if (JSON.stringify(rescueContext().target) !== r.target) {
      notify(
        t(
          "여행 정보가 변경됐어요. 다시 요청해 주세요.",
          "Trip details changed. Please ask again.",
        ),
      );
      return;
    }
    dispatch("apply/" + place, () =>
      completeTurn(key, { name: pair(places[place][0]) }),
    );
  }
});
