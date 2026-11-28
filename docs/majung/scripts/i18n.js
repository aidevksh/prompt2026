"use strict";
const languageCodes =
  "ko en ja fr de es zh it pt ar hi ru vi th id ms tl nl pl tr sv da fi no cs sk sl hr ro hu el bg uk he fa ur bn ta ml mr gu sw af et lv lt mk sq ca az ka".split(
    " ",
  );
const localePacks = Object.create(null);
const languageLoads = new Map();
function systemLanguage(preferences = navigator.languages) {
  for (const tag of preferences || [navigator.language]) {
    const base = tag.split("-")[0].toLowerCase();
    const code = { fil: "tl", nb: "no", nn: "no", iw: "he" }[base] || base;
    if (languageCodes.includes(code)) return code;
  }
  return "en";
}
function nativeName(code) {
  return new Intl.DisplayNames([code], { type: "language" }).of(code);
}
function loadLanguage(code) {
  if (code === "ko" || code === "en" || localePacks[code])
    return Promise.resolve();
  if (!languageLoads.has(code))
    languageLoads.set(
      code,
      new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "locales/" + code + ".js";
        script.onload = resolve;
        script.onerror = () => {
          languageLoads.delete(code);
          reject(new Error("Language pack unavailable"));
        };
        document.head.append(script);
      }),
    );
  return languageLoads.get(code);
}
function languageField() {
  const current = state.languageMode || "system";
  const options = [
    [
      "system",
      t("시스템 언어", "System language") +
        " · " +
        nativeName(systemLanguage()),
    ],
    ...languageCodes.map((c) => [c, nativeName(c)]),
  ];
  return (
    '<label class="language-select">' +
    t("언어", "Language") +
    '<select id="language-choice">' +
    options
      .map(
        ([k, v]) =>
          '<option value="' +
          k +
          '" ' +
          (current === k ? "selected" : "") +
          ">" +
          esc(v) +
          "</option>",
      )
      .join("") +
    "</select></label>"
  );
}
let selectionVersion = 0;
async function changeLanguage(mode, save = true) {
  if (mode !== "system" && !languageCodes.includes(mode)) return;
  const version = ++selectionVersion,
    code = mode === "system" ? systemLanguage() : mode;
  try {
    await loadLanguage(code);
  } catch {
    if (version === selectionVersion) {
      notify("Language pack unavailable");
      render();
    }
    return;
  }
  if (version !== selectionVersion) return;
  state.languageMode = mode;
  state.lang = code;
  if (save) persist();
  render();
  if (document.querySelector('dialog[open][data-kind="chat-settings"]')) {
    chatHomeAction("chat-settings");
    document.getElementById("language-choice")?.focus({ preventScroll: true });
  }
}
window.addEventListener("languagechange", () => {
  if (state.languageMode === "system") changeLanguage("system", false);
});
document.addEventListener("change", (e) => {
  if (e.target.id === "language-choice") changeLanguage(e.target.value);
});
