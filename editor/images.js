const MAX_SIDE = 2000;

/** Redraws photos before upload: smaller, and without the location that phones store inside them. */
export async function prepare(file) {
  if (file.type === "image/gif") return file; // redrawing would drop the animation
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const type = file.type === "image/png" ? "image/png" : "image/jpeg";
  const blob = await new Promise((done) => canvas.toBlob(done, type, 0.85));
  if (!blob) throw new Error("画像を読み込めませんでした。");
  return blob;
}

/** A small square cut from the middle, for the picture page. */
export async function thumbnail(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.min(side, 480);
  const pen = canvas.getContext("2d");
  pen.fillStyle = "#fff"; // JPEG has no transparency
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.8));
}

/** Prepares one picture, stores it, and returns its new address. */
export async function store(file) {
  const data = new FormData();
  data.append("file", await prepare(file), "image");
  const thumb = await thumbnail(file).catch(() => null); // the picture page can manage without it
  if (thumb) data.append("thumb", thumb, "thumb");
  const response = await fetch("/admin/upload", { method: "POST", body: data });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result.url;
}

/** The site's icon twice: cut to a circle, and a full square for home screens, which round it themselves and show no transparency. */
export async function squares(file) {
  const picture = new Image(); // unlike createImageBitmap, takes SVG too
  picture.src = URL.createObjectURL(file);
  await picture.decode();
  const w = picture.naturalWidth || 512, h = picture.naturalHeight || 512, side = Math.min(w, h);
  const draw = (size, inset, ground) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const pen = canvas.getContext("2d");
    if (ground) (pen.fillStyle = ground), pen.fillRect(0, 0, size, size);
    pen.imageSmoothingQuality = "high";
    pen.drawImage(picture, (w - side) / 2, (h - side) / 2, side, side, inset, inset, size - inset * 2, size - inset * 2);
    return canvas;
  };
  const icon = draw(256, 0);
  const seen = icon.getContext("2d");
  const cutOut = [[2, 2], [253, 2], [2, 253], [253, 253]].some(([x, y]) => seen.getImageData(x, y, 1, 1).data[3] < 250);
  const touch = draw(512, cutOut ? 56 : 0, "#fff");
  seen.globalCompositeOperation = "destination-in";
  seen.beginPath();
  seen.arc(128, 128, 128, 0, 7);
  seen.fill();
  URL.revokeObjectURL(picture.src);
  const png = (canvas) => new Promise((done) => canvas.toBlob(done, "image/png"));
  return { icon: await png(icon), touch: await png(touch) };
}
