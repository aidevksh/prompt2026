"use strict";
function wallet() {
  return (
    '<div class="homegrid"><div>' +
    panel(
      t("지출 내역", "Expense history"),
      button("new/expense", t("지출 추가", "Add expense"), "primary", "plus") +
        button("scan/receipt", t("영수증 읽기", "Read a receipt"), "text", "scan") +
        (state.expenses.length
          ? state.expenses
              .map(
                (e) =>
                  '<div class="line"><div><b>' +
                  esc(e.name) +
                  "</b>" + (e.receipt?.date ? "<small>" + esc(e.receipt.date) + "</small>" : "") +
                  "</div><span>" +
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
let receiptPreview = "";
const receiptDraftKey = "majung.receipt-drafts.v1";
const receiptDrafts = Object.create(null);
try {
  Object.assign(receiptDrafts, JSON.parse(sessionStorage.getItem(receiptDraftKey)));
} catch {}

const receiptDraftId = (id = "") => id ? `expense:${id}` : "new";
const getReceiptDraft = (id) => receiptDrafts[receiptDraftId(id)];
const orderRevision = (rows) => rows.length ? JSON.stringify(rows.map(({ id, quantity, unitPrice }) => [id, quantity, unitPrice])) : "";

function setReceiptDraft(draft, id) {
  const key = receiptDraftId(id);
  if (draft) receiptDrafts[key] = draft;
  else delete receiptDrafts[key];
  try {
    sessionStorage.setItem(receiptDraftKey, JSON.stringify(receiptDrafts));
  } catch {}
}

function clearReceiptPreview() {
  if (receiptPreview) {
    URL.revokeObjectURL(receiptPreview);
    announcePhoto("");
  }
  receiptPreview = "";
}

function startReceiptReview(result = {}, photo = "") {
  clearReceiptPreview();
  receiptPreview = photo;
  setReceiptDraft({
    name: result.merchant || "", cost: result.total ?? "", item: "", original: "",
    receipt: {
      date: result.date || "",
      items: result.items || [],
      adjustments: result.adjustments || [],
      orders: structuredClone(state.orderItems),
      orderRevision: orderRevision(state.orderItems),
      needsReview: result.needsReview === true,
    },
  });
  route("expense", { source: "receipt" });
}

const receiptGroups = {
  items: { name: ["품목", "Line item"], fields: ["name", "quantity", "unitPrice", "amount"] },
  adjustments: { name: ["할인·추가 요금", "Discount or fee"], fields: ["name", "amount"] },
  orders: { name: ["주문 품목", "Ordered item"], fields: ["name", "quantity", "unitPrice"] },
};
const receiptKey = (name) => name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const baseReceiptName = (name) => name.normalize("NFKC").replace(
  /(?:\s*\(\s*[1-9]\d?(?:\s*[-–—~∼]\s*[1-9]\d?)?\s*인(?:분|용)?\s*\)|\s+[1-9]\d?(?:\s*[-–—~∼]\s*[1-9]\d?)?\s*인(?:분|용)?)$/u, "",
);
const knownSum = (rows, key) => rows.every((row) => Number.isInteger(row[key]))
  ? rows.reduce((sum, row) => sum + row[key], 0) : null;
const hasReceiptItem = (row) => row.name || [row.quantity, row.unitPrice, row.amount].some(Number.isInteger);

function readReceiptDraft(formElement) {
  const fields = Object.fromEntries(new FormData(formElement));
  const number = (value) => value !== "" && value != null && Number.isInteger(Number(value)) ? Number(value) : null;
  const receipt = { ...ui.receipt.receipt, date: fields["receipt-date"] || "" };
  for (const [group, definition] of Object.entries(receiptGroups)) {
    receipt[group] = receipt[group].map((row, index) => {
      const prefix = `receipt-${group}-${index}-`;
      const result = { ...row };
      for (const key of definition.fields) {
        result[key] = key === "name" ? (fields[prefix + key] || "").trim() : number(fields[prefix + key]);
      }
      if (group === "items") result.orderId = fields[prefix + "orderId"] || "";
      if (group === "orders" && result.name !== row.name) delete result.printedName;
      return result;
    });
  }
  return { ...ui.receipt, name: (fields.name || "").trim(),
    cost: number(fields.cost) ?? "", item: fields.item || "",
    finishOrder: fields["receipt-finish-order"] === "yes", receipt };
}

function reviewedExpense(formElement) {
  const { name, cost, item, receipt } = readReceiptDraft(formElement);
  receipt.items = receipt.items.filter(hasReceiptItem);
  receipt.adjustments = receipt.adjustments.filter((row) => row.name || Number.isInteger(row.amount));
  receipt.orders = receipt.orders.filter((row) => row.name);
  delete receipt.orderRevision;
  receipt.needsReview = false;
  return { name, cost, item, receipt };
}

function receiptComparison(draft) {
  const { items, orders, adjustments } = draft.receipt;
  const charges = items.filter(hasReceiptItem);
  const matches = new Map(orders.map((row) => [row.id, []]));
  const unmatched = [];
  for (const line of charges) {
    const key = receiptKey(line.name);
    const exact = key ? orders.filter((row) => receiptKey(row.name) === key ||
      (typeof row.printedName === "string" && receiptKey(row.printedName) === key)) : [];
    const shortened = key && !exact.length && key === receiptKey(baseReceiptName(line.name))
      ? orders.filter((row) => receiptKey(baseReceiptName(row.name)) === key) : [];
    const id = matches.has(line.orderId) ? line.orderId :
      exact.length === 1 ? exact[0].id : shortened.length === 1 ? shortened[0].id : "";
    if (id) matches.get(id).push(line);
    else unmatched.push(line);
  }
  const rows = orders.filter((row) => row.name).map((order) => {
    const lines = matches.get(order.id);
    const expected = Number.isInteger(order.quantity) && Number.isInteger(order.unitPrice) ? order.quantity * order.unitPrice : null;
    const quantity = lines.length ? knownSum(lines, "quantity") : null;
    const billed = lines.length ? knownSum(lines, "amount") : null;
    const unitDiffers = Number.isInteger(order.unitPrice) && lines.some((row) => Number.isInteger(row.unitPrice) && row.unitPrice !== order.unitPrice);
    const status = !lines.length ? "missing"
      : ((quantity !== null && Number.isInteger(order.quantity) && quantity !== order.quantity) || (expected !== null && billed !== null && expected !== billed) || unitDiffers) ? "different"
      : quantity === null || !Number.isInteger(order.quantity) || expected === null || billed === null ? "unknown" : "matches";
    return { name: order.name, expectedQuantity: order.quantity, quantity, expected, billed, status, unitDiffers };
  });
  const linesTotal = charges.length ? knownSum(charges, "amount") : null;
  const adjustmentsTotal = knownSum(adjustments.filter((row) => row.name || Number.isInteger(row.amount)), "amount");
  const calculated = linesTotal !== null && adjustmentsTotal !== null ? linesTotal + adjustmentsTotal : null;
  const lineDifferences = charges.filter((row) => [row.quantity, row.unitPrice, row.amount].every(Number.isInteger) &&
    row.quantity * row.unitPrice !== row.amount);
  return { rows, unmatched, calculated, lineDifferences, total: Number.isInteger(draft.cost) ? draft.cost : null };
}

function receiptCheckContent(draft, open = false) {
  const { rows, unmatched, calculated, lineDifferences, total } = receiptComparison(draft);
  const shown = (value, currency = false) => value == null ? "–" : currency ? money(value) : String(value);
  const check = {
    missing: t("연결된 청구 품목 없음", "No linked charge"),
    different: t("수량 또는 금액 차이", "Quantity or price differs"),
    unknown: t("수량·가격 확인 필요", "Quantity or price needs checking"),
    matches: t("일치", "Matches"),
  };
  const totalLabel = calculated === null || total === null
    ? t("영수증 자체 합계 확인 필요", "Receipt total needs checking")
    : calculated === total ? t("영수증 자체 합계 일치", "Receipt total matches")
    : t("영수증 자체 합계 차이", "Receipt total differs");
  const differences = rows.filter((row) => ["missing", "different"].includes(row.status)).length + (rows.length ? unmatched.length : 0);
  const unknown = rows.filter((row) => row.status === "unknown").length;
  const counts = new Intl.NumberFormat(state.lang);
  const orderLabel = !rows.length ? t("비교할 주문 기록 없음", "No order to compare")
    : differences ? t("주문 차이 {n}건", "{n} order differences").replace("{n}", counts.format(differences))
    : unknown ? t("주문 확인 필요", "Order needs checking") : t("주문 내역 일치", "Order matches");
  const lineLabel = lineDifferences.length
    ? t("품목 계산 차이 {n}건", "Items with a calculation mismatch · {n}").replace("{n}", counts.format(lineDifferences.length)) : "";
  const lineName = (row) => row.name || t("이름 없는 품목", "Unnamed item");
  return `<h3>${esc(t("주문·결제 확인", "Order and payment check"))}</h3>
    <p class="ma-receipt-summary"><strong>${esc(orderLabel)}</strong>
      <span>${esc(totalLabel)}${calculated === null || total === null ? "" : esc(` · ${money(calculated)} / ${money(total)}`)}</span>
      ${lineLabel ? `<span>${esc(lineLabel)}</span>` : ""}</p>
    <details${open ? " open" : ""}><summary>${esc(t("대조 상세 보기", "View comparison details"))}</summary>
    ${lineDifferences.length ? `<p>${esc(t("수량에 단가를 곱한 값과 금액이 다른 품목", "Lines where quantity × unit price differs from the charged amount"))}</p>
      <ul>${lineDifferences.map((row) => `<li>${esc(lineName(row))} · ${esc(money(row.quantity * row.unitPrice))} / ${esc(money(row.amount))}</li>`).join("")}</ul>` : ""}
    ${rows.length ? `<ul>${rows.map((row) => `<li><b>${esc(row.name)}</b> · ${esc(check[row.status])}
      <small>${esc(t("주문", "Ordered"))} ${esc(shown(row.expectedQuantity))} / ${esc(shown(row.expected, true))} ·
      ${esc(t("영수증", "Receipt"))} ${esc(shown(row.quantity))} / ${esc(shown(row.billed, true))}
      ${row.unitDiffers ? ` · ${esc(t("단가 차이", "Unit price differs"))}` : ""}</small></li>`).join("")}</ul>`
    : `<p>${esc(t("주문 품목을 추가하면 영수증과 비교할 수 있어요.", "Add the dishes you ordered to compare them with the receipt."))}</p>`}
    ${rows.length && unmatched.length ? `<p>${esc(t("주문에 연결되지 않은 청구 품목", "Charges without a linked order item"))}</p>
      <ul>${unmatched.map((row) => `<li>${esc(lineName(row))} · ${esc(shown(row.amount, true))}</li>`).join("")}</ul>` : ""}
    </details>
    ${differences || lineDifferences.length || (calculated !== null && total !== null && calculated !== total) ? receiptStaffCard() : ""}`;
}

function receiptStaffCard() {
  return `<details class="ma-receipt-staff">
    <summary>${esc(t("직원에게 보여주기", "Show this to staff"))}</summary>
    <div class="ma-receipt-staff-copy">
      <strong lang="ko" dir="ltr">주문 내역과 영수증을 같이 확인해 주시겠어요?</strong>
      ${state.lang !== "ko" ? `<p>${esc(t("주문 내역과 영수증을 같이 확인해 주시겠어요?", "Could we check the order and the receipt together?"))}</p>` : ""}
    </div>
  </details>`;
}

function receiptReviewFields(draft) {
  const { receipt } = draft;
  const labels = { name: t("이름", "Name"), quantity: t("수량", "Quantity"), unitPrice: t("단가 (원)", "Unit price (KRW)"), amount: t("금액 (원)", "Amount (KRW)") };
  const groups = Object.entries(receiptGroups).map(([group, definition]) => `<fieldset class="ma-receipt-group">
    <legend>${esc(pair(definition.name))}</legend>
    ${receipt[group].map((row, index) => {
      const prefix = `receipt-${group}-${index}-`;
      return `<div class="ma-receipt-row">${definition.fields.map((key) => field(prefix + key, labels[key], key === "name" ? "text" : "number", row[key] ?? "",
        key === "name" ? 'maxlength="120"' : `inputmode="${group === "adjustments" ? "text" : "numeric"}" step="1" min="${group === "adjustments" ? -99999999 : key === "quantity" ? 1 : 0}" max="${key === "quantity" ? 999 : 99999999}"`)).join("")}
      ${group === "items" && receipt.orders.length ? opts(prefix + "orderId", t("주문 품목 연결", "Link to ordered item"),
        [["", t("이름으로 자동 비교", "Match by name")], ...receipt.orders.map((order, i) => [order.id, order.name || `${t("주문 품목", "Ordered item")} ${i + 1}`])], row.orderId || "") : ""}
      <button type="button" class="chip" data-action="receipt-remove/${group}/${index}" aria-label="${esc(t("삭제", "Remove") + " · " + pair(definition.name) + " " + (index + 1))}">${esc(t("삭제", "Remove"))}</button></div>`;
    }).join("")}
    ${button(`receipt-add/${group}`, t(definition.name[0] + " 추가", "Add " + definition.name[1].toLowerCase()), "chip", "plus")}
  </fieldset>`).join("");
  const photo = !ui.edit && receiptPreview ? `<details class="ma-receipt-photo"><summary>${esc(t("원본 영수증 보기", "View receipt photo"))}</summary>
    <img src="${esc(receiptPreview)}" alt="${esc(t("촬영한 영수증", "Photographed receipt"))}"></details>` : "";
  return field("receipt-date", t("결제 날짜", "Purchase date"), "date", receipt.date) + photo +
    (receipt.needsReview ? note(t("읽기 어려운 부분이 있어요. 빠진 항목이나 금액을 확인해 주세요.", "Some details were unclear. Check for missing items or amounts.")) : "") +
    groups +
    (!ui.edit && receipt.orderRevision && receipt.orderRevision === orderRevision(state.orderItems)
      ? `<label class="ma-receipt-finish"><input type="checkbox" name="receipt-finish-order" value="yes" ${draft.finishOrder ? "checked" : ""}>
        <span>${esc(t("저장하고 이번 주문 마무리", "Save and finish this order"))}</span></label>` : "");
}

function updateReceiptRows(action, group, index) {
  const formElement = shell.querySelector('form[data-form="expense"]');
  if (!formElement || !ui.receipt?.receipt || !Object.hasOwn(receiptGroups, group)) return;
  ui.receipt = readReceiptDraft(formElement);
  const rows = ui.receipt.receipt[group];
  if (action === "receipt-add") {
    rows.push({ id: newRecordId(), name: "", quantity: group === "orders" ? 1 : null, unitPrice: null, amount: null });
    index = rows.length - 1;
  } else if (Number.isInteger(index) && index >= 0 && index < rows.length) {
    rows.splice(index, 1);
  }
  setReceiptDraft(ui.receipt, ui.edit);
  ui.receiptDetails = !!formElement.querySelector("[data-receipt-check] details")?.open;
  render();
  if (action === "receipt-add") shell.querySelector(`[name="receipt-${group}-${index}-name"]`)?.focus();
  else shell.querySelector(`[data-action="receipt-add/${group}"]`)?.focus();
}

document.addEventListener("input", (event) => {
  const formElement = event.target.closest('form[data-form="expense"]');
  const check = formElement?.querySelector("[data-receipt-check]");
  if (!check || !ui.receipt?.receipt) return;
  const previousOrders = ui.receipt.receipt.orders;
  ui.receipt = readReceiptDraft(formElement);
  setReceiptDraft(ui.receipt, ui.edit);
  const changedName = ui.receipt.receipt.orders.some((row, index) => row.name !== previousOrders[index]?.name);
  if (changedName) {
    for (const select of formElement.querySelectorAll('select[name$="-orderId"]')) {
      ui.receipt.receipt.orders.forEach((row, index) => {
        const option = select.options[index + 1];
        if (option) option.textContent = row.name || `${t("주문 품목", "Ordered item")} ${index + 1}`;
      });
    }
  }
  const staffCardOpen = check.querySelector(".ma-receipt-staff")?.open;
  check.innerHTML = receiptCheckContent(ui.receipt, check.querySelector("details").open);
  if (staffCardOpen) check.querySelector(".ma-receipt-staff")?.setAttribute("open", "");
});

function expense() {
  const old = getItem(state.expenses, ui.edit),
    d = ui.receipt || (old?.receipt ? (ui.receipt = structuredClone(old)) : old) || { name: "", cost: "", item: "" };
  return panel(
    d.receipt ? t("영수증 확인", "Review receipt") : t("원화 지출", "Expense in KRW"),
    form(
      "expense",
      (d.receipt ? `<section class="ma-receipt-check" data-receipt-check>${receiptCheckContent(d, ui.receiptDetails)}</section>` : "") +
      field(
        "name",
        d.receipt ? t("가게명", "Merchant") : t("품목·상호", "Item or merchant"),
        "text",
        d.name,
        'required maxlength="100"',
      ) +
        (!d.receipt ? field(
          "original",
          t("영수증 원문 (선택)", "Original receipt item (optional)"),
          "text",
          d.original || "",
          'maxlength="120"',
        ) : "") +
        field(
          "cost",
          t("합계 (원)", "Total (KRW)"),
          "number",
          d.cost,
          'required min="0" max="99999999"',
        ) +
        (d.receipt ? receiptReviewFields(d) : "") +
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
        ? (getReceiptDraft(old.id) ? button("receipt/discard", t("수정 초안 삭제", "Discard changes"), "chip") : "") + button(
            "delete/expense/" + old.id,
            t("지출 삭제", "Delete expense"),
            "danger",
          )
        : ""),
  );
}
const imageDemoDishes = [
  { id: "bibimbap", original: "비빔밥", english: "Bibimbap", price: 11000 },
  { id: "stew", original: "김치찌개", english: "Kimchi stew", price: 9000 },
];
const imageDemo = { step: "intro", dish: null, quantity: 1 };

function resetImageDemo(step = "intro") {
  Object.assign(imageDemo, { step, dish: null, quantity: 1 });
}

function imageDemoReceipt() {
  const { dish, quantity } = imageDemo;
  const billedQuantity = quantity + 1;
  return {
    cost: dish.price * billedQuantity,
    receipt: {
      orders: [{ id: dish.id, name: dish.original, quantity, unitPrice: dish.price }],
      items: [{ name: dish.original, quantity: billedQuantity, unitPrice: dish.price, amount: dish.price * billedQuantity }],
      adjustments: [],
    },
  };
}

function imageDemoButton(action, label, style = "chip") {
  return `<button type="button" class="${style}" data-image-demo="${action}">${esc(label)}</button>`;
}

function imageDemoContent() {
  if (imageDemo.step === "intro") {
    return `<p>${esc(t("예시 메뉴를 고르고, 한국어로 주문한 뒤 영수증이 주문과 맞는지 확인해 보세요.", "Pick a sample dish, order it in Korean, then check the receipt against your order."))}</p>
      ${imageDemoButton("start", ui.imageSample ? t("예시 메뉴 고르기", "Choose a sample dish") : t("예시로 따라가기", "Try the sample"), "primary")}`;
  }
  if (imageDemo.step === "choose") {
    return `<ul class="ma-image-demo-dishes">${imageDemoDishes.map((dish) => `<li>
      <button type="button" class="ma-menu-item" data-image-demo="${dish.id}">
        <span>${esc(t(dish.original, dish.english))}${state.lang !== "ko" ? `<small lang="ko">${esc(dish.original)}</small>` : ""}</span>
        <bdi>${esc(money(dish.price))}</bdi>
      </button></li>`).join("")}</ul>`;
  }
  if (imageDemo.step === "order") {
    const dish = imageDemo.dish;
    return `<div class="ma-image-demo-order">
      <p class="ma-image-demo-phrase" lang="ko" dir="ltr">${esc(menuOrderPhrase({ ...dish, quantity: imageDemo.quantity }))}</p>
      ${state.lang !== "ko" ? `<p>${esc(t("주문 수량", "Quantity") + " " + imageDemo.quantity + " · " + dish.english)}</p>` : ""}
      <div class="ma-image-demo-quantity" role="group" aria-label="${esc(t("주문 수량", "Order quantity"))}">
        ${[1, 2].map((value) => `<button type="button" class="chip" data-image-demo="qty-${value}" aria-pressed="${value === imageDemo.quantity}">${esc(t(value === 1 ? "1개" : "2개", value === 1 ? "1 serving" : "2 servings"))}</button>`).join("")}
      </div>
    </div><div class="actions">
      ${imageDemoButton("compare", t("예시 영수증 대조", "Compare sample receipt"), "primary")}
      ${imageDemoButton("start", t("메뉴 다시 고르기", "Choose another dish"))}
    </div>`;
  }

  const draft = imageDemoReceipt();
  const [row] = receiptComparison(draft).rows;
  const amount = (quantity, value) => esc(t(`${quantity}개`, quantity === 1 ? "1 serving" : `${quantity} servings`) + " · " + money(value));
  return `<div class="ma-image-demo-evidence">
    <div><small>${esc(t("내 주문", "Your order"))}</small><strong>${amount(row.expectedQuantity, row.expected)}</strong></div>
    <div><small>${esc(t("예시 영수증", "Sample receipt"))}</small><strong>${amount(row.quantity, row.billed)}</strong></div>
  </div>
  <p class="ma-image-demo-difference">${esc(t("더 청구된 금액", "Extra charge"))} <bdi>${esc(money(row.billed - row.expected))}</bdi></p>
  <section class="ma-receipt-check">${receiptCheckContent(draft, true)}</section>
  <div class="actions">
    ${imageDemoButton("back", t("주문 다시 보기", "Back to order"))}
    ${imageDemoButton("close", t("예시 끝내기", "Finish sample"))}
  </div>`;
}

function imageOrderDemo() {
  const headings = {
    intro: ["주문·계산 예시 체험", "Try ordering and checking the bill"],
    choose: ["예시 메뉴에서 고르기", "Choose a sample dish"],
    order: ["식당 직원에게 보여줄 문장", "Show your order to staff"],
    compare: ["주문과 영수증 비교", "Compare your order with the receipt"],
  };
  return `<section class="ma-image-demo" aria-labelledby="image-demo-title">
    <div class="ma-image-demo-heading">
      <h2 id="image-demo-title" tabindex="-1">${esc(pair(headings[imageDemo.step]))}</h2>
      ${imageDemo.step === "intro" ? "" : `<small>${esc(t("예시 · 여행 지갑에 저장되지 않아요", "Sample · nothing is saved to your travel wallet"))}</small>`}
    </div>
    ${imageDemoContent()}
    ${imageDemo.step === "choose" ? imageDemoButton("close", t("예시 닫기", "Close sample")) : ""}
  </section>`;
}

document.addEventListener("click", (event) => {
  const action = event.target.closest("[data-image-demo]")?.dataset.imageDemo;
  if (!action || ui.page !== "images") return;
  const dish = imageDemoDishes.find((item) => item.id === action);
  if (action === "start") resetImageDemo("choose");
  else if (dish) Object.assign(imageDemo, { step: "order", dish, quantity: 1 });
  else if (action === "compare" && imageDemo.dish) imageDemo.step = "compare";
  else if (action === "back" && imageDemo.dish) imageDemo.step = "order";
  else if (action === "close") resetImageDemo();
  else if (action === "qty-1" || action === "qty-2") imageDemo.quantity = Number(action.slice(-1));
  else return;
  render();
  const focus = action.startsWith("qty-") ? document.querySelector(`[data-image-demo="${action}"]`)
    : document.getElementById("image-demo-title");
  focus?.focus();
});

function imageTools() {
  if (ui.imageSample) return imageOrderDemo();
  const tools = [
    ["menu", "scan/menu", "cup", t("메뉴판", "Menu"), t("메뉴명을 번역하고 가격을 확인해 한국어로 주문해요.", "Translate dish names, check prices, and order in Korean.")],
    ["receipt", "scan/receipt", "wallet", t("영수증", "Receipt"), t("품목과 총액을 읽고 주문과 비교한 뒤 지출에 기록해요.", "Read the items and total, check your order, and save the expense.")],
    ["docent", "go/docent", "art", pair(pages.docent), t("전시 설명판을 읽고 내 언어로 쉬운 해설을 들어요.", "Read an exhibit label and hear a plain-language guide in your language.")],
  ];
  const cards = tools.map(([mode, action, symbol, name, description]) => `
    <li><button type="button" class="ma-image-tool" data-action="${action}"
      aria-labelledby="image-${mode}-title" aria-describedby="image-${mode}-description">
      <span class="ma-image-tool-icon">${icon(symbol)}</span>
      <span class="ma-image-tool-copy">
        <strong id="image-${mode}-title">${esc(name)}</strong>
        <span id="image-${mode}-description">${esc(description)}</span>
      </span>
    </button></li>`).join("");
  return `<ul class="ma-image-tools">${cards}</ul>${imageOrderDemo()}`;
}

function imageNavigation(current, language = state.lang) {
  const entries = [
    ["menu", "scan/menu", t("메뉴판", "Menu", language)],
    ["receipt", "scan/receipt", t("영수증", "Receipt", language)],
    ["docent", "go/docent", t("도슨트", "Exhibit guide", language)],
  ];
  return `<nav class="ma-feature-nav ma-feature-subnav" aria-label="${esc(t("사진 도구", "Photo tools", language))}">
    ${entries.map(([id, action, label]) =>
      `<button type="button" data-action="${action}"${id === current ? ' aria-current="page"' : ""}>${esc(label)}</button>`).join("")}
  </nav>`;
}

function scan() {
  const menu = ui.scan === "menu";
  return imageNavigation(ui.scan, menu ? menuLanguage() : state.lang) + (menu ? menuScanner() : receiptScanner());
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
  const language = ui.menuOrder && ui.menuTranslationLang ? ui.menuTranslationLang : state.lang;
  const text = (ko, en) => t(ko, en, language);
  const label = ui.menuOrder ? text("한국어 주문 문장", "Korean order phrase") : pair(p);
  return panel(
    text("상대방에게 보여주세요", "Show this to someone"),
    '<div class="showcard' + (ui.menuOrder ? ' ma-menu-order' : '') + '"><small>' +
      esc(label) +
      '</small><h2 lang="ko" dir="ltr"' + (ui.menuOrder ? ' id="menu-order-phrase"' : "") + '>' +
      esc(ui.customPhrase || p[2]) +
      '</h2><p dir="auto" lang="' + esc(ui.menuTranslationLang || state.lang) + '">' +
      esc(ui.customPhrase ? ui.menuTranslation : t(p[2], p[3])) +
      "</p>" +
      (!ui.customPhrase ? "<p>" + esc(p[4]) + "</p>" : "") +
      '</div>' + (ui.menuOrder && ui.customPhrase ? orderQuantityField(text) : "") + '<div class="actions">' +
      button("speak", text("한국어 듣기", "Play Korean"), "primary", "sound") +
      (ui.menuOrder ? button("scan/menu", text("메뉴판으로 돌아가기", "Back to menu"), "light") : "") +
      (ui.customPhrase
        ? button(
            "scan/receipt",
            text("영수증 읽기", "Read a receipt"),
            "chip",
            "scan",
          )
        : "") +
      (ui.menuOrder ? "" : linkPage("phrases", "chip")) +
      "</div>" + (ui.menuOrder && ui.customPhrase ? orderCardActions(text) : ""),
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
  demo: () => sampleDemoChooser(),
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
  images: imageTools,
  docent: () => imageNavigation("docent", docentLanguage()) + docentScreen(),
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
