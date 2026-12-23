const COOKIE = "halflog_session";
const DAYS = 90;
const WINDOW = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;
export const MIN_PASSWORD = 12;

const bytes = (s) => new TextEncoder().encode(s);
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function sign(secret, text) {
  const key = await crypto.subtle.importKey("raw", bytes(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, bytes(text)));
}

function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const passwordReady = (env) => (env.ADMIN_PASSWORD ?? "").length >= MIN_PASSWORD;

/** The cookie is signed with the password, so changing the password signs every device out. */
export async function isAdmin(request, env) {
  if (!passwordReady(env)) return false;
  const value = (request.headers.get("cookie") ?? "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d+)\\.([0-9a-f]{64})(?:;|$)`));
  if (!value || Number(value[1]) < Date.now()) return false;
  return same(value[2], await sign(env.ADMIN_PASSWORD, `session:${value[1]}`));
}

/** Returns "ok", "wrong" or "locked". */
export async function checkLogin(request, env, password) {
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  const now = Date.now();
  const [, , count] = await env.DB.batch([
    env.DB.prepare("DELETE FROM login_attempts WHERE at < ?").bind(now - WINDOW),
    env.DB.prepare("INSERT INTO login_attempts (ip, at) VALUES (?, ?)").bind(ip, now),
    env.DB.prepare("SELECT count(*) AS n FROM login_attempts WHERE ip = ?").bind(ip),
  ]);
  if (count.results[0].n > MAX_ATTEMPTS) return "locked";
  const [a, b] = await Promise.all([sign("compare", password), sign("compare", env.ADMIN_PASSWORD)]);
  if (!same(a, b)) return "wrong";
  await env.DB.prepare("DELETE FROM login_attempts WHERE ip = ?").bind(ip).run();
  return "ok";
}

const attributes = (request) => `Path=/; HttpOnly; SameSite=Lax${new URL(request.url).protocol === "https:" ? "; Secure" : ""}`;

export async function sessionCookie(request, env) {
  const until = Date.now() + DAYS * 86400000;
  return `${COOKIE}=${until}.${await sign(env.ADMIN_PASSWORD, `session:${until}`)}; Max-Age=${DAYS * 86400}; ${attributes(request)}`;
}

export const clearCookie = (request) => `${COOKIE}=; Max-Age=0; ${attributes(request)}`;

/** Browsers send Origin on every POST; anything from another site is refused. */
export const sameOrigin = (request) => request.headers.get("origin") === new URL(request.url).origin;
