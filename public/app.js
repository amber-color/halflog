// Loaded only for the signed-in author. Posting text works without it; this adds images.
const MAX_SIDE = 2000;

/** Redraws photos before upload: smaller, and without the location that phones store inside them. */
async function prepare(file) {
  if (file.type === "image/gif") return file; // redrawing would drop the animation
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const type = file.type === "image/png" ? "image/png" : "image/jpeg";
  const blob = await new Promise((done) => canvas.toBlob(done, type, 0.85));
  if (!blob) throw new Error("画像を読み込めませんでした。");
  return blob;
}

for (const form of document.querySelectorAll(".editor")) {
  const area = form.elements.body;
  const input = form.querySelector("input[type=file]");
  const status = form.querySelector(".status");
  const buttons = form.querySelectorAll("button");
  let changed = false;

  async function add(files) {
    buttons.forEach((b) => (b.disabled = true));
    status.textContent = "画像を送っています…";
    try {
      for (const file of files) {
        const data = new FormData();
        data.append("file", await prepare(file), "image");
        const response = await fetch("/admin/upload", { method: "POST", body: data });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        const before = area.value.slice(0, area.selectionStart);
        const gap = before && !before.endsWith("\n") ? "\n" : "";
        area.setRangeText(`${gap}![](${result.url})\n`, area.selectionStart, area.selectionEnd, "end");
        changed = true;
      }
      status.textContent = "画像を入れました。";
    } catch (e) {
      status.textContent = e instanceof TypeError ? "画像を送れませんでした。通信を確認してください。" : e.message || "画像を読み込めませんでした。";
    }
    buttons.forEach((b) => (b.disabled = false));
    input.value = "";
  }

  input.addEventListener("change", () => input.files.length && add([...input.files]));
  area.addEventListener("paste", (e) => {
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (files.length) {
      e.preventDefault();
      add(files);
    }
  });
  form.addEventListener("input", () => (changed = true));
  form.addEventListener("submit", () => (changed = false));
  addEventListener("beforeunload", (e) => changed && e.preventDefault());
}

for (const form of document.querySelectorAll("form[data-confirm]"))
  form.addEventListener("submit", (e) => confirm(form.dataset.confirm) || e.preventDefault());
