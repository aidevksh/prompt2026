"use strict";
// Both the conversational adapter and the GUI resolve the same allowlisted actions.
// A model proposes an action and fields. It cannot execute URLs, JS or writes.
let offers = [];
const aliases = {
  map: "지도 map",
  builder: "찜으로 만들기 saved route",
  access: "무단차 무장애 wheelchair",
  rescue: "우천 소나기 replan",
  plan: "일정 schedule itinerary",
  images: "사진 이미지 카메라 images photos camera",
  docent: "도슨트 전시 작품 설명판 해설 exhibit museum artifact plaque guide",
  scan: "사진 영수증 메뉴 OCR receipt menu scan",
  transit: "이동 길찾기 택시 버스 지하철 기차 taxi subway train route",
  card: "티머니 티머니카드 tmoney t-money",
  settings: "언어 접근성 화면 모드 다크 라이트 language access accessibility appearance theme contrast dark light",
  weather: "날씨 기상 forecast weather",
  depart: "출국 공항 출발 departure airport",
  community: "커뮤니티 후기 reviews",
  phrases: "발음 표현 phrase pronunciation",
  saved: "찜 saved",
  wallet: "예산 지갑 budget spending wallet",
  trip: "숙소 여행준비 hotel",
  journal: "결산 recap",
};
const formPages = {
  visitdate: "explore",
  transit: "transit",
  builder: "builder",
  trip: "trip",
  item: "entry",
  expense: "expense",
  review: "review",
  delay: "rescue",
  depart: "depart",
  filter: "community",
  search: "explore",
  menu: "scan",
};
const readForms = new Set([
  "visitdate",
  "transit",
  "builder",
  "delay",
  "filter",
  "search",
  "menu",
]);
function controls(form) {
  return [...form.querySelectorAll("[name]")].map((el) => ({
    key: el.name,
    label:
      el.getAttribute("aria-label") || el.parentElement.firstChild.textContent,
    type: el.type,
    value: form.dataset.form === "transit" && el.name === "from" && coordinatePair(el.value) ? "" : el.value,
    options: el.options
      ? [...el.options].map((o) => ({ value: o.value, label: o.textContent }))
      : undefined,
  }));
}
function catalog() {
  const list = new Map();
  const add = (id, label, extra = {}) => {
    list.set(id, { id, label, ...list.get(id), ...extra });
  };
  shell.querySelectorAll("[data-action]").forEach((el) => {
    const id = el.dataset.action;
    if (
      ![
        "close",
        "all",
        "assistant",
        "back",
        "voice-session",
        "ma-search",
        "ma-attach",
      ].includes(id) &&
      !id.startsWith("chat/")
    )
      add(id, el.getAttribute("aria-label") || el.textContent.trim());
  });
  for (const k of Object.keys(pages)) add("go/" + k, pair(pages[k]));
  for (const [k, p] of Object.entries(places)) {
    add("place/" + k, t("장소 보기 ", "View place ") + pair(p[0]));
    add(
      "save/" + k,
      (state.saved.includes(k)
        ? t("찜 해제 ", "Unsave ")
        : t("찜하기 ", "Save ")) + pair(p[0]),
    );
    if (k !== "fan")
      add("fromplace/" + k, t("일정에 추가 ", "Schedule ") + pair(p[0]), {
        fieldsFrom: "form/item",
      });
  }
  stageNames.forEach((s, i) =>
    add("stage/" + i, t("여행 단계 ", "Travel stage ") + pair(s)),
  );
  transport.forEach((mode, i) =>
    add("transport/" + i, pair(mode) + " · " + pair(pages.transit)),
  );
  expressions.forEach((p, i) => add("phrase/" + i, p[2] + " / " + p[3]));
  for (const k of languageCodes) add("lang/" + k, nativeName(k));
  add("lang/system", t("시스템 언어", "System language"));
  for (const [k, label] of [
    ["large", t("큰 글씨", "Larger text")],
    ["contrast", t("고대비", "High contrast")],
    ["stepfree", t("계단 회피", "Step-free")],
  ])
    add("toggle/" + k, label + " · " + (state[k] ? "ON" : "OFF"));
  for (const [key, rows, edit] of [
    ["item", state.itinerary, "edit"],
    ["expense", state.expenses, "expense"],
    ["review", state.reviews, "review"],
  ]) {
    for (const r of rows) {
      const label = r.text || nameOf(r);
      add(edit + "/" + r.id, t("수정 ", "Edit ") + label, {
        fieldsFrom: "form/" + key,
      });
      add("delete/" + key + "/" + r.id, t("삭제 ", "Delete ") + label);
    }
  }
  const visibleForm = shell.querySelector(".task-body form[data-form]");
  if (visibleForm)
    add(
      "form/" + visibleForm.dataset.form,
      visibleForm.querySelector("[type=submit]").textContent,
      {
        fields: controls(visibleForm), current: true,
        ...(visibleForm.dataset.form === "transit" && ui.transitCompare ? {
          transitParams: { compare: "1", ...(ui.travelStopId ? { stop: ui.travelStopId } : { manual: "1" }) },
        } : {}),
      },
    );
  for (const [id, key] of Object.entries(formPages)) {
    if (list.has("form/" + id)) continue;
    const host = document.createElement("div");
    const snapshot = { ...ui };
    Object.assign(ui, { edit: "", place: "", receipt: null, scan: "menu" });
    if (id === "transit") ui.transitCompare = false;
    try {
      host.innerHTML = screens[key]();
    } finally {
      Object.assign(ui, snapshot);
    }
    const f = host.querySelector('form[data-form="' + id + '"]');
    if (f)
      add("form/" + id, f.querySelector("[type=submit]").textContent, {
        fields: controls(f),
      });
  }
  for (const a of shell.querySelectorAll("a[data-external]"))
    add("external/" + a.dataset.external, a.textContent.trim(), {
      href: a.href,
    });
  if (ui.page === "scan") add("choosePhoto", t("사진 선택", "Choose photo"));
  return [...list.values()];
}
function executeOffer(o, values = {}) {
  if (!o) return;
  closeDialog(false);
  if (o.id.startsWith("form/")) {
    const id = o.id.slice(5),
      page = formPages[id];
    // Opening a remote form must not inherit an unrelated edit target.
    if (!o.current) {
      const query = id === "transit" && o.transitParams ? "?" + new URLSearchParams(o.transitParams) : "";
      history.pushState(null, "", "#" + page + query);
      if (id === "transit") readRoute();
      else {
        ui.page = page;
        ui.edit = "";
        ui.place = "";
        ui.receipt = null;
        if (id === "menu") ui.scan = "menu";
        render(true);
      }
    }
    const f = shell.querySelector('form[data-form="' + id + '"]');
    if (!f) return;
    for (const [name, val] of Object.entries(values)) {
      const el = f.elements.namedItem(name);
      if (
        !el ||
        !o.fields.some((v) => v.key === name) ||
        typeof val === "object"
      )
        continue;
      if (
        el.options &&
        ![...el.options].some((option) => option.value === String(val))
      ) {
        el.focus();
        notify(
          t("목록에서 값을 선택해 주세요.", "Choose an available option."),
        );
        return;
      }
      el.value = String(val);
    }
    if (!Object.keys(values).length || !f.reportValidity()) {
      f.querySelector("input,select")?.focus();
      notify(
        t(
          "내용을 입력하거나 마중에게 말해 주세요.",
          "Enter the details or ask Majung.",
        ),
      );
      return;
    }
    if (readForms.has(id)) {
      submitForm(f);
      return;
    }
    confirmChange(
      t("요청 내용을 확인하세요", "Review your request"),
      controls(f)
        .map(
          (v) =>
            v.label +
            " · " +
            (v.options?.find((x) => x.value === v.value)?.label ||
              v.value ||
              "—"),
        )
        .join(" / "),
      () => submitForm(f),
    );
    return;
  }
  if (o.id === "choosePhoto") {
    dispatch(ui.scan === "menu" ? "menu-file" : "receipt-file");
    return;
  }
  if (o.id.startsWith("external/")) {
    shell
      .querySelector('a[data-external="' + CSS.escape(o.id.slice(9)) + '"]')
      ?.click();
    return;
  }
  if (o.id.startsWith("transport/")) {
    const mode = Number(o.id.split("/")[1]);
    if (Number.isInteger(mode) && mode >= 0 && mode < transport.length) {
      ui.mode = mode;
      route("transit");
    }
    return;
  }
  if (/^(save|apply|toggle|tick)\//.test(o.id) && !o.id.startsWith("apply/")) {
    confirmChange(t("요청 실행", "Apply request"), o.label, () =>
      dispatch(o.id),
    );
    return;
  }
  dispatch(o.id);
}
function readAmount(query) {
  const numericWon = query.match(/(-?[\d,]+(?:\.\d+)?)\s*원/);
  if (numericWon && !/[만천백십]\s*$/.test(query.slice(0, numericWon.index)))
    return {
      text: numericWon[0],
      value: Number(numericWon[1].replaceAll(",", "")),
    };
  const ko = [
    ...query.matchAll(/(-?[\d,영공일이삼사오육칠팔구십백천만 ]+)\s*원/g),
  ].find((hit) => hit[1].trim());
  if (ko) {
    const number = ko[1].replace(/[\s,]/g, "");
    const digit = (token) =>
      /[0-9]/.test(token)
        ? Number(token)
        : {
            영: 0,
            공: 0,
            일: 1,
            이: 2,
            삼: 3,
            사: 4,
            오: 5,
            육: 6,
            칠: 7,
            팔: 8,
            구: 9,
          }[token];
    const block = (text) =>
      [
        ...text.matchAll(
          /(\d+|[영공일이삼사오육칠팔구])?([십백천])|(\d+|[영공일이삼사오육칠팔구])/g,
        ),
      ].reduce(
        (sum, [, prefix, unit, tail]) =>
          sum +
          (unit
            ? (prefix ? digit(prefix) : 1) * { 십: 10, 백: 100, 천: 1000 }[unit]
            : digit(tail)),
        0,
      );
    const [high, rest] = number.replace(/^-/, "").split("만");
    const value =
      rest === undefined
        ? block(high)
        : (high ? block(high) : 1) * 10000 + block(rest);
    return { text: ko[0], value: number.startsWith("-") ? -value : value };
  }
  const amount =
    query.match(/(?:₩|KRW)\s*(-?[\d,]+(?:\.\d+)?)/i) ||
    query.match(/(-?[\d,]+(?:\.\d+)?)\s*(?:won|krw)/i) ||
    query.match(/(-?[\d,]+(?:\.\d+)?)/);
  return amount
    ? { text: amount[0], value: Number(amount[1].replaceAll(",", "")) }
    : null;
}
function matchLocal(query) {
  const norm = (s) => s.toLowerCase().replace(/\s+/g, "");
  const q = norm(query),
    find = (id) => offers.find((o) => o.id === id);
  let values = {};
  const exact = offers.find((o) => norm(o.label) === q || o.id === query);
  if (exact) return { offer: exact, values };
  const num = readAmount(query);
  if (
    num &&
    (/지출|결제|썼어|expense|spent|paid/i.test(query) ||
      (/기록|record/i.test(query) &&
        /(?:₩|원|won|krw)|식비|아침|점심|저녁|커피/i.test(query)))
  ) {
    const name = query
      .replace(num.text, " ")
      .replace(
        /(지출|기록|결제|썼어|추가|해\s*줘|했어|expense|record|add|spent|paid)/gi,
        " ",
      )
      .trim();
    return {
      offer: find("form/expense"),
      values: {
        name: name || t("식비", "Meal"),
        cost: num.value,
      },
    };
  }
  if (/(영어|english)/i.test(query)) return { offer: find("lang/en"), values };
  if (/(한국어로|korean language)/i.test(query))
    return { offer: find("lang/ko"), values };
  const match = offers
    .filter((o) => o.label.length > 2 && q.includes(norm(o.label)))
    .sort((a, b) => b.label.length - a.label.length)[0];
  if (match) return { offer: match, values };
  for (const [key, words] of Object.entries(aliases))
    if (words.split(" ").some((w) => q.includes(w.toLowerCase())))
      return { offer: find("go/" + key), values };
  return { offer: null, values };
}
let chatPhotoAutoAvailable = false;
let menuViaLocalCodex = false;
async function refreshPhotoStatus() {
  if (location.protocol === "file:" || globalThis.majungGuidedPreview || chatPhotoStatus === "checking") return;
  chatPhotoStatus = "checking";
  const request = new AbortController();
  const timeout = setTimeout(() => request.abort(), 10000);
  try {
    const response = await fetch("/api/status", { signal: request.signal, cache: "no-store" });
    if (!response.ok) throw new Error();
    const d = await response.json();
    modelReady = !!d.ready;
    menuViaLocalCodex = d.menuViaLocalCodex === true;
    imageProvider = !menuViaLocalCodex && ["openai", "codex"].includes(d.imageProvider) ? d.imageProvider : "";
    chatPhotoAutoAvailable = !!imageProvider && d.photoAutoAvailable === true;
    const supported = ["ollama", "claude", "openai", "codex"];
    menuProvider = (menuViaLocalCodex ? d.menuProvider === "codex" : supported.includes(d.menuProvider)) ? d.menuProvider : "";
    docentProvider = !menuViaLocalCodex && supported.includes(d.docentProvider) ? d.docentProvider : "";
    receiptProvider = menuViaLocalCodex ? "" : supported.includes(d.receiptProvider) ? d.receiptProvider
      : d.receiptAvailable ? imageProvider || "ollama" : "";
    chatPhotoStatus = imageProvider || menuProvider || docentProvider || receiptProvider ? "ready" : "off";
  } catch {
    chatPhotoStatus = "unreachable";
  } finally {
    clearTimeout(timeout);
  }
  if (typeof updateChatPhotoControls === "function") updateChatPhotoControls();
  if (["scan", "docent", "settings"].includes(ui.page) ||
      (["home", "assistant"].includes(ui.page) && (document.getElementById("chat-photo-pick") ||
        document.querySelector("[data-photo-problem], [data-menu-bridge-approval]")))) render();
}
refreshPhotoStatus();
