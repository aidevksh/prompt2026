"use strict";

function turn(role, kind, data = {}) {
  const row = { id: crypto.randomUUID(), role, kind, ...data };
  turns().push(row);
  return row;
}
function findTurn(id) {
  return turns().find((row) => row.id === id);
}
function withFormContext(ctx, work) {
  const original = { edit: ui.edit, place: ui.place, receipt: ui.receipt };
  Object.assign(ui, {
    edit: ctx.edit || "",
    place: ctx.place || "",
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
  withFormContext(row.ctx, () => submitForm(f));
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
  return (
    '<div class="ma-results"><small>' +
    esc(dateLabel(row.day)) +
    " · " +
    t("방문일", "Visit date") +
    "</small>" +
    row.ids
      .filter((id) => directory[id])
      .map((id) => {
        const h = hoursFor(id, row.day);
        return (
          '<article class="ma-result"><button class="ma-place-main" data-action="place/' +
          id +
          '"><img src="photos/' +
          id +
          '.webp" alt=""><span><b>' +
          esc(pair(places[id][0])) +
          "</b><small>" +
          esc(
            h.closed
              ? t("휴관", "Closed today")
              : asClock(h.start) + "–" + asClock(h.end),
          ) +
          " · " +
          esc(feeLabel(id)) +
          '</small></span></button><button class="ma-save ' +
          (state.saved.includes(id) ? "selected" : "") +
          '" data-action="save/' +
          id +
          '" aria-pressed="' +
          state.saved.includes(id) +
          '" aria-label="' +
          esc(
            (state.saved.includes(id)
              ? t("찜 해제 ", "Unsave ")
              : t("찜하기 ", "Save ")) + pair(places[id][0]),
          ) +
          '">' +
          icon("heart") +
          "</button></article>"
        );
      })
      .join("") +
    linkPage("explore", "ma-link") +
    "</div>"
  );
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
  const msg = row.text ? "<p>" + esc(row.text) + "</p>" : "";
  switch (row.kind) {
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
        linkPage("builder", "ma-link") +
        "</div>"
      );
    case "agenda":
      return msg + agendaRows(row.rows) + linkPage("plan", "ma-link");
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
    case "weather":
      return (
        msg +
        forecastBody() +
        (!forecast
          ? note(weatherState || t("날씨를 불러오고 있어요", "Update weather"))
          : "") +
        linkPage("weather", "ma-link")
      );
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
            '<b>Majung</b></div><div class="ma-answer">' +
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
const airportReply = () => {
  const time = state.departTarget.split(":").map(Number);
  const minutes =
    time[0] * 60 + time[1] - state.travelMinutes - state.extraMinutes;
  const clock = asClock((minutes + 1440) % 1440);
  return {
    ...localPage("depart"),
    text:
      t("출발 권장 시각", "Recommended departure") +
      " · " +
      clock +
      (minutes < 0 ? " · " + t("전날", "Previous day") : "") +
      "\n" +
      t("공항 도착 목표", "Target arrival") +
      " " +
      state.departTarget +
      " · " +
      t("이동", "Travel") +
      " " +
      state.travelMinutes +
      t("분 ", " min ") +
      " + " +
      state.extraMinutes +
      t("분 ", " min "),
  };
};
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
  const clock = q.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (clock) return clock[1].padStart(2, "0") + ":" + clock[2];
  const kr = q.match(
    /(오전|오후)?\s*(\d{1,2})\s*시(?:\s*(?:(\d{1,2})\s*분|(반)))?/,
  );
  const en = q.match(/\b(\d{1,2})\s*(am|pm)\b/i);
  if (!kr && !en) return "";
  let hour = Number(kr ? kr[2] : en[1]);
  const period = kr ? kr[1] : en[2].toLowerCase(),
    minute = kr?.[4] ? 30 : Number(kr?.[3] || 0);
  if (hour > 23 || minute > 59 || (period && (hour < 1 || hour > 12)))
    return "";
  if (period) hour = (hour % 12) + (["오후", "pm"].includes(period) ? 12 : 0);
  return asClock(hour * 60 + minute);
}
function savedRouteReply(
  day = ui.buildDate || localDate(),
  start = ui.buildTime || "13:00",
) {
  return { kind: "builder", day, start, stops: buildCandidate(day, start) };
}
function localAnswer(q, ctx) {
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
  const prior = [...turns()].reverse().find((r) => r.role === "assistant");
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
    .filter(([, r]) => translatedMatch(q, [r.text || nameOf(r)]))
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
    const fields = time && record[0] === "item" ? { time } : {};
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
  const [action, key] = o.id.split("/");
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
    return { ...formReply("item", values, { place: key }), text: message };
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
async function sendTurn(q, starter) {
  if (!q || studio.busy) return;
  const ctx = { page: ui.page, edit: ui.edit, place: ui.place };
  const activeForm = shell.querySelector(".task-body form[data-form]");
  if (activeForm) {
    ctx.formKind = activeForm.dataset.form;
    ctx.fields = Object.fromEntries(new FormData(activeForm));
  }
  const pending =
    ctx.page === "home" &&
    [...turns()].reverse().find((r) => r.role === "assistant");
  if (pending?.kind === "form" && !pending.done && !pending.cancelled) {
    const f = shell.querySelector('form[data-turn="' + pending.id + '"]');
    const save = f?.querySelector("[type=submit]")?.textContent;
    if (
      q === save ||
      /^(확인|응[, ]*저장해\s*줘|저장해\s*줘|저장|confirm|save|yes,? save it)[.!]?$/i.test(
        q,
      )
    ) {
      if (!f || !f.reportValidity()) return;
      turn("user", "text", { text: q });
      pending.confirmedByMessage = true;
      studio.draft = "";
      studio.follow = true;
      submitTurn(f);
      persist();
      render();
      return;
    }
  }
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
  if (ui.page !== "home") {
    historyToHome();
  } else render();
  let reply;
  try {
    if (starter) reply = starterReply(starter);
    else if (modelReady) {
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
    } else if (
      pending?.kind === "form" &&
      pending.formKind === "expense" &&
      !pending.done &&
      !pending.cancelled &&
      /^(아니|금액|정정|actually|make that|change the amount)/i.test(q) &&
      readAmount(q)
    ) {
      reply = replyForOffer(
        { id: "draft/" + pending.id },
        { cost: readAmount(q).value },
        "",
        ctx,
      );
    } else reply = localAnswer(q, ctx);
  } catch {
    reply = localAnswer(q, ctx);
    notify(
      t(
        "모델에 연결할 수 없어 기기 내 명령을 사용했어요.",
        "Model unavailable. Using on-device commands.",
      ),
    );
  } finally {
    studio.busy = false;
  }
  if (reply.action?.startsWith("save/"))
    reply.wantSaved = !state.saved.includes(reply.action.split("/")[1]);
  turn("assistant", reply.kind, reply);
  persist();
  studio.follow = true;
  if (ui.page === "home") render();
  const status = document.getElementById("chat-status");
  status.textContent =
    reply.text || t("마중의 답장이 도착했어요.", "Majung replied.");
  if (reply.kind === "weather" && !forecast && !weatherPending)
    refreshWeather();
}
function historyToHome() {
  history.pushState(null, "", "#home");
  readRoute();
}
function runReply(row) {
  if (!row || row.done || row.cancelled) return;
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
    const { page, edit, place } = row.ctx;
    const params = new URLSearchParams();
    if (edit) params.set("id", edit);
    if (place) params.set("place", place);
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
  if (action === "trip") {
    if (matchMedia("(max-width: 899px)").matches)
      dialog(t("내 여행", "My trip"), inspectorContent(), "inspector");
    else {
      studio.inspector = !studio.inspector;
      render();
    }
  }
  if (action === "start" && starterData[key]) sendTurn(starterLabel(key), key);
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
    const row = findTurn(key);
    ui.menuTranslation = row.translation;
    ui.menuText = row.original;
    ui.customPhrase = row.original;
    route("showcard", { n: 1 });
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

document.addEventListener("change", async (e) => {
  const mode = e.target.dataset.chatPhoto,
    file = e.target.files?.[0];
  if (!mode || !file || studio.busy) return;
  closeDialog(false);
  if (!modelReady && !nativeOCR) {
    ui.scan = mode;
    if (ui.photo) URL.revokeObjectURL(ui.photo);
    ui.photo = URL.createObjectURL(file);
    route("scan");
    return;
  }
  const title =
    mode === "menu"
      ? t("메뉴판 읽기", "Read a menu")
      : t("영수증 읽기", "Read a receipt");
  turn("user", "text", { text: title + " · " + file.name });
  studio.busy = true;
  studio.follow = true;
  persist();
  if (ui.page === "home") render();
  else historyToHome();
  try {
    const r = await extractPhoto(file, mode);
    if (mode === "menu")
      turn("assistant", "menu", {
        original: r.original,
        translation: r.translation,
      });
    else {
      const receipt = {
        name: (r.translation || r.original).split("\n")[0].slice(0, 100),
        original: r.original.slice(0, 120),
        cost: Number.isFinite(r.amount) ? r.amount : "",
        item: "",
      };
      turn("assistant", "form", formReply("expense", receipt));
    }
  } catch {
    turn("assistant", "action", {
      ...localPage("scan"),
      text:
        file.size > 4000000
          ? t("4MB 이하 사진을 선택하세요.", "Choose a photo under 4 MB.")
          : t(
              "사진을 읽지 못했어요. 직접 입력하거나 이미지 지원 모델을 확인하세요.",
              "Could not read the image. Enter details or check the vision model.",
            ),
    });
  } finally {
    studio.busy = false;
    studio.follow = true;
    persist();
    if (ui.page === "home") render();
    document.getElementById("chat-status").textContent = t(
      "마중의 답장이 도착했어요.",
      "Majung replied.",
    );
  }
});
