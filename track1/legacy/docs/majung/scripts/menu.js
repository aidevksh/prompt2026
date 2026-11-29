"use strict";
const menuScan = { photo: "", result: null, pending: null, error: "", awaitingApproval: false };
const menuLanguage = () => languageCodes.includes(state.menuLanguage) ? state.menuLanguage : state.lang;

function clearMenuPhoto() {
  if (menuScan.photo || menuScan.error) announcePhoto("");
  stopPhotoRequest(menuScan);
  if (menuScan.photo) URL.revokeObjectURL(menuScan.photo);
  Object.assign(menuScan, { photo: "", result: null, pending: null, error: "", awaitingApproval: false });
}

function menuScanner() {
  const language = menuLanguage();
  const text = (ko, en) => t(ko, en, language);
  if (globalThis.majungGuidedPreview) {
    const hasDishes = !!menuScan.result?.items.length;
    const content = hasDishes ? menuFeedback() : `<h1 id="menu-stage-title" tabindex="-1">${esc(text("메뉴판 읽기", "Read a menu"))}</h1>
      <div class="ma-menu-camera-frame" aria-hidden="true">${icon("camera")}</div>
      ${button("menu-preview-photo", text("예시 메뉴판 읽기", "Read the sample menu"), "primary ma-menu-camera", "camera")}`;
    return `<section class="ma-menu-flow" data-menu-stage="${hasDishes ? "dishes" : "photo"}" lang="${esc(language)}" dir="auto"
      aria-labelledby="${hasDishes ? "menu-result-title" : "menu-stage-title"}">${content}</section>`;
  }
  const provider = menuProvider || imageProvider;
  const hasDishes = !!menuScan.result?.items.length;
  if (menuScan.pending) {
    const status = text("사진을 읽고 있어요.", "Reading the photo…");
    return `<section class="ma-menu-flow" data-menu-stage="pending" lang="${esc(language)}" dir="auto"
      aria-labelledby="menu-stage-title">
      <h1 id="menu-stage-title" tabindex="-1">${esc(status)}</h1>
      <img class="ma-photo-upload-preview" alt="${esc(text("선택한 메뉴판", "Selected menu photo"))}" src="${esc(menuScan.photo)}">
      <progress class="ma-photo-progress" aria-labelledby="menu-stage-title"></progress>
      ${button("menu-cancel", text("분석 취소", "Cancel analysis"), "light ma-menu-cancel")}
    </section>`;
  }
  if (menuScan.awaitingApproval && provider) {
    return `<section class="ma-menu-flow" data-menu-stage="approval" lang="${esc(language)}" dir="auto"
      aria-labelledby="menu-stage-title">
      <h1 id="menu-stage-title" tabindex="-1">${esc(text("메뉴판 확인", "Review menu photo"))}</h1>
      ${menuBridgeApprovalCard(menuScan.photo, "menu-bridge-send", "menu-bridge-discard", text)}
    </section>`;
  }
  const showCamera = provider && !hasDishes;
  const camera = menuScan.photo || menuScan.error || menuScan.result
    ? text("다시 촬영", "Retake photo") : text("메뉴판 촬영", "Take a menu photo");
  const content = hasDishes ? menuFeedback() : `<h1 id="menu-stage-title" tabindex="-1">${esc(text("메뉴판 읽기", "Read a menu"))}</h1>
    ${menuScan.error || menuScan.result ? menuFeedback() : showCamera
      ? `<div class="ma-menu-camera-frame" aria-hidden="true">${icon("camera")}</div>` : ""}
    ${showCamera ? `<button type="button" class="primary ma-menu-camera"
      data-action="menu-camera" aria-describedby="menu-photo-privacy">${icon("camera")}<span>${esc(camera)}</span></button>` : ""}
    ${!provider ? `<p class="ma-menu-feedback">${esc(chatPhotoStatusText(text))}</p>
      ${button("chat-photo-quick-order", text("한국어 주문 카드", "Korean order card"), "primary", "chat")}` : ""}`;
  return `<section class="ma-menu-flow" data-menu-stage="${hasDishes ? "dishes" : "photo"}" lang="${esc(language)}" dir="auto"
    aria-labelledby="${hasDishes ? "menu-result-title" : "menu-stage-title"}">
    ${content}
    ${provider ? `<input id="menu-camera" type="file" accept="image/*" capture="environment" hidden>
      <input id="menu-file" type="file" accept="image/*" hidden>` : ""}
    ${showCamera ? `<p id="menu-photo-privacy" class="ma-menu-privacy">${esc(usesMenuPhotoBridge() ? menuBridgePhotoNotice(text) : photoProviderNote(text, provider))}</p>` : ""}
    ${menuPhotoOptions(text, language, provider, hasDishes, camera)}
  </section>`;
}

function menuPhotoOptions(text, language, provider, hasDishes, camera) {
  const hasPhoto = menuScan.photo && menuScan.error !== "image";
  return `<details class="ma-menu-input" id="menu-photo-options"${!provider ? " open" : ""}>
    <summary>${esc(text("메뉴판 옵션", "Menu options"))}</summary>
    <div class="ma-menu-options">
      ${provider ? `
        ${hasDishes ? `
          <p class="ma-menu-privacy" id="menu-retake-privacy">${esc(usesMenuPhotoBridge() ? menuBridgePhotoNotice(text) : photoProviderNote(text, provider))}</p>
          <button type="button" class="light" data-action="menu-camera"
            aria-describedby="menu-retake-privacy">${icon("camera")}<span>${esc(camera)}</span></button>` : ""}
        <button type="button" class="light" data-action="menu-file"
          aria-describedby="${hasDishes ? "menu-retake-privacy" : "menu-photo-privacy"}">${esc(text("사진 선택", "Choose photo"))}</button>
      ` : ""}
      ${photoLanguageField("menu-language", language, text("번역 언어", "Translation language"))}
      ${hasPhoto ? `<details class="ma-menu-input">
        <summary>${esc(text("사진·메뉴 원문", "Photo and original names"))}</summary>
        <img class="preview" alt="${esc(text("선택한 메뉴판", "Selected menu photo"))}" src="${esc(menuScan.photo)}">
        ${hasDishes ? `<ul class="ma-menu-photo-items">${menuScan.result.items.map((item, index) => `<li>
          <span dir="auto"${/[가-힣]/u.test(item.original) ? ' lang="ko"' : ""}>${esc(item.original)}</span>
          ${menuPhotoReviewButton(item, index, text, language)}
        </li>`).join("")}</ul>` : ""}
      </details>` : ""}
      <details class="ma-menu-input">
        <summary>${esc(text("직접 입력", "Enter manually"))}</summary>
        ${form("menu",
          field("original", text("메뉴 원문", "Original menu item"), "text", ui.menuText, 'required maxlength="160"') +
          field("translation", text("내 언어로 기록", "In my language"), "text", ui.menuTranslation, 'maxlength="160"') +
          field("price", text("메뉴 단가 (원, 선택)", "Unit price (KRW, optional)"), "number", ui.menuPrice ?? "", 'min="0" max="99999999" step="1" inputmode="numeric"'),
          text("주문 카드 보기", "Show order card"))}
      </details>
    </div>
  </details>`;
}

function menuPhotoReviewButton(item, index, text, language) {
  const label = text("사진 보며 수정", "Edit with photo");
  return `<button type="button" class="chip" data-menu-photo-review="${index}"
    aria-label="${esc(label + " · " + (menuItemName(item, language) || item.original))}">${esc(label)}</button>`;
}

function menuFeedback() {
  const language = menuScan.result?.language || menuLanguage();
  const text = (ko, en) => t(ko, en, language);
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
    const translation = menuItemName(item, language);
    const name = translation || text("번역 확인 필요", "Translation unavailable");
    const price = item.price === null || item.priceBasis === "unclear" ? text("가격 확인 필요", "Confirm price") : won.format(item.price);
    const basis = menuPriceBasis(item.priceBasis, text);
    const review = [item.priceBasis === "unclear" ? text("가격 기준이 불분명해요.", "The basis for this price is unclear.")
      : item.price === null ? text("가격을 사진에서 확인해 주세요.", "Check the price against the photo.") : "",
    !translation ? text("메뉴명을 사진에서 확인해 주세요.", "Check the dish name against the photo.") : ""].filter(Boolean).join(" ");
    const check = review && menuScan.photo ? menuPhotoReviewButton(item, index, text, language) : "";
    return `<li><button type="button" class="ma-menu-item" data-action="menu-item/${index}">
      <span class="ma-menu-item-name"><b dir="auto">${esc(name)}</b></span>
      <span class="ma-menu-item-price"><span><bdi>${esc(price)}</bdi>${basis ? `<small>${esc(basis)}</small>` : ""}</span>${icon("arrow")}</span>
    </button>${review ? `<div class="ma-menu-review-note"><p>${esc(review)}</p>${check}</div>` : ""}</li>`;
  });
  return `<div class="ma-menu-results" lang="${esc(language)}">
    <h1 id="menu-result-title" tabindex="-1">${esc(text("주문할 메뉴를 선택하세요", "Choose a dish to order"))}</h1>
    ${needsRetake ? `<p class="ma-menu-note">${esc(text("일부 메뉴만 읽었어요.", "Only some dishes were readable."))}</p>` : ""}
    <ul>${rows.join("")}</ul>
  </div>`;
}

function menuItemName(item, language) {
  const name = item.translated || item.original;
  if (language === "en" && /(?!\p{Script=Latin})\p{Letter}/u.test(name)) return "";
  if (language !== "ko" && name === item.original && /[가-힣]/u.test(name)) return "";
  return name;
}

function menuPriceBasis(value, text) {
  if (value === "person") return text("1인당", "Per person");
  if (value === "plate") return text("한 접시당", "Per plate");
  return "";
}

document.addEventListener("click", (event) => {
  const trigger = event.target.closest("[data-menu-photo-review]");
  if (!trigger || !menuScan.photo || !menuScan.result) return;
  const index = Number(trigger.dataset.menuPhotoReview);
  const { items, language } = menuScan.result;
  const item = items[index];
  if (!item) return;
  const text = (ko, en) => t(ko, en, language);
  const basisChoices = [
    ["unspecified", text("사진에 기준 표시 없음", "No basis printed")],
    ["person", menuPriceBasis("person", text)],
    ["plate", menuPriceBasis("plate", text)],
    ["unclear", text("아직 확인 못 함", "Still unclear")],
  ];
  openPhotoReview({ title: text("메뉴판 원본과 비교", "Check the original menu"), source: menuScan.photo,
    alt: text("촬영한 메뉴판", "Photographed menu"), text,
    fields: field("original", text("사진에 적힌 메뉴명", "Printed menu name"), "text", item.original, 'required maxlength="160"') +
      (language === "ko" ? "" : field("translated", text("번역된 메뉴명", "Translated menu name"), "text", item.translated, 'maxlength="160"')) +
      field("korean", text("한국어 주문용 메뉴명", "Korean name for ordering"), "text", item.korean, 'required maxlength="160" pattern=".*[가-힣].*"') +
      field("price", text("가격 (원)", "Price (KRW)"), "number", item.price ?? "", 'min="0" max="99999999" step="1" inputmode="numeric"') +
      opts("priceBasis", text("가격 기준", "Price basis"), basisChoices, item.priceBasis || "unspecified"),
    save: (values) => {
      const shownName = values.original.trim() || item.original;
      const typedKorean = values.korean.trim();
      const korean = shownName !== item.original && typedKorean === item.korean && /[가-힣]/u.test(shownName)
        ? shownName : typedKorean;
      items[index] = { ...item, original: shownName, korean,
        translated: language === "ko" ? korean : values.translated.trim(),
        priceBasis: values.priceBasis, price: values.price === "" || values.priceBasis === "unclear" ? null : Number(values.price) };
      closeDialog(false);
      redrawMenu();
      document.querySelector(`[data-action="menu-item/${index}"]`)?.focus();
    },
  });
});

function koreanQuantity(quantity) {
  const ones = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉"];
  const tens = ["", "열", "스물", "서른", "마흔", "쉰", "예순", "일흔", "여든", "아흔"];
  return quantity === 20 ? "스무" : tens[Math.floor(quantity / 10)] + ones[quantity % 10];
}

function menuOrderExample(menu) {
  return menu?.judgeSample && globalThis.majungJudgeWalk ? globalThis.majungTravelExample : globalThis.majungGuidedPreview;
}

function menuOrderPhrase(menu) {
  const quantity = Number.isInteger(menu.quantity) && menu.quantity >= 1 && menu.quantity <= 99 ? menu.quantity : 1;
  const previewPhrase = menuOrderExample(menu)?.orderPhrase(menu, quantity);
  if (previewPhrase) return previewPhrase;
  if (menu.priceBasis === "person") return `${menu.original} ${koreanQuantity(quantity)} 사람 먹을 만큼 주세요.`;
  return `${menu.original} ${koreanQuantity(quantity)} 개 주세요.`;
}

function playMenuOrder(menu, phrase) {
  if (!menuOrderExample(menu)?.playOrder(phrase, speakKorean)) speakKorean(phrase);
}

function koreanOrderSpeech(phrase) {
  const servings = /(?<![\d０-９])(?:\s*[（(]\s*)?([1-9１-９][\d０-９]?)\s*[-–—−－~∼～〜]\s*([1-9１-９][\d０-９]?)\s*인(?:\s*[분용])?(?![가-힣])(?:\s*[)）])?/gu;
  return phrase.replace(servings, (_, first, last, offset) =>
    `${offset ? ", " : ""}${koreanQuantity(Number(first.normalize("NFKC")))} 명에서 ${koreanQuantity(Number(last.normalize("NFKC")))} 명이 먹는 양으로`,
  ).replace(/\s+,/g, ",");
}

function redrawMenu(focusResults = false) {
  const restoreLanguage = document.activeElement?.id === "menu-language";
  render();
  if (focusResults) {
    (document.getElementById("menu-result-title") ||
      document.getElementById("menu-stage-title"))?.focus();
  } else if (restoreLanguage) {
    const languageOptions = document.getElementById("menu-photo-options");
    if (languageOptions) {
      languageOptions.open = true;
      document.getElementById("menu-language")?.focus({ preventScroll: true });
    }
  }
}

async function readMenuPhoto(approved = false) {
  const provider = menuProvider || imageProvider;
  if (!provider || !menuScan.photo || menuScan.pending) return;
  const bridge = usesMenuPhotoBridge();
  if (approved && !bridge) {
    Object.assign(menuScan, { awaitingApproval: false, error: "provider" });
    redrawMenu(true);
    return;
  }
  if (bridge && !approved) {
    menuScan.awaitingApproval = true;
    redrawMenu(true);
    return;
  }
  if (bridge && !menuScan.awaitingApproval) return;
  const request = new AbortController();
  const language = menuLanguage();
  Object.assign(menuScan, { pending: request, error: "", result: null, awaitingApproval: false });
  redrawMenu(true);
  const timeout = setTimeout(() => request.abort(), 90000);
  let failure = "image";
  try {
    const image = await photoJpeg(menuScan.photo, provider === "ollama" ? 1280 : 2048);
    failure = "model";
    const response = await fetch("/api/menu", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image, lang: language, provider, ...(bridge ? { menuBridgeApproved: true } : {}) }),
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
        redrawMenu(true);
        if (!menuScan.result?.items.length)
          announcePhoto(document.querySelector(".ma-menu-feedback p")?.textContent || "");
      }
    }
  }
}

function orderFromMenuItem(item, language, judgeSample = false) {
  return {
    original: item.korean,
    printedName: item.original === item.korean ? undefined : item.original,
    translation: menuItemName(item, language),
    language,
    price: item.priceBasis === "unclear" ? null : item.price,
    priceBasis: item.priceBasis,
    quantity: 1,
    ...(judgeSample ? { judgeSample: true } : {}),
  };
}

function selectMenuItem(index) {
  const item = menuScan.result?.items[index];
  if (!item) return;
  state.lastMenu = orderFromMenuItem(item, menuScan.result.language);
  persist();
  openMenuOrder();
}

function menuOrderCard() {
  const menu = state.lastMenu;
  const language = ui.menuTranslationLang || state.lang;
  const text = (ko, en) => t(ko, en, language);
  const translation = ui.menuTranslation === menu.original ? "" : ui.menuTranslation;
  const price = Number.isInteger(menu.price)
    ? new Intl.NumberFormat(language, { style: "currency", currency: "KRW" }).format(menu.price)
    : "";
  const optionsOpen = document.getElementById("menu-order-options")?.open;
  return `<section class="ma-menu-flow ma-menu-order-flow" data-menu-stage="order" lang="${esc(language)}" dir="auto">
    <div class="showcard ma-menu-order">
      <p class="ma-menu-order-label">${esc(text("상대방에게 보여주세요", "Show this to someone"))}</p>
      <h2 lang="ko" dir="ltr" id="menu-order-phrase" aria-live="polite">${esc(ui.customPhrase)}</h2>
      ${translation || price ? `<p class="ma-menu-order-meta">
        ${translation ? `<span dir="auto">${esc(translation)}</span>` : ""}
        ${price ? `<bdi>${esc(price)}</bdi>` : ""}
      </p>` : ""}
      ${button("speak", text("한국어 듣기", "Play Korean"), "primary", "sound")}
    </div>
    <details class="ma-menu-input" id="menu-order-options"${optionsOpen ? " open" : ""}>
      <summary>${esc(text("주문 옵션", "Order options"))}</summary>
      <div class="ma-menu-options">
        ${orderQuantityField(text)}
        ${button("record-order", text("이번 주문에 추가", "Add to current order"), "light", "plus")}
        ${orderCardActions(text)}
      </div>
    </details>
  </section>`;
}

function orderCardActions(text) {
  const order = state.orderItems;
  return `${order.length ? `<section class="ma-order-draft" aria-label="${esc(text("이번 주문", "Current order"))}">
    <ul>${order.map((row) => `<li>
      <span>${esc(row.label || row.name)} × ${row.quantity}${Number.isInteger(row.unitPrice) ? ` · ${esc(money(row.unitPrice * row.quantity))}` : ""}</span>
      <button type="button" class="chip" data-action="remove-order/${esc(row.id)}" aria-label="${esc(text("주문 품목 삭제", "Remove order item") + " · " + (row.label || row.name))}">${esc(text("삭제", "Remove"))}</button>
    </li>`).join("")}</ul>
    ${button("clear-order", text("이번 주문 비우기", "Clear current order"), "chip")}
  </section>` : ""}
  ${button("scan/receipt", text("영수증 읽기", "Read a receipt"), "light", "scan")}`;
}

function orderQuantityField(text) {
  const basis = menuPriceBasis(state.lastMenu.priceBasis, text);
  const orderPrice = text("확인한 단가 (원, 선택)", "Confirmed unit price (KRW, optional)");
  const quantity = state.lastMenu.quantity ?? 1;
  return `<div class="ma-order-fields"><div>
    <label for="order-quantity">${esc(text("수량", "Quantity"))}</label>
    <div class="ma-order-stepper">
      <button type="button" id="order-quantity-minus" class="chip" data-action="order-quantity/minus"
        aria-label="${esc(text("수량 줄이기", "Decrease quantity"))}" aria-disabled="${quantity <= 1}">−</button>
      <input id="order-quantity" type="number" min="1" max="99" step="1"
        value="${esc(quantity)}" readonly tabindex="-1">
      <button type="button" id="order-quantity-plus" class="chip" data-action="order-quantity/plus"
        aria-label="${esc(text("수량 늘리기", "Increase quantity"))}" aria-disabled="${quantity >= 99}">+</button>
    </div></div>
    <details class="ma-order-price">
      <summary>${esc(text("가격 확인·수정", "Check or edit price"))}</summary>
    <label>${esc(basis ? `${orderPrice} · ${basis}` : orderPrice)}
      <input id="order-price" type="number" inputmode="numeric" min="0" max="99999999" step="1"
        value="${esc(state.lastMenu.price ?? "")}"></label></details></div>`;
}

function staleChatOrder() {
  return ui.menuFromChat && plannerJourney.blockStaleWrite(pair(pages.showcard));
}

function adjustOrderQuantity(direction) {
  const input = document.getElementById("order-quantity");
  if (!ui.menuOrder || !input || !state.lastMenu || !["minus", "plus"].includes(direction)) return;
  const current = input.validity.valid ? input.valueAsNumber : state.lastMenu.quantity ?? 1;
  input.valueAsNumber = Math.max(1, Math.min(99, current + (direction === "plus" ? 1 : -1)));
  updateOrderQuantity();
}

function updateOrderQuantity(report = false) {
  const input = document.getElementById("order-quantity");
  if (!input || !state.lastMenu || !(report ? input.reportValidity() : input.validity.valid)) return false;
  if (state.lastMenu.quantity !== input.valueAsNumber) {
    if (staleChatOrder()) {
      input.valueAsNumber = state.lastMenu.quantity;
      return false;
    }
    globalThis.majungGuidedPreview?.stopOrder();
    if (window.speechSynthesis?.speaking) window.speechSynthesis.cancel();
    state.lastMenu.quantity = input.valueAsNumber;
    persist();
  }
  document.getElementById("order-quantity-minus")?.setAttribute("aria-disabled", input.valueAsNumber <= 1);
  document.getElementById("order-quantity-plus")?.setAttribute("aria-disabled", input.valueAsNumber >= 99);
  ui.customPhrase = menuOrderPhrase(state.lastMenu);
  const phrase = document.getElementById("menu-order-phrase");
  if (phrase && phrase.textContent !== ui.customPhrase) phrase.textContent = ui.customPhrase;
  return true;
}

function recordOrderItem() {
  const menu = state.lastMenu;
  if (!ui.menuOrder || !menu?.original || staleChatOrder() || !updateOrderQuantity(true)) return;
  const price = document.getElementById("order-price");
  if (price?.validity?.valid === false) price.closest(".ma-order-price").open = true;
  if (!price?.reportValidity()) return;
  const quantity = menu.quantity;
  const unitPrice = price.value === "" ? null : price.valueAsNumber;
  const row = state.orderItems.find((item) => item.name === menu.original && item.unitPrice === unitPrice &&
    (!item.printedName || !menu.printedName || receiptKey(item.printedName) === receiptKey(menu.printedName)));
  if (row && row.quantity + quantity > 999) {
    notify(t("한 품목은 최대 999개까지 기록할 수 있어요.", "Record up to 999 of each item.", menu.language));
    return;
  }
  menu.price = unitPrice;
  if (row) {
    row.quantity += quantity;
    if (!row.printedName && menu.printedName) row.printedName = menu.printedName;
  } else {
    state.orderItems.push({ id: newRecordId(), name: menu.original, printedName: menu.printedName,
      label: menu.translation, quantity, unitPrice });
  }
  persist();
  render();
  document.querySelector('[data-action="record-order"]')?.focus({ preventScroll: true });
  notify(t("이번 주문에 추가했어요.", "Added to your current order.", menu.language));
}

document.addEventListener("input", (event) => {
  if (event.target.id === "order-quantity") updateOrderQuantity();
});

document.addEventListener("change", (event) => {
  const { id, value, files } = event.target;
  if (id === "order-price" && ui.menuOrder && state.lastMenu && event.target.validity.valid) {
    if (staleChatOrder()) {
      event.target.value = state.lastMenu.price ?? "";
      return;
    }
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
      if (ui.page === "scan" && ui.scan === "menu" && !menuScan.pending &&
          menuLanguage() === value && value !== "ko" && value !== "en") redrawMenu();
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
