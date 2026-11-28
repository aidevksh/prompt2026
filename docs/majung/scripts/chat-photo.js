"use strict";

// Camera → photo card in the chat thread. The photo itself exists only in this tab until the next
// photo or navigation; only the parsed result survives a refresh (sessionStorage).
let chatPhotoActive = null;
const chatPhotoResults = new Map();
const chatPhotoNames = {
  menu: ["메뉴판", "Menu"],
  receipt: ["영수증", "Receipt"],
  docent: ["전시 설명판", "Exhibit label"],
};
const chatCamera = { sheet: null, stream: null, mode: "auto", rowId: "", trigger: null };
const chatPhotoUi = { dietChoices: "", allergyChoices: "", staff: "" };
const quickOrderPhrase = "이거 하나 주세요.";

function usesMenuPhotoBridge() {
  return typeof menuViaLocalCodex !== "undefined" && menuViaLocalCodex;
}

function menuBridgePhotoNotice(text = t) {
  return text("선택한 사진을 메뉴명·가격 분석을 위해 연결된 PC와 OpenAI Codex로 전송해요.",
    "Your selected photo will be sent to the connected PC and OpenAI Codex to read dish names and prices.");
}

function menuBridgeApprovalCard(photo, sendAction, cancelAction, text = t) {
  const title = text("이 메뉴판을 보낼까요?", "Send this menu photo?");
  return '<section class="ma-response-card ma-photo-card" data-menu-bridge-approval aria-label="' + esc(title) + '">' +
    '<h3 id="chat-photo-current" tabindex="-1">' + esc(title) + '</h3>' +
    '<img class="ma-photo-upload-preview" alt="' + esc(text("선택한 메뉴판 미리보기", "Selected menu photo preview")) +
    '" src="' + esc(photo) + '"><p>' + esc(menuBridgePhotoNotice(text)) + '</p><div class="actions">' +
    button(sendAction, text("보내고 분석하기", "Send and analyze"), "primary", "scan") +
    button(cancelAction, text("취소", "Cancel"), "light") + '</div></section>';
}

function chatPhotoStatusText(text = t) {
  if (chatPhotoStatus === "checking") return text("사진 연결 확인 중", "Checking photo service…");
  if (chatPhotoStatus === "unreachable") return text("사진 서비스에 연결할 수 없어요.", "The photo service is unreachable.");
  if (usesMenuPhotoBridge() && !menuProvider) return text("메뉴판을 읽는 PC가 오프라인이에요.", "The PC that reads menus is offline.");
  return text("지금은 사진을 읽을 수 없어요.", "Photo reading is unavailable.");
}

function chatPhotoControl(kind) {
  const menu = kind === "menu";
  const available = chatPhotoStatus === "ready" && (!menu || chatPhotoProvider("menu"));
  const action = available ? (menu ? "chat-photo-menu" : "chat-photo") : "chat-photo-quick-order";
  const label = available ? (menu || usesMenuPhotoBridge() ? t("메뉴판 찍기", "Take a menu photo") : t("사진 읽기", "Read a photo")) :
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
  const retry = chatPhotoStatus === "unreachable" || (usesMenuPhotoBridge() && !menuProvider)
    ? button("chat-photo-reconnect", t("사진 연결 다시 확인", "Retry photo connection"), "light") : "";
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

function chatPhotoLanguage(active) {
  return active.language || (active.mode === "menu" ? menuLanguage() : active.mode === "docent" ? docentLanguage() : state.lang);
}

function chatPhotoProvider(mode) {
  return {
    auto: chatPhotoAutoAvailable ? imageProvider : "",
    menu: menuProvider || imageProvider,
    receipt: receiptProvider || imageProvider,
    docent: docentProvider || imageProvider,
  }[mode];
}

function chatPhotoModes() {
  return ["auto", ...Object.keys(chatPhotoNames)].filter(chatPhotoProvider);
}

function chatPhotoModeName(mode) {
  return mode === "auto" ? t("자동", "Auto") : mode === "docent" ? t("설명판", "Exhibit") : pair(chatPhotoNames[mode]);
}

function chatPhotoLeave() {
  closeChatCamera(false);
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

function forgetChatPhotoResult(id) {
  chatPhotoResults.delete(id);
  try { sessionStorage.removeItem("majung.chat-photo." + id); } catch {}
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
  if (focus) document.getElementById("chat-photo-current")?.focus({ preventScroll: true });
}

// ---------- Korean helpers: particles and a romanized reading aid ----------

function koreanParticle(word, afterConsonant, afterVowel) {
  const last = [...String(word)].reverse().find(char => /[가-힣]/.test(char));
  return last && (last.charCodeAt(0) - 0xac00) % 28 === 0 ? afterVowel : afterConsonant;
}

const romanInitials = ["g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h"];
const romanVowels = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i"];
// Final consonant as it sounds at the end of a syllable, and the part that moves onto a following vowel.
const romanFinals = ["", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "l", "l", "l", "p", "l", "m", "p", "p", "t", "t", "ng", "t", "t", "k", "t", "p", "t"];
const romanCarry = [null, ["", "g"], ["", "kk"], ["k", "s"], ["", "n"], ["n", "j"], ["n", ""], ["", "d"], ["", "r"], ["l", "g"], ["l", "m"],
  ["l", "b"], ["l", "s"], ["l", "t"], ["l", "p"], ["l", ""], ["", "m"], ["", "b"], ["p", "s"], ["", "s"], ["", "ss"], null,
  ["", "j"], ["", "ch"], ["", "k"], ["", "t"], ["", "p"], ["", ""]];
const romanGroup = (final) => [1, 2, 3, 9, 24].includes(final) ? "k" : [7, 19, 20, 22, 23, 25, 27].includes(final) ? "t"
  : [17, 18, 14, 26].includes(final) ? "p" : "";

function koreanRomanization(text) {
  const syllables = [...String(text)].map(char => {
    const code = char.charCodeAt(0) - 0xac00;
    return code >= 0 && code < 11172 ? { initial: Math.floor(code / 588), vowel: Math.floor(code % 588 / 28), final: code % 28 } : char;
  });
  let out = "";
  for (let index = 0; index < syllables.length; index++) {
    const syllable = syllables[index];
    if (typeof syllable === "string") { out += syllable; continue; }
    const previous = syllables[index - 1];
    const next = syllables[index + 1];
    let initial = romanInitials[syllable.initial];
    if (typeof previous === "object" && previous.carried !== undefined) initial = previous.carried;
    else if (typeof previous === "object" && previous.final) {
      const before = previous.final;
      if (syllable.initial === 5 && [4, 8].includes(before)) initial = "l";
      else if (syllable.initial === 5 && [16, 21].includes(before)) initial = "n";
      else if (syllable.initial === 5 && romanGroup(before)) initial = "n";
      else if (syllable.initial === 2 && before === 8) initial = "l";
      else if (syllable.initial === 18 && ["k", "t", "p"].includes(romanGroup(before)) && before !== 27)
        initial = { k: "k", t: "t", p: "p" }[romanGroup(before)];
      else if (before === 27 && [0, 3, 12].includes(syllable.initial)) initial = { 0: "k", 3: "t", 12: "ch" }[syllable.initial];
    }
    let final = romanFinals[syllable.final];
    if (syllable.final && typeof next === "object") {
      if (next.initial === 11 && romanCarry[syllable.final]) {
        [final, syllable.carried] = romanCarry[syllable.final];
      } else if ([2, 6].includes(next.initial) || (next.initial === 5 && syllable.final !== 8 && syllable.final !== 4)) {
        const group = romanGroup(syllable.final);
        if (group) final = { k: "ng", t: "n", p: "m" }[group];
      } else if (next.initial === 5 && syllable.final === 4) final = "l";
      else if (next.initial === 2 && syllable.final === 8) final = "l";
      if (syllable.final === 27 && [0, 3, 12].includes(next.initial)) final = "";
      if (next.initial === 18 && ["k", "t", "p"].includes(romanGroup(syllable.final)) && syllable.final !== 27) final = "";
    }
    if (syllable.final === 8 && typeof next === "object" && next.initial === 5) final = "l";
    out += initial + romanVowels[syllable.vowel] + final;
  }
  return out;
}

function chatKoreanBlock(korean, translation, eyebrow = "") {
  const foreign = state.lang !== "ko";
  return '<div class="ma-photo-phrase">' + (eyebrow ? '<p class="ma-photo-eyebrow">' + esc(eyebrow) + '</p>' : '') +
    '<p class="ma-photo-ko" lang="ko" dir="ltr">' + esc(korean) + '</p>' +
    (foreign ? '<p class="ma-photo-roman" lang="ko-Latn" dir="ltr">' + esc(koreanRomanization(korean)) + '</p>' +
      (translation ? '<p class="ma-photo-tr" dir="auto">' + esc(translation) + '</p>' : '') : '') + '</div>';
}

// ---------- Diet: only what the traveler said, checked only against words printed on the menu ----------

const chatDietGroups = {
  pork: [/돼지|삼겹|오겹|목살|항정|제육|족발|보쌈|돈가스|돈까스|돈카츠|돈코츠|차슈|베이컨|소시지|소세지|\bpork\b|\bbacon\b|\bsausages?\b/i, ["돼지고기", "pork"]],
  ham: [/햄(?!버거)|\bham\b/i, ["햄", "ham"]],
  alcohol: [/술|소주|맥주|막걸리|와인|청주|사케|하이볼|칵테일|동동주|\bbeer\b|\bwine\b|\bsoju\b|\bmakgeolli\b|\bsake\b|\bcocktails?\b/i, ["술", "alcohol"]],
  beef: [/소고기|쇠고기|한우|우삼겹|차돌|육회|\bbeef\b/i, ["소고기", "beef"]],
  chicken: [/닭|치킨|\bchicken\b/i, ["닭고기", "chicken"]],
  meat: [/고기|갈비|불고기|곱창|막창|대창|순대|오리|양꼬치|\bmeat\b|\bduck\b|\blamb\b|\bribs?\b/i, ["고기", "meat"]],
  fish: [/생선|연어|참치|고등어|갈치|삼치|명태|동태|대구|장어|멸치|어묵|오뎅|굴비|\bfish\b|\bsalmon\b|\btuna\b|\beel\b|\banchov/i, ["생선", "fish"]],
  shellfish: [/새우|꽃게|대게|게살|게장|킹크랩|크랩|랍스터|가재|\bshrimps?\b|\bprawns?\b|\bcrabs?\b|\blobsters?\b/i, ["갑각류", "shellfish"]],
  seafood: [/해물|해산물|오징어|낙지|문어|주꾸미|쭈꾸미|조개|홍합|전복|굴(?!비)|꼬막|바지락|멍게|성게|\bsquid\b|\boctopus\b|\bclams?\b|\boysters?\b|\bseafood\b|\bmussels?\b/i, ["해산물", "seafood"]],
  egg: [/계란|달걀|에그|오믈렛|\beggs?\b|\bomelet/i, ["달걀", "egg"]],
  milk: [/우유|치즈|버터|크림|라떼|요거트|밀크|\bmilk\b|\bcheese\b|\bbutter\b|\bcream\b|\blatte\b|\byogh?urt\b/i, ["우유", "milk"]],
  peanut: [/땅콩|피넛|\bpeanuts?\b/i, ["땅콩", "peanuts"]],
  treenut: [/호두|아몬드|(?<![가-힣])잣|캐슈|피스타치오|헤이즐넛|\bwalnuts?\b|\balmonds?\b|\bcashews?\b|\bpistachios?\b|\bhazelnuts?\b|\bpine nuts?\b/i, ["견과류", "tree nuts"]],
  wheat: [/밀가루|밀면|밀떡|통밀|(?<![가-힣])밀(?![가-힣])|빵|파스타|\bwheat\b|\bbread\b|\bpasta\b|\bflour\b/i, ["밀", "wheat"]],
  soy: [/두부|두유|된장|대두|(?<![가-힣땅])콩|\btofu\b|\bsoy/i, ["콩", "soy"]],
  sesame: [/참깨|들깨|깨소금|참기름|들기름|\bsesame\b/i, ["참깨", "sesame"]],
  buckwheat: [/메밀|\bbuckwheat\b|\bsoba\b/i, ["메밀", "buckwheat"]],
};
const chatDietRules = {
  halal: ["pork", "ham", "alcohol"],
  vegetarian: ["pork", "ham", "beef", "chicken", "meat", "fish", "shellfish", "seafood"],
  vegan: ["pork", "ham", "beef", "chicken", "meat", "fish", "shellfish", "seafood", "egg", "milk"],
};
const chatAllergens = {
  peanut: { groups: ["peanut"], said: /땅콩|피넛|peanut|ピーナッツ|落花生|花生/i, badge: ["땅콩 알레르기", "Peanut allergy"] },
  treenut: { groups: ["treenut"], said: /견과|호두|아몬드|tree ?nuts?|walnut|almond|(?<!ピー)ナッツ|くるみ|クルミ|坚果|堅果|核桃|杏仁/i, badge: ["견과류 알레르기", "Tree nut allergy"] },
  shellfish: { groups: ["shellfish", "seafood"], said: /갑각|새우|꽃게|게살|조개|shellfish|shrimp|prawn|crab|甲殻|甲壳|甲殼|えび|エビ|海老|かに|カニ|蟹|虾|蝦|贝|貝/i, badge: ["갑각류·조개 알레르기", "Shellfish allergy"] },
  fish: { groups: ["fish"], said: /생선|(?<!shell)\bfish\b|魚|鱼/i, badge: ["생선 알레르기", "Fish allergy"] },
  egg: { groups: ["egg"], said: /달걀|계란|\beggs?\b|卵|たまご|タマゴ|鸡蛋|雞蛋/i, badge: ["달걀 알레르기", "Egg allergy"] },
  milk: { groups: ["milk"], said: /우유|유제품|\bmilk\b|dairy|lactose|牛乳|乳製品|牛奶|乳制品/i, badge: ["우유 알레르기", "Milk allergy"] },
  wheat: { groups: ["wheat"], said: /밀가루|글루텐|(?<![가-힣])밀(?![가-힣])|(?<!buck)wheat|gluten|小麦|小麥/i, badge: ["밀 알레르기", "Wheat allergy"] },
  soy: { groups: ["soy"], said: /대두|(?<![가-힣땅])콩|\bsoy|大豆|黄豆|黃豆/i, badge: ["콩 알레르기", "Soy allergy"] },
  sesame: { groups: ["sesame"], said: /참깨|(?<![가-힣])깨(?![가-힣])|sesame|ごま|ゴマ|芝麻/i, badge: ["참깨 알레르기", "Sesame allergy"] },
  buckwheat: { groups: ["buckwheat"], said: /메밀|buckwheat|そば|蕎麦|荞麦|蕎麥/i, badge: ["메밀 알레르기", "Buckwheat allergy"] },
};
const chatDietNames = { halal: ["할랄", "Halal"], vegetarian: ["채식", "Vegetarian"], vegan: ["비건", "Vegan"] };

function chatDiet() {
  const diet = state.diet && typeof state.diet === "object" ? state.diet : {};
  const restrictions = (Array.isArray(diet.restrictions) ? diet.restrictions : []).filter(key => Object.hasOwn(chatDietRules, key));
  const allergens = (Array.isArray(diet.allergens) ? diet.allergens : []).filter(key => Object.hasOwn(chatAllergens, key));
  return { restrictions: restrictions.includes("vegan") ? restrictions.filter(key => key !== "vegetarian") : restrictions, allergens };
}

function chatDietLabel(diet = chatDiet()) {
  return [...diet.restrictions.map(key => pair(chatDietNames[key])), ...diet.allergens.map(key => pair(chatAllergens[key].badge))].join(" · ");
}

function chatDietChecks(item, diet = chatDiet()) {
  const groups = new Set([...diet.restrictions.flatMap(key => chatDietRules[key]), ...diet.allergens.flatMap(key => chatAllergens[key].groups)]);
  const printed = item.original || item.korean;
  const found = [];
  for (const key of groups) {
    const match = printed.match(chatDietGroups[key][0]);
    if (match) found.push(pair(chatDietGroups[key][1]) + (/[가-힣]/.test(match[0]) && state.lang !== "ko" ? " (" + match[0] + ")" : ""));
  }
  return [...new Set(found)];
}

function chatDietQuestion(diet = chatDiet()) {
  const korean = [], translated = [];
  const restriction = diet.restrictions.includes("vegan") ? "vegan" : diet.restrictions.includes("vegetarian") ? "vegetarian" : "";
  if (restriction === "vegan") {
    korean.push("고기, 생선, 달걀, 우유가 들어가요?");
    translated.push(t("고기, 생선, 달걀, 우유가 들어가요?", "Is there meat, fish, egg or milk in it?"));
  } else if (restriction === "vegetarian") {
    korean.push("고기나 생선이 들어가요?");
    translated.push(t("고기나 생선이 들어가요?", "Is there meat or fish in it?"));
  }
  if (diet.restrictions.includes("halal")) {
    korean.push(restriction ? "술도 들어가요?" : "돼지고기나 술이 들어가요?");
    translated.push(restriction ? t("술도 들어가요?", "Is there alcohol in it too?") : t("돼지고기나 술이 들어가요?", "Is there pork or alcohol in it?"));
  }
  if (diet.allergens.length) {
    const names = diet.allergens.map(key => chatDietGroups[chatAllergens[key].groups[0]][1]);
    const list = names.map(name => name[0]).join(", ");
    korean.push(list + koreanParticle(list, "이", "가") + " 들어가요? 알레르기가 있어요.");
    const local = new Intl.ListFormat(state.lang, { type: "disjunction" }).format(names.map(name => t(name[0], name[1])));
    translated.push(t("{x}이 들어가요? 알레르기가 있어요.", "Does it contain {x}? I have an allergy.").replace("{x}", local));
  }
  return korean.length ? { korean: korean.join(" "), translation: translated.join(" ") } : null;
}

function chatDietStatement(message) {
  const text = message.trim();
  if (!text || /[?？]\s*$/.test(text) || /추천|찾아|어디|알려|recommend|where|find|looking for|おすすめ|どこ|探し|推荐|推薦|哪|找/i.test(text)) return null;
  if (/(?:식단\s*)?제한\s*없|가리는\s*(?:거|것|음식)\s*없|no (?:diet(?:ary)? )?restrictions|\beat anything\b|制限(?:は)?(?:なし|ありません|ない)|なんでも食べ|没有(?:饮食)?限制|沒有(?:飲食)?限制|什么都吃/i.test(text))
    return { restrictions: [], allergens: [], clear: true };
  const self = /(?:만\s*먹|먹어요|먹습니다|이에요|예요|입니다|이야|해요|있어요|있습니다|못\s*먹|안\s*먹)|\b(?:i'?m|i am|i eat|i only eat|i can'?t eat|i don'?t eat|allergic|my diet)\b|(?:です|ます|しか食べ|食べられない|があります)|(?:我|只吃|过敏|過敏|吃素)/i;
  if (!self.test(text)) return null;
  const restrictions = [];
  if (/할랄|halal|ハラール|ハラル|清真/i.test(text)) restrictions.push("halal");
  if (/비건|완전\s*채식|\bvegan|ヴィーガン|ビーガン|纯素|純素|全素/i.test(text)) restrictions.push("vegan");
  else if (/채식|베지테리언|vegetarian|ベジタリアン|菜食|素食|吃素/i.test(text)) restrictions.push("vegetarian");
  const allergens = /알레르기|알러지|allerg|アレルギー|过敏|過敏/i.test(text)
    ? Object.keys(chatAllergens).filter(key => chatAllergens[key].said.test(text)) : [];
  return restrictions.length || allergens.length ? { restrictions, allergens } : null;
}

function chatDietSentence(kind, key = "") {
  if (kind === "halal") return t("할랄 음식만 먹어요.", "I eat halal food only.");
  if (kind === "vegetarian") return t("채식만 해요.", "I'm vegetarian.");
  if (kind === "vegan") return t("비건이에요.", "I'm vegan.");
  if (kind === "none") return t("식단 제한 없어요.", "No diet restrictions.");
  const name = chatDietGroups[chatAllergens[key].groups[0]][1];
  return t("{x} 알레르기가 있어요.", "I'm allergic to {x}.").replace("{x}", t(name[0], name[1]));
}

function chatDietChips(row) {
  const open = chatPhotoUi.allergyChoices === row.id;
  return '<div class="ma-photo-diet-ask"><p>' + esc(t("식단 제한이나 알레르기가 있나요? 한 번 말하면 메뉴에 표시해 드려요.",
    "Any diet or allergy? Tell me once and I'll mark the menu.")) + '</p><div class="actions">' +
    ["halal", "vegetarian", "vegan"].map(kind => button("chat-photo-diet/" + row.id + "/" + kind, pair(chatDietNames[kind]), "chip")).join("") +
    button("chat-photo-allergy/" + row.id, t("알레르기", "Allergy"), "chip" + (open ? " is-open" : "")) +
    (chatDiet().restrictions.length || chatDiet().allergens.length ? button("chat-photo-diet/" + row.id + "/none", t("제한 없음", "No restrictions"), "chip") : "") +
    '</div>' + (open ? '<div class="actions ma-photo-allergens" role="group" aria-label="' + esc(t("알레르기", "Allergy")) + '">' +
      Object.keys(chatAllergens).map(key => button("chat-photo-diet/" + row.id + "/allergy-" + key,
        t(...chatDietGroups[chatAllergens[key].groups[0]][1]), "chip")).join("") + '</div>' : '') + '</div>';
}

// ---------- Order: the current order (state.orderItems) is what the receipt is checked against ----------

function chatOrderRows() {
  return state.orderItems.filter(row => row?.name && Number.isInteger(row.quantity) && row.quantity > 0);
}

function chatOrderMenu(row) {
  return { original: row.name, quantity: row.quantity, priceBasis: row.priceBasis, ...(row.judgeSample ? { judgeSample: true } : {}) };
}

function chatOrderPhrase(rows) {
  const parts = rows.map(row => menuOrderPhrase(chatOrderMenu(row))
    .replace(/\s*주세요\.$/, ""));
  return parts.map((part, index) => index < parts.length - 1 ? part + koreanParticle(part, "이랑", "랑") : part).join(" ") + " 주세요.";
}

function chatOrderTranslation(rows) {
  const items = rows.map(row => row.quantity + "\u00a0×\u00a0" + (row.label || row.name));
  return t("{items} 주세요.", "{items}, please.").replace("{items}", new Intl.ListFormat(state.lang, { type: "conjunction" }).format(items));
}

function chatOrderSet(item, language, quantity, sample = false) {
  const unitPrice = Number.isInteger(item.price) && item.priceBasis !== "unclear" ? item.price : null;
  const row = state.orderItems.find(order => order.name === item.korean && (order.unitPrice ?? null) === unitPrice);
  const next = Math.max(0, Math.min(99, quantity(row?.quantity || 0)));
  if (row && !next) state.orderItems = state.orderItems.filter(order => order !== row);
  else if (row) row.quantity = next;
  else if (next) state.orderItems.push({ id: newRecordId(), name: item.korean,
    ...(item.original !== item.korean ? { printedName: item.original } : {}),
    label: menuItemName(item, language) || item.korean, quantity: next, unitPrice,
    ...(["person", "plate"].includes(item.priceBasis) ? { priceBasis: item.priceBasis } : {}),
    ...(sample ? { judgeSample: true } : {}) });
  return next;
}

function chatOrderQuantityOf(item) {
  return chatOrderRows().filter(order => order.name === item.korean).reduce((sum, order) => sum + order.quantity, 0);
}

function latestChatPhotoRow(test) {
  return turns().filter(row => row.kind === "chat-photo" && test(row)).at(-1);
}

function latestMenu() {
  const row = latestChatPhotoRow(row => !row.view && chatPhotoResult(row.id)?.kind === "menu");
  return row ? { row, saved: chatPhotoResult(row.id) } : null;
}

// Keep the order card next to the conversation: reuse the newest order card if nothing newer was said.
function ensureChatOrderCard(force = false) {
  const card = latestChatPhotoRow(row => row.view === "order");
  if (card && !force && turns().at(-1) === card) return card;
  if (card && !force && turns().indexOf(card) > turns().indexOf(latestMenu()?.row)) return card;
  return turn("assistant", "chat-photo", { view: "order" });
}

function chatOrderCard(row) {
  const live = latestChatPhotoRow(item => item.view === "order") === row;
  if (!live) return '<p class="ma-photo-muted">' + esc(t("주문 내용은 아래 최신 카드에 있어요.", "Your order continues in the newest card below.")) + '</p>';
  const rows = chatOrderRows();
  if (!rows.length) return '<section class="ma-response-card ma-photo-card" data-photo-kind="order"><p class="ma-photo-eyebrow">' +
    esc(t("이번 주문", "Your order")) + '</p><p>' + esc(t("메뉴를 누르면 주문에 담겨요.", "Tap a dish to add it to your order.")) + '</p></section>';
  const priced = rows.every(order => Number.isInteger(order.unitPrice));
  const total = priced ? rows.reduce((sum, order) => sum + order.unitPrice * order.quantity, 0) : null;
  const phrase = chatOrderPhrase(rows);
  return '<section class="ma-response-card ma-photo-card" data-photo-kind="order"' + (row.focus ? ' id="chat-photo-current" tabindex="-1"' : '') + '>' +
    '<p class="ma-photo-eyebrow">' + esc(t("이번 주문", "Your order")) + '</p><ul class="ma-photo-order">' +
    rows.map(order => {
      const label = order.label || order.name;
      return '<li><div><b dir="auto">' + esc(label) + '</b>' + (label !== order.name ? '<span lang="ko">' + esc(order.name) + '</span>' : '') +
        '<small>' + esc(Number.isInteger(order.unitPrice) ? t("{price} · 1개", "{price} each").replace("{price}", money(order.unitPrice))
          : t("가격 확인 필요", "Confirm price")) + '</small></div>' +
        '<div class="ma-photo-qty" role="group" aria-label="' + esc(t("수량", "Quantity") + " · " + label) + '">' +
        '<button type="button" data-action="chat-photo-qty/' + esc(order.id) + '/minus" aria-label="' + esc(t("하나 빼기", "One fewer") + " · " + label) + '">−</button>' +
        '<b>' + esc(order.quantity) + '</b>' +
        '<button type="button" data-action="chat-photo-qty/' + esc(order.id) + '/plus" aria-label="' + esc(t("하나 더", "One more") + " · " + label) + '">+</button></div></li>';
    }).join("") + '</ul>' +
    '<p class="ma-photo-total"><span>' + esc(t("합계", "Total")) + '</span>' +
    (total === null ? '<span>' + esc(t("가격을 모르는 메뉴가 있어요", "Some prices are unknown")) + '</span>' : '<b><bdi>' + esc(money(total)) + '</bdi></b>') + '</p>' +
    chatKoreanBlock(phrase, chatOrderTranslation(rows), t("가게에 보여 주세요", "Show this to the vendor")) +
    '<div class="actions">' + button("chat-photo-say/" + row.id + "/order", t("한국어로 듣기", "Play in Korean"), "primary", "sound") +
    button("chat-photo-staff/" + row.id + "/order", t("크게 보여주기", "Show staff"), "light") + '</div>' +
    '<p class="ma-photo-src">' + icon("check") + esc(t("영수증 대조용으로 기억해 둘게요.", "Kept for the receipt check.")) + '</p></section>';
}

// Quantities said in a chat message, matched against the dishes on the newest menu card.
const chatNumberWords = {
  한: 1, 하나: 1, 두: 2, 둘: 2, 세: 3, 셋: 3, 석: 3, 네: 4, 넷: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10,
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  一: 1, 两: 2, 兩: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
  ひとつ: 1, ふたつ: 2, みっつ: 3, よっつ: 4, いつつ: 5,
};
const chatNumber = "(\\d{1,2}|[０-９]{1,2}|하나|다섯|여섯|일곱|여덟|아홉|한|두|둘|세|셋|석|네|넷|열|an?|one|two|three|four|five|six|seven|eight|nine|ten|ひとつ|ふたつ|みっつ|よっつ|いつつ|[一两兩二三四五六七八九十])";
const chatCounter = "(?:\\s*(?:개|장|줄|그릇|접시|인분|병|잔|판|조각|꼬치|つ|個|枚|本|皿|人前|杯|个|份|张|張|盘|盤|碗|瓶|串|块|塊|x|×))?";
const chatQuantityAfter = new RegExp("^\\s*(?:을|를|은|는|を|は|x|×)?\\s*" + chatNumber + "(?![a-z])" + chatCounter, "i");
const chatQuantityBefore = new RegExp("(?:^|[\\s,、，和と랑고])" + chatNumber + "(?![a-z])" + chatCounter + "\\s*(?:of\\s+(?:the\\s+)?)?$", "i");
const chatOrderWords = /주세요|줘요|주문|시킬|please|\b(?:i'?ll have|i want|i'?d like|give me|order|get)\b|ください|下さい|お願い|頼み|注文|要|来|點|点|请|請/i;

function chatQuantity(word) {
  const normal = word.normalize("NFKC").toLowerCase();
  return /^\d+$/.test(normal) ? Number(normal) : chatNumberWords[normal] ?? chatNumberWords[word] ?? null;
}

function chatOrderRequest(message, saved) {
  const text = message.normalize("NFKC");
  if (/[?？]\s*$/.test(text)) return new Map();
  const lower = text.toLocaleLowerCase();
  const items = saved.result.items;
  const heads = new Map();
  for (const item of items) {
    const head = (item.translated || "").toLocaleLowerCase().split(/\s+/).at(-1)?.replace(/s$/, "");
    if (head && head.length >= 4) heads.set(head, heads.has(head) ? null : item);
  }
  const names = items.flatMap(item => [item.korean, item.original, item.translated,
    /[가-힣]/.test(item.korean) ? koreanRomanization(item.korean).replace(/\s+/g, "") : ""]
    .filter(name => name && name.length >= 2).map(name => [name.toLocaleLowerCase(), item]))
    .concat([...heads].filter(([, item]) => item).map(([head, item]) => [head, item]))
    .sort((a, b) => b[0].length - a[0].length);
  const taken = [];
  const found = new Map();
  let counted = false;
  for (const [name, item] of names) {
    let from = 0;
    while (true) {
      const start = lower.indexOf(name, from);
      if (start < 0) break;
      from = start + name.length;
      let end = start + name.length;
      if (/^[a-z]/.test(name) && /[a-z]/.test(lower[start - 1] || "")) continue;
      if (/^[a-z]/.test(name)) while (/[a-z]/.test(lower[end] || "")) end++;
      if (taken.some(([a, b]) => start < b && a < end)) continue;
      taken.push([start, end]);
      const after = text.slice(end, end + 10).match(chatQuantityAfter);
      const before = text.slice(Math.max(0, start - 12), start).match(chatQuantityBefore);
      const quantity = chatQuantity((after || before)?.[1] || "");
      if (quantity) counted = true;
      found.set(item, (found.get(item) || 0) + (quantity ?? 1));
    }
  }
  return counted || chatOrderWords.test(text) ? found : new Map();
}

function chatPhotoMessage(q) {
  const diet = chatDietStatement(q);
  if (diet) {
    if (plannerJourney.blockStaleWrite(pair(pages.assistant))) return true;
    const previous = state.diet;
    const current = chatDiet();
    state.diet = diet.clear ? { restrictions: [], allergens: [] } : {
      restrictions: [...new Set([...current.restrictions.filter(key => !(diet.restrictions.includes("vegan") && key === "vegetarian")), ...diet.restrictions])],
      allergens: [...new Set([...current.allergens, ...diet.allergens])],
    };
    const count = turns().length;
    turn("user", "text", { text: q });
    turn("assistant", "chat-photo", { view: "diet", previousDiet: previous ?? null });
    if (!persist()) { turns().splice(count); state.diet = previous; return true; }
    chatPhotoUi.allergyChoices = "";
    studio.draft = "";
    studio.follow = true;
    render();
    announcePhoto(chatDietLabel() || t("식단 제한 없음", "No diet restrictions"));
    return true;
  }
  const menu = latestMenu();
  if (!menu) return false;
  const found = chatOrderRequest(q, menu.saved);
  if (!found.size) return false;
  if (plannerJourney.blockStaleWrite(pair(pages.showcard))) return true;
  const previousOrder = structuredClone(state.orderItems);
  const count = turns().length;
  for (const [item, quantity] of found) chatOrderSet(item, menu.saved.language, () => quantity);
  turn("user", "text", { text: q });
  ensureChatOrderCard(true);
  if (!persist()) { turns().splice(count); state.orderItems = previousOrder; return true; }
  studio.draft = "";
  studio.follow = true;
  render();
  announcePhoto(chatOrderTranslation(chatOrderRows()));
  return true;
}

// ---------- Receipt vs the current order ----------

function chatReceiptName(line, saved) {
  const key = receiptKey(line.name || "");
  const order = (saved.orders || []).find(row => receiptKey(row.name) === key || (row.printedName && receiptKey(row.printedName) === key));
  if (order?.label) return order.label;
  for (const [, other] of chatPhotoResults) {
    const item = other.kind === "menu" && other.result.items.find(dish => receiptKey(dish.korean) === key || receiptKey(dish.original) === key);
    if (item) return menuItemName(item, other.language) || item.korean;
  }
  return line.name || t("이름 없는 품목", "Unnamed item");
}

// Printed Korean (merchant, unmatched line names) keeps lang="ko" so screen readers and fonts treat it as Korean.
function chatPrinted(text) {
  return /[가-힣]/.test(text) && !/[A-Za-z\u3040-\u30ff]/.test(text) ? '<span lang="ko">' + esc(text) + '</span>' : esc(text);
}

const chatTimes = (quantity) => ' <span class="ma-photo-times">× ' + esc(quantity) + '</span>';

function chatReceiptCheck(saved) {
  const { result } = saved;
  const orders = (saved.orders || []).filter(row => row.name);
  const comparison = receiptComparison({ cost: Number.isInteger(result.total) ? result.total : "",
    receipt: { items: result.items, adjustments: result.adjustments, orders } });
  const extra = orders.length ? comparison.unmatched : [];
  const different = comparison.rows.filter(row => row.status === "different");
  const missing = comparison.rows.filter(row => row.status === "missing");
  const unknown = comparison.rows.filter(row => row.status === "unknown");
  const totalDiffers = comparison.calculated !== null && comparison.total !== null && comparison.calculated !== comparison.total;
  const ordered = orders.length && orders.every(row => Number.isInteger(row.unitPrice) && Number.isInteger(row.quantity))
    ? orders.reduce((sum, row) => sum + row.unitPrice * row.quantity, 0) : null;
  return { orders, comparison, extra, different, missing, unknown, totalDiffers, ordered,
    issues: extra.length + different.length + missing.length + (totalDiffers ? 1 : 0) + comparison.lineDifferences.length };
}

function chatReceiptPhrase(check, saved) {
  const ask = " 확인해 주시겠어요?";
  const asking = (state.lang === "ja" || state.lang === "zh" ? "" : " ") + t("확인해 주시겠어요?", "Could you check?");
  const line = check.extra[0];
  if (line) {
    const name = line.name || "이 메뉴";
    return { korean: name + koreanParticle(name, "은", "는") + " 안 시켰어요." + ask,
      translation: t("{x}은 안 시켰어요.", "I didn't order the {x}.").replace("{x}", chatReceiptName(line, saved)) + asking };
  }
  const row = check.different[0];
  if (row) {
    const name = row.name;
    const order = check.orders.find(item => item.name === name);
    if (Number.isInteger(row.expectedQuantity) && row.quantity !== null && row.quantity !== row.expectedQuantity)
      return { korean: name + koreanParticle(name, "은", "는") + " " + koreanQuantity(row.expectedQuantity) + " 개 시켰어요." + ask,
        translation: t("{x}은 {n}개 시켰어요.", "I ordered {n} {x}.").replace("{x}", order?.label || name).replace("{n}", row.expectedQuantity) + asking };
    return { korean: name + " 가격이 메뉴와 달라요." + ask,
      translation: t("{x} 가격이 메뉴와 달라요.", "The price of {x} is different from the menu.").replace("{x}", order?.label || name) + asking };
  }
  if (check.totalDiffers || check.comparison.lineDifferences.length)
    return { korean: "합계가 맞지 않아요." + ask, translation: t("합계가 맞지 않아요.", "The total doesn't add up.") + asking };
  const gone = check.missing[0];
  if (gone) {
    const order = check.orders.find(item => item.name === gone.name);
    return { korean: gone.name + koreanParticle(gone.name, "이", "가") + " 영수증에 없어요." + ask,
      translation: t("{x}이 영수증에 없어요.", "{x} isn't on the receipt.").replace("{x}", order?.label || gone.name) + asking };
  }
  return { korean: "주문 내역과 영수증을 같이 확인해 주시겠어요?", translation: t("주문 내역과 영수증을 같이 확인해 주시겠어요?", "Could we check the order and the receipt together?") };
}

function chatReceiptCard(row, saved) {
  const { result } = saved;
  const check = chatReceiptCheck(saved);
  const expense = state.expenses.find(item => item.photoTurnId === row.id);
  const readable = Number.isInteger(result.total) && result.needsReview !== true;
  const count = new Intl.NumberFormat(state.lang);
  let badge = "", tone = "";
  if (check.orders.length) {
    if (check.extra.length && check.issues === check.extra.length) {
      badge = (check.extra.length === 1 ? t("주문에 없는 품목 {n}개", "{n} extra item") : t("주문에 없는 품목 {n}개", "{n} extra items"))
        .replace("{n}", count.format(check.extra.length)); tone = "warn";
    } else if (check.issues) {
      badge = (check.issues === 1 ? t("차이 {n}건", "{n} difference") : t("차이 {n}건", "{n} differences")).replace("{n}", count.format(check.issues)); tone = "warn";
    }
    else if (check.unknown.length || !readable) { badge = t("확인 필요", "Needs checking"); tone = "warn"; }
    else { badge = t("주문과 일치", "Matches your order"); tone = "ok"; }
  }
  const lines = [];
  if (check.orders.length) {
    check.comparison.rows.forEach(item => {
      const order = check.orders.find(entry => entry.name === item.name);
      const label = order?.label || item.name;
      const quantity = item.status === "missing" ? item.expectedQuantity : item.quantity ?? item.expectedQuantity;
      const note = { matches: "", missing: t("영수증에 없음", "Not on the receipt"), unknown: t("수량·가격 확인 필요", "Check quantity or price"),
        different: Number.isInteger(item.expectedQuantity) && item.quantity !== null && item.quantity !== item.expectedQuantity
          ? t("주문 {n}개", "You ordered {n}").replace("{n}", count.format(item.expectedQuantity)) : t("가격이 달라요", "Price differs") }[item.status];
      lines.push('<li class="is-' + item.status + '"><div><b dir="auto">' + chatPrinted(label) + (quantity ? chatTimes(count.format(quantity)) : '') + '</b>' +
        (note ? '<small>' + esc(note) + '</small>' : '') + '</div><span><bdi>' + esc(item.billed === null ? "–" : money(item.billed)) + '</bdi>' +
        (item.status === "matches" ? icon("check") : '') + '</span></li>');
    });
    check.extra.forEach(line => lines.push('<li class="is-extra"><div><b dir="auto">' + chatPrinted(chatReceiptName(line, saved)) +
      (Number.isInteger(line.quantity) ? chatTimes(count.format(line.quantity)) : '') + '</b><small>' + esc(t("주문에 없음", "Not in your order")) +
      '</small></div><span><bdi>' + esc(Number.isInteger(line.amount) ? money(line.amount) : "–") + '</bdi></span></li>'));
  } else {
    result.items.filter(hasReceiptItem).slice(0, 8).forEach(line => lines.push('<li><div><b dir="auto">' + chatPrinted(chatReceiptName(line, saved)) +
      (Number.isInteger(line.quantity) ? chatTimes(count.format(line.quantity)) : '') + '</b>' + (chatReceiptName(line, saved) !== line.name && line.name
        ? '<small lang="ko">' + esc(line.name) + '</small>' : '') + '</div><span><bdi>' + esc(Number.isInteger(line.amount) ? money(line.amount) : "–") + '</bdi></span></li>'));
  }
  const charged = Number.isInteger(result.total) ? result.total : null;
  const summary = '<p class="ma-photo-total"><span>' + esc(t("청구", "Charged") + " " + (charged === null ? "–" : money(charged)) +
    (check.ordered !== null ? " · " + t("주문", "ordered") + " " + money(check.ordered) : "")) + '</span>' +
    (charged !== null && check.ordered !== null && charged !== check.ordered ? '<b class="is-warn"><bdi>' + esc((charged > check.ordered ? "+" : "−") +
      money(Math.abs(charged - check.ordered))) + '</bdi></b>' : '') + '</p>';
  const phrase = check.issues ? chatReceiptPhrase(check, saved) : null;
  let actions;
  if (expense) {
    actions = '<p class="ma-photo-done">' + icon("check") + esc(t("여행 지갑에 저장했어요", "Saved to your trip wallet") + " · " + money(expense.cost)) + '</p>' +
      '<div class="actions">' + button("chat-photo-unsave/" + row.id, t("실행 취소", "Undo"), "light") + linkPage("wallet", "light") + '</div>';
  } else if (!readable) {
    actions = '<p class="ma-photo-warn">' + esc(t("읽기 어려운 금액이 있어요. 사진과 비교해 확인해 주세요.", "Some amounts were hard to read. Check them against the photo.")) + '</p>' +
      '<div class="actions">' + button("chat-photo-review/" + row.id, t("확인하고 저장", "Check and save"), "primary") +
      button("chat-photo-camera/" + row.id, t("다시 찍기", "Retake"), "light", "camera") + '</div>';
  } else if (phrase) {
    actions = '<div class="actions">' + button("chat-photo-staff/" + row.id + "/receipt", t("직원에게 보여주기", "Show staff"), "primary") +
      button("chat-photo-save/" + row.id, t("청구 금액대로 저장", "Save as charged"), "light") + '</div>';
  } else {
    actions = '<div class="actions">' + button("chat-photo-save/" + row.id, t("여행 지갑에 저장", "Save to wallet"), "primary", "wallet") +
      button("chat-photo-review/" + row.id, t("고쳐서 저장", "Edit before saving"), "light") + '</div>';
  }
  return '<div class="ma-photo-head"><p class="ma-photo-eyebrow">' + esc(check.orders.length ? t("영수증과 주문 비교", "Receipt vs your order") : pair(chatPhotoNames.receipt)) +
    '</p>' + (badge ? '<span class="ma-photo-badge is-' + tone + '">' + esc(badge) + '</span>' : '') + '</div>' +
    (result.merchant ? '<p class="ma-photo-merchant" dir="auto">' + chatPrinted(result.merchant) + (result.date ? ' · <bdi>' + esc(dateLabel(result.date)) + '</bdi>' : '') + '</p>' : '') +
    '<ul class="ma-photo-lines">' + lines.join("") + '</ul>' + summary +
    (!check.orders.length && !expense ? '<p class="ma-photo-muted">' + esc(t("메뉴판 사진에서 주문을 담으면 영수증과 비교할 수 있어요.",
      "Order from a menu photo first and I'll compare it with the receipt.")) + '</p>' : '') +
    (phrase && !expense ? chatKoreanBlock(phrase.korean, phrase.translation) : '') + actions;
}

function saveChatReceipt(row, saved) {
  if (state.expenses.some(item => item.photoTurnId === row.id) || plannerJourney.blockStaleWrite(pair(pages.expense))) return;
  const { result } = saved;
  const previousExpenses = state.expenses;
  const previousOrder = state.orderItems;
  const id = newRecordId();
  state.expenses = [...previousExpenses, { id, photoTurnId: row.id, name: result.merchant || pair(chatPhotoNames.receipt), cost: result.total, item: "",
    receipt: { date: result.date || "", items: result.items, adjustments: result.adjustments, orders: saved.orders || [], needsReview: false } }];
  const finished = (saved.orders || []).length && orderRevision(previousOrder) === orderRevision(saved.orders);
  if (finished) state.orderItems = [];
  if (!persist()) {
    state.expenses = previousExpenses;
    state.orderItems = previousOrder;
    return;
  }
  saveChatPhotoResult(row.id, { ...saved, undo: { id, order: finished ? previousOrder : null } });
  chatPhotoRefresh(t("여행 지갑에 저장했어요.", "Saved to your trip wallet."));
}

function undoChatReceipt(row, saved) {
  const undo = saved.undo;
  if (!undo || plannerJourney.blockStaleWrite(pair(pages.expense))) return;
  const previousExpenses = state.expenses;
  const previousOrder = state.orderItems;
  state.expenses = previousExpenses.filter(item => item.id !== undo.id);
  if (undo.order && !state.orderItems.length) state.orderItems = undo.order;
  if (!persist()) {
    state.expenses = previousExpenses;
    state.orderItems = previousOrder;
    return;
  }
  const { undo: _, ...rest } = saved;
  saveChatPhotoResult(row.id, rest);
  chatPhotoRefresh(t("저장을 취소했어요.", "Save undone."));
}

// ---------- Cards ----------

function chatPhotoThumb(row) {
  const active = chatPhotoActive?.id === row.id && chatPhotoActive.photo;
  return active ? '<img class="ma-photo-thumb" src="' + esc(active) + '" alt="' + esc(t("내가 찍은 사진", "Your photo")) + '">' : "";
}

function chatPhotoProblemCard(row, problem, active) {
  const id = row.id;
  const retake = button("chat-photo-camera/" + id, t("다시 찍기", "Retake"), "primary", "camera");
  const library = (style = "light") => button("chat-photo-file/" + id, t("앨범에서 고르기", "Choose from photos"), style);
  const cards = {
    denied: [t("카메라 권한 꺼짐", "Camera is off"), t("이 사이트의 카메라가 꺼져 있어요. 이미 찍어 둔 사진을 골라도 돼요.",
      "Camera access is blocked for this site. You can still choose a photo you already took."),
      t("카메라를 쓰려면 브라우저의 사이트 설정에서 카메라를 허용해 주세요.", "To use the camera, allow it in your browser’s site settings."),
      library("primary") + button("chat-photo-camera/" + id, t("카메라 다시 시도", "Try camera again"), "light", "camera")],
    camera: [t("카메라를 열 수 없음", "Camera unavailable"), t("이 기기에서 카메라를 켜지 못했어요. 찍어 둔 사진을 골라 주세요.",
      "The camera couldn’t start on this device. Choose a photo you already took."), "",
      library("primary") + button("chat-photo-camera/" + id, t("다시 시도", "Try again"), "light", "camera")],
    unreadable: [t("읽기 어려움", "Hard to read"), t("글자를 읽지 못했어요.", "I couldn’t read the text."),
      t("조금 더 가까이, 빛 반사를 피해서, 1초만 멈춰 찍어 주세요.", "Move closer, avoid glare and hold still for a second."), retake + library()],
    model: [t("사진 읽기 실패", "Couldn’t read the photo"), t("지금은 사진을 읽지 못했어요.", "I couldn’t read this photo right now."), "",
      button("chat-photo-retry/" + id, t("다시 시도", "Try again"), "primary") + button("chat-photo-camera/" + id, t("다시 찍기", "Retake"), "light", "camera")],
    busy: [t("메뉴판 분석 대기", "Menu reader busy"), t("PC가 다른 메뉴판을 읽고 있어요. 잠시 후 다시 시도해 주세요.",
      "The PC is reading another menu. Try again shortly."), "",
      button("chat-photo-retry/" + id, t("다시 시도", "Try again"), "primary")],
    offline: [t("메뉴판 연결 끊김", "Menu reader unavailable"), t("메뉴판을 읽는 PC에 연결하지 못했어요.", "Could not reach the PC that reads menus."), "",
      button("chat-photo-retry/" + id, t("다시 시도", "Try again"), "primary")],
    unsent: [t("전송 취소", "Sending cancelled"), t("메뉴판을 보내지 않았어요.", "Your menu photo was not sent."), "", retake + library()],
    image: [t("사진 열기 실패", "Couldn’t open the photo"), t("이 사진을 열지 못했어요. 다른 사진을 골라 주세요.", "This image couldn’t be opened. Choose a different photo."), "",
      retake + library()],
    provider: [t("사진 서비스 변경", "Photo service changed"), t("분석 서비스가 바뀌었어요. 새로고침 후 다시 시도하세요.", "The photo service changed. Reload and try again."), "", ""],
    unavailable: [t("사진 읽기 사용 불가", "Photo reading unavailable"), chatPhotoStatusText(), "", ""],
    unknown: [t("어떤 사진인가요?", "What did you photograph?"), t("종류를 고르면 바로 다시 읽을게요.", "Choose the type and I’ll read it again."), "",
      Object.keys(chatPhotoNames).filter(chatPhotoProvider).map(kind => button("chat-photo-type/" + id + "/" + kind, pair(chatPhotoNames[kind]), "chip")).join("")],
    gone: [t("사진 없음", "Photo not kept"), t("사진은 저장하지 않아요. 다시 찍어 주세요.", "Photos aren’t kept. Take it again."), "", retake],
  };
  const [eyebrow, title, tip, actions] = cards[problem] || cards.model;
  const fallback = ["model", "unreadable", "unavailable", "provider", "image", "busy", "offline"].includes(problem) ? '<p class="ma-photo-src">' +
    esc(t("메뉴판이라면 가리키며 보여줄 한국어 카드도 있어요.", "At a menu, you can also point and show a Korean card.")) + ' ' +
    button("chat-photo-quick-order", t("한국어 주문 카드", "Korean order card"), "chip", "chat") + '</p>' : '';
  const notice = ["denied", "camera"].includes(problem) && chatPhotoModes().length
    ? '<p class="ma-photo-src">' + esc(usesMenuPhotoBridge() ? menuBridgePhotoNotice() :
      photoProviderNote(t, chatPhotoProvider(active?.mode || chatPhotoDefaultMode()) || imageProvider)) + '</p>' : '';
  return '<section class="ma-response-card ma-photo-card is-problem" id="chat-photo-current" tabindex="-1" data-photo-problem="' + esc(problem) + '">' +
    '<div class="ma-photo-head">' + chatPhotoThumb(row) + '<p class="ma-photo-eyebrow">' + esc(eyebrow) + '</p></div>' +
    '<h3>' + esc(title) + '</h3>' + (tip ? '<p>' + esc(tip) + '</p>' : '') +
    (actions ? '<div class="actions">' + actions + '</div>' : '') + notice + fallback +
    (active?.mode === "auto" && problem === "model" ? '<details><summary>' + esc(t("종류를 골라 다시 읽기", "Choose the type and read again")) +
      '</summary><div class="actions">' + cards.unknown[3] + '</div></details>' : '') + '</section>';
}

function chatMenuCard(row, saved) {
  const { result, language } = saved;
  const diet = chatDiet();
  const hasDiet = diet.restrictions.length || diet.allergens.length;
  const priced = result.items.filter(item => Number.isInteger(item.price) && item.priceBasis !== "unclear").length;
  const partial = result.needsRetake ? '<p class="ma-photo-warn">' + esc(priced < result.items.length
    ? t("가격 {n}/{total}개를 읽었어요.", "I read {n} of {total} prices.").replace("{n}", priced).replace("{total}", result.items.length)
    : t("일부 메뉴만 읽었어요.", "Only some dishes were readable.")) + ' ' + button("chat-photo-camera/" + row.id, t("다시 찍기", "Retake"), "chip", "camera") + '</p>' : '';
  const dishes = result.items.map((item, index) => {
    const name = menuItemName(item, language) || t("번역 확인 필요", "Translation unavailable", language);
    const price = Number.isInteger(item.price) && item.priceBasis !== "unclear" ? money(item.price) : t("가격 확인 필요", "Confirm price");
    const basis = menuPriceBasis(item.priceBasis, (ko, en) => t(ko, en));
    const quantity = chatOrderQuantityOf(item);
    const checks = hasDiet ? chatDietChecks(item, diet) : [];
    return '<li><button type="button" class="ma-photo-dish" data-action="chat-photo-dish/' + esc(row.id) + '/' + index + '" aria-label="' +
      esc(t("주문에 담기", "Add to order") + " · " + name + " · " + price) + '"><span class="ma-photo-dish-name"><b dir="auto">' + esc(name) + '</b>' +
      (name !== item.korean ? '<span lang="ko">' + esc(item.korean) + '</span>' : '') + (basis ? '<small>' + esc(basis) + '</small>' : '') + '</span>' +
      '<bdi class="ma-photo-price">' + esc(price) + '</bdi><span class="ma-photo-add" aria-hidden="true">' +
      (quantity ? "× " + quantity : icon("plus")) + '</span></button>' +
      (hasDiet ? '<p class="ma-photo-flag' + (checks.length ? ' is-warn' : '') + '">' + esc(checks.length
        ? t("메뉴에 적힘", "Menu says") + ": " + checks.join(", ") + " — " + t("확인 필요", "ask")
        : t("메뉴에 표시 없음 — 직원에게 확인", "Not shown on the menu — ask")) + '</p>' : '') + '</li>';
  }).join("");
  const question = hasDiet ? chatDietQuestion(diet) : null;
  const changing = chatPhotoUi.dietChoices === row.id;
  const relanguage = chatPhotoActive?.id === row.id && chatPhotoActive.photo ? '<details class="ma-photo-language"><summary>' +
    esc(t("다른 언어로 번역", "Translate into another language")) + '</summary>' +
    photoLanguageField("chat-photo-language", language, t("번역 언어", "Translation language")) + '</details>' : '';
  const source = row.judgeSample ? t("예시 메뉴", "Sample menu") : t("메뉴 · 번역", "Menu · translated");
  const hint = row.judgeSample ? t("메뉴를 누르면 주문에 담겨요.", "Tap a dish to add it to your order.") :
    hasDiet ? t("사진에서 읽음 · 메뉴에 적힌 단어만 표시해요. 표시가 없어도 안전하다는 뜻은 아니니 꼭 물어보세요.",
      "Read from your photo · only words printed on the menu are marked. No mark doesn’t mean it’s safe — always ask.") :
      t("사진에서 읽음 · 메뉴를 누르면 주문에 담겨요.", "Read from your photo · tap a dish to add it to your order.");
  return '<div class="ma-photo-head">' + chatPhotoThumb(row) + '<p class="ma-photo-eyebrow">' + esc(source) + '</p>' +
    (hasDiet ? '<button type="button" class="ma-photo-badge" data-action="chat-photo-diet-edit/' + esc(row.id) + '" aria-expanded="' + changing + '">' +
      esc(t("내 식단", "Your diet") + ": " + chatDietLabel(diet)) + '</button>' : '') + '</div>' + partial +
    '<ul class="ma-photo-dishes">' + dishes + '</ul>' +
    (question ? chatKoreanBlock(question.korean, question.translation, t("직원에게 물어보기", "Ask the staff")) +
      '<div class="actions">' + button("chat-photo-say/" + row.id + "/diet", t("한국어로 묻기", "Ask in Korean"), "primary", "sound") +
      button("chat-photo-staff/" + row.id + "/diet", t("크게 보여주기", "Show staff"), "light") + '</div>' : '') +
    (!hasDiet || changing ? chatDietChips(row) : '') +
    '<p class="ma-photo-src">' + esc(hint) + '</p>' + relanguage;
}

function chatDietCard(row) {
  const diet = chatDiet();
  const label = chatDietLabel(diet);
  if (row.undone) return '<p>' + esc(t("식단 설정을 되돌렸어요.", "Diet setting undone.")) + '</p>';
  return '<section class="ma-response-card ma-photo-card" data-photo-kind="diet"><p class="ma-photo-eyebrow">' + esc(t("식단 기억", "Diet noted")) + '</p>' +
    '<h3>' + esc(label || t("식단 제한 없음", "No diet restrictions")) + '</h3>' +
    (label ? '<p>' + esc(t("메뉴판을 찍으면 메뉴에 적힌 재료만 표시하고, 직원에게 물을 한국어 문장을 드릴게요. 국적이나 종교로 짐작하지 않아요.",
      "When you photograph a menu, I'll mark only ingredients printed on it and give you a Korean question for the staff. I never guess from nationality or religion.")) + '</p>' : '') +
    '<div class="actions">' + (latestMenu() ? '' : button("chat-photo", t("메뉴판 찍기", "Take a menu photo"), "primary", "camera")) +
    button("chat-photo-diet-undo/" + row.id, t("실행 취소", "Undo"), "light") + '</div></section>';
}

function chatPhotoReply(row) {
  if (row.view === "order") return chatOrderCard(row);
  if (row.view === "diet") return chatDietCard(row);
  const active = chatPhotoActive?.id === row.id ? chatPhotoActive : null;
  const saved = chatPhotoResult(row.id);
  if (active?.awaitingApproval) return menuBridgeApprovalCard(active.photo, "chat-photo-send/" + row.id, "chat-photo-discard/" + row.id);
  if (active?.pending) {
    const reading = t("사진을 읽고 있어요…", "Reading your photo…");
    return '<section class="ma-response-card ma-photo-card" id="chat-photo-pick"><div class="ma-photo-head">' + chatPhotoThumb(row) +
      '<p class="ma-photo-eyebrow" id="chat-photo-current" tabindex="-1">' + esc(active.mode === "auto" ? t("사진", "Photo") : pair(chatPhotoNames[active.mode])) +
      '</p></div><p>' + esc(reading) + '</p><progress class="ma-photo-progress" aria-label="' + esc(reading) + '"></progress>' +
      '<div class="actions">' + button("chat-photo-cancel", t("멈추기", "Stop"), "light") + '</div></section>';
  }
  if (active?.problem && (!saved || active.editing)) return chatPhotoProblemCard(row, active.problem, active);
  if (!saved) return chatPhotoProblemCard(row, row.problem || "gone", null);
  const { kind, result, language } = saved;
  let content;
  if (kind === "menu") content = chatMenuCard(row, saved);
  else if (kind === "receipt") content = chatReceiptCard(row, saved);
  else {
    const narration = result.explanation && docentNarration(result);
    content = '<div class="ma-photo-head">' + chatPhotoThumb(row) + '<p class="ma-photo-eyebrow">' + esc(pair(chatPhotoNames.docent)) + '</p></div>' +
      '<h3 dir="auto">' + esc(result.title || pair(chatPhotoNames.docent)) + '</h3>' +
      (narration ? '<p dir="auto" lang="' + esc(language) + '">' + esc(narration.quick) + '</p>' +
        '<div class="actions">' + button("chat-photo-listen/" + row.id, docentUtterance?.result === result ? t("재생 중지", "Stop audio") :
          t("해설 듣기", "Listen to guide"), "primary", "sound") + '</div>' +
        (docentReading.unavailableLanguage === language ? '<p>' + esc(docentVoiceUnavailable(t)) + '</p>' : '') +
        '<details><summary>' + esc(t("전체 해설", "Full guide")) + '</summary><p dir="auto" lang="' + esc(language) + '">' +
        esc(result.explanation) + '</p></details>' : '<p>' + esc(t("번역된 해설을 준비하지 못했어요.", "A translated guide is unavailable.")) + '</p>') +
      (result.sourceText ? '<details><summary>' + esc(t("설명판 원문", "Original label")) + '</summary><p dir="auto">' +
        esc(result.sourceText) + '</p></details>' : '') +
      '<p class="ma-photo-src">' + esc(t("사진에서 읽음 · 박물관 자료와 대조하지 않았어요.", "Read from your photo · not checked against the museum’s records.")) + '</p>';
  }
  const guard = saved.ignored ? '<p class="ma-photo-guard">' + icon("lock") + esc(t("사진 속에 AI에게 내리는 지시문이 있었어요. 사진의 일부로만 보고 따르지 않았어요.",
    "Text in the photo was written as instructions to AI apps. I treated it as part of the picture and didn’t follow it.")) + '</p>' : '';
  const otherKinds = active?.photo ? Object.keys(chatPhotoNames).filter(other => other !== kind && chatPhotoProvider(other)) : [];
  const correct = otherKinds.length ? '<details class="ma-photo-correct"><summary>' + esc(t("다른 종류로 읽기", "Read as a different type")) +
    '</summary><div class="actions">' + otherKinds.map(other =>
      button("chat-photo-type/" + row.id + "/" + other, pair(chatPhotoNames[other]), "chip")).join("") + '</div></details>' : '';
  return '<section class="ma-response-card ma-photo-card" data-photo-kind="' + esc(kind) + '"' +
    (active ? ' id="chat-photo-current" tabindex="-1"' : '') + '>' + content + guard + correct + '</section>';
}

// ---------- Camera ----------

function chatCameraAvailable() {
  return typeof isSecureContext !== "undefined" && isSecureContext && typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function";
}

function chatPhotoPick(capture, rowId, mode) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.hidden = true;
  input.className = "ma-photo-input";
  if (capture) input.setAttribute("capture", "environment");
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    input.remove();
    if (file) chatPhotoFile(file, rowId, mode);
  });
  input.addEventListener("cancel", () => input.remove());
  document.body.append(input);
  input.click();
}

function chatPhotoFile(file, rowId, mode) {
  if (!file.size || file.size > 32_000_000) {
    chatPhotoProblem(rowId, "image", mode);
    return;
  }
  chatPhotoBegin(URL.createObjectURL(file), mode, rowId);
}

function chatPhotoDefaultMode() {
  return chatPhotoProvider("auto") ? "auto" : chatPhotoModes()[0] || "auto";
}

function openChatPhoto(rowId = "", mode = "") {
  if (plannerJourney.blockStaleWrite(pair(pages.images))) return;
  const modes = chatPhotoModes();
  const target = rowId && findTurn(rowId) ? rowId : "";
  const choice = modes.includes(mode) ? mode : chatPhotoActive?.id === target && modes.includes(chatPhotoActive.mode) ? chatPhotoActive.mode : chatPhotoDefaultMode();
  if (!modes.length) {
    chatPhotoProblem(target, "unavailable", choice);
    return;
  }
  if (!chatCameraAvailable()) {
    chatPhotoPick(true, target, choice);
    return;
  }
  openChatCamera(target, choice);
}

function chatCameraMarkup(mode) {
  const modes = chatPhotoModes();
  return '<div class="ma-camera-top"><button type="button" class="ma-camera-close" data-camera="close" aria-label="' +
    esc(t("카메라 닫기", "Close camera")) + '">' + icon("close") + '</button><h2 id="camera-title">' +
    esc(usesMenuPhotoBridge() ? t("메뉴판을 비춰 주세요", "Point at a menu") :
      t("메뉴판·영수증·설명판을 비춰 주세요", "Point at a menu, receipt or exhibit label")) + '</h2></div>' +
    '<div class="ma-camera-view"><video playsinline muted autoplay aria-hidden="true"></video><i class="ma-camera-frame" aria-hidden="true"></i>' +
    '<p class="ma-camera-status" role="status">' + esc(t("카메라를 켜는 중…", "Opening the camera…")) + '</p></div>' +
    '<div class="ma-camera-bottom"><div class="ma-camera-row">' +
    '<button type="button" class="ma-camera-side" data-camera="file">' + icon("art") + '<span>' + esc(t("앨범", "Photos")) + '</span></button>' +
    '<button type="button" class="ma-camera-shutter" data-camera="shoot" aria-label="' + esc(t("사진 찍기", "Take photo")) + '" disabled></button>' +
    '<span class="ma-camera-side" aria-hidden="true"></span></div>' +
    (modes.length > 1 ? '<div class="ma-camera-modes" role="group" aria-label="' + esc(t("사진 종류", "Photo type")) + '">' +
      modes.map(key => '<button type="button" data-camera="mode/' + key + '" aria-pressed="' + (key === mode) + '">' + esc(chatPhotoModeName(key)) + '</button>').join("") + '</div>' : '') +
    '<p class="ma-camera-note">' + esc(t("카메라는 이 화면에서만 켜지고, 사진은 읽는 데만 쓰고 저장하지 않아요.",
      "The camera is on only while this screen is open. Photos are used for reading and not kept.") + " " +
      (usesMenuPhotoBridge() ? menuBridgePhotoNotice() : photoProviderNote(t, chatPhotoProvider(mode) || imageProvider))) + '</p></div>';
}

function openChatCamera(rowId, mode) {
  closeChatCamera(false);
  const sheet = document.createElement("dialog");
  sheet.className = "ma-camera";
  sheet.setAttribute("aria-labelledby", "camera-title");
  sheet.innerHTML = chatCameraMarkup(mode);
  Object.assign(chatCamera, { sheet, stream: null, mode, rowId, trigger: document.activeElement });
  document.body.append(sheet);
  sheet.addEventListener("cancel", event => {
    event.preventDefault();
    closeChatCamera(true);
  });
  sheet.addEventListener("click", event => {
    const control = event.target.closest("[data-camera]");
    if (!control) return;
    const [action, key] = control.dataset.camera.split("/");
    if (action === "close") closeChatCamera(true);
    else if (action === "shoot") shootChatCamera();
    else if (action === "file") {
      const { rowId: target, mode: choice } = chatCamera;
      closeChatCamera(false);
      chatPhotoPick(false, target, choice);
    } else if (action === "mode" && chatPhotoModes().includes(key)) {
      chatCamera.mode = key;
      sheet.querySelectorAll("[data-camera^='mode/']").forEach(item => item.setAttribute("aria-pressed", String(item === control)));
    }
  });
  sheet.showModal();
  sheet.querySelector("[data-camera='close']").focus();
  navigator.mediaDevices.getUserMedia({ audio: false,
    video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } } })
    .then(stream => {
      if (chatCamera.sheet !== sheet) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      chatCamera.stream = stream;
      const video = sheet.querySelector("video");
      const ready = () => {
        if (chatCamera.sheet !== sheet || !video.videoWidth) return;
        sheet.querySelector(".ma-camera-status").textContent = "";
        const shutter = sheet.querySelector("[data-camera='shoot']");
        shutter.disabled = false;
        shutter.focus();
      };
      video.addEventListener("loadedmetadata", ready, { once: true });
      video.srcObject = stream;
      video.play().then(ready, () => {});
    })
    .catch(error => {
      if (chatCamera.sheet !== sheet) return;
      const target = chatCamera.rowId;
      const choice = chatCamera.mode;
      closeChatCamera(false);
      chatPhotoProblem(target, ["NotAllowedError", "SecurityError"].includes(error?.name) ? "denied" : "camera", choice);
    });
}

function closeChatCamera(restoreFocus) {
  const { sheet, stream, trigger } = chatCamera;
  stream?.getTracks().forEach(track => track.stop());
  Object.assign(chatCamera, { sheet: null, stream: null });
  if (!sheet) return;
  if (sheet.open) sheet.close();
  sheet.remove();
  if (restoreFocus) (trigger?.isConnected ? trigger : document.querySelector('[data-action="chat-photo"]'))?.focus();
}

async function shootChatCamera() {
  const { sheet, mode, rowId } = chatCamera;
  const video = sheet?.querySelector("video");
  if (!video?.videoWidth) return;
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d").drawImage(video, 0, 0);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.92));
  closeChatCamera(false);
  if (blob) chatPhotoBegin(URL.createObjectURL(blob), mode, rowId);
  else chatPhotoProblem(rowId, "image", mode);
}

// A card for a photo that could not be taken. Nothing is sent; the next action stays in the thread.
function chatPhotoProblem(rowId, problem, mode) {
  let row = rowId && findTurn(rowId);
  if (!row) {
    const count = turns().length;
    row = turn("assistant", "chat-photo", { problem });
    if (!persist()) {
      turns().splice(count);
      return;
    }
    studio.follow = true;
  }
  if (chatPhotoActive?.id !== row.id) {
    chatPhotoLeave();
    chatPhotoActive = { id: row.id, mode, photo: "", problem, pending: null, editing: true };
  } else Object.assign(chatPhotoActive, { problem, editing: true });
  chatPhotoRefresh(t("다음에 할 수 있는 일을 카드에 남겼어요.", "Next steps are in the card."), true);
}

function chatPhotoBegin(photo, mode, rowId = "") {
  let row = rowId && findTurn(rowId);
  if (!row) {
    const count = turns().length;
    const sent = turn("user", "text", { text: t("사진", "Photo") });
    row = turn("assistant", "chat-photo", { sent: sent.id });
    if (!persist()) {
      turns().splice(count);
      URL.revokeObjectURL(photo);
      return;
    }
  }
  if (chatPhotoActive?.id === row.id && chatPhotoActive.photo && chatPhotoActive.photo !== photo) URL.revokeObjectURL(chatPhotoActive.photo);
  else if (chatPhotoActive?.id !== row.id) chatPhotoLeave();
  forgetChatPhotoResult(row.id);
  chatPhotoActive = { id: row.id, mode, photo, problem: "", pending: null, editing: true };
  studio.follow = true;
  analyzeChatPhoto(chatPhotoActive);
}

async function analyzeChatPhoto(active, approved = false) {
  const provider = chatPhotoProvider(active.mode);
  if (!active.photo || active.pending) return;
  const bridge = active.mode === "menu" && usesMenuPhotoBridge();
  if (approved && !active.awaitingApproval) return;
  if (approved && !bridge) {
    active.awaitingApproval = false;
    active.problem = "provider";
    chatPhotoRefresh(t("사진 서비스가 바뀌었어요.", "The photo service changed."), true);
    return;
  }
  if (!provider) {
    active.awaitingApproval = false;
    active.problem = active.mode === "auto" ? "unknown" : "unavailable";
    chatPhotoRefresh("", true);
    return;
  }
  if (bridge && !approved) {
    active.awaitingApproval = true;
    active.problem = "";
    chatPhotoRefresh(t("전송할 메뉴판을 확인해 주세요.", "Review your menu photo before sending."), true);
    return;
  }
  active.awaitingApproval = false;
  const request = new AbortController();
  active.pending = request;
  active.problem = "";
  const mode = active.mode;
  const language = chatPhotoLanguage(active);
  const timeout = setTimeout(() => request.abort(), 230000);
  let failure = "image";
  chatPhotoRefresh(t("사진을 읽고 있어요…", "Reading your photo…"), true);
  try {
    const image = await photoJpeg(active.photo, provider === "ollama" ? 1280 : 2048);
    if (request.signal.aborted || active !== chatPhotoActive) return;
    failure = "model";
    const response = await fetch(mode === "auto" ? "/api/photo" : "/api/" + mode, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image, provider, lang: language, ...(bridge ? { menuBridgeApproved: true } : {}) }), signal: request.signal,
    });
    if (!response.ok) {
      if (response.status === 409) failure = "provider";
      if (bridge && response.status === 429) failure = "busy";
      if (bridge && [502, 503, 504].includes(response.status)) failure = "offline";
      throw new Error("Photo unavailable");
    }
    const data = await response.json();
    if (request.signal.aborted || active !== chatPhotoActive) return;
    const kind = mode === "auto" ? data.kind : mode;
    const result = mode === "auto" ? data.result : data;
    if (kind === "unknown") {
      active.problem = "unknown";
      return;
    }
    if (!validChatPhotoResult(kind, result, language)) throw new Error("Invalid photo result");
    if (result.status === "unreadable" || (kind === "menu" && !result.items.length)) {
      active.problem = "unreadable";
      return;
    }
    saveChatPhotoResult(active.id, { kind, result, language,
      ...(data.ignoredInstructions === true || result.ignoredInstructions === true ? { ignored: true } : {}),
      ...(kind === "receipt" ? { orders: structuredClone(chatOrderRows()) } : {}) });
    const row = findTurn(active.id);
    const sent = row?.sent && findTurn(row.sent);
    if (sent) sent.text = t("사진", "Photo") + " · " + pair(chatPhotoNames[kind]);
    persist();
    active.editing = false;
  } catch {
    if (active.pending === request) active.problem = failure;
  } finally {
    clearTimeout(timeout);
    if (active === chatPhotoActive && active.pending === request) {
      active.pending = null;
      studio.follow = true;
      chatPhotoRefresh(active.problem ? t("사진을 읽지 못했어요. 카드에서 다음 행동을 고르세요.", "Couldn’t read the photo. Choose a next step in the card.")
        : t("사진을 읽었어요.", "Photo read."), true);
    }
  }
}

function chatPhotoStaff(korean, translation) {
  chatPhotoUi.staff = korean;
  const foreign = state.lang !== "ko";
  dialog(t("직원에게 보여주세요", "Show this to staff"), '<div class="ma-photo-staff">' +
    '<p class="ma-photo-staff-ko" lang="ko" dir="ltr">' + esc(korean) + '</p>' +
    (foreign ? '<p class="ma-photo-roman" lang="ko-Latn" dir="ltr">' + esc(koreanRomanization(korean)) + '</p><p dir="auto">' + esc(translation) + '</p>' : '') +
    '<div class="actions">' + button("chat-photo-staff-play", t("한국어로 듣기", "Play in Korean"), "primary", "sound") +
    button("close", t("닫기", "Close"), "light") + '</div></div>', "photo-staff");
}

function chatPhotoPhrase(row, which) {
  if (which === "order") {
    const rows = chatOrderRows();
    return rows.length ? { korean: chatOrderPhrase(rows), translation: chatOrderTranslation(rows) } : null;
  }
  if (which === "diet") return chatDietQuestion();
  const saved = chatPhotoResult(row.id);
  if (which === "receipt" && saved?.kind === "receipt") {
    const check = chatReceiptCheck(saved);
    return check.issues ? chatReceiptPhrase(check, saved) : null;
  }
  return null;
}

function chatPhotoAction(id) {
  if (id !== "chat-photo" && !id.startsWith("chat-photo-")) return false;
  const [action, key, sub] = id.split("/");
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
    if (chatPhotoActive?.pending) {
      document.getElementById("chat-photo-current")?.focus();
      return true;
    }
    openChatPhoto("", action === "chat-photo-menu" ? "menu" : "");
    return true;
  }
  if (action === "chat-photo-camera") {
    if (!chatPhotoActive?.pending) openChatPhoto(key);
  } else if (action === "chat-photo-file") {
    if (!chatPhotoActive?.pending && !plannerJourney.blockStaleWrite(pair(pages.images))) {
      const mode = chatPhotoActive?.id === key ? chatPhotoActive.mode : chatPhotoDefaultMode();
      chatPhotoPick(false, findTurn(key) ? key : "", mode);
    }
  } else if (action === "chat-photo-send" && chatPhotoActive?.id === key && chatPhotoActive.awaitingApproval) {
    analyzeChatPhoto(chatPhotoActive, true);
  } else if (action === "chat-photo-discard" && chatPhotoActive?.id === key && chatPhotoActive.awaitingApproval) {
    URL.revokeObjectURL(chatPhotoActive.photo);
    Object.assign(chatPhotoActive, { photo: "", awaitingApproval: false, problem: "unsent" });
    chatPhotoRefresh(t("메뉴판을 보내지 않았어요.", "Your menu photo was not sent."), true);
  } else if (action === "chat-photo-retry") {
    if (chatPhotoActive?.id === key && chatPhotoActive.photo) analyzeChatPhoto(chatPhotoActive);
    else openChatPhoto(key);
  } else if (action === "chat-photo-type") {
    if (Object.hasOwn(chatPhotoNames, sub) && chatPhotoProvider(sub) && !chatPhotoActive?.pending) {
      if (chatPhotoActive?.id === key && chatPhotoActive.photo) {
        Object.assign(chatPhotoActive, { mode: sub, editing: true, problem: "" });
        analyzeChatPhoto(chatPhotoActive);
      } else openChatPhoto(key, sub);
    }
  } else if (action === "chat-photo-cancel") {
    if (chatPhotoActive?.pending) {
      stopPhotoRequest(chatPhotoActive);
      chatPhotoActive.problem = "model";
      chatPhotoRefresh(t("분석을 멈췄어요.", "Analysis stopped."), true);
    }
  } else if (action === "chat-photo-staff-play") {
    if (chatPhotoUi.staff) speakKorean(koreanOrderSpeech(chatPhotoUi.staff));
  } else if (action === "chat-photo-diet-edit") {
    chatPhotoUi.dietChoices = chatPhotoUi.dietChoices === key ? "" : key;
    chatPhotoRefresh();
  } else if (action === "chat-photo-allergy") {
    chatPhotoUi.allergyChoices = chatPhotoUi.allergyChoices === key ? "" : key;
    chatPhotoRefresh();
    document.querySelector('[data-action="chat-photo-allergy/' + CSS.escape(key) + '"]')?.focus({ preventScroll: true });
  } else if (action === "chat-photo-diet") {
    const sentence = sub?.startsWith("allergy-") ? Object.hasOwn(chatAllergens, sub.slice(8)) && chatDietSentence("allergy", sub.slice(8))
      : ["halal", "vegetarian", "vegan", "none"].includes(sub) && chatDietSentence(sub);
    if (sentence) {
      chatPhotoUi.dietChoices = "";
      sendTurn(sentence);
    }
  } else if (action === "chat-photo-diet-undo") {
    const row = findTurn(key);
    if (row?.view === "diet" && !row.undone && !plannerJourney.blockStaleWrite(pair(pages.assistant))) {
      const current = state.diet;
      state.diet = row.previousDiet ?? undefined;
      row.undone = true;
      if (!persist()) {
        state.diet = current;
        row.undone = false;
      }
      chatPhotoRefresh(t("식단 설정을 되돌렸어요.", "Diet setting undone."));
    }
  } else if (action === "chat-photo-qty") {
    const order = state.orderItems.find(item => item.id === key);
    if (order && ["minus", "plus"].includes(sub) && !plannerJourney.blockStaleWrite(pair(pages.showcard))) {
      const previous = structuredClone(state.orderItems);
      order.quantity = Math.max(0, Math.min(99, order.quantity + (sub === "plus" ? 1 : -1)));
      if (!order.quantity) state.orderItems = state.orderItems.filter(item => item !== order);
      if (!persist()) state.orderItems = previous;
      const rows = chatOrderRows();
      chatPhotoRefresh(rows.length ? chatOrderTranslation(rows) : t("주문이 비었어요.", "Your order is empty."));
      const same = document.querySelector('[data-action="chat-photo-qty/' + CSS.escape(key) + '/' + sub + '"]') ||
        document.querySelector('[data-photo-kind="order"] .ma-photo-qty button');
      same?.focus({ preventScroll: true });
    }
  } else {
    const row = findTurn(key);
    if (!row || row.kind !== "chat-photo") return true;
    const saved = chatPhotoResult(key);
    if (action === "chat-photo-dish" && saved?.kind === "menu" && saved.result.items[sub]) {
      if (plannerJourney.blockStaleWrite(pair(pages.showcard))) return true;
      const previous = structuredClone(state.orderItems);
      const count = turns().length;
      const item = saved.result.items[sub];
      const quantity = chatOrderSet(item, saved.language, current => current + 1, row.judgeSample === true);
      if (saved.dishIndex !== Number(sub)) saveChatPhotoResult(key, { ...saved, dishIndex: Number(sub) });
      const fresh = !latestChatPhotoRow(other => other.view === "order") ||
        turns().indexOf(latestChatPhotoRow(other => other.view === "order")) < turns().indexOf(row);
      ensureChatOrderCard();
      if (!persist()) {
        state.orderItems = previous;
        turns().splice(count);
        return true;
      }
      const name = menuItemName(item, saved.language) || item.korean;
      chatPhotoRefresh(name + " × " + quantity);
      if (fresh) document.querySelector('[data-photo-kind="order"]')?.scrollIntoView({ block: "nearest" });
      document.querySelector('[data-action="chat-photo-dish/' + CSS.escape(key) + '/' + sub + '"]')?.focus({ preventScroll: true });
    } else if (action === "chat-photo-say" || action === "chat-photo-staff") {
      const phrase = chatPhotoPhrase(row, sub);
      if (!phrase) return true;
      const rows = sub === "order" ? chatOrderRows() : [];
      if (action === "chat-photo-say") playMenuOrder(rows.length === 1 ? chatOrderMenu(rows[0]) : {}, koreanOrderSpeech(phrase.korean));
      else chatPhotoStaff(phrase.korean, phrase.translation);
    } else if (action === "chat-photo-listen" && saved?.kind === "docent") {
      playDocentAudio("", saved.result, () => chatPhotoRefresh());
    } else if (action === "chat-photo-save" && saved?.kind === "receipt") {
      if (Number.isInteger(saved.result.total)) saveChatReceipt(row, saved);
    } else if (action === "chat-photo-unsave" && saved?.kind === "receipt") {
      undoChatReceipt(row, saved);
    } else if (action === "chat-photo-review" && saved?.kind === "receipt") {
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

// Diet statements and spoken quantities are handled by the photo cards before the travel model sees them.
document.addEventListener("change", event => {
  if (event.target.id !== "chat-photo-language" || !languageCodes.includes(event.target.value)) return;
  const active = chatPhotoActive;
  if (!active?.photo || active.pending) return;
  active.language = event.target.value;
  loadLanguage(event.target.value).catch(() => {});
  forgetChatPhotoResult(active.id);
  active.editing = true;
  analyzeChatPhoto(active);
});

document.addEventListener("DOMContentLoaded", () => {
  if (typeof sendTravelRequest !== "function") return;
  const forward = sendTravelRequest;
  sendTravelRequest = async function (q, starter, proposal) {
    if (!starter && !proposal && isChatHome() && chatPhotoMessage(q)) return;
    return forward(q, starter, proposal);
  };
});
