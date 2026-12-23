export const MAX_UPLOAD = 10 * 1024 * 1024;
export const thumbKey = (key) => `${key.slice(0, 36)}.thumb`;

/** Trusts the file's own bytes, not the name or type the browser sent. */
export function imageType(data) {
  const b = new Uint8Array(data, 0, Math.min(12, data.byteLength));
  const text = (from, to) => String.fromCharCode(...b.slice(from, to));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ["jpg", "image/jpeg"];
  if (text(1, 4) === "PNG" && b[0] === 0x89) return ["png", "image/png"];
  if (/^GIF8[79]a$/.test(text(0, 6))) return ["gif", "image/gif"];
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return ["webp", "image/webp"];
  return null;
}

/** Takes the hidden details (place, camera, time) out of a JPEG, keeping only which way up it goes. */
export function withoutDetails(data) {
  const b = new Uint8Array(data);
  const view = new DataView(data);
  if (view.getUint16(0) !== 0xffd8) return b;
  const parts = [b.subarray(0, 2)];
  let turn = 1;
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff && b[i + 1] !== 0xda) {
    const end = i + 2 + view.getUint16(i + 2);
    if (end > b.length) return b;
    const kind = b[i + 1];
    if (kind === 0xe1) turn = orientation(view, i + 4, end) ?? turn;
    // Everything stays except EXIF/XMP, Photoshop notes and comments.
    if (![0xe1, 0xed, 0xfe].includes(kind)) parts.push(b.subarray(i, end));
    i = end;
  }
  if (turn > 1) parts.splice(1, 0, new Uint8Array([0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, turn, 0, 0, 0, 0, 0, 0]));
  parts.push(b.subarray(i));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) out.set(p, at), (at += p.length);
  return out;
}

function orientation(view, start, end) {
  if (end - start < 14 || view.getUint32(start) !== 0x45786966) return null;
  const tiff = start + 6;
  const little = view.getUint16(tiff) === 0x4949;
  const list = tiff + view.getUint32(tiff + 4, little);
  if (list + 2 > end) return null;
  for (let n = view.getUint16(list, little), p = list + 2; n > 0 && p + 12 <= end; n--, p += 12)
    if (view.getUint16(p, little) === 0x0112) {
      const v = view.getUint16(p + 8, little);
      return v >= 1 && v <= 8 ? v : null;
    }
  return null;
}

/** Stores a picture and returns its key, or null when it is not one we show. */
export async function keep(env, data) {
  const type = data.byteLength > 12 && imageType(data);
  if (!type) return null;
  const key = `${crypto.randomUUID()}.${type[0]}`;
  await env.MEDIA.put(key, type[0] === "jpg" ? withoutDetails(data) : data, { httpMetadata: { contentType: type[1] } });
  return key;
}

/** Copies a PDF or ZIP from the web, to be downloaded under its own name. Returns its address, or null. */
export async function copyFile(env, url, name) {
  const response = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (compatible; halflog)" } }).catch(() => null);
  if (!response?.ok) return null;
  const data = await response.arrayBuffer();
  const start = new TextDecoder("latin1").decode(data.slice(0, 4));
  const type = start === "%PDF" ? ["pdf", "application/pdf"] : start === "PK\x03\x04" ? ["zip", "application/zip"] : null;
  if (!type || data.byteLength > MAX_UPLOAD) return null;
  const key = `${crypto.randomUUID()}.${type[0]}`;
  await env.MEDIA.put(key, data, { httpMetadata: { contentType: type[1], contentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(name)}` } });
  return `/media/${key}`;
}

/** Copies a picture from the web. Throws an Error whose message can be shown. */
export async function copy(env, url) {
  if (!env.MEDIA) throw new Error("画像の置き場所（R2）がつながっていません。");
  if (!/^https?:\/\//i.test(url)) throw new Error("画像のURLは https:// から始めてください。");
  const response = await fetch(url, { headers: { "user-agent": "halflog" } }).catch(() => null);
  if (!response?.ok) throw new Error(`画像を読み込めませんでした（${response?.status ?? "接続エラー"}）。`);
  if (Number(response.headers.get("content-length")) > MAX_UPLOAD) throw new Error("画像は10MBまでです。");
  const data = await response.arrayBuffer();
  if (data.byteLength > MAX_UPLOAD) throw new Error("画像は10MBまでです。");
  const key = await keep(env, data);
  if (!key) throw new Error("使える画像はJPEG、PNG、WebP、GIFです。");
  return `/media/${key}`;
}
