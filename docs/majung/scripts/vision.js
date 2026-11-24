"use strict";
async function extractPhoto(blob, mode) {
  if (blob.size > 4000000) {
    throw new Error(
      t("4MB 이하 사진을 선택하세요.", "Choose a photo under 4 MB."),
    );
  }
  const image = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result.split(",")[1]);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
  const res = await fetch("/api/vision", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image, mode, lang: state.lang }),
    signal: AbortSignal.timeout(45000),
  });
  if (!res.ok) throw Error();
  const result = await res.json();
  if (!result.original && !result.translation) throw Error();
  return result;
}

async function readImage() {
  if (!(modelReady || nativeOCR) || !ui.photo) return;
  const source = ui.photo,
    mode = ui.scan;
  try {
    const blob = await (await fetch(source)).blob();
    notify(t("사진을 읽고 있어요.", "Reading the photo…"));
    const result = await extractPhoto(blob, mode);
    if (ui.page !== "scan" || ui.photo !== source || ui.scan !== mode) return;
    if (mode === "menu") {
      ui.menuText = result.original || "";
      ui.menuTranslation = result.translation || "";
      render();
    } else {
      ui.receipt = {
        original: result.original || "",
        name: result.translation || result.original,
        cost: Number.isFinite(result.amount) ? result.amount : "",
        item: "",
      };
      route("expense", { source: "photo" });
    }
    notify(
      t(
        "읽은 내용을 확인하고 고쳐 주세요.",
        "Check and correct the extracted details.",
      ),
    );
  } catch {
    notify(
      t(
        "사진을 읽지 못했어요. 직접 입력하거나 이미지 지원 모델을 확인하세요.",
        "Could not read the image. Enter details or check the vision model.",
      ),
    );
  }
}
