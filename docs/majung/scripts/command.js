"use strict";

const commandPages = [
  "home",
  "explore",
  "mytrip",
  "plan",
  "wallet",
  "saved",
  "trip",
  "map",
  "transit",
  "card",
  "weather",
  "scan",
  "phrases",
  "access",
  "rescue",
  "builder",
  "depart",
  "journal",
  "community",
  "settings",
  "entry",
  "expense",
  "review",
];
const commandSuggestions = [
  ["trip", "plan", "explore", "builder"],
  ["transit", "card", "map", "phrases"],
  ["explore", "plan", "weather", "scan"],
  ["depart", "transit", "plan", "wallet"],
  ["journal", "wallet", "saved", "community"],
];
function commandPage(key) {
  const page = pages[key];
  return {
    label: pair(page),
    glyph: page[2],
    fields: [...page.slice(0, 2), aliases[key] || ""],
    action: "go/" + key,
  };
}

function commandText(text) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
}

function commandRank(row, query) {
  const names = [row.label, ...row.fields].map(commandText);
  if (names.includes(query)) return 3;
  if (names.some((name) => name.startsWith(query))) return 2;
  const joined = names.join(" ");
  const wordsMatch = query.split(" ").every((word) => joined.includes(word));
  const compact = query.replaceAll(" ", "");
  const compactMatch = names.some((name) =>
    name.replaceAll(" ", "").includes(compact),
  );
  return wordsMatch || compactMatch ? 1 : 0;
}

function commandMatches(rows, query, limit) {
  if (!query) return [];
  return rows
    .map((row) => ({ row, rank: commandRank(row, query) }))
    .filter(({ rank }) => rank > 0)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit)
    .map(({ row }) => row);
}

function commandResults(term) {
  if (!term)
    return [
      [
        t("지금 필요한 도구", "Suggested tools"),
        (commandSuggestions[state.stage] || commandSuggestions[2]).map(
          commandPage,
        ),
      ],
    ];

  const query = commandText(term),
    tools = commandMatches(commandPages.map(commandPage), query, 6),
    destinations = Object.keys({ ...directory, ...listings }).map((key) => {
      const [names, area, , , , glyph] = places[key];
      return {
        label: pair(names),
        detail: pair(area),
        glyph,
        fields: [
          ...names,
          ...area,
          directory[key]?.address || "",
          listings[key]?.venue || "",
        ],
        action: "place/" + key,
      };
    }),
    nearby = commandMatches(destinations, query, 4);

  return [
    [t("여행 도구", "Travel tools"), tools],
    [t("장소", "Places"), nearby],
    [
      "",
      studio.busy
        ? []
        : [
            {
              label: t("마중에게 묻기", "Ask Majung"),
              detail: term,
              glyph: "spark",
              ask: term,
            },
          ],
    ],
  ].filter(([, rows]) => rows.length);
}

function openCommand() {
  const active = layer.querySelector("dialog[open]");
  if (active) {
    if (active.dataset.kind === "command") closeDialog();
    return;
  }

  const placeholder = t(
    "장소와 여행 도구 검색",
    "Search places and travel tools",
  );
  dialog(
    t("빠른 검색", "Search"),
    '<form class="ma-command-form" autocomplete="off"><label class="ma-command-field">' +
      icon("search") +
      '<input type="search" role="combobox" id="ma-command-input" dir="auto" maxlength="160" spellcheck="false" aria-autocomplete="list" aria-expanded="true" aria-controls="ma-command-results" aria-label="' +
      esc(placeholder) +
      '" placeholder="' +
      esc(placeholder) +
      '"></label></form>' +
      '<div id="ma-command-results" class="ma-command-results" role="listbox" aria-label="' +
      esc(t("검색 결과", "Search results")) +
      '"></div>' +
      '<p class="ma-command-empty" role="status" hidden></p>' +
      '<div class="ma-command-hint"><span><kbd>↑</kbd> <kbd>↓</kbd> ' +
      esc(t("이동", "Move")) +
      "</span><span><kbd>↵</kbd> " +
      esc(t("열기", "Open")) +
      "</span></div>",
    "command",
  );

  const modal = layer.querySelector('dialog[data-kind="command"]'),
    input = modal.querySelector("#ma-command-input"),
    results = modal.querySelector("#ma-command-results"),
    empty = modal.querySelector(".ma-command-empty");
  let rows = [],
    selected = 0;

  function select(index, scroll = false) {
    const options = results.querySelectorAll('[role="option"]');
    options[selected]?.setAttribute("aria-selected", "false");
    selected = index;
    const next = options[selected];
    if (!next) {
      input.removeAttribute("aria-activedescendant");
      return;
    }
    next.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", next.id);
    if (scroll) next.scrollIntoView({ block: "nearest" });
  }

  function update() {
    const groups = commandResults(input.value.trim());
    rows = groups.flatMap(([, items]) => items);
    let index = 0;
    results.innerHTML = groups
      .map(
        ([title, items]) =>
          '<div role="group" class="ma-command-group"' +
          (title ? ' aria-label="' + esc(title) + '"' : "") +
          ">" +
          (title ? '<p aria-hidden="true">' + esc(title) + "</p>" : "") +
          items
            .map(
              ({ label, glyph, detail }) =>
                '<div class="ma-command-option" role="option" aria-selected="false" id="ma-command-option-' +
                index++ +
                '"><span class="ma-command-icon">' +
                icon(glyph) +
                '</span><span class="ma-command-option-copy"><b>' +
                esc(label) +
                "</b>" +
                (detail ? "<small>" + esc(detail) + "</small>" : "") +
                '</span><span aria-hidden="true" class="ma-command-arrow">' +
                icon("arrow") +
                "</span></div>",
            )
            .join("") +
          "</div>",
      )
      .join("");
    empty.hidden = rows.length > 0;
    empty.textContent = rows.length
      ? ""
      : t("검색 결과가 없어요.", "No results found.");
    input.setAttribute("aria-expanded", String(rows.length > 0));
    results.scrollTop = 0;
    select(0);
  }

  function choose(index) {
    const row = rows[index];
    if (!row || (row.ask && studio.busy)) return;
    closeDialog();
    if (row.ask) sendTurn(row.ask);
    else dispatch(row.action);
  }

  input.addEventListener("input", update);
  input.addEventListener("keydown", (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeDialog();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      choose(selected);
      return;
    }
    const direction = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!direction || !rows.length) return;
    event.preventDefault();
    select((selected + direction + rows.length) % rows.length, true);
  });
  modal.querySelector("form").addEventListener("submit", (event) => {
    event.preventDefault();
    choose(selected);
  });
  results.addEventListener("click", (event) => {
    const option = event.target.closest('[role="option"]');
    if (option) choose(Number(option.id.slice("ma-command-option-".length)));
  });
  update();
  input.focus();
}

function openAttachments() {
  dialog(
    t("사진 첨부", "Photo"),
    '<div class="ma-attach-options">' +
      [
        [
          "menu",
          "cup",
          t("메뉴판 읽기", "Read a menu"),
          t("메뉴 원문과 번역", "Original text and translation"),
        ],
        [
          "receipt",
          "scan",
          t("영수증 읽기", "Read a receipt"),
          t("가게 이름과 결제 금액", "Merchant and total"),
        ],
      ]
        .map(
          ([mode, glyph, label, detail]) =>
            '<label class="ma-attach-option"><span class="ma-command-icon">' +
            icon(glyph) +
            '</span><span class="ma-command-option-copy"><b>' +
            esc(label) +
            "</b><small>" +
            esc(detail) +
            "</small></span>" +
            icon("plus") +
            '<input type="file" accept="image/*" data-chat-photo="' +
            mode +
            '" aria-label="' +
            esc(label) +
            '"' +
            (studio.busy ? " disabled" : "") +
            "></label>",
        )
        .join("") +
      "</div>",
    "attachments",
  );
}

function openTools() {
  const featuredTools = [
    [
      "builder",
      t(
        "찜한 장소를 방문 순서로 묶어요.",
        "Turn saved places into an itinerary.",
      ),
    ],
    [
      "card",
      t(
        "교통카드 구매부터 사용까지 확인해요.",
        "Get a transit card and learn how to use it.",
      ),
    ],
    [
      "weather",
      t(
        "서울의 시간대별 기온과 강수량을 확인해요.",
        "Check hourly temperatures and rain in Seoul.",
      ),
    ],
    [
      "depart",
      t(
        "공항 도착 목표에 맞춰 숙소 출발 시간을 계산해요.",
        "Calculate when to leave your hotel for the airport.",
      ),
    ],
    [
      "journal",
      t(
        "방문한 곳과 지출을 한 번에 돌아봐요.",
        "Review your stops and spending together.",
      ),
    ],
  ];
  const [feature, description] = featuredTools[state.stage] || featuredTools[2],
    groups = [
      [
        t("출발 전과 도착", "Before you go & arrival"),
        ["trip", "card", "transit", "builder"],
      ],
      [
        t("여행 중", "During your stay"),
        ["map", "access", "weather", "rescue", "plan", "saved"],
      ],
      [
        t("말하기와 결제", "Speaking & spending"),
        ["phrases", "scan", "wallet"],
      ],
      [
        t("출국과 귀국 후", "Departure & after the trip"),
        ["depart", "journal", "community"],
      ],
    ];

  dialog(
    t("여행 도구", "Travel tools"),
    '<button type="button" data-action="go/' +
      feature +
      '" class="ma-featured-tool">' +
      '<span class="ma-command-icon">' +
      icon(pages[feature][2]) +
      '</span><span class="ma-command-option-copy"><b>' +
      esc(pair(pages[feature])) +
      "</b><small>" +
      esc(description) +
      "</small></span>" +
      icon("arrow") +
      "</button>" +
      button(
        "travel-context/open",
        t("상황별 질문·한국어", "Suggested questions & Korean"),
        "ma-recommendations-shortcut",
        "spark",
      ) +
      '<div class="ma-control-groups">' +
      groups
        .map(
          ([title, keys]) =>
            "<section><h3>" +
            esc(title) +
            "</h3>" +
            keys
              .filter((key) => key !== feature)
              .map((key) => linkPage(key, "ma-control-link"))
              .join("") +
            "</section>",
        )
        .join("") +
      "</div>" +
      linkPage("settings", "ma-tool-settings"),
    "tools",
  );
}

document.addEventListener("click", (event) => {
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (action === "ma-search") openCommand();
  if (action === "ma-attach") openAttachments();
  const modal = event.target;
  if (
    !modal.matches(
      'dialog[data-kind="command"], dialog[data-kind="attachments"], dialog[data-kind="tools"], dialog[data-kind="travel-context"]',
    )
  )
    return;
  const { left, right, top, bottom } = modal.getBoundingClientRect();
  if (
    event.clientX < left ||
    event.clientX > right ||
    event.clientY < top ||
    event.clientY > bottom
  )
    closeDialog();
});

document.addEventListener("keydown", (event) => {
  if (
    event.key.toLowerCase() !== "k" ||
    !(event.metaKey || event.ctrlKey) ||
    event.altKey ||
    event.shiftKey ||
    event.repeat
  )
    return;
  event.preventDefault();
  openCommand();
});
