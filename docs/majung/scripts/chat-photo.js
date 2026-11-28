"use strict";

// A selected image exists only in this tab, until the next photo or navigation.
let chatPhotoActive = null;
const chatPhotoResults = new Map();
const chatPhotoNames = {
  menu: ["메뉴판", "Menu"],
  receipt: ["영수증", "Receipt"],
  docent: ["전시 설명판", "Exhibit label"],
};

const quickOrderPhrase = "이거 하나 주세요.";

function chatPhotoStatusText(text = t) {
  if (chatPhotoStatus === "checking") return text("사진 연결 확인 중", "Checking photo service…");
  if (chatPhotoStatus === "unreachable") return text("사진 서비스에 연결할 수 없어요.", "The photo service is unreachable.");
  return text("지금은 사진을 읽을 수 없어요.", "Photo reading is unavailable.");
}

function chatPhotoControl(kind) {
  const menu = kind === "menu";
  const available = chatPhotoStatus === "ready" && (!menu || chatPhotoProvider("menu"));
  const action = available ? (menu ? "chat-photo-menu" : "chat-photo") : "chat-photo-quick-order";
  const label = available ? (menu ? t("메뉴판 찍기", "Take a menu photo") : t("사진 읽기", "Read a photo")) :
    t("한국어 주문 카드", "Korean order card");
  const symbol = available ? "camera" : "chat";
  if (kind === "composer") return glyphButton(action, label, symbol, "ma-plus");
  return (available ? "" : '<small class="ma-photo-status">' + esc(chatPhotoStatusText()) + '</small>') +
    button(action, label, menu ? "primary" : "chip", symbol);
}

function chatPhotoShortcut(menu = false, composer = false) {
  const kind = composer ? "composer" : menu ? "menu" : "tools";
  return '<span class="ma-photo-shortcut" data-photo-shortcut="' + kind + '">' + chatPhotoControl(kind) + '</span>';
}

function updateChatPhotoControls() {
  for (const slot of document.querySelectorAll("[data-photo-shortcut]")) {
    const focused = slot.contains(document.activeElement);
    slot.innerHTML = chatPhotoControl(slot.dataset.photoShortcut);
    if (focused) slot.querySelector("button")?.focus();
  }
}

function quickOrderCard() {
  const title = t("한국어 주문 카드", "Korean order card");
  const retry = chatPhotoStatus === "unreachable" ? button("chat-photo-reconnect", t("사진 연결 다시 확인", "Retry photo connection"), "light") : "";
  const finish = globalThis.majungJudgeWalk ? button("judge-finish-card", t("체험 마치기", "Finish visit"), "light") : "";
  dialog(title, '<div class="ma-quick-order"><p>' +
    esc(t("원하는 메뉴를 가리키며 보여주세요.", "Point to the dish and show this to the staff.")) +
    '</p><strong lang="ko" dir="ltr">' + quickOrderPhrase + '</strong><p>' +
    esc(t("이것 하나를 주문하는 말이에요.", "One of these, please.")) + '</p>' +
    '<audio preload="none" src="assets/one-of-these-ko.wav"></audio>' +
    button("chat-photo-quick-speak", t("한국어 듣기", "Play Korean"), "primary", "sound") + retry + finish + '</div>', "quick-order");
  const audio = layer.querySelector("audio");
  layer.querySelector("dialog").addEventListener("close", () => audio.pause(), { once: true });
}

function chatPhotoProvider(mode) {
  return {
    auto: chatPhotoAutoAvailable ? imageProvider : "",
    menu: menuProvider || imageProvider,
    receipt: receiptProvider || imageProvider,
    docent: docentProvider || imageProvider,
  }[mode];
}

function chatPhotoLeave() {
  if (chatPhotoActive) {
    chatPhotoActive.pending?.abort();
    if (chatPhotoActive.photo) URL.revokeObjectURL(chatPhotoActive.photo);
    chatPhotoActive = null;
  }
  stopDocentAudio();
}

function validChatPhotoResult(kind, result, language) {
  if (!result || !languageCodes.includes(language)) return false;
  if (kind === "menu") return Array.isArray(result.items) && result.items.every(item =>
    typeof item?.original === "string" && typeof item.korean === "string" && typeof item.translated === "string" &&
    (item.price === null || Number.isInteger(item.price)));
  if (result.status === "unreadable") return kind === "docent" || kind === "receipt";
  if (kind === "docent") return typeof result.sourceText === "string" &&
    (result.status === "translation_unavailable" ||
      (["readable", "partial"].includes(result.status) && result.language === language && typeof result.explanation === "string"));
  return kind === "receipt" && result.status === "readable" && Array.isArray(result.items) && Array.isArray(result.adjustments) &&
    [...result.items, ...result.adjustments].every(item => typeof item?.name === "string");
}

function saveChatPhotoResult(id, saved) {
  chatPhotoResults.set(id, saved);
  // Only the parsed result survives refresh. The original never enters browser storage.
  try { sessionStorage.setItem("majung.chat-photo." + id, JSON.stringify(saved)); } catch {}
}

function chatPhotoResult(id) {
  if (!chatPhotoResults.has(id)) {
    try {
      const saved = JSON.parse(sessionStorage.getItem("majung.chat-photo." + id));
      if (saved && validChatPhotoResult(saved.kind, saved.result, saved.language)) chatPhotoResults.set(id, saved);
    } catch {}
  }
  return chatPhotoResults.get(id);
}

function chatPhotoRefresh(message = "", focus = false) {
  if (!["home", "assistant"].includes(ui.page)) return;
  render();
  if (message) announcePhoto(message);
  if (focus) document.getElementById("chat-photo-current")?.focus();
}

function chatPhotoTypeButtons() {
  return Object.keys(chatPhotoNames).filter(chatPhotoProvider).map(kind =>
    button("chat-photo-type/" + kind, pair(chatPhotoNames[kind]), "chip")).join("");
}

function chatPhotoLanguage(active) {
  return active.language || (active.mode === "menu" ? menuLanguage() : active.mode === "docent" ? docentLanguage() : state.lang);
}

function chatPhotoPicker(active) {
  const problem = {
    image: t("사진을 열지 못했어요. 다른 사진을 골라주세요.", "Choose a different photo. This image could not be opened."),
    unknown: t("어떤 사진인지 골라주세요.", "Choose what you photographed."),
    model: t("사진을 읽지 못했어요. 다시 시도하거나 종류를 골라주세요.", "Could not read this photo. Try again or choose its type."),
    provider: t("분석 서비스가 바뀌었어요. 새로고침 후 다시 시도하세요.", "The photo service changed. Reload and try again."),
    unreadable: t("글자를 읽기 어려워요. 가까이에서 다시 찍어주세요.", "Move closer and retake the photo so the text is clear."),
  }[active.problem];
  const provider = chatPhotoProvider(active.mode);
  const choices = chatPhotoTypeButtons();
  let content;
  if (!choices) {
    content = '<p>' + esc(chatPhotoStatusText()) + '</p>' +
      button("chat-photo-quick-order", t("한국어 주문 카드", "Korean order card"), "primary", "chat");
  } else if (active.pending) {
    const reading = t("사진을 읽고 있어요.", "Reading the photo…");
    content = '<p>' + esc(reading) + '</p><progress class="ma-photo-progress" aria-label="' + esc(reading) + '"></progress>' +
      button("chat-photo-cancel", t("분석 취소", "Cancel analysis"), "light");
  } else {
    const showTypes = active.choose || !provider;
    const typesLabel = t("사진 종류 선택", "Choose photo type");
    const types = '<div class="actions">' + choices + '</div>';
    const picker = '<div class="actions">' +
      button("chat-photo-camera", active.photo ? t("다시 촬영", "Retake photo") : t("사진 촬영", "Take photo"), "light", "camera") +
      button("chat-photo-file", t("사진 선택", "Choose photo"), "light") + '</div>' +
      '<input type="file" id="chat-photo-camera" accept="image/*" capture="environment" hidden>' +
      '<input type="file" id="chat-photo-file" accept="image/*" hidden>';
    const photo = active.photo ? '<img class="ma-photo-upload-preview" src="' + esc(active.photo) + '" alt="' +
      esc(t("선택한 사진 미리보기", "Selected photo preview")) + '">' : "";
    const language = active.photo && active.mode !== "receipt" && !showTypes ?
      photoLanguageField("chat-photo-language", chatPhotoLanguage(active), t("번역 언어", "Translation language")) : "";
    const analyze = active.photo && provider && !showTypes ?
      '<p class="ma-menu-note">' + esc(photoProviderNote(t, provider)) + '</p>' +
      button("chat-photo-analyze", t("보내고 분석하기", "Send and analyze"), "primary", "scan") : "";
    content = (problem ? '<p>' + esc(problem) + '</p>' : '') + photo +
      (active.mode !== "auto" && provider && !showTypes ? '<p>' + esc(pair(chatPhotoNames[active.mode])) + '</p>' : '') +
      language + analyze + picker + (showTypes ? '<p>' + esc(typesLabel) + '</p>' + types :
        '<details><summary>' + esc(typesLabel) + '</summary>' + types + '</details>') +
      (active.problem ? button("chat-photo-quick-order", t("한국어 주문 카드", "Korean order card"), "light") : "");
  }
  return '<section class="ma-response-card" id="chat-photo-pick"><h3 id="chat-photo-current" tabindex="-1">' +
    esc(t("사진으로 물어보기", "Ask with a photo")) + '</h3>' + content + '</section>';
}

function chatPhotoReply(row) {
  const active = chatPhotoActive?.id === row.id ? chatPhotoActive : null;
  const saved = chatPhotoResult(row.id);
  if (active && (!saved || active.editing)) return chatPhotoPicker(active);
  if (!saved) return button("chat-photo", t("사진 선택", "Choose photo"), "light", "camera");
  const { kind, result, language } = saved;
  let content;
  if (kind === "menu") {
    const chosen = result.items[saved.dishIndex];
    const title = t("주문할 메뉴를 선택하세요", "Choose a dish to order", language);
    const number = new Intl.NumberFormat(language, { style: "currency", currency: "KRW" });
    content = '<h3>' + esc(title) + '</h3>' +
      (result.needsRetake ? '<p>' + esc(t("일부 메뉴만 읽었어요.", "Only some dishes were readable.", language)) + '</p>' : '') +
      '<div class="actions">' + result.items.map((item, index) => {
        const label = menuItemName(item, language) || t("번역 확인 필요", "Translation unavailable", language);
        const price = Number.isInteger(item.price) && item.priceBasis !== "unclear" ? number.format(item.price) :
          t("가격 확인 필요", "Confirm price", language);
        const basis = menuPriceBasis(item.priceBasis, (ko, en) => t(ko, en, language));
        return button("chat-photo-dish/" + row.id + "/" + index, [label, price, basis].filter(Boolean).join(" · "), "light");
      }).join("") + '</div>' +
      (chosen ? '<h3 dir="ltr" lang="ko">' + esc(menuOrderPhrase(orderFromMenuItem(chosen, language, row.judgeSample))) + '</h3><div class="actions">' +
        button("chat-photo-speak/" + row.id, t("한국어 듣기", "Play Korean"), "primary", "sound") +
        button("chat-photo-order/" + row.id, t("주문 카드 보기", "Show order card"), "light") + '</div>' : '');
  } else if (kind === "receipt") {
    const draft = getReceiptDraft();
    const draftLabel = draft?.photoTurnId === row.id ? t("초안 이어서 확인", "Continue receipt review") :
      t("이전 영수증 먼저 확인", "Finish the previous receipt");
    content = '<h3 dir="auto">' + esc(result.merchant || pair(chatPhotoNames.receipt)) + '</h3>' +
      (result.date ? '<p><bdi>' + esc(result.date) + '</bdi></p>' : '') +
      (Number.isInteger(result.total) ? '<p>' + esc(t("총액", "Total")) + ' <bdi>' + esc(money(result.total)) + '</bdi></p>' : '') +
      (state.expenses.some(expense => expense.photoTurnId === row.id) ? linkPage("wallet", "ma-inline-action") :
        button("chat-photo-receipt/" + row.id, draft ? draftLabel :
          t("확인하고 지출에 저장", "Review and save expense"), "primary"));
  } else {
    const narration = result.explanation && docentNarration(result);
    content = '<h3 dir="auto">' + esc(result.title || pair(chatPhotoNames.docent)) + '</h3>' +
      (narration ? '<p dir="auto" lang="' + esc(language) + '">' + esc(narration.quick) + '</p>' +
        button("chat-photo-listen/" + row.id, docentUtterance?.result === result ? t("재생 중지", "Stop audio") :
          t("해설 듣기", "Listen to guide"), "primary", "sound") +
        (docentReading.unavailableLanguage === language ? '<p>' + esc(docentVoiceUnavailable(t)) + '</p>' : '') +
        '<details><summary>' + esc(t("전체 해설", "Full guide")) + '</summary><p dir="auto" lang="' + esc(language) + '">' +
        esc(result.explanation) + '</p></details>' : '<p>' + esc(t("번역된 해설을 준비하지 못했어요.", "A translated guide is unavailable.")) + '</p>') +
      (result.sourceText ? '<details><summary>' + esc(t("설명판 원문", "Original label")) + '</summary><p dir="auto">' +
        esc(result.sourceText) + '</p></details>' : '');
  }
  const correct = active?.photo ? '<details><summary>' + esc(t("다른 종류로 읽기", "Read as a different type")) +
    '</summary><div class="actions">' + chatPhotoTypeButtons() + '</div></details>' : '';
  return '<section class="ma-response-card"' + (active ? ' id="chat-photo-current" tabindex="-1"' : '') + '>' + content + correct + '</section>';
}

async function analyzeChatPhoto(active) {
  const provider = chatPhotoProvider(active.mode);
  if (!provider || !active.photo || active.pending || active.choose) return;
  const request = new AbortController();
  active.pending = request;
  active.problem = "";
  const mode = active.mode;
  const language = chatPhotoLanguage(active);
  const timeout = setTimeout(() => request.abort(), 230000);
  let failure = "image";
  chatPhotoRefresh(t("사진을 읽고 있어요.", "Reading the photo…"), true);
  try {
    const image = await photoJpeg(active.photo, provider === "ollama" ? 1280 : 2048);
    if (request.signal.aborted || active !== chatPhotoActive) return;
    failure = "model";
    const response = await fetch(mode === "auto" ? "/api/photo" : "/api/" + mode, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image, provider, lang: language }), signal: request.signal,
    });
    if (!response.ok) {
      if (response.status === 409) failure = "provider";
      throw new Error("Photo unavailable");
    }
    const data = await response.json();
    if (request.signal.aborted || active !== chatPhotoActive) return;
    const kind = mode === "auto" ? data.kind : mode;
    const result = mode === "auto" ? data.result : data;
    if (kind === "unknown") {
      active.problem = "unknown";
      active.choose = true;
      return;
    }
    if (!validChatPhotoResult(kind, result, language)) {
      throw new Error("Invalid photo result");
    }
    if (result.status === "unreadable" || (kind === "menu" && !result.items.length)) {
      active.problem = "unreadable";
      return;
    }
    saveChatPhotoResult(active.id, { kind, result, language });
    active.editing = false;
  } catch {
    if (active.pending === request) {
      active.problem = failure;
      if (mode === "auto" && failure === "model") active.choose = true;
    }
  } finally {
    clearTimeout(timeout);
    if (active === chatPhotoActive && active.pending === request) {
      active.pending = null;
      chatPhotoRefresh(active.problem ? "" : t("사진을 읽었어요.", "Photo read."), true);
    }
  }
}

function chatPhotoAction(id) {
  if (id !== "chat-photo" && !id.startsWith("chat-photo-")) return false;
  const [action, key, index] = id.split("/");
  if (action === "chat-photo-quick-speak") {
    const audio = layer.querySelector(".ma-quick-order audio");
    if (audio) {
      audio.currentTime = 0;
      audio.play().catch(() => { if (audio.isConnected) speakKorean(quickOrderPhrase); });
    }
    return true;
  }
  if (action === "chat-photo-reconnect") {
    closeDialog();
    refreshPhotoStatus();
    updateChatPhotoControls();
    return true;
  }
  if (action === "chat-photo-quick-order") {
    quickOrderCard();
    return true;
  }
  if (!["home", "assistant"].includes(ui.page)) return false;
  if (action === "chat-photo" || action === "chat-photo-menu") {
    if (chatPhotoStatus !== "ready" || (action === "chat-photo-menu" && !chatPhotoProvider("menu"))) {
      quickOrderCard();
      return true;
    }
    if (plannerJourney.blockStaleWrite(pair(pages.images))) return true;
    if (chatPhotoActive && (!chatPhotoResult(chatPhotoActive.id) || chatPhotoActive.editing)) {
      if (action === "chat-photo-menu" && !chatPhotoActive.pending) {
        Object.assign(chatPhotoActive, { mode: "menu", choose: false, problem: "" });
        chatPhotoRefresh("", true);
      }
      document.getElementById("chat-photo-current")?.focus();
      return true;
    }
    chatPhotoLeave();
    const previousTurns = turns().length;
    turn("user", "text", { text: t("사진으로 물어볼게요.", "I have a photo.") });
    const row = turn("assistant", "chat-photo");
    if (!persist()) {
      turns().splice(previousTurns);
      return true;
    }
    chatPhotoActive = { id: row.id, mode: action === "chat-photo-menu" ? "menu" : "auto", photo: "", problem: "", pending: null, choose: false };
    studio.follow = true;
    chatPhotoRefresh("", true);
    return true;
  }
  if (action === "chat-photo-camera" || action === "chat-photo-file") {
    if (!chatPhotoActive?.pending) document.getElementById(action)?.click();
  } else if (action === "chat-photo-analyze") {
    if (chatPhotoActive) analyzeChatPhoto(chatPhotoActive);
  } else if (action === "chat-photo-type") {
    if (chatPhotoActive && !chatPhotoActive.pending && Object.hasOwn(chatPhotoNames, key) && chatPhotoProvider(key)) {
      Object.assign(chatPhotoActive, { mode: key, editing: true, choose: false, problem: "" });
      chatPhotoRefresh("", true);
    }
  } else if (action === "chat-photo-cancel") {
    if (chatPhotoActive?.pending) {
      stopPhotoRequest(chatPhotoActive);
      chatPhotoRefresh(t("분석을 취소했어요.", "Analysis cancelled."), true);
    }
  } else {
    const row = findTurn(key);
    const saved = row?.kind === "chat-photo" && chatPhotoResult(key);
    if (!saved) return true;
    if (action === "chat-photo-dish" && saved.kind === "menu" && saved.result.items[index]) {
      saveChatPhotoResult(key, { ...saved, dishIndex: Number(index) });
      chatPhotoRefresh();
      document.querySelector('[data-action="chat-photo-speak/' + CSS.escape(key) + '"]')?.focus();
    } else if (saved.kind === "menu" && ["chat-photo-speak", "chat-photo-order"].includes(action)) {
      const item = saved.result.items[saved.dishIndex];
      if (!item) return true;
      const menu = orderFromMenuItem(item, saved.language, row.judgeSample);
      if (action === "chat-photo-speak") playMenuOrder(menu, koreanOrderSpeech(menuOrderPhrase(menu)));
      else if (!plannerJourney.blockStaleWrite()) {
        const previous = state.lastMenu;
        state.lastMenu = menu;
        if (persist()) route("showcard", { n: 1, order: 1, from: "menu", journey: "chat" });
        else state.lastMenu = previous;
      }
    } else if (action === "chat-photo-listen" && saved.kind === "docent") {
      playDocentAudio("", saved.result, () => chatPhotoRefresh());
    } else if (action === "chat-photo-receipt" && saved.kind === "receipt") {
      if (getReceiptDraft()) route("expense", { source: "receipt", from: "chat" });
      else if (!state.expenses.some(expense => expense.photoTurnId === key) && !plannerJourney.blockStaleWrite()) {
        const photo = chatPhotoActive?.id === key ? chatPhotoActive.photo : "";
        if (photo) chatPhotoActive.photo = "";
        startReceiptReview(saved.result, photo, key);
      }
    }
  }
  return true;
}

document.addEventListener("change", event => {
  if (event.target.id === "chat-photo-language" && chatPhotoActive && !chatPhotoActive.pending &&
      languageCodes.includes(event.target.value)) {
    chatPhotoActive.language = event.target.value;
    loadLanguage(event.target.value).catch(() => {});
    return;
  }
  if (!["chat-photo-camera", "chat-photo-file"].includes(event.target.id)) return;
  const active = chatPhotoActive;
  const file = event.target.files?.[0];
  if (!active || active.pending || !file) return;
  if (active.photo) URL.revokeObjectURL(active.photo);
  const valid = file.size > 0 && file.size <= 32_000_000;
  active.photo = valid ? URL.createObjectURL(file) : "";
  active.problem = valid ? "" : "image";
  active.editing = true;
  chatPhotoRefresh("", true);
});
