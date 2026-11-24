"use strict";

let captureChatConfirmation;
const chatDecisionTasks = new Map();

const approved = (q) =>
  /^(확인(?:해\s*줘)?|응[, ]*저장해\s*줘|네[, ]*저장해\s*줘|(?:그대로\s*)?저장(?:해\s*줘)?|진행해\s*줘|confirm|save|yes,? save it|go ahead)[.!?]*$/i.test(
    q,
  );
const declined = (q) =>
  /^(취소(?:해\s*줘)?|그건\s*취소|아니[, ]*취소|하지\s*마|cancel|never mind|discard)[.!?]*$/i.test(
    q,
  );
const approvalHint = () =>
  t(
    "“확인” 또는 “취소”라고 말하거나 입력하세요.",
    "Say or type “confirm” or “cancel”.",
  );

function activeProposal() {
  const answer = [...turns()].reverse().find((row) => row.role === "assistant");
  const row = answer?.retryOf ? findTurn(answer.retryOf) : answer;
  return row && !row.done && !row.cancelled ? row : null;
}

function decisionSnapshot() {
  return JSON.stringify([
    state.trip,
    state.stage,
    state.itinerary,
    state.expenses,
    state.saved,
    state.reviews,
    state.lastRoute,
    ui.delay,
  ]);
}

function captureDecision(work) {
  let task;
  const previous = captureChatConfirmation;
  captureChatConfirmation = (next) => {
    task = next;
  };
  try {
    work();
  } finally {
    captureChatConfirmation = previous;
  }
  if (!task) return null;
  const token = crypto.randomUUID();
  chatDecisionTasks.set(token, { run: task.run, snapshot: decisionSnapshot() });
  if (chatDecisionTasks.size > 12)
    chatDecisionTasks.delete(chatDecisionTasks.keys().next().value);
  return { kind: "decision", token, text: task.title, details: task.details };
}

function decisionForAction(action) {
  if (/^(publish|unpublish)\//.test(action) && location.protocol === "file:")
    return {
      kind: "text",
      text: t(
        "후기 공유는 마중 서버에서 열 때 사용할 수 있어요. 이 기기의 후기는 계속 볼 수 있어요.",
        "Open Majung from its local server to share a review. Device reviews are still available.",
      ),
    };
  return captureDecision(() => dispatch(action, persist));
}

function builderDecision(row) {
  const stops = buildCandidate(row.day, row.start);
  if (JSON.stringify(stops) !== JSON.stringify(row.stops)) return null;
  return captureDecision(() => confirmCandidate(stops, persist));
}

async function resolveDecision(row) {
  const task = chatDecisionTasks.get(row.token);
  chatDecisionTasks.delete(row.token);
  if (!task || task.snapshot !== decisionSnapshot()) {
    row.cancelled = true;
    return {
      kind: "text",
      text: t(
        "이 제안은 만료됐거나 여행 정보가 바뀌었어요. 다시 요청해 주세요.",
        "This proposal expired or the trip changed. Ask again.",
      ),
    };
  }
  const count = turns().length;
  try {
    if ((await task.run()) === false)
      throw new Error("Could not apply decision");
    row.done = true;
    if (turns().length !== count) return null;
    return {
      kind: "text",
      text: t(
        "확인하신 내용을 적용했어요.",
        "I applied the change you confirmed.",
      ),
    };
  } catch {
    row.cancelled = true;
    return {
      kind: "text",
      text: t(
        "요청을 적용하지 못했어요. 현재 기록을 확인한 뒤 다시 요청해 주세요.",
        "The change could not be applied. Check the current record before trying again.",
      ),
    };
  }
}

function renderDecision(row) {
  if (!chatDecisionTasks.has(row.token))
    return note(
      t("이 제안을 다시 요청해 주세요.", "Ask for this proposal again."),
    );
  return (
    '<div class="ma-response-card ma-decision"><h3>' +
    esc(row.text) +
    "</h3><p>" +
    esc(row.details) +
    "</p><small>" +
    esc(approvalHint()) +
    '</small><div class="ma-confirm-actions">' +
    button("chat/decision/" + row.id, t("확인", "Confirm"), "primary") +
    button("chat/decline/" + row.id, t("취소", "Cancel"), "ma-link") +
    "</div></div>"
  );
}

function rescueSelection(q, row) {
  if (
    row?.kind !== "rescue" ||
    !/(?:선택|바꿔|변경|대안|갈래|choose|option|instead)/i.test(q)
  )
    return null;
  const index = /(?:첫\s*(?:번째|째|안)|1\s*번|first)/i.test(q)
    ? 0
    : /(?:두\s*(?:번째|째)|2\s*번|second)/i.test(q)
      ? 1
      : -1;
  const choice =
    row.options[index] ||
    row.options.find((option) => translatedMatch(q, places[option.id][0]));
  if (!choice) return null;
  if (JSON.stringify(rescueContext().target) !== row.target)
    return {
      kind: "text",
      text: t(
        "일정이 바뀌었어요. 대안을 다시 찾아 주세요.",
        "The itinerary changed. Ask for alternatives again.",
      ),
    };
  return decisionForAction("apply/" + choice.id);
}

function explicitRecordDecision(q) {
  if (/일정.*되돌|이전 일정.*복원|undo (?:the )?(?:route|replan)/i.test(q))
    return state.lastRoute
      ? decisionForAction("undoRoute")
      : {
          kind: "text",
          text: t(
            "되돌릴 일정 변경을 찾지 못했어요.",
            "There is no saved itinerary change to undo.",
          ),
        };
  const remove = /삭제|지워|delete|remove/i.test(q);
  const unpublish = /게시\s*(?:취소|내려)|unpublish/i.test(q);
  const publish = !unpublish && /후기.*(?:게시|공유)|publish.*review/i.test(q);
  if (!remove && !publish && !unpublish) return null;

  const collection =
    publish || unpublish || /후기|리뷰|review/i.test(q)
      ? "review"
      : /지출|결제|expense|payment/i.test(q)
        ? "expense"
        : /일정|방문|stop|itinerary/i.test(q)
          ? "item"
          : "";
  if (!collection) return null;
  const rows = {
    item: state.itinerary,
    expense: state.expenses,
    review: state.reviews,
  }[collection];
  const named = rows.filter((r) =>
    translatedMatch(q, [r.text || r.name || nameOf(r)]),
  );
  const latest = /방금|마지막|최근|latest|last/i.test(q);
  const candidates = named.length ? named : latest ? rows.slice(-1) : rows;
  if (candidates.length !== 1)
    return {
      kind: "text",
      text: candidates.length
        ? t(
            "어느 기록인지 이름을 말해 주세요.",
            "Tell me which record by name.",
          )
        : t("해당 기록을 찾지 못했어요.", "I could not find that record."),
    };
  const row = candidates[0];
  if (unpublish && !row.sharedId)
    return {
      kind: "text",
      text: t(
        "이 후기는 이 기기에만 저장되어 있어요.",
        "This review is stored only on this device.",
      ),
    };
  return decisionForAction(
    publish
      ? "publish/" + row.id
      : unpublish
        ? "unpublish/" + row.sharedId
        : "delete/" + collection + "/" + row.id,
  );
}

function explicitExternalReply(q, choices) {
  if (!/열어|띄워|링크|open|link/i.test(q)) return null;
  const keys = /구글\s*지도|지도에서|google maps/i.test(q)
    ? ["directions", "map", "journey-directions"]
    : /운영사|판매처|operator|seller/i.test(q)
      ? ["operator"]
      : /공식\s*(?:홈페이지|사이트|출처)|official (?:site|source)/i.test(q)
        ? ["venue", "provider"]
        : [];
  const link = keys
    .map((key) => choices.find((choice) => choice.id === "external/" + key))
    .find(Boolean);
  return link ? replyForOffer(link, {}, "", {}) : null;
}
