import * as db from "./db.js";
import { imageType, keep } from "./media.js";

/** The site's picture: `icon` for tabs and beside the name, `touch` on a solid ground for home screens. Null takes it off. */
export async function setIcon(env, files) {
  const before = await db.getSettings(env.DB);
  const values = { icon: "", touch: "" };
  if (files) {
    if (!env.MEDIA) throw new Error("画像の置き場所（R2）がまだつながっていません。");
    for (const name of Object.keys(values))
      if (!files[name] || files[name].byteLength > 2000000 || imageType(files[name])?.[0] !== "png") throw new Error("アイコンを読み込めませんでした。2MBまでのPNGにしてください。");
    for (const name of Object.keys(values)) values[name] = `/media/${await keep(env, files[name])}`;
  }
  await db.setSettings(env.DB, values);
  const old = [before.icon, before.touch].filter(Boolean).map((u) => u.slice(7));
  if (old.length) await env.MEDIA?.delete(old);
  return values;
}
