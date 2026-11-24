"use strict";
let sharedReviews = [],
  feedState = "",
  loadingFeed = false;
function sharedPane() {
  if (location.protocol === "file:") return "";
  const filtered = sharedReviews.filter(
    (r) =>
      (!ui.country || r.country === ui.country) &&
      (!ui.age || r.age === ui.age),
  );
  const filteredSmall = (ui.country || ui.age) && filtered.length < 5;
  const rows = filteredSmall ? sharedReviews : filtered;
  const total = rows.length
    ? "★ " +
      (rows.reduce((s, r) => s + r.stars, 0) / rows.length).toFixed(1) +
      " · " +
      rows.length
    : "0";
  return panel(
    t("공유 후기", "Community reviews"),
    button("refreshreviews", t("새로고침", "Refresh"), "chip") +
      " " +
      pill(total) +
      (feedState ? note(feedState) : "") +
      (filteredSmall
        ? note(
            t(
              "표본이 적어 전체 후기를 표시합니다.",
              "Small sample. Showing all reviews.",
            ),
          )
        : "") +
      rows
        .map(
          (r) =>
            '<article class="review"><h3>' +
            esc(places[r.place] ? pair(places[r.place][0]) : r.place) +
            " · ★ " +
            r.stars +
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
            (r.mine
              ? button("unpublish/" + r.id, t("게시 취소", "Unpublish"), "chip")
              : "") +
            "</div></article>",
        )
        .join("") +
      state.reviews
        .filter((r) => !livePlaces[r.place])
        .map(
          (r) =>
            '<div class="line"><b>' +
            esc(r.text) +
            "</b>" +
            button(
              "publish/" + r.id,
              r.sharedId
                ? t("게시 내용 갱신", "Update published review")
                : t("커뮤니티에 게시", "Publish review"),
              "chip",
            ) +
            "</div>",
        )
        .join(""),
  );
}
async function refreshReviews() {
  if (loadingFeed) return;
  loadingFeed = true;
  try {
    const r = await fetch("/api/reviews", {
      cache: "no-store",
      signal: AbortSignal.timeout(7000),
    });
    if (!r.ok) throw Error();
    sharedReviews = (await r.json()).reviews;
    feedState = "";
  } catch {
    feedState = t("네트워크 연결을 확인하세요", "Network unavailable");
  } finally {
    loadingFeed = false;
    if (ui.page === "community") render();
  }
}
async function writeShared(row, remove) {
  try {
    const body = remove
      ? { id: row.id, remove: true }
      : {
          id: row.sharedId,
          place: row.place,
          text: row.text,
          stars: row.stars,
          country: row.country,
          age: row.age,
        };
    const res = await fetch("/api/reviews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw Error();
    const data = await res.json();
    if (remove)
      state.reviews.forEach((r) => {
        if (r.sharedId === row.id) delete r.sharedId;
      });
    else row.sharedId = data.id;
    persist();
    await refreshReviews();
    notify(t("저장했어요.", "Saved."));
    return true;
  } catch {
    notify(
      t("저장할 수 없습니다. 다시 시도하세요.", "Could not save. Try again."),
    );
    return false;
  }
}
screens.community = () => community() + sharedPane();
