"use strict";
const menuScan = { photo: "", result: null, pending: null, error: "" };
const menuLanguage = () => languageCodes.includes(state.menuLanguage) ? state.menuLanguage : state.lang;

function clearMenuPhoto() {
  if (menuScan.photo || menuScan.error) announcePhoto("");
  stopPhotoRequest(menuScan);
  if (menuScan.photo) URL.revokeObjectURL(menuScan.photo);
  Object.assign(menuScan, { photo: "", result: null, pending: null, error: "" });
}

function menuScanner() {
  const language = menuLanguage();
  const text = (ko, en) => t(ko, en, language);
  const photoNote = {
    claude: text("사진은 메뉴 분석을 위해 Claude로 전송돼요.", "The photo is sent to Claude for menu analysis."),
    openai: text("사진은 메뉴 분석을 위해 OpenAI로 전송돼요.", "The photo is sent to OpenAI for menu analysis."),
    codex: text("선택한 사진은 메뉴명과 가격 분석을 위해 OpenAI의 Codex로 전송돼요.", "The selected photo is sent to OpenAI’s Codex to read dish names and prices."),
    ollama: text("메뉴명과 가격이 함께 보이게 찍어주세요. 항목이 많으면 한 구역씩 찍어주세요.", "Keep dish names and prices in the frame. For a long menu, photograph one section at a time."),
  }[menuProvider];
  const onServer = location.protocol !== "file:";
  const chooseFile = onServer ? `
    <p class="ma-menu-note">${esc(photoNote)}</p>
    ${photoPicker("menu", menuScan, text, text("메뉴판 촬영", "Take a menu photo"))}`
    : `<p>${esc(text("사진을 분석하려면 마중 서버에서 이 화면을 열어주세요.", "Open this screen on the Majung server to read a photo."))}</p>`;
  return panel(
    text("사진에서 읽기", "Read a photo"),
    `${photoLanguageField("menu-language", language, text("번역 언어", "Translation language"))}
    ${chooseFile}
    ${menuFeedback()}
    ${menuScan.photo && menuScan.error !== "image" ? `<details class="ma-menu-input">
      <summary>${esc(text("선택한 사진", "Selected image"))}</summary>
      <img class="preview" alt="${esc(text("선택한 사진", "Selected image"))}" src="${esc(menuScan.photo)}">
    </details>` : ""}
    <details class="ma-menu-input"><summary>${esc(text("직접 입력", "Enter manually"))}</summary>
      ${form("menu",
        field("original", text("메뉴 원문", "Original menu item"), "text", ui.menuText, 'required maxlength="160"') +
        field("translation", text("내 언어로 기록", "In my language"), "text", ui.menuTranslation, 'maxlength="160"') +
        field("price", text("메뉴 단가 (원, 선택)", "Unit price (KRW, optional)"), "number", ui.menuPrice ?? "", 'min="0" max="99999999" step="1" inputmode="numeric"'),
        text("주문 카드 보기", "Show order card"))}
      ${!menuScan.photo && !ui.menuText ? button("samplemenu", text("예시 사용", "Try example"), "chip") : ""}
    </details>`,
  );
}

function menuFeedback() {
  const language = menuScan.result?.language || menuLanguage();
  const text = (ko, en) => t(ko, en, language);
  if (menuScan.pending) return photoFeedback("menu", text, text("사진을 읽고 있어요.", "Reading the photo…"), { pending: true });
  if (menuScan.error) {
    const error = menuScan.error === "image"
      ? text("사진을 열지 못했어요. 다시 촬영하거나 다른 사진을 선택해 주세요.", "This photo could not be opened. Retake it or choose another photo.")
      : menuScan.error === "cancelled"
      ? text("메뉴판 분석을 취소했어요.", "Menu analysis cancelled.")
      : menuScan.error === "provider"
      ? text("분석 서비스가 바뀌었어요. 화면을 새로고침한 뒤 사진을 선택해 주세요.", "The analysis service changed. Reload the page and select the photo again.")
      : text("메뉴판을 분석하지 못했어요. 이미지 모델 연결을 확인하고 다시 시도해 주세요.", "Could not analyze the menu. Check the vision model and try again.");
    return photoFeedback("menu", text, error, { retry: ["model", "cancelled"].includes(menuScan.error) });
  }
  if (!menuScan.result) return "";
  const { items, needsRetake } = menuScan.result;
  if (!items.length) return photoFeedback("menu", text, text(
    "읽을 수 있는 메뉴가 없어요. 밝은 곳에서 메뉴판을 가까이 찍어주세요.",
    "No dishes were readable. Try a closer, well-lit photo of the menu.",
  ));
  const won = new Intl.NumberFormat(language, { style: "currency", currency: "KRW" });
  const rows = items.map((item, index) => {
    const name = menuItemName(item, language) || text("번역 확인 필요", "Translation unavailable");
    const price = item.price === null ? text("가격 확인 필요", "Confirm price") : won.format(item.price);
    return `<li><button type="button" class="ma-menu-item" data-action="menu-item/${index}">
      <span class="ma-menu-item-name"><b dir="auto">${esc(name)}</b></span>
      <span class="ma-menu-item-price"><bdi>${esc(price)}</bdi>${icon("arrow")}</span>
    </button>${name !== item.original ? `<details class="ma-menu-original">
      <summary>${esc(text("메뉴 원문 보기", "View original name"))}</summary>
      <p dir="auto"${/[가-힣]/u.test(item.original) ? ' lang="ko"' : ""}>${esc(item.original)}</p>
    </details>` : ""}</li>`;
  });
  return `<section class="ma-menu-results" lang="${language}" aria-labelledby="menu-result-title">
    <h3 id="menu-result-title">${esc(text("주문할 메뉴를 선택하세요", "Choose a dish to order"))}</h3>
    ${needsRetake ? `<p class="ma-menu-note">${esc(text("더 많은 메뉴를 보려면 아직 읽지 못한 구역을 가까이 찍어주세요.", "For more dishes, take a closer photo of the remaining section."))}</p>` : ""}
    <ul>${rows.join("")}</ul>
  </section>`;
}

function menuItemName(item, language) {
  const name = item.translated || item.original;
  if (language === "en" && /(?!\p{Script=Latin})\p{Letter}/u.test(name)) return "";
  if (language !== "ko" && name === item.original && /[가-힣]/u.test(name)) return "";
  return name;
}

function koreanQuantity(quantity) {
  const ones = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉"];
  const tens = ["", "열", "스물", "서른", "마흔", "쉰", "예순", "일흔", "여든", "아흔"];
  return quantity === 20 ? "스무" : tens[Math.floor(quantity / 10)] + ones[quantity % 10];
}

function menuOrderPhrase(menu) {
  const quantity = Number.isInteger(menu.quantity) && menu.quantity >= 1 && menu.quantity <= 99 ? menu.quantity : 1;
  return `${menu.original} ${koreanQuantity(quantity)} 개 주세요.`;
}

function koreanOrderSpeech(phrase) {
  const servings = /(?:\s*[（(]\s*)?([1-9]\d?)\s*[-–—−~∼～]\s*([1-9]\d?)\s*인(?:분|용)?(?![가-힣])(?:\s*[)）])?/gu;
  return phrase.replace(servings, (_, first, last, offset) =>
    `${offset ? ", " : ""}${koreanQuantity(Number(first))} 명에서 ${koreanQuantity(Number(last))} 명이 먹는 양으로`,
  ).replace(/\s+,/g, ",");
}

function redrawMenu() {
  const keepLanguageFocus = document.activeElement?.id === "menu-language";
  render();
  if (keepLanguageFocus) document.getElementById("menu-language")?.focus({ preventScroll: true });
}

async function readMenuPhoto() {
  if (!menuScan.photo || menuScan.pending) return;
  const request = new AbortController();
  const language = menuLanguage();
  Object.assign(menuScan, { pending: request, error: "", result: null });
  redrawMenu();
  announcePhoto(t("사진을 읽고 있어요.", "Reading the photo…", language));
  const timeout = setTimeout(() => request.abort(), 90000);
  let failure = "image";
  try {
    const image = await photoJpeg(menuScan.photo, menuProvider === "ollama" ? 1280 : 2048);
    failure = "model";
    const response = await fetch("/api/menu", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image, lang: language, provider: menuProvider }),
      signal: request.signal,
    });
    if (!response.ok) {
      if (response.status === 409) failure = "provider";
      throw new Error("Menu analysis unavailable");
    }
    const result = await response.json();
    if (!Array.isArray(result?.items) || !result.items.every((item) =>
      typeof item?.original === "string" && typeof item.korean === "string" &&
      typeof item.translated === "string" && (item.price === null || Number.isInteger(item.price)))) {
      throw new Error("Invalid menu result");
    }
    if (menuScan.pending !== request) return;
    menuScan.result = { ...result, language };
  } catch {
    if (menuScan.pending !== request) return;
    menuScan.error = failure;
  } finally {
    clearTimeout(timeout);
    if (menuScan.pending === request) {
      menuScan.pending = null;
      if (menuLanguage() !== language) {
        readMenuPhoto();
      } else {
        redrawMenu();
        announcePhoto(document.querySelector(".ma-menu-feedback p, #menu-result-title")?.textContent || "");
      }
    }
  }
}

function selectMenuItem(index) {
  const item = menuScan.result?.items[index];
  if (!item) return;
  state.lastMenu = {
    original: item.korean,
    translation: menuItemName(item, menuScan.result.language),
    language: menuScan.result.language,
    price: item.price,
    quantity: 1,
  };
  persist();
  route("showcard", { n: 1, order: 1, from: "menu" });
}

function orderCardActions(text) {
  const order = state.orderItems;
  return `<section class="ma-order-draft" aria-labelledby="order-draft-title">
    <h3 id="order-draft-title">${esc(text("이번 주문", "Current order"))}</h3>
    <div class="actions">
      ${button("record-order", text("이번 주문에 추가", "Add to current order"), "light", "plus")}
    </div>
    ${order.length ? `<ul>${order.map((row) => `<li>
      <span>${esc(row.label || row.name)} × ${row.quantity}${Number.isInteger(row.unitPrice) ? ` · ${esc(money(row.unitPrice * row.quantity))}` : ""}</span>
      <button type="button" class="chip" data-action="remove-order/${esc(row.id)}" aria-label="${esc(text("주문 품목 삭제", "Remove order item") + " · " + (row.label || row.name))}">${esc(text("삭제", "Remove"))}</button>
    </li>`).join("")}</ul>${button("clear-order", text("이번 주문 비우기", "Clear current order"), "chip")}` : ""}
  </section>`;
}

function orderQuantityField(text) {
  return `<div class="ma-order-fields"><label>${esc(text("주문 수량", "Order quantity"))}
    <input id="order-quantity" type="number" inputmode="numeric" min="1" max="99" step="1"
      value="${esc(state.lastMenu.quantity ?? 1)}" required></label>
    <label>${esc(text("확인한 단가 (원, 선택)", "Confirmed unit price (KRW, optional)"))}
      <input id="order-price" type="number" inputmode="numeric" min="0" max="99999999" step="1"
        value="${esc(state.lastMenu.price ?? "")}"></label></div>`;
}

function updateOrderQuantity(report = false) {
  const input = document.getElementById("order-quantity");
  if (!input || !state.lastMenu || !(report ? input.reportValidity() : input.validity.valid)) return false;
  if (state.lastMenu.quantity !== input.valueAsNumber) {
    state.lastMenu.quantity = input.valueAsNumber;
    persist();
  }
  ui.customPhrase = menuOrderPhrase(state.lastMenu);
  const phrase = document.getElementById("menu-order-phrase");
  if (phrase && phrase.textContent !== ui.customPhrase) phrase.textContent = ui.customPhrase;
  return true;
}

function recordOrderItem() {
  const menu = state.lastMenu;
  if (!ui.menuOrder || !menu?.original || !updateOrderQuantity(true)) return;
  const price = document.getElementById("order-price");
  if (!price?.reportValidity()) return;
  const quantity = menu.quantity;
  const unitPrice = price.value === "" ? null : price.valueAsNumber;
  const row = state.orderItems.find((item) => item.name === menu.original && item.unitPrice === unitPrice);
  if (row && row.quantity + quantity > 999) {
    notify(t("한 품목은 최대 999개까지 기록할 수 있어요.", "Record up to 999 of each item.", menu.language));
    return;
  }
  menu.price = unitPrice;
  if (row) row.quantity += quantity;
  else state.orderItems.push({ id: newRecordId(), name: menu.original, label: menu.translation, quantity, unitPrice });
  persist();
  render();
  notify(t("이번 주문에 추가했어요.", "Added to your current order.", menu.language));
}

document.addEventListener("input", (event) => {
  if (event.target.id === "order-quantity") {
    if (window.speechSynthesis?.speaking) window.speechSynthesis.cancel();
    updateOrderQuantity();
  }
});

document.addEventListener("change", (event) => {
  const { id, value, files } = event.target;
  if (id === "order-price" && ui.menuOrder && state.lastMenu && event.target.validity.valid) {
    state.lastMenu.price = value === "" ? null : event.target.valueAsNumber;
    ui.menuPrice = state.lastMenu.price ?? "";
    persist();
    return;
  }
  if (id === "menu-language" && languageCodes.includes(value)) {
    state.menuLanguage = value;
    persist();
    if (menuScan.photo && !menuScan.pending && menuScan.error !== "image") readMenuPhoto();
    else redrawMenu();
    loadLanguage(value).then(() => {
      if (ui.page === "scan" && ui.scan === "menu" && menuLanguage() === value && value !== "ko" && value !== "en") redrawMenu();
    }).catch(() => {});
    return;
  }
  const photo = files?.[0];
  if (!["menu-camera", "menu-file"].includes(id) || !photo || menuScan.pending) return;
  clearMenuPhoto();
  if (photo.size > 32_000_000) {
    menuScan.error = "image";
    render();
    announcePhoto(document.querySelector(".ma-menu-feedback p")?.textContent || "");
    return;
  }
  menuScan.photo = URL.createObjectURL(photo);
  readMenuPhoto();
});
