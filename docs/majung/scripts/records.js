"use strict";
function wallet() {
  return (
    '<div class="homegrid"><div>' +
    panel(
      t("지출 내역", "Expense history"),
      button("new/expense", t("지출 추가", "Add expense"), "primary", "plus") +
        linkPage("scan", "text") +
        (state.expenses.length
          ? state.expenses
              .map(
                (e) =>
                  '<div class="line"><b>' +
                  esc(e.name) +
                  "</b><span>" +
                  money(e.cost) +
                  "</span>" +
                  button("expense/" + e.id, t("수정", "Edit"), "chip") +
                  "</div>",
              )
              .join("")
          : note(
              t(
                "첫 지출을 직접 입력하거나 영수증 예시로 기록해 보세요.",
                "Add your first expense or try the sample receipt.",
              ),
            )),
    ) +
    "</div><aside>" +
    panel(
      t("예상 총액", "Projected total"),
      '<strong class="number">' +
        money(costTotal()) +
        "</strong>" +
        meter() +
        "<p>" +
        t("실제 지출", "Actual spending") +
        " · " +
        money(sum(state.expenses)) +
        "</p><p>" +
        t("예산 한도", "Budget cap") +
        " · " +
        money(state.trip.limit) +
        "</p>" +
        linkPage("trip", "text"),
    ) +
    "</aside></div>"
  );
}
function expense() {
  const old = getItem(state.expenses, ui.edit),
    d = old || ui.receipt || { name: "", cost: "", item: "" };
  return panel(
    t("원화 지출", "Expense in KRW"),
    form(
      "expense",
      field(
        "name",
        t("품목·상호", "Item or merchant"),
        "text",
        d.name,
        'required maxlength="100"',
      ) +
        field(
          "original",
          t("영수증 원문 (선택)", "Original receipt item (optional)"),
          "text",
          d.original || "",
          'maxlength="120"',
        ) +
        field(
          "cost",
          t("합계 (원)", "Total (KRW)"),
          "number",
          d.cost,
          'required min="0" max="99999999"',
        ) +
        opts(
          "item",
          t("예상 비용을 대체할 일정", "Replace estimate for"),
          [
            ["", t("별도 지출", "Separate expense")],
            ...state.itinerary.map((i) => [i.id, nameOf(i)]),
          ],
          d.item,
        ),
      t("지출 저장", "Save expense"),
    ) +
      (old
        ? button(
            "delete/expense/" + old.id,
            t("지출 삭제", "Delete expense"),
            "danger",
          )
        : ""),
  );
}
function scan() {
  const menu = ui.scan === "menu";
  return (
    '<div class="choices">' +
    button("scan/menu", t("메뉴판", "Menu"), menu ? "active" : "", "cup") +
    button(
      "scan/receipt",
      t("영수증", "Receipt"),
      !menu ? "active" : "",
      "wallet",
    ) +
    "</div>" +
    panel(
      t("사진에서 읽기", "Read a photo"),
      '<label class="upload">' +
        icon("scan") +
        t("사진 선택 또는 촬영", "Choose or take a photo") +
        '<input type="file" id="photo" accept="image/*"></label>' +
        (ui.photo
          ? '<img class="preview" alt="' +
            t("선택한 사진", "Selected image") +
            '" src="' +
            esc(ui.photo) +
            '">'
          : "") +
        (ui.photo && (modelReady || nativeOCR)
          ? button(
              "readimage",
              t("사진 글자 읽기", "Read text from photo"),
              "primary",
              "scan",
            )
          : "") +
        (menu
          ? '<details class="ma-menu-input"' +
            (ui.menuText || ui.photo ? " open" : "") +
            "><summary>" +
            t("직접 입력", "Enter manually") +
            "</summary>" +
            form(
              "menu",
              field(
                "original",
                t("메뉴 원문", "Original menu item"),
                "text",
                ui.menuText,
                "required",
              ) +
                field(
                  "translation",
                  t("내 언어로 기록", "In my language"),
                  "text",
                  ui.menuTranslation,
                ),
              t("주문 카드 보기", "Show order card"),
            ) +
            "</details>" +
            (!ui.photo && !ui.menuText
              ? button("samplemenu", t("예시 사용", "Try example"), "chip")
              : "")
          : button(
              "receipt/sample",
              t(
                "예시 영수증 확인 · 국수 2개 18,000원",
                "Review sample receipt · 2 noodle bowls ₩18,000",
              ),
              "light",
              "scan",
            ) +
            button("new/expense", t("직접 입력", "Enter manually"), "chip")),
    )
  );
}
function phrases() {
  return panel(
    t("상황에 맞는 한마디", "Words for the moment"),
    expressions
      .map(
        (p, i) =>
          '<div class="line"><div><small>' +
          esc(pair(p)) +
          '</small><b lang="ko">' +
          esc(p[2]) +
          "</b></div>" +
          button(
            "phrase/" + i,
            t("표현 보기", "Open phrase"),
            "chip",
            "sound",
          ) +
          "</div>",
      )
      .join(""),
  );
}
function showcard() {
  const p = expressions[ui.phrase] || expressions[1];
  return panel(
    t("상대방에게 보여주세요", "Show this to someone"),
    '<div class="showcard"><small>' +
      esc(pair(p)) +
      '</small><h2 lang="ko">' +
      esc(ui.customPhrase || p[2]) +
      "</h2><p>" +
      esc(ui.customPhrase ? ui.menuTranslation : t(p[2], p[3])) +
      "</p>" +
      (!ui.customPhrase ? "<p>" + esc(p[4]) + "</p>" : "") +
      '</div><div class="actions">' +
      button("speak", t("한국어 듣기", "Play Korean"), "primary", "sound") +
      (ui.customPhrase
        ? button(
            "scan/receipt",
            t("영수증 읽기", "Read a receipt"),
            "chip",
            "scan",
          )
        : "") +
      linkPage("phrases", "chip") +
      "</div>",
  );
}
function tcard() {
  const items = [
    [
      t("구매처 확인", "Find a seller"),
      t(
        "공항 매표소 또는 편의점에서 교통카드를 요청하세요.",
        "Ask for a transit card at an airport ticket desk or convenience store.",
      ),
    ],
    [
      t("충전", "Top up"),
      t(
        "충전할 원화를 준비한 뒤 영수증과 잔액을 확인하세요.",
        "Prepare Korean won and check the balance after topping up.",
      ),
    ],
    [
      t("승·하차 태그", "Tap on and off"),
      t(
        "버스 승하차, 지하철 입출구에서 카드를 태그하세요.",
        "Tap on and off buses and at subway gates.",
      ),
    ],
    [
      t("출국 전 잔액 처리", "Check refund options"),
      t(
        "마지막 이동 뒤 상품별 한도·수수료를 확인하세요.",
        "After your last ride, check product limits and fees.",
      ),
    ],
  ];
  return panel(
    t("티머니 사용 순서", "Using Tmoney"),
    items
      .map(
        ([s, d], i) =>
          '<div class="line"><div><b>' +
          esc(s) +
          "</b><p>" +
          esc(d) +
          "</p></div>" +
          button(
            "tick/" + i,
            state.cardDone.includes(i)
              ? t("완료 취소", "Uncheck")
              : t("완료 표시", "Mark done"),
            "chip",
            state.cardDone.includes(i) ? "check" : "plus",
          ) +
          "</div>",
      )
      .join("") +
      external(
        "tmoney",
        "https://eng.tmoney.co.kr/aeb/biz/bridge/foreignTravel.dev",
        t("발행사 안내", "Issuer guide"),
      ),
  );
}
const sampleReview = {
  id: "sample",
  place: "palace",
  country: "JP",
  age: "60+",
  stars: 4,
  text: [
    "앉아서 쉴 곳을 먼저 확인하니 관람이 편했어요.",
    "Finding a place to sit first made the visit easier.",
  ],
};
function community() {
  const rows = [
    ...state.reviews,
    { ...sampleReview, text: pair(sampleReview.text) },
  ].filter(
    (r) =>
      (!ui.country || r.country === ui.country) &&
      (!ui.age || r.age === ui.age),
  );
  return panel(
    t("여행자 후기", "Traveler reviews"),
    '<div class="actions">' +
      button("new/review", t("후기 쓰기", "Write a review"), "primary", "pen") +
      linkPage("saved", "chip") +
      "</div>" +
      form(
        "filter",
        opts("country", t("국가", "Country"), countryOpts(true), ui.country) +
          opts("age", t("연령대", "Age group"), ageOpts(true), ui.age),
        t("필터 적용", "Apply filters"),
      ) +
      "<h3>" +
      rows.length +
      t("개 후기", " reviews") +
      (rows.length
        ? " · ★ " +
          (rows.reduce((s, r) => s + Number(r.stars), 0) / rows.length).toFixed(
            1,
          )
        : "") +
      "</h3>" +
      rows
        .map(
          (r) =>
            '<article class="review"><small>' +
            esc(
              r.id === "sample"
                ? t("예시 후기", "Sample review")
                : t("내 기기에 저장한 후기", "Review saved on this device"),
            ) +
            " · " +
            esc(r.country || "—") +
            " · " +
            esc(r.age || "—") +
            "</small><h3>" +
            esc(pair(places[r.place][0])) +
            " · ★ " +
            esc(r.stars) +
            "</h3><p>" +
            esc(r.text) +
            '</p><div class="actions">' +
            button(
              "save/" + r.place,
              state.saved.includes(r.place)
                ? t("찜 해제", "Unsave")
                : t("이 장소 찜", "Save place"),
              "chip",
              "heart",
            ) +
            (r.id !== "sample"
              ? button("review/" + r.id, t("후기 수정", "Edit review"), "chip")
              : "") +
            "</div></article>",
        )
        .join(""),
  );
}
function regionOptions() {
  const names = new Intl.DisplayNames([state.lang], { type: "region" });
  return "AR AT AU AZ BD BE BG BR CA CH CN CO CZ DE DK DZ EE EG ES FI FR GB GE GR HK HR HU ID IE IL IN IR IS IT JP KE KR LK LT LV MA MX MY NG NL NO NZ PE PH PK PL PT RO RS RU SA SE SG SI SK TH TR TW UA US UY VN ZA"
    .split(" ")
    .map((k) => [k, names.of(k)])
    .sort((a, b) => a[1].localeCompare(b[1], state.lang))
    .concat([["OTHER", t("기타", "Other")]]);
}
function countryOpts(all) {
  return [
    [
      "",
      all
        ? t("전체 국가", "All countries")
        : t("선택 안 함", "Prefer not to say"),
    ],
    ...regionOptions(),
  ];
}
function ageOpts(all) {
  return [
    [
      "",
      all ? t("전체 연령", "All ages") : t("선택 안 함", "Prefer not to say"),
    ],
    ...["18–29", "30–44", "45–59", "60+"].map((k) => [k, k]),
  ];
}
function review() {
  const d = getItem(state.reviews, ui.edit) || {
    place: ui.place || "palace",
    stars: 5,
  };
  return panel(
    t("방문한 장소", "Your visit"),
    form(
      "review",
      opts(
        "place",
        t("장소", "Place"),
        Object.entries(places).map(([k, v]) => [k, pair(v[0])]),
        d.place,
      ) +
        opts(
          "stars",
          t("평점", "Rating"),
          [5, 4, 3, 2, 1].map((n) => [n, "★ " + n + "/5"]),
          d.stars,
        ) +
        field(
          "text",
          t("나의 경험", "Your experience"),
          "text",
          d.text,
          'required maxlength="800"',
        ) +
        opts(
          "country",
          t("국가 (선택)", "Country (optional)"),
          countryOpts(false),
          d.country || "",
        ) +
        opts(
          "age",
          t("연령대 (선택)", "Age (optional)"),
          ageOpts(false),
          d.age || "",
        ),
      t("기기 내 후기에 저장", "Save local review"),
    ) +
      (d.id
        ? button(
            "delete/review/" + d.id,
            t("후기 삭제", "Delete review"),
            "danger",
          )
        : ""),
  );
}
function airportDeparture({ target, minutes, buffer }) {
  const [h, m] = target.split(":").map(Number);
  const n = h * 60 + m - minutes - buffer;
  return { time: asClock((n + 1440) % 1440), previousDay: n < 0 };
}
function depart() {
  const reply = ui.page === "depart" && ui.edit && findTurn(ui.edit);
  let values = (reply?.action === "go/depart" && reply.calculation) ||
    { target: state.departTarget, minutes: state.travelMinutes, buffer: state.extraMinutes };
  if (reply?.kind === "airport-targets") {
    const target = new URLSearchParams(location.hash.split("?")[1]).get("target");
    if (!reply.targets.includes(target)) return panel(pair(pages.depart), renderReply(reply));
    values = { target, minutes: reply.minutes, buffer: reply.buffer };
  }
  const departure = airportDeparture(values);
  return panel(
    t("출발 시각 계산", "Calculate departure"),
    '<strong class="number">' +
      (departure.previousDay ? t("전날 ", "Previous day ") : "") +
      departure.time +
      "</strong><p>" +
      t(
        "공항 도착 목표에서 이동과 짐 찾는 시간을 뺀 결과예요.",
        "Airport arrival target minus transit and luggage time.",
      ) +
      "</p>" +
      form(
        "depart",
        field(
          "target",
          t("공항 도착 목표 (현지)", "Airport arrival target (local)"),
          "time",
          values.target,
          "required",
        ) +
          field(
            "minutes",
            t("이동 시간 (분)", "Travel time (min)"),
            "number",
            values.minutes,
            'min="1" max="900" required',
          ) +
          field(
            "buffer",
            t("짐 찾기·여유 (분)", "Luggage & buffer (min)"),
            "number",
            values.buffer,
            'min="0" max="300" required',
          ),
        t("출발 시각 계산", "Calculate departure"),
      ) +
      '<div class="actions">' +
      linkPage("transit", "chip") +
      linkPage("card", "chip") +
      linkPage("trip", "chip") +
      "</div>",
  );
}
function journal() {
  return panel(
    t("나의 서울 여행", "My Seoul trip"),
    '<strong class="number">' +
      money(sum(state.expenses)) +
      "</strong><small>" +
      t("기록한 실제 지출", "Recorded spending") +
      "</small><p>" +
      state.itinerary.length +
      t("개 일정 · ", " itinerary stops · ") +
      state.reviews.length +
      t("개 후기", " reviews") +
      "</p>" +
      timeline(ordered()) +
      '<div class="actions">' +
      button(
        "new/review",
        t("방문 후기 남기기", "Review a visit"),
        "primary",
        "pen",
      ) +
      linkPage("wallet", "chip") +
      "</div>",
  );
}
const themeModes = {
  system: ["시스템", "System"],
  light: ["라이트", "Light"],
  dark: ["다크", "Dark"],
};
function appearanceOptions() {
  return `
    <fieldset class="ma-appearance">
      <legend>${esc(t("화면 모드", "Appearance"))}</legend>
      <div class="ma-appearance-options">
        ${Object.entries(themeModes).map(([mode, label]) => `
          <label>
            <input type="radio" name="theme-mode" value="${mode}" ${state.themeMode === mode ? "checked" : ""}>
            <span>${esc(pair(label))}</span>
          </label>`).join("")}
      </div>
    </fieldset>`;
}
function settings() {
  return panel(
    t("나에게 맞는 화면", "Make it yours"),
    appearanceOptions() +
      languageField() +
      '<div class="line"><b>' +
      t("여행 비서", "Travel assistant") +
      "</b><span>" +
      (modelReady
        ? t("로컬 LLM 연결됨", "Local LLM connected")
        : t("기기 내 명령 모드", "On-device command mode")) +
      "</span></div>" +
      [
        ["large", t("큰 글씨", "Larger text")],
        ["contrast", t("고대비", "High contrast")],
        ["stepfree", t("계단 회피 선호", "Prefer step-free travel")],
      ]
        .map(
          ([k, l]) =>
            '<div class="line"><b>' +
            l +
            "</b>" +
            button(
              "toggle/" + k,
              state[k]
                ? t("켜짐 · 끄기", "On · Turn off")
                : t("꺼짐 · 켜기", "Off · Turn on"),
              "chip",
            ) +
            "</div>",
        )
        .join("") +
      note(
        t(
          "마이크 없이도 모든 작업을 문자나 버튼으로 할 수 있어요.",
          "Every task also supports text and buttons.",
        ),
      ),
  );
}
const screens = {
  home: () => (turns().length ? threadView() : intro()),
  plan,
  explore: () => discover(false),
  saved: () => discover(true),
  place: () => detailsPage(),
  entry: itemForm,
  trip,
  transit: transportView,
  weather: () => weatherPage(),
  rescue,
  wallet,
  expense,
  scan,
  phrases,
  showcard,
  card: tcard,
  community,
  review,
  depart,
  journal,
  settings,
};
