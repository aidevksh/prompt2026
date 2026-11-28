"use strict";

const voiceSession = {
  phase: "off",
  recognition: null,
  utterance: null,
  timer: 0,
  silence: 0,
  turn: null,
  notifiedPlayback: false,
  audioWaitUntil: 0,
};

function voiceLabel(phase) {
  return {
    off: t("음성 대화 시작", "Start voice conversation"),
    ready: t("이어서 들을 준비 중", "Getting ready to listen"),
    listening: t("듣고 있어요", "Listening"),
    processing: t("답변을 준비하고 있어요", "Preparing a reply"),
    speaking: t("마중이 답변 중", "Majung is speaking"),
  }[phase];
}

function voiceControl() {
  const { phase } = voiceSession;
  const active = phase !== "off";
  const stop = t("음성 대화 종료", "End voice conversation");
  const title = active ? stop : voiceLabel(phase);
  return (
    '<div class="ma-voice-control" data-phase="' +
    phase +
    '">' +
    '<button type="button" class="glyph-btn ma-voice-button" data-action="voice-session" aria-label="' +
    esc(title) +
    '" title="' +
    esc(title) +
    '" aria-pressed="' +
    active +
    '">' +
    icon("mic") +
    '</button><span class="ma-voice-status" role="status"' +
    (active ? "" : " hidden") +
    ">" +
    (active ? esc(voiceLabel(phase)) : "") +
    "</span></div>"
  );
}

function setVoicePhase(phase) {
  voiceSession.phase = phase;
  for (const control of document.querySelectorAll(".ma-voice-control")) {
    const active = phase !== "off";
    const button = control.querySelector("button");
    const label = active
      ? t("음성 대화 종료", "End voice conversation")
      : voiceLabel("off");
    const status = control.querySelector(".ma-voice-status");
    control.dataset.phase = phase;
    button.title = label;
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", String(active));
    status.hidden = !active;
    status.textContent = active ? voiceLabel(phase) : "";
  }
}

function clearVoiceTimer() {
  clearTimeout(voiceSession.timer);
}

function endVoiceRecognition(recognition, abort = false) {
  if (voiceSession.recognition !== recognition) return;
  voiceSession.recognition = null;
  clearVoiceTimer();
  if (abort) {
    try {
      recognition.abort();
    } catch {}
  }
}

function voiceStop(message = "") {
  const { recognition, utterance } = voiceSession;
  setVoicePhase("off");
  voiceSession.turn = null;
  voiceSession.utterance = null;
  voiceSession.audioWaitUntil = 0;
  clearVoiceTimer();
  if (recognition) endVoiceRecognition(recognition, true);
  if (utterance) window.speechSynthesis.cancel();
  if (message && !document.hidden) notify(message);
}

function voiceStopRequested(text) {
  if (voiceSession.phase === "off") return false;
  const command = text.trim().replace(/[,.!?。！？]+$/, "");
  if (
    !/^(?:(?:마중아|majung)[, ]+)?(?:그만\s*들어(?:\s*줘)?|음성(?:\s*대화)?\s*(?:종료|그만)|듣기\s*(?:종료|중지)|마이크\s*꺼(?:\s*줘)?|stop listening|end (?:the )?voice (?:session|conversation)|turn off (?:the )?(?:mic|microphone))$/i.test(
      command,
    )
  )
    return false;
  voiceStop(t("음성 대화를 종료했어요.", "Voice conversation ended."));
  return true;
}

function voiceRetry() {
  voiceSession.silence += 1;
  if (voiceSession.silence > 1) {
    voiceStop(
      t(
        "말소리가 들리지 않아 음성 대화를 종료했어요.",
        "Voice conversation ended after no speech was heard.",
      ),
    );
    return;
  }
  voiceListenSoon(350);
}

function voiceListenSoon(delay = 220) {
  if (voiceSession.phase === "off" || document.hidden) return;
  setVoicePhase("ready");
  clearVoiceTimer();
  voiceSession.timer = setTimeout(startVoiceRecognition, delay);
}

function startVoiceRecognition() {
  if (voiceSession.phase !== "ready" || document.hidden) return;
  const Recognizer = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognizer) {
    voiceStop(
      t(
        "이 브라우저는 음성 인식을 지원하지 않아요. 화면의 버튼을 눌러주세요.",
        "Voice input is unavailable in this browser. Use the buttons on screen.",
      ),
    );
    return;
  }
  if (window.speechSynthesis?.speaking || window.speechSynthesis?.pending) {
    voiceSession.audioWaitUntil ||= Date.now() + 10000;
    if (Date.now() >= voiceSession.audioWaitUntil)
      voiceStop(
        t(
          "음성 재생이 끝난 뒤 마이크를 다시 켜 주세요.",
          "Restart the microphone after audio finishes.",
        ),
      );
    else voiceListenSoon(450);
    return;
  }
  voiceSession.audioWaitUntil = 0;
  const recognition = new Recognizer();
  voiceSession.recognition = recognition;
  recognition.lang = { ko: "ko-KR", en: "en-US" }[state.lang] || state.lang;
  recognition.continuous = false;
  recognition.interimResults = false;
  recognition.onstart = () => {
    if (voiceSession.recognition === recognition) setVoicePhase("listening");
  };
  recognition.onresult = (event) => {
    if (voiceSession.recognition !== recognition) return;
    const result = event.results[event.resultIndex || 0];
    const transcript = result?.[0]?.transcript?.trim().slice(0, 800);
    if (!result?.isFinal || !transcript) return;
    endVoiceRecognition(recognition, true);
    voiceSession.silence = 0;
    if (voiceStopRequested(transcript)) return;
    if (studio.busy) {
      voiceListenSoon();
      return;
    }
    sendTurn(transcript);
  };
  recognition.onerror = ({ error }) => {
    if (voiceSession.recognition !== recognition) return;
    endVoiceRecognition(recognition);
    if (error === "no-speech") voiceRetry();
    else if (["not-allowed", "service-not-allowed"].includes(error))
      voiceStop(
        t(
          "마이크 권한을 확인하거나 문자로 이어가세요.",
          "Check microphone permission or continue with text.",
        ),
      );
    else
      voiceStop(
        t(
          "음성 인식이 중단됐어요. 마이크를 다시 켜거나 문자로 이어가세요.",
          "Speech recognition stopped. Restart the microphone or continue with text.",
        ),
      );
  };
  recognition.onend = () => {
    if (voiceSession.recognition !== recognition) return;
    endVoiceRecognition(recognition);
    voiceRetry();
  };
  try {
    recognition.start();
    if (voiceSession.recognition === recognition)
      voiceSession.timer = setTimeout(() => {
        endVoiceRecognition(recognition, true);
        voiceRetry();
      }, 18000);
  } catch {
    voiceStop(
      t(
        "마이크를 열 수 없어요. 문자로 이어가세요.",
        "Could not start the microphone. Continue with text.",
      ),
    );
  }
}

function voiceBeforeTurn() {
  if (voiceSession.phase === "off") return;
  const { recognition, utterance } = voiceSession;
  setVoicePhase("processing");
  voiceSession.turn = {
    last: turns().at(-1)?.id,
    notice: document.getElementById("notice")?.textContent,
  };
  voiceSession.utterance = null;
  voiceSession.silence = 0;
  clearVoiceTimer();
  if (recognition) endVoiceRecognition(recognition, true);
  if (utterance) window.speechSynthesis.cancel();
}

function voiceFormSummary(row) {
  const form = document.querySelector(
    'form[data-turn="' + CSS.escape(row.id) + '"]',
  );
  const fields = form ? controls(form) : [];
  const details = fields
    .filter(({ value, key }) => value && key !== "locked" && key !== "item")
    .slice(0, 5)
    .map(
      ({ label, value, options, key }) =>
        label +
        " " +
        (options?.find((option) => option.value === value)?.label ??
          (["cost", "limit"].includes(key) ? money(value) : value)),
    );
  const prompt = form?.checkValidity()
    ? t(
        "맞으면 확인, 바꾸고 싶으면 수정 내용을 말해 주세요.",
        "Say confirm to proceed, or tell me what to change.",
      )
    : t("필요한 값을 말해 주세요.", "Tell me the missing information.");
  return [row.text, details.join(", "), prompt].filter(Boolean).join(". ");
}

function voiceSummary(row) {
  if (!row) return "";
  if (row.cancelled) return t("취소했어요.", "Cancelled.");
  if (row.done)
    return [t("저장했어요.", "Saved."), row.receipt].filter(Boolean).join(" ");
  if (row.spoken) return row.spoken;
  if (row.handsFree?.type === "pronounce") return "";
  const text = row.text || "";
  switch (row.kind) {
    case "form":
      return voiceFormSummary(row);
    case "decision":
      return [
        text,
        row.details,
        t("확인 또는 취소라고 말해 주세요.", "Say confirm or cancel."),
      ]
        .filter(Boolean)
        .join(". ");
    case "agenda":
      return [
        text,
        row.rows
          ?.slice(0, 3)
          .map((stop) => stop.time + " " + nameOf(stop))
          .join(", "),
      ]
        .filter(Boolean)
        .join(" ");
    case "nextJourney": {
      const stop = getItem(state.itinerary, row.stopId);
      return stop ? [dateLabel(stop.date), stop.time, nameOf(stop),
        t("경로와 도착 시간대 날씨를 카드에서 확인하세요.", "Use the card to check directions and the weather around arrival.")].join(". ")
        : t("내 일정에서 다음 일정을 확인하세요.", "Open your itinerary to check the next stop.");
    }
    case "budget":
      return (
        t("지출 후 남은 예산은 ", "Budget left after spending is ") +
        money(row.limit - row.spent)
      );
    case "weather": {
      const forecast = row.weatherComparison || defaultForecast;
      if (forecast) {
        const rain = forecast.rows.find(([model, , amount]) => model === "Open-Meteo" && Number.isFinite(amount))?.[2];
        const temperature = t("서울 예보는 ", "The forecast in Seoul is ") + forecast.temp +
          t("도예요.", " degrees Celsius.");
        const precipitation = rain === undefined ? "" : " " +
          t("시간당 예상 강수량은 ", "Estimated hourly precipitation is ") + rain + t("밀리미터예요.", " millimeters.");
        return temperature + precipitation;
      }
      if (row.weatherSample?.status === "ok") {
        return t("서울 도심 예보예요. ", "Central Seoul forecast. ") + weatherSummary(row.weatherSample);
      }
      return t("현재 서울 예보를 확인하지 못했어요.", "I could not check the latest forecast for Seoul.");
    }
    case "places":
    case "saved":
    case "events": {
      const labels = row.ids
        ?.slice(0, 3)
        .map(
          (id, index) => places[id] && index + 1 + ". " + pair(places[id][0]),
        );
      return [text, labels?.filter(Boolean).join(". ")]
        .filter(Boolean)
        .join(" ");
    }
    case "builder":
    case "rescue": {
      const options = row.stops || row.options;
      return [
        text,
        options
          ?.filter((item) => !item.reason && places[item.id])
          .slice(0, 3)
          .map(
            (item, index) =>
              index +
              1 +
              ". " +
              (item.time ? item.time + " " : "") +
              pair(places[item.id][0]),
          )
          .join(". "),
      ]
        .filter(Boolean)
        .join(" ");
    }
    case "menu":
      return [text, row.translation || row.original].filter(Boolean).join(" ");
    case "phrase":
      return [text, expressions[row.index]?.[2]].filter(Boolean).join(" ");
    case "action":
      return [text, row.label].filter(Boolean).join(". ");
    default:
      return text;
  }
}

function voiceSpeak(text, lang) {
  const synthesis = window.speechSynthesis;
  if (!text.trim()) {
    voiceListenSoon();
    return;
  }
  if (!synthesis || !window.SpeechSynthesisUtterance) {
    if (!voiceSession.notifiedPlayback) {
      voiceSession.notifiedPlayback = true;
      notify(
        t(
          "음성 재생을 지원하지 않아 화면에 답변을 보여드려요.",
          "Audio playback is unavailable. Read replies on screen.",
        ),
      );
    }
    voiceListenSoon();
    return;
  }
  const utterance = new SpeechSynthesisUtterance(
    text.replace(/\s+/g, " ").trim().slice(0, 390),
  );
  utterance.lang = { ko: "ko-KR", en: "en-US" }[lang] || lang;
  voiceSession.utterance = utterance;
  setVoicePhase("speaking");
  const finished = () => {
    if (voiceSession.utterance !== utterance) return false;
    voiceSession.utterance = null;
    clearVoiceTimer();
    voiceListenSoon();
    return true;
  };
  const playbackUnavailable = () => {
    if (finished() && !voiceSession.notifiedPlayback) {
      voiceSession.notifiedPlayback = true;
      notify(
        t(
          "음성이 재생되지 않았어요. 화면에서 답변을 확인하세요.",
          "Audio did not play. Read the reply on screen.",
        ),
      );
    }
  };
  utterance.onend = finished;
  utterance.onerror = playbackUnavailable;
  voiceSession.timer = setTimeout(() => {
    playbackUnavailable();
    synthesis.cancel();
  }, 36000);
  try {
    synthesis.speak(utterance);
  } catch {
    playbackUnavailable();
  }
}

function voiceAfterTurn() {
  const pending = voiceSession.turn;
  if (voiceSession.phase !== "processing" || !pending) return;
  const dialog = document.querySelector('dialog[open][data-kind="confirm"]');
  if (dialog) {
    voiceSession.turn = null;
    voiceSpeak(
      [
        dialog.querySelector("h2")?.textContent,
        dialog.querySelector("p")?.textContent,
        t("확인 또는 취소라고 말해 주세요.", "Say confirm or cancel."),
      ]
        .filter(Boolean)
        .join(". "),
      state.lang,
    );
    return;
  }
  const row = turns().at(-1);
  const newReply = row?.role === "assistant" && row.id !== pending.last;
  voiceSession.turn = null;
  const notice = document.getElementById("notice")?.textContent;
  const summary =
    (newReply && voiceSummary(row)) ||
    (notice !== pending.notice ? notice : "") ||
    "";
  const lang = newReply
    ? row.voiceLang || (row.kind === "phrase" ? "ko" : state.lang)
    : state.lang;
  voiceSpeak(summary, lang);
}

document.addEventListener("click", (event) => {
  if (event.target.closest('[data-action="voice-session"]') === null) return;
  if (voiceSession.phase !== "off") {
    voiceStop(t("음성 대화를 종료했어요.", "Voice conversation ended."));
    return;
  }
  if (studio.busy) {
    notify(
      t(
        "답변을 준비 중이에요. 잠시 후 시작해 주세요.",
        "Wait for the current reply before starting voice.",
      ),
    );
    return;
  }
  voiceSession.silence = 0;
  voiceSession.notifiedPlayback = false;
  setVoicePhase("ready");
  startVoiceRecognition();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && voiceSession.phase !== "off") voiceStop();
});
window.addEventListener("pagehide", () => {
  if (voiceSession.phase !== "off") voiceStop();
});
