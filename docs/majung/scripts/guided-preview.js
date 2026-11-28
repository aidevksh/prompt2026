"use strict";

const guidedTravelDemo = new URLSearchParams(location.search).get("demo") === "guided-travel";
if (guidedTravelDemo || new URLSearchParams(location.search).get("judge") === "market") {
  const sampleDate = "2026-11-26";
  const origin = [37.55462, 126.97064];
  const destination = [37.57013, 126.99961];
  const dishes = [
    { key: "bindaetteok", name: "빈대떡", translated: "Mung bean pancake", price: 5000, phrase: "빈대떡 한 장 주세요." },
    { key: "gimbap", name: "김밥", translated: "Seaweed rice roll", price: 4000, phrase: "김밥 한 줄 주세요." },
    { key: "tteokbokki", name: "떡볶이", translated: "Spicy rice cakes", price: 5000, phrase: "떡볶이 일 인분 주세요." },
  ];
  const sampleTime = (time) => `${sampleDate}T${time}:00+09:00`;
  const sampleRoute = (minutes, walkMinutes, arrival, ride, approach) => ({
    minutes, walkMinutes, transfers: 0, timed: true, origin, destination,
    departure: sampleTime("14:20"), arrival: sampleTime(arrival), rides: [ride],
    steps: [{ mode: "walk", ...approach }, { mode: "ride", rideIndex: 0 },
      { mode: "walk", minutes: walkMinutes - approach.minutes }],
  });
  let orderAudio;

  globalThis.majungTravelExample = {
    origin,
    stationMap: "https://www.google.com/maps/embed?pb=!1m4!3m2!1m1!2zMzfCsDMzJzE2LjYiTiAxMjbCsDU4JzE0LjMiRQ!5e0!3m2!1sko!2skr!4v1795703483168!5m2!1sko!2skr",
    clock: () => ({ date: sampleDate, time: "14:20" }),
    itinerary: () => [{ id: "market-trip", place: "market", name: "", date: sampleDate, time: "15:00", cost: 0 }],
    routes(from, to) {
      if (![origin.join(","), "서울역", "Seoul Station"].includes(from) ||
          ![...places.market[0], "광장시장"].includes(to)) return { status: "no_route" };
      return { status: "ok", routes: [
        sampleRoute(21, 9, "14:41", {
          vehicle: "SUBWAY", line: "1", from: "Seoul Station", fromKorean: "서울역",
          to: "Jongno 5-ga", toKorean: "종로5가역", stopCount: 4, stopSource: "seoul_subway",
          intermediateStops: [
            { name: "시청", englishName: "City Hall" }, { name: "종각", englishName: "Jonggak" },
            { name: "종로3가", englishName: "Jongno 3-ga" },
          ],
        }, { minutes: 3, instructions: [
          t("광장을 건너 서울역 건물 쪽으로 가세요.", "Cross the plaza toward the Seoul Station building."),
          t("‘지하철 1호선’ 표지판을 따라 타는 곳으로 가세요.", "Follow the signs for Subway Line 1 (지하철 1호선)."),
        ] }),
        sampleRoute(26, 4, "14:46", {
          vehicle: "BUS", line: "150", from: "Seoul Station Bus Center", fromKorean: "서울역버스환승센터.강우규의거터",
          to: "Gwangjang Market", toKorean: "종로5가역.광장시장", stopCount: 7, stopSource: "seoul_bus",
          intermediateStops: ["북창동.소공동주민센터건너", "청계광장.광화문역5번출구", "종로1가.종각역",
            "종로2가", "종로3가역.탑골공원", "종로4가.종묘"].map(name => ({ name })),
        }, { minutes: 1, instructions: [
          t("서울역 광장에서 ‘버스 환승센터’ 표지판을 따라가세요.", "Follow the bus transfer center signs from Seoul Station Plaza."),
          t("환승센터에서 버스를 타는 정류장을 찾으세요.", "Find the boarding stop inside the transfer center."),
        ] }),
      ] };
    },
    forecast(target) {
      return { status: "ok", source: "sample", at: `${target.at.slice(0, 13)}:00`,
        temperature: 14, condition: "rain", rainChance: 80, rainMm: 1 };
    },
    menu(language) {
      return { language, items: dishes.map(({ name, translated, price }) => ({
        original: name, korean: name, translated: language === "ko" ? name : translated, price, priceBasis: "item",
      })) };
    },
    orderPhrase(menu, quantity) {
      return quantity === 1 && dishes.find((dish) => dish.name === menu.original)?.phrase;
    },
    playOrder(phrase, fallback) {
      const dish = dishes.find((item) => item.phrase === phrase);
      if (!dish) return false;
      this.stopOrder();
      window.speechSynthesis?.cancel();
      const audio = new Audio(`../majung-demo/audio/${dish.key}.wav`);
      orderAudio = audio;
      audio.play().catch(() => {
        if (orderAudio === audio) fallback(phrase);
      });
      return true;
    },
    stopOrder() {
      orderAudio?.pause();
      orderAudio = null;
    },
  };
  if (guidedTravelDemo) globalThis.majungGuidedPreview = globalThis.majungTravelExample;
}
