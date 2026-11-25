"use strict";

function photoProviderNote(text, provider) {
  if (provider === "ollama") return text("마중 서버에서 사진을 분석해요.", "The Majung server analyzes your photo.");
  if (provider === "claude") return text("선택한 사진은 분석을 위해 Anthropic의 Claude로 전송돼요.", "The selected photo is sent to Anthropic’s Claude for analysis.");
  if (provider === "codex") return text("선택한 사진은 분석을 위해 OpenAI의 Codex로 전송돼요.", "The selected photo is sent to OpenAI’s Codex for analysis.");
  return text("선택한 사진은 분석을 위해 OpenAI로 전송돼요.", "The selected photo is sent to OpenAI for analysis.");
}

function photoProviderUnavailable(text) {
  return text("사진 분석을 사용할 수 없어요. 이미지 분석이 설정된 마중 서버에서 열어주세요.", "Open this screen on a Majung server configured for photo analysis.");
}

function photoLanguageField(id, language, label) {
  const options = languageCodes.map((code) =>
    `<option value="${code}" ${code === language ? "selected" : ""}>${esc(nativeName(code))}</option>`,
  ).join("");
  return `<label class="language-select ma-photo-language">${esc(label)}
    <select id="${esc(id)}">${options}</select>
  </label>`;
}

async function photoJpeg(source, maxEdge = 1280) {
  const image = new Image();
  image.src = source;
  await image.decode();
  const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext("2d", { alpha: false });
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const maxEncodedLength = Math.ceil(4_000_000 / 3) * 4;
  for (const quality of [0.9, 0.75, 0.6]) {
    const encoded = canvas.toDataURL("image/jpeg", quality).split(",")[1];
    if (encoded && encoded.length <= maxEncodedLength) return encoded;
  }
  throw new Error("Image exceeds upload size");
}

function announcePhoto(message) {
  document.getElementById("chat-status").textContent = message;
}

function stopPhotoRequest(scan) {
  const request = scan.pending;
  scan.pending = null;
  request?.abort();
}

function photoPicker(mode, scan, text, captureLabel) {
  const busy = !!scan.pending;
  const camera = scan.photo || scan.error ? text("다시 촬영", "Retake photo") : captureLabel;
  return `<div class="actions ma-menu-actions">
    <button type="button" class="primary" data-action="${mode}-camera" aria-disabled="${busy}">${icon("camera")}<span>${esc(camera)}</span></button>
    <button type="button" class="light" data-action="${mode}-file" aria-disabled="${busy}">${esc(text("사진 선택", "Choose photo"))}</button>
    <input id="${mode}-camera" type="file" accept="image/*" capture="environment" hidden>
    <input id="${mode}-file" type="file" accept="image/*" hidden>
  </div>`;
}

function photoFeedback(mode, text, message, { pending = false, retry = false } = {}) {
  if (!message) return "";
  return `<div class="ma-menu-feedback" lang="${esc(mode === "menu" ? menuLanguage() : mode === "docent" ? docentLanguage() : state.lang)}">
    <p>${esc(message)}</p>
    ${pending ? `<small>${esc(text("사진을 분석하는 데 시간이 걸릴 수 있어요.", "Photo analysis can take a moment."))}</small>` : ""}
    ${pending || retry ? `<div class="actions">${pending
      ? button(`${mode}-cancel`, text("분석 취소", "Cancel analysis"), "light")
      : button(`${mode}-retry`, text("다시 시도", "Try again"), "light")}</div>` : ""}
  </div>`;
}

function cancelPhotoAnalysis(mode) {
  const scan = { menu: menuScan, receipt: receiptScan, docent: docentScan }[mode];
  if (!scan?.pending) return;
  stopPhotoRequest(scan);
  scan.error = "cancelled";
  render();
  announcePhoto(document.querySelector(".ma-menu-feedback p")?.textContent || "");
  document.querySelector(`[data-action="${mode}-camera"]`)?.focus();
}

const receiptScan = { photo: "", pending: null, error: "" };

function clearReceiptScan() {
  if (receiptScan.photo || receiptScan.error) announcePhoto("");
  stopPhotoRequest(receiptScan);
  if (receiptScan.photo) URL.revokeObjectURL(receiptScan.photo);
  Object.assign(receiptScan, { photo: "", pending: null, error: "" });
}

function receiptScanner() {
  const provider = receiptProvider || imageProvider;
  if (getReceiptDraft()) return panel(t("영수증 사진 읽기", "Read a receipt photo"), `
    <p>${esc(t("이 탭에 확인 중인 영수증이 있어요.", "You have a receipt in progress in this tab."))}</p>
    <div class="actions ma-menu-actions">
      ${button("receipt/resume", t("초안 이어서 확인", "Continue receipt review"), "primary")}
      ${button("receipt/discard", t("초안 삭제", "Discard draft"), "light")}
    </div>`);
  const message = receiptScan.pending ? t("영수증을 읽고 있어요.", "Reading the receipt…") : {
    image: t("사진을 열지 못했어요. 다시 촬영하거나 다른 사진을 골라주세요.", "This photo could not be opened. Retake it or choose another photo."),
    unreadable: t("영수증을 읽을 수 없어요. 밝은 곳에서 가게명과 금액이 보이게 다시 찍거나 직접 입력하세요.", "No receipt details were readable. Retake it in good light with the merchant and amounts visible, or enter them manually."),
    model: t("영수증을 분석하지 못했어요. 다시 시도하거나 직접 입력하세요.", "Could not analyze this receipt. Try again or enter the details manually."),
    provider: t("분석 서비스가 바뀌었어요. 새로고침한 뒤 사진을 다시 골라주세요.", "The analysis service changed. Reload the page and select the photo again."),
    cancelled: t("영수증 분석을 취소했어요.", "Receipt analysis cancelled."),
  }[receiptScan.error];
  return panel(t("영수증 사진 읽기", "Read a receipt photo"), `
    ${provider ? `<p class="ma-menu-note">${esc(photoProviderNote(t, provider))}</p>
    <p class="ma-menu-note">${esc(t("가게명부터 결제 합계까지 영수증 전체가 보이게 찍어주세요.", "Photograph the whole receipt, from the merchant to the final total."))}</p>
    ${photoPicker("receipt", receiptScan, t, t("영수증 촬영", "Take a receipt photo"))}`
    : `<p>${esc(photoProviderUnavailable(t))}</p>`}
    ${photoFeedback("receipt", t, message, { pending: receiptScan.pending, retry: ["model", "cancelled"].includes(receiptScan.error) })}
    ${receiptScan.pending ? "" : `<div class="actions">${button("receipt/sample", t("예시 영수증", "Sample receipt"), "chip", "scan")}
      ${button("receipt/manual", t("직접 입력", "Enter manually"), "chip")}</div>`}`);
}

async function readReceiptPhoto() {
  const provider = receiptProvider || imageProvider;
  if (!provider || !receiptScan.photo || receiptScan.pending) return;
  const request = new AbortController();
  Object.assign(receiptScan, { pending: request, error: "" });
  render();
  announcePhoto(t("영수증을 읽고 있어요.", "Reading the receipt…"));
  const timeout = setTimeout(() => request.abort(), 90000);
  let failure = "image";
  try {
    const image = await photoJpeg(receiptScan.photo, 2048);
    failure = "model";
    const response = await fetch("/api/receipt", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image, provider }), signal: request.signal,
    });
    if (!response.ok) {
      if (response.status === 409) failure = "provider";
      throw new Error("Receipt analysis unavailable");
    }
    const result = await response.json();
    if (result?.status !== "unreadable" && (result?.status !== "readable" ||
        !Array.isArray(result.items) || !Array.isArray(result.adjustments) ||
        ![...result.items, ...result.adjustments].every((item) => typeof item?.name === "string"))) {
      throw new Error("Invalid receipt result");
    }
    if (receiptScan.pending === request) {
      if (result.status === "unreadable") {
        receiptScan.error = "unreadable";
        return;
      }
      const photo = receiptScan.photo;
      receiptScan.photo = "";
      startReceiptReview(result, photo);
      announcePhoto(t("영수증을 읽었어요.", "Receipt read."));
      notify(t("영수증을 확인한 뒤 저장하세요.", "Review the receipt before saving."));
    }
  } catch {
    if (receiptScan.pending === request) receiptScan.error = failure;
  } finally {
    clearTimeout(timeout);
    if (receiptScan.pending === request) {
      receiptScan.pending = null;
      if (receiptScan.error) {
        render();
        announcePhoto(document.querySelector(".ma-menu-feedback p")?.textContent || "");
      }
    }
  }
}

document.addEventListener("change", (event) => {
  if (ui.page !== "scan" || ui.scan !== "receipt" || receiptScan.pending) return;
  const { id, files } = event.target;
  const photo = files?.[0];
  if (!["receipt-camera", "receipt-file"].includes(id) || !photo) return;
  clearReceiptScan();
  if (photo.size > 32_000_000) {
    receiptScan.error = "image";
    render();
    announcePhoto(document.querySelector(".ma-menu-feedback p")?.textContent || "");
    return;
  }
  receiptScan.photo = URL.createObjectURL(photo);
  readReceiptPhoto();
});

const docentScan = { photo: "", pending: null, source: null, result: null, error: "", utterance: null };
const docentLanguage = () => languageCodes.includes(state.docentLanguage) ? state.docentLanguage : state.lang;

function docentText(ko, en) {
  return t(ko, en, docentLanguage());
}

function stopDocentAudio() {
  if (!docentScan.utterance) return;
  docentScan.utterance = null;
  window.speechSynthesis?.cancel();
}

function clearDocentPhoto() {
  if (docentScan.photo || docentScan.error) announcePhoto("");
  stopPhotoRequest(docentScan);
  if (docentScan.photo) URL.revokeObjectURL(docentScan.photo);
  stopDocentAudio();
  Object.assign(docentScan, { photo: "", pending: null, source: null, result: null, error: "" });
}

function docentFeedback() {
  const status = docentScan.result?.status;
  if (docentScan.pending) return docentScan.source
    ? docentText("읽어 둔 원문으로 해설을 만들고 있어요.", "Preparing a guide from the saved excerpt…")
    : docentText("설명판을 읽고 있어요.", "Reading the exhibit label…");
  if (docentScan.error === "image") return docentText("사진을 열 수 없어요. 다시 촬영하거나 다른 사진을 골라주세요.", "This photo could not be opened. Retake it or choose another photo.");
  if (docentScan.error === "provider") return docentText("분석 서비스가 바뀌었어요. 새로고침한 뒤 사진을 다시 골라주세요.", "The analysis service changed. Reload the page and select the photo again.");
  if (docentScan.error === "cancelled") return docentText("설명판 분석을 취소했어요.", "Exhibit label analysis cancelled.");
  if (docentScan.error === "model") return docentText("설명판을 분석하지 못했어요. 이미지 모델 연결을 확인하고 다시 시도해 주세요.", "Could not analyze the label. Check the vision model and try again.");
  if (status === "unreadable") return docentText("읽을 수 있는 글이 부족해요. 반사를 피해 설명판을 가까이 찍어주세요.", "There was not enough readable text. Move closer and avoid glare.");
  if (status === "partial") return docentText("설명판에서 읽을 수 있는 부분을 바탕으로 해설했어요.", "This guide uses the readable parts of the label.");
  if (status === "translation_unavailable") return docentText("선택한 언어로 해설을 준비하지 못했어요. 원문을 확인하거나 다시 시도하세요.", "A guide in the selected language is unavailable. Read the original or try again.");
  return "";
}

function docentScreen() {
  const provider = docentProvider || imageProvider;
  const language = docentLanguage();
  const feedback = docentFeedback();
  const result = docentScan.result;
  return panel(docentText("전시 설명판 읽기", "Read an exhibit label"), `
    ${photoLanguageField("docent-language", language, docentText("해설 언어", "Guide language"))}
    ${provider ? `
      <p class="ma-menu-note">${esc(photoProviderNote(docentText, provider))}</p>
      <p class="ma-menu-note">${esc(docentText("설명판 전체가 보이도록 반사를 피해 찍어주세요.", "Keep the full label in the frame and avoid glare."))}</p>
      ${photoPicker("docent", docentScan, docentText, docentText("설명판 촬영", "Take a label photo"))}`
      : `<p>${esc(photoProviderUnavailable(docentText))}</p>`}
    ${photoFeedback("docent", docentText, feedback, { pending: docentScan.pending,
      retry: ["model", "cancelled"].includes(docentScan.error) || result?.status === "translation_unavailable" })}
    ${result?.explanation ? `<section class="ma-docent-result" aria-labelledby="docent-result-title" lang="${esc(result.language)}">
      <h3 id="docent-result-title" dir="auto">${esc(result.title || docentText("쉬운 해설", "Easy guide"))}</h3>
      <p class="ma-docent-explanation" dir="auto">${esc(result.explanation)}</p>
      <div class="actions ma-menu-actions">
        ${button("docent-listen", docentScan.utterance ? docentText("재생 중지", "Stop audio") : docentText("해설 듣기", "Listen to guide"), "primary", "sound")}
      </div>
      <details>
        <summary>${esc(docentText("설명판 원문 일부", "Original label excerpt"))}</summary>
        <blockquote dir="auto" lang="${esc(result.sourceLanguage || "")}">${esc(result.sourceText)}</blockquote>
      </details>
    </section>` : result?.sourceText ? `<section class="ma-docent-result">
      <h3>${esc(docentText("설명판 원문", "Original label"))}</h3>
      <blockquote dir="auto" lang="${esc(result.sourceLanguage || "")}">${esc(result.sourceText)}</blockquote>
    </section>` : ""}
    ${docentScan.photo && docentScan.error !== "image" ? `<details class="ma-menu-input"><summary>${esc(docentText("선택한 사진", "Selected image"))}</summary>
      <img class="preview" alt="${esc(docentText("선택한 설명판 사진", "Selected exhibit label photo"))}" src="${esc(docentScan.photo)}"></details>` : ""}`);
}

function redrawDocent() {
  const keepLanguageFocus = document.activeElement?.id === "docent-language";
  render();
  if (keepLanguageFocus) document.getElementById("docent-language")?.focus({ preventScroll: true });
}

async function readDocentPhoto() {
  const provider = docentProvider || imageProvider;
  if (!provider || !docentScan.photo || docentScan.pending) return;
  const request = new AbortController();
  const language = docentLanguage();
  const source = docentScan.source;
  stopDocentAudio();
  Object.assign(docentScan, { pending: request, result: source, error: "" });
  redrawDocent();
  announcePhoto(docentFeedback());
  const timeout = setTimeout(() => request.abort(), source ? 155000 : 180000);
  let failure = "image";
  try {
    const payload = source
      ? { sourceText: source.sourceText, needsRetake: source.needsRetake }
      : { image: await photoJpeg(docentScan.photo, 2048) };
    failure = "model";
    const response = await fetch("/api/docent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, lang: language, provider }),
      signal: request.signal,
    });
    if (!response.ok) {
      if (response.status === 409) failure = "provider";
      throw new Error("Exhibit guide unavailable");
    }
    const result = await response.json();
    if (!["unreadable", "translation_unavailable", "readable", "partial"].includes(result?.status) ||
        (["readable", "partial"].includes(result.status) &&
          (typeof result.sourceText !== "string" || typeof result.explanation !== "string"))) {
      throw new Error("Invalid exhibit guide result");
    }
    if (docentScan.pending === request) {
      if (typeof result.sourceText === "string" && result.sourceText) {
        docentScan.source = { sourceText: result.sourceText, sourceLanguage: result.sourceLanguage,
          needsRetake: result.needsRetake === true };
      }
      docentScan.result = result.language === language || !result.explanation
        ? result : { ...result, explanation: "", status: "translation_unavailable" };
    }
  } catch {
    if (docentScan.pending === request) docentScan.error = failure;
  } finally {
    clearTimeout(timeout);
    if (docentScan.pending === request) {
      docentScan.pending = null;
      if (docentLanguage() !== language && docentScan.error !== "image" && docentScan.error !== "provider") {
        readDocentPhoto();
      } else {
        redrawDocent();
        announcePhoto(docentFeedback() || docentText("해설이 준비됐어요.", "The exhibit guide is ready."));
      }
    }
  }
}

function playDocentAudio() {
  const result = docentScan.result;
  if (!result?.explanation) return;
  if (docentScan.utterance) {
    stopDocentAudio();
    redrawDocent();
    return;
  }
  const speech = window.speechSynthesis;
  const unavailable = () => notify(docentText("이 기기에서 선택한 언어의 음성을 재생할 수 없어요.", "This device could not play a voice in the selected language."));
  if (!speech || !window.SpeechSynthesisUtterance) return unavailable();
  const base = (tag) => ({ nb: "no", nn: "no", fil: "tl", iw: "he" })[tag.split(/[-_]/)[0]] || tag.split(/[-_]/)[0];
  const preferred = { ko: "ko-KR", en: "en-US", zh: "zh-CN", ja: "ja-JP", tl: "fil-PH", no: "nb-NO" }[result.language] || result.language;
  const voices = speech.getVoices();
  const voice = voices.find((voice) => voice.lang.toLowerCase() === preferred.toLowerCase())
    || voices.find((voice) => base(voice.lang.toLowerCase()) === result.language);
  if (voices.length && !voice) return unavailable();
  if (voiceSession.phase !== "off") voiceStop();
  speech.cancel();
  const utterance = new SpeechSynthesisUtterance([result.title, result.explanation].filter(Boolean).join(". "));
  utterance.lang = voice?.lang || preferred;
  if (voice) utterance.voice = voice;
  utterance.rate = 0.93;
  const finished = (failed) => {
    if (docentScan.utterance !== utterance) return;
    docentScan.utterance = null;
    redrawDocent();
    if (failed) unavailable();
  };
  utterance.onend = () => finished(false);
  utterance.onerror = () => finished(true);
  docentScan.utterance = utterance;
  try {
    speech.speak(utterance);
    redrawDocent();
  } catch {
    finished(true);
  }
}

document.addEventListener("change", (event) => {
  if (ui.page !== "docent") return;
  const { id, value, files } = event.target;
  if (id === "docent-language" && languageCodes.includes(value)) {
    state.docentLanguage = value;
    persist();
    stopDocentAudio();
    if (docentScan.photo && !docentScan.pending && docentScan.error !== "image") readDocentPhoto();
    else redrawDocent();
    loadLanguage(value).then(() => {
      if (ui.page === "docent" && docentLanguage() === value && value !== "ko" && value !== "en") redrawDocent();
    }).catch(() => {});
    return;
  }
  const photo = files?.[0];
  if (!["docent-camera", "docent-file"].includes(id) || !photo || docentScan.pending) return;
  clearDocentPhoto();
  if (photo.size > 32_000_000) {
    docentScan.error = "image";
    redrawDocent();
    announcePhoto(docentFeedback());
    return;
  }
  docentScan.photo = URL.createObjectURL(photo);
  readDocentPhoto();
});
