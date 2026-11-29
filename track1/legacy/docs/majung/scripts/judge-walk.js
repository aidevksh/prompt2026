"use strict";

const judgeQuery = new URLSearchParams(location.search);
if (judgeQuery.get("judge") === "market" && !judgeQuery.has("demo")) {
  const stages = ["next", "rain", "ride", "market", "done"];
  const example = () => globalThis.majungTravelExample;

  function stage() {
    return stages.includes(state.judgeStage) ? state.judgeStage : "next";
  }

  function routes() {
    return example().routes(example().origin.join(","), "광장시장").routes;
  }

  function heading(title, detail) {
    return '<h1 id="judge-step-title" tabindex="-1">' + esc(title) + '</h1><p>' + esc(detail) + '</p>';
  }

  function stopNames(ride, key) {
    const name = transitStopName(ride, key);
    const korean = ride[key + "Korean"];
    return transitStop("", name, null, null, korean, { nameLang: name === korean ? "ko" : "en" });
  }

  function routeChoice(route, lessWalking) {
    const name = lessWalking ? t("덜 걷는 길", "Less walking") : t("빠른 길", "Fastest");
    const line = lessWalking ? t("버스 150", "Bus 150") : t("지하철 1호선", "Subway Line 1");
    const mins = t("분", " min");
    const walking = t("도보 " + route.walkMinutes + "분", route.walkMinutes + " min walk");
    return '<button type="button" class="ma-judge-choice" data-action="judge-route/' +
      (lessWalking ? "dry" : "fast") + '">' + icon(lessWalking ? "bus" : "train") +
      '<span><strong>' + esc(name) + '</strong><small>' +
      esc(line + " · " + walking) +
      '</small></span><b>' + esc(route.minutes + mins) + '</b></button>';
  }

  function steps() {
    const current = stage();
    if (current === "next") {
      const stop = state.itinerary.find(item => item.id === "market-trip") || example().itinerary()[0];
      return heading(t("다음 일정은 " + nameOf(stop) + "이에요", nameOf(stop) + " is next"),
        t("지금 서울역이에요. " + stop.time + "에 시장에서 점심을 먹어요.", "You’re at Seoul Station. Lunch at the market is at " + stop.time + ".")) +
        '<img class="ma-judge-place" src="assets/photos/market.webp" alt="">' +
        button("judge-directions", t("길 안내 받기", "Get directions"), "primary", "route");
    }
    if (current === "rain") {
      const [fast, dry] = routes();
      const forecast = example().forecast({ at: example().clock().date + "T15:00" });
      return heading(t("도착할 때 비가 올 수 있어요", "Rain is likely when you arrive"),
        t("강수 확률 " + forecast.rainChance + "%. 버스를 타면 " + (fast.walkMinutes - dry.walkMinutes) + "분 덜 걸어요.",
          forecast.rainChance + "% chance of rain. The bus saves " + (fast.walkMinutes - dry.walkMinutes) + " minutes of walking.")) +
        routeChoice(dry, true) + routeChoice(fast, false);
    }
    if (current === "ride") {
      const dry = state.judgeRoute === "dry";
      const route = routes()[dry ? 1 : 0];
      const ride = route.rides[0];
      const approach = route.steps[0];
      const walk = t("타는 곳까지 도보 {n}분.", "{n} min walk to the boarding point.")
        .replace("{n}", new Intl.NumberFormat(state.lang).format(approach.minutes));
      return heading(dry ? t("150번 버스를 타세요", "Take bus 150") : t("지하철 1호선을 타세요", "Take Subway Line 1"),
        walk + " " + approach.instructions[0]) +
        '<dl class="ma-judge-stops"><div><dt>' + esc(t("타는 곳", "Board at")) + '</dt><dd>' + stopNames(ride, "from") +
        '</dd></div><div><dt>' + esc(t("내리는 곳", "Get off at")) + '</dt><dd>' + stopNames(ride, "to") + '</dd></div></dl>' +
        button("judge-arrive", t("시장 도착 체험", "Simulate arrival"), "primary", "pin") +
        button("judge-directions", t("다른 길 보기", "Compare routes"), "light");
    }
    if (current === "market") {
      return heading(t("광장시장에 도착했어요", "You’ve arrived at Gwangjang Market"),
        t("메뉴를 고르면 한국어 주문 문장을 보고 들을 수 있어요.", "Pick a dish to see and hear your order in Korean.")) +
        chatPhotoShortcut(true) +
        button("judge-sample", t("예시 메뉴로 주문 연습", "Practice with a sample menu"), "light");
    }
    return heading(t("광장시장 여행을 마쳤어요", "Your market visit is complete"),
      t("서울역에서 시장까지 이동하고 한국어 주문 문장을 확인했어요.", "You traveled from Seoul Station to the market and checked your Korean order.")) +
      button("judge-restart", t("다시 체험하기", "Try again"), "primary");
  }

  function hasOrder() {
    return turns().some(row => {
      if (row.kind !== "chat-photo") return false;
      const saved = chatPhotoResult(row.id);
      return saved?.kind === "menu" && !!saved.result.items[saved.dishIndex];
    });
  }

  function view() {
    const current = stage();
    const title = t("광장시장 3분 체험", "3-minute market visit");
    const number = Math.min(stages.indexOf(current) + 1, 4);
    const marker = current === "done" ? t("체험 완료", "Visit complete") : number + " / 4";
    return '<div class="ma-chat-content ma-judge"><section class="ma-judge-card" aria-labelledby="judge-step-title" data-judge-step="' + current +
      '"><div class="ma-judge-meta"><span>' + esc(title) + '</span><span>' + esc(marker) + '</span></div>' + steps() +
      '<small class="ma-judge-source">' + esc(t("위치·날씨·경로는 체험용 예시입니다.", "Location, weather and routes are simulated.")) +
      '</small></section>' + (current === "market" && turns().length ? threadView() : "") +
      (current === "market" && hasOrder() ? button("judge-finish", t("체험 마치기", "Finish visit"), "primary ma-judge-finish") : "") +
      '</div>';
  }

  function toolbar() {
    const normal = new URL(location.href);
    normal.searchParams.delete("judge");
    normal.hash = "home";
    return '<div class="ma-toolbar ma-judge-toolbar">' + button("judge-restart", t("처음부터", "Restart"), "light") +
      '<a href="' + esc(normal.href) + '">' + esc(t("체험 나가기", "Exit tour")) + '</a></div>';
  }

  function advance(next) {
    state.judgeStage = next;
    persist();
    render();
    document.getElementById("judge-step-title")?.focus();
  }

  function action(id) {
    const current = stage();
    if (id === "judge-restart") {
      chatPhotoLeave();
      example().stopOrder();
      window.speechSynthesis?.cancel();
      for (const row of turns().filter(row => row.kind === "chat-photo")) {
        chatPhotoResults.delete(row.id);
        try { sessionStorage.removeItem("majung.chat-photo." + row.id); } catch {}
      }
      state.conversation = [];
      delete state.judgeRoute;
      delete state.lastMenu;
      state.orderItems = [];
      advance("next");
    } else if (id === "judge-directions" && (current === "next" || current === "ride")) {
      advance("rain");
    } else if (["judge-route/dry", "judge-route/fast"].includes(id) && current === "rain") {
      state.judgeRoute = id.split("/")[1];
      advance("ride");
    } else if (id === "judge-arrive" && current === "ride") {
      advance("market");
    } else if (id === "judge-sample" && current === "market") {
      // Practice is an explicit choice. It never reads or substitutes for an uploaded photo.
      chatPhotoLeave();
      let row = turns().find(item => item.judgeSample && chatPhotoResult(item.id));
      if (!row) {
        turn("user", "text", { text: t("예시 메뉴로 주문을 연습할게요.", "I’ll practice ordering from the sample menu.") });
        row = turn("assistant", "chat-photo", { judgeSample: true });
        const language = state.lang === "ko" ? "ko" : "en";
        saveChatPhotoResult(row.id, { kind: "menu", language, result: example().menu(language) });
        persist();
      }
      studio.follow = true;
      render();
      document.querySelector('[data-action="chat-photo-dish/' + CSS.escape(row.id) + '/0"]')?.focus();
    } else if (id === "judge-finish" && current === "market" && hasOrder()) {
      advance("done");
    } else if (id === "judge-finish-card" && current === "market" && layer.querySelector('dialog[data-kind="quick-order"][open]')) {
      closeDialog(false);
      advance("done");
    }
    return true;
  }

  globalThis.majungJudgeWalk = { view, toolbar, action };
}
