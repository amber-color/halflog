// The posts as groups of dots in space. One finger turns it, two zoom and move it.
// Tap a post to open it; tap a hashtag to go closer, and again to open its page. Plain canvas, no library.
// Round dots are words; square ones hold a picture, which appears once they are close.
// A search colours the posts it finds and turns the figure from one to the next.
(async () => {
  const stage = document.querySelector(".graph");
  const canvas = stage?.querySelector("canvas");
  const response = canvas && (await fetch("/graph.json").catch(() => null));
  if (!response?.ok) return;
  const data = await response.json();
  const pen = canvas.getContext("2d");
  const still = matchMedia("(prefers-reduced-motion: reduce)"); // skips the zooming animations; the slow turn stays
  const clamp = (n, low, high) => Math.min(Math.max(n, low), high);

  // --- Layout. Posts that share the same set of hashtags form a cluster: around the hashtag when it is only one,
  // in between when there are several. Clusters and hashtags are balls joined by springs that may not overlap.
  const nodes = data.nodes.map((n) => ({ ...n, shown: 0, wide: 0, big: 0, open: 0, hit: null, here: 1, near: new Set(), hubs: [] }));
  const edges = data.edges.map(([a, b, kind]) => ({ a: nodes[a], b: nodes[b], kind }));
  for (const { a, b, kind } of edges) {
    if (kind !== "time") a.near.add(b), b.near.add(a);
    if (kind === "tag") a.hubs.push(b);
  }
  const balls = [];
  const ballOf = new Map();
  const spread = (i, count, twist) => {
    const y = count === 1 ? 0 : 1 - (2 * (i + 0.5)) / count;
    const r = Math.sqrt(1 - y * y);
    return [r * Math.cos(twist), y, r * Math.sin(twist)];
  };
  const tags = nodes.filter((n) => n.kind === "tag").sort((a, b) => b.near.size - a.near.size);
  tags.forEach((n, i) => {
    const ball = { members: [], hub: n, ties: [], at: spread(i, tags.length, i * 2.39996).map((v) => v * 70) };
    n.ball = ball;
    n.off = [0, 0, 0];
    ballOf.set(n, ball);
    balls.push(ball);
  });
  const mixes = new Map();
  for (const n of nodes) {
    if (n.kind === "tag") continue;
    let ball = n.hubs.length === 1 ? ballOf.get(n.hubs[0]) : null;
    if (!ball) {
      const key = n.hubs.map((h) => nodes.indexOf(h)).sort((a, b) => a - b).join();
      ball = mixes.get(key);
      if (!ball) {
        const ties = n.hubs.map((h) => ballOf.get(h));
        const nudge = spread(mixes.size, 40, mixes.size * 2.39996);
        ball = { members: [], hub: null, ties, at: nudge.map((v, k) => v * (ties.length ? 8 : 90) + ties.reduce((s, t) => s + t.at[k], 0) / (ties.length || 1)) };
        mixes.set(key, ball);
        balls.push(ball);
      }
    }
    n.ball = ball;
    ball.members.push(n);
  }
  for (const ball of balls) {
    const count = ball.members.length;
    const size = ball.hub ? Math.max(12, 6.4 * Math.sqrt(count)) : count > 1 ? 5 * Math.sqrt(count) : 0;
    ball.radius = ball.hub ? (count ? size * 1.1 + 3 : 7) : size + 3;
    let around = 0;
    ball.members.forEach((n, i) => {
      const y = count === 1 ? 0 : 1 - (2 * (i + 0.5)) / count;
      // Spread evenly; a chain instead winds down the ball so neighbours stay neighbours.
      around += ball.hub || ball.ties.length ? 2.39996 : 3.6 / Math.sqrt(count) / Math.max(Math.sqrt(1 - y * y), 0.25);
      const far = size * (ball.hub ? 0.82 + 0.28 * ((i * 0.618) % 1) : ball.ties.length ? 0.55 + 0.45 * ((i * 0.618) % 1) : 1);
      n.off = spread(i, count, around).map((v) => v * far);
    });
  }
  for (let step = 0; step < 500; step++) {
    for (const g of balls) {
      g.at = g.at.map((v) => v * 0.992);
      for (const t of g.ties) {
        const d = t.at.map((v, k) => v - g.at[k]);
        const apart = Math.hypot(...d) || 1;
        const pull = ((apart - (g.radius + t.radius + 7)) / apart) * 0.06;
        g.at = g.at.map((v, k) => v + d[k] * pull);
        t.at = t.at.map((v, k) => v - d[k] * pull * 0.5);
      }
    }
    for (let i = 0; i < balls.length; i++)
      for (let j = i + 1; j < balls.length; j++) {
        const [a, b] = [balls[i], balls[j]];
        const d = a.at.map((v, k) => v - b.at[k]);
        const apart = Math.hypot(...d) || 1;
        const short = a.radius + b.radius + (a.hub && b.hub ? 16 : 6) - apart;
        if (short <= 0) continue;
        const share = b.radius ** 2 / (a.radius ** 2 + b.radius ** 2); // the smaller one gives way
        a.at = a.at.map((v, k) => v + (d[k] / apart) * short * share * 0.6);
        b.at = b.at.map((v, k) => v - (d[k] / apart) * short * (1 - share) * 0.6);
      }
  }
  const spot = (n) => n.ball.at.map((v, k) => v + n.off[k]);
  const middle = [0, 1, 2].map((k) => nodes.reduce((s, n) => s + n.ball.at[k] + n.off[k], 0) / (nodes.length || 1));
  for (const g of balls) g.at = g.at.map((v, k) => v - middle[k]);
  const spans = nodes.map((n) => Math.hypot(...spot(n)) + 4).sort((a, b) => a - b);
  const reach = Math.max(24, spans.at(-1) ?? 0);
  const bulk = Math.max(20, spans[Math.floor(spans.length * 0.8)] ?? 0); // where most of it lies

  // --- View: a rotation, the point looked at, and how close.
  let m = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  function turn(yaw, pitch) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const r = [cy, 0, sy, sp * sy, cp, -sp * cy, -cp * sy, sp, cp * cy];
    m = Array.from({ length: 9 }, (_, i) => {
      const row = i - (i % 3), col = i % 3;
      return r[row] * m[col] + r[row + 1] * m[col + 3] + r[row + 2] * m[col + 6];
    });
  }
  turn(0.4, 0.35);
  // At zoom 1 the figure runs off every edge of the screen; at LEAST all of it is in view.
  let LEAST = 1, MOST = 3, HOP = 2;
  let zoom = 1, zoomTo = 1, look = [0, 0, 0], lookTo = [0, 0, 0], born = 0;
  let width = 0, height = 0, base = 1, color = {};
  let midX = 0, midY = 0; // the middle of the free space
  let restY = 0, room = 0, lift = 0; // it moves up a little to leave room for the words of a found post
  let busy = []; // parts of the screen where no names should go
  function measure() {
    const box = canvas.getBoundingClientRect();
    const ratio = Math.min(devicePixelRatio || 1, 2);
    width = box.width; height = box.height;
    const top = document.querySelector("header.site").getBoundingClientRect().bottom;
    midX = width / 2;
    const bottom = document.querySelector(".dock").getBoundingClientRect().top;
    restY = height / 2;
    room = clamp((bottom - top) * 0.16, 30, 110);
    midY = restY - lift * room;
    const whole = (Math.min(width - 24, bottom - top) / 2 / reach) * 1.08;
    base = nodes.length > 15 ? Math.max(whole, (Math.max(width, height) / 2 / bulk) * 1.45) : whole;
    LEAST = whole / base;
    MOST = Math.max(1.8, (reach / 9) * LEAST);
    HOP = clamp((reach / 20) * LEAST, 1.35, MOST); // how close a search goes
    busy = [".site .name", ".site p", ".lens", ".dock"].flatMap((q) => [...document.querySelectorAll(q)]).map((e) => e.getBoundingClientRect()).map((r) => [r.left, r.top, r.right, r.bottom]);
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    const css = getComputedStyle(document.documentElement);
    for (const k of ["text", "soft", "bg", "hit"]) color[k] = css.getPropertyValue(`--${k}`).trim();
    color.font = getComputedStyle(document.body).fontFamily;
    for (const n of nodes) n.wide = 0;
  }
  function zoomBy(factor, x, y, dx = 0, dy = 0) {
    // Whatever is under the fingers stays under them.
    const next = clamp(zoomTo * factor, LEAST, MOST);
    const [vx, vy] = [x - dx - midX, y - dy - midY];
    const sx = vx / (base * zoomTo) - (vx + dx) / (base * next);
    const sy = vy / (base * zoomTo) - (vy + dy) / (base * next);
    lookTo = lookTo.map((v, k) => v + m[k] * sx + m[k + 3] * sy);
    const far = Math.hypot(...lookTo);
    const most = reach * Math.max(1 - LEAST / next, 0); // zoomed out, the whole figure is centred
    if (far > most) lookTo = lookTo.map((v) => (v * most) / far);
    zoomTo = next;
  }
  let focus = null; // the hashtag last tapped; dots not tied to it fade until it is left
  function goTo(tag) {
    focus = tag;
    const all = tag ? [tag, ...tag.near] : [];
    const edge = (k, pick) => pick(...all.map((n) => n.ball.at[k] + n.off[k]));
    lookTo = tag ? [0, 1, 2].map((k) => (edge(k, Math.min) + edge(k, Math.max)) / 2) : [0, 0, 0];
    const far = Math.max(12, ...all.map((n) => Math.hypot(...n.ball.at.map((v, k) => v + n.off[k] - lookTo[k]))));
    zoomTo = tag ? clamp((reach / (far * 1.05)) * LEAST, 0.75, MOST) : 1;
  }

  // --- Search. `hits` are the dots found, in the order the turning figure brings them round.
  const box = document.querySelector(".search input");
  const found = document.querySelector(".found");
  const [link, count] = found.querySelectorAll("a");
  const STAY = 4.5; // seconds on each
  let hits = null, now = 0, touring = false, flight = null, rested = 0;
  let asked = 0, words = [];
  const unit = (v) => { const l = Math.hypot(...v); return l < 1e-3 ? null : v.map((x) => x / l); };
  function fly(wait = 0) {
    // Turn the figure the shortest way that brings the post to the front, sliding round the outside to it.
    const to = spot(hits[now]);
    const d = unit(to);
    let angle = 0, axis = [0, 1];
    if (d) {
      const c = [0, 3, 6].map((r) => m[r] * d[0] + m[r + 1] * d[1] + m[r + 2] * d[2]);
      const side = Math.hypot(c[0], c[1]);
      angle = Math.atan2(side, c[2]);
      if (side > 1e-3) axis = [c[1] / side, -c[0] / side];
    }
    flight = { t: -wait, last: 1.2 + (0.9 * angle) / Math.PI, m, look, zoom, to, angle, axis };
    focus = null;
    touring = true;
    rested = 0;
    found.classList.remove("on");
    wake();
  }
  function travel(dt) {
    const f = flight;
    f.t += dt;
    if (f.t < 0) return;
    const p = clamp(f.t / f.last, 0, 1);
    const s = p * p * p * (p * (6 * p - 15) + 10); // starts and stops softly
    const [x, y] = f.axis, c = Math.cos(f.angle * s), n = Math.sin(f.angle * s), o = 1 - c;
    const r = [c + x * x * o, x * y * o, y * n, x * y * o, c + y * y * o, -x * n, -y * n, x * n, c];
    m = f.m.map((_, i) => { const a = i - (i % 3), b = i % 3; return r[a] * f.m[b] + r[a + 1] * f.m[b + 3] + r[a + 2] * f.m[b + 6]; });
    const [u, v] = [unit(f.look), unit(f.to)];
    const turned = u && v ? Math.acos(clamp(u[0] * v[0] + u[1] * v[1] + u[2] * v[2], -1, 1)) : 0;
    let share = [1 - s, s];
    if (Math.sin(turned) > 0.02) {
      const [from, to] = [Math.hypot(...f.look), Math.hypot(...f.to)];
      const far = from + (to - from) * s;
      share = [(Math.sin((1 - s) * turned) / Math.sin(turned)) * (far / from), (Math.sin(s * turned) / Math.sin(turned)) * (far / to)];
    }
    look = lookTo = f.look.map((v, k) => v * share[0] + f.to[k] * share[1]);
    zoom = zoomTo = (f.zoom + (HOP - f.zoom) * s) * (1 - Math.min(0.12 + 0.12 * f.angle, 0.4) * Math.sin(Math.PI * p) ** 2);
    if (p > 0.7) show();
    if (p === 1) flight = null;
  }
  function marked(where, text) {
    // The words searched for, picked out. Built from text nodes, so a post cannot smuggle in markup.
    const low = text.toLowerCase();
    const parts = [];
    for (let i = 0; i < text.length; ) {
      let at = -1, size = 0;
      for (const w of words) {
        const j = low.indexOf(w, i);
        if (j >= 0 && (at < 0 || j < at)) (at = j), (size = w.length);
      }
      if (at < 0) { parts.push(text.slice(i)); break; }
      const mark = document.createElement("mark");
      mark.textContent = text.slice(at, at + size);
      parts.push(text.slice(i, at), mark);
      i = at + size;
    }
    where.replaceChildren(...parts.filter((p) => p !== ""));
  }
  function show() {
    if (found.classList.contains("on")) return;
    const { hit } = hits[now];
    link.href = hit.url;
    marked(link.children[0], hit.title);
    marked(link.children[1], hit.text || (hit.title ? "" : "画像"));
    count.textContent = hits.length > 1 ? `${now + 1} / ${hits.length}` : "";
    found.classList.add("on");
  }
  function step(by) {
    now = (now + by + hits.length) % hits.length;
    fly();
  }
  function pause() {
    // Out of the tour, but the colours stay.
    touring = false;
    flight = null;
    found.classList.remove("on");
  }
  function leave() {
    asked++;
    pause();
    hits = null;
    for (const n of nodes) n.hit = null;
    goTo(null);
    wake();
  }
  async function seek(q, wait) {
    const turnOf = ++asked;
    const answer = await fetch(`/hits.json?q=${encodeURIComponent(q)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (turnOf !== asked) return;
    const list = `/all?q=${encodeURIComponent(q)}`;
    if (!answer) return location.assign(list);
    const by = new Map(answer.hits.map((h) => [h.url, h]));
    for (const n of nodes) n.hit = (n.kind !== "tag" && by.get(n.url)) || null;
    const all = nodes.filter((n) => n.hit);
    if (answer.hits.length && !all.length) return location.assign(list); // too old to be on the map
    leave();
    for (const n of all) n.hit = by.get(n.url);
    words = answer.words;
    count.href = list;
    found.hidden = false;
    hits = all;
    if (!all.length) {
      link.removeAttribute("href");
      link.children[0].replaceChildren();
      link.children[1].textContent = "見つかりませんでした。";
      count.textContent = "";
      found.classList.add("on");
      return;
    }
    // Round the figure in the direction it turns anyway, beginning with whatever is nearest the front.
    const seat = new Map(all.map((n) => {
      const p = spot(n);
      const [x, , z] = [0, 3, 6].map((r) => m[r] * p[0] + m[r + 1] * p[1] + m[r + 2] * p[2]);
      return [n, (Math.atan2(-x, z) + 2 * Math.PI) % (2 * Math.PI)];
    }));
    hits.sort((a, b) => seat.get(a) - seat.get(b));
    now = 0;
    fly(wait);
  }
  box.form.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = box.value.trim();
    box.blur();
    if (!q) return hits && box.dispatchEvent(new Event("input"));
    const to = `/search?q=${encodeURIComponent(q)}`;
    if (location.pathname + location.search !== to) history.pushState(null, "", to);
    seek(q, 0);
  });
  box.addEventListener("input", () => {
    if (box.value || !hits) return;
    history.pushState(null, "", "/");
    leave();
  });
  addEventListener("popstate", () => {
    box.value = new URLSearchParams(location.search).get("q") ?? "";
    box.value ? seek(box.value, 0) : leave();
  });

  const photos = new Map(); // fetched when first needed
  function photo(n) {
    if (!n.image) return null;
    let p = photos.get(n.image);
    if (!p) {
      p = new Image();
      p.src = n.image + "?thumb";
      p.onload = () => ((p.ready = true), wake());
      photos.set(n.image, p);
    }
    return p.ready ? p : null;
  }

  let pointed = null, fading = false, opening = false;
  function draw(dt) {
    const grown = still.matches ? 1 : 1 - (1 - clamp(born / 1.1, 0, 1)) ** 3;
    const seen = reach / zoom; // how far from the middle still counts as here
    const camera = reach * 3;
    const swell = Math.min((zoom * 1.45) ** 0.45, 2.4) * (nodes.length > 120 && zoom < 0.9 ? 0.85 : 1);
    for (const n of nodes) {
      const [px, py, pz] = [0, 1, 2].map((k) => (n.ball.at[k] + n.off[k] * grown) * (0.6 + 0.4 * grown) - look[k]);
      n.depth = m[6] * px + m[7] * py + m[8] * pz;
      n.scale = camera / (camera - n.depth);
      n.sx = midX + (m[0] * px + m[1] * py + m[2] * pz) * base * zoom * n.scale;
      n.sy = midY + (m[3] * px + m[4] * py + m[5] * pz) * base * zoom * n.scale;
      n.front = clamp((n.depth / seen + 1) / 2, 0, 1); // 0 far, 1 near
      // Close up, groups in front of or behind the one looked at step back.
      const goal = clamp(3 - Math.abs(n.depth) / seen, 0.3, 1) * (focus && n !== focus && !focus.near.has(n) ? 0.2 : 1);
      n.here += (goal - n.here) * (still.matches ? 1 : 1 - Math.exp(-dt / 0.15));
      n.big += ((touring && n === hits[now] ? 1 : 0) - n.big) * (1 - Math.exp(-dt / 0.25));
      n.size = (1 + 1.3 * n.big + (n.hit ? 0.25 : 0)) * (n.kind === "tag" ? 2.5 + Math.sqrt(n.near.size) * 0.5 : n.kind === "post" ? 5 : 3.6) * n.scale * swell;
    }
    const searching = hits?.length > 0;
    const lit = (n) => !pointed || n === pointed || pointed.near.has(n);
    const pale = (n) => (searching && !n.hit ? (n.kind === "tag" ? 0.6 : 0.35) : 1);
    pen.clearRect(0, 0, width, height);
    pen.strokeStyle = color.text;
    for (const { a, b, kind } of edges) {
      const on = pointed && (a === pointed || b === pointed) && kind !== "time";
      const depth = (a.front + b.front) / 2;
      pen.globalAlpha = on ? 0.8 : { link: 0.6, tag: 0.3, time: 0.4 }[kind] * (0.3 + 0.7 * depth) * (pointed || searching ? 0.5 : 1) * Math.min(a.here, b.here);
      pen.lineWidth = kind === "link" ? 1.5 : 1;
      pen.beginPath();
      pen.moveTo(a.sx, a.sy);
      pen.lineTo(b.sx, b.sy);
      pen.stroke();
    }
    opening = false;
    const order = [...nodes].sort((a, b) => a.depth - b.depth);
    for (const n of order) {
      const square = n.image !== undefined;
      const near = square && n.here > 0.5 && n.sx > -40 && n.sx < width + 40 && n.sy > -40 && n.sy < height + 40;
      const goal = near && (n.big > 0.1 || ((zoom > 0.92 || focus?.near.has(n)) && n.front > 0.35) || n === pointed) && photo(n) ? 1 : 0;
      n.open += (goal - n.open) * (1 - Math.exp(-dt / 0.2));
      if (Math.abs(goal - n.open) > 0.02) opening = true;
      if (square) n.size *= 0.92 + n.open * (1.7 + 0.4 * n.big);
      const shape = (s, x = n.sx, y = n.sy) => {
        pen.beginPath();
        square ? pen.roundRect(x - s, y - s, s * 2, s * 2, s * (0.42 - 0.2 * n.open)) : pen.arc(x, y, s, 0, 7);
      };
      shape(n.size);
      pen.globalAlpha = n.here;
      pen.fillStyle = color.bg; // hides the lines behind the dot
      pen.fill();
      pen.globalAlpha = (n.hit ? Math.max(0.55 + 0.45 * n.front, n.big) : 0.25 + 0.75 * n.front) * (lit(n) ? 1 : 0.25) * n.here * pale(n);
      pen.fillStyle = n.hit ? color.hit : n.kind === "tag" ? color.soft : color.text;
      pen.fill();
      if (n.open > 0.02 && photo(n)) {
        const p = photo(n), cut = Math.min(p.naturalWidth, p.naturalHeight), s = n.size - (n.hit ? 1.5 : 0.5);
        pen.save();
        shape(s);
        pen.clip();
        pen.globalAlpha = n.open * Math.max(0.4 + 0.6 * n.front, n.big) * n.here * (lit(n) ? 1 : 0.25) * pale(n);
        pen.drawImage(p, (p.naturalWidth - cut) / 2, (p.naturalHeight - cut) / 2, cut, cut, n.sx - s, n.sy - s, s * 2, s * 2);
        pen.restore();
        pen.fillStyle = color.hit;
      }
      if (n.big > 0.02) {
        pen.globalAlpha = 0.18 * n.big;
        shape(n.size + (square ? 6 : 9) * n.big);
        pen.fill();
      }
    }

    // Names. From afar only the hashtags, so the figure stays readable; closer in, the posts too.
    const taken = [...busy];
    if (touring) {
      const r = found.getBoundingClientRect(); // the canvas fills the window, so these match
      taken.push([r.left, r.top, r.right, r.bottom]);
    }
    const chosen = new Set();
    const close = zoom > 1.25 || focus || nodes.length < 16;
    const rank = (n) => (n.kind === "tag" ? 2 + n.near.size / 1000 : n.front) + n.shown * 0.2;
    const named = pointed ? [pointed, ...pointed.near] : [...nodes].sort((a, b) => rank(b) - rank(a));
    pen.textAlign = "center";
    pen.textBaseline = "top";
    pen.lineJoin = "round";
    pen.lineWidth = 3;
    const font = (n) => `${n.kind === "note" ? 400 : 600} ${n.kind === "tag" ? 12 : 11}px ${color.font}`;
    const place = (n) => [clamp(n.sx, n.wide / 2 + 2, width - n.wide / 2 - 2), n.sy + n.size + 4];
    for (const n of named) {
      if (n.sx < -20 || n.sx > width + 20 || n.sy < -20 || n.sy > height + 20 || n.here < 0.5) continue;
      if (searching && !pointed && ((n.kind !== "tag" && !n.hit) || (touring && n === hits[now]))) continue;
      if (n.kind !== "tag" && !pointed && (!close || (nodes.length > 15 && !focus?.near.has(n) && n.front + n.shown * 0.1 < 0.55))) continue;
      if (!n.wide) (pen.font = font(n)), (n.wide = pen.measureText(n.label).width);
      const [x, top] = place(n);
      const box = [x - n.wide / 2 - 3, top - 2, x + n.wide / 2 + 3, top + 13];
      if (box[3] > height || taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
      taken.push(box);
      chosen.add(n);
    }
    fading = false;
    const step = 1 - Math.exp(-dt / 0.12);
    for (const n of order) {
      const goal = chosen.has(n) ? 1 : 0;
      n.shown += (goal - n.shown) * step;
      if (Math.abs(goal - n.shown) < 0.02) n.shown = goal;
      else fading = true;
      n.name = null; // where its name can be tapped
      if (!n.shown || !n.wide) continue;
      const [x, top] = place(n);
      if (n.shown > 0.4) n.name = [x - n.wide / 2, top, x + n.wide / 2, top + 13];
      pen.font = font(n);
      pen.globalAlpha = 0.85 * n.shown; // a rim in the background colour keeps names readable over lines
      pen.strokeStyle = color.bg;
      pen.strokeText(n.label, x, top);
      pen.globalAlpha = (n === pointed || n.kind === "tag" ? 0.55 + 0.45 * n.front : 0.25 + 0.7 * n.front) * n.shown;
      pen.fillStyle = n.hit ? color.hit : color.text;
      pen.fillText(n.label, x, top);
    }
    pen.globalAlpha = 1;
  }

  // --- Motion, measured in seconds, so it is alike at 30, 60 or 120 frames a second.
  const DRIFT = 0.2; // radians a second, only while zoomed out
  const ease = (dt, seconds) => 1 - Math.exp(-dt / seconds);
  const touching = new Map();
  let grip = null, frame = 0, last = 0, visible = false;
  let owedX = 0, owedY = 0; // how far the finger is ahead of the figure
  let speedX = 0, speedY = 0;
  function tick(now) {
    frame = 0;
    const dt = clamp(now - last, 1, 50) / 1000;
    last = now;
    born += dt;
    lift += ((touring ? 1 : 0) - lift) * ease(dt, 0.3);
    midY = restY - lift * room;
    found.style.top = `${restY - room + 46}px`;
    if (flight) travel(dt);
    else if (touring && !touching.size && hits.length > 1 && !found.matches(":hover, :focus-within") && (rested += dt) > STAY) step(1);
    if (flight) speedX = speedY = 0;
    else if (grip) {
      // Closing most of the gap each frame hides uneven touch events without feeling late.
      const k = ease(dt, 0.035);
      const x = owedX * k, y = owedY * k;
      owedX -= x; owedY -= y;
      turn(x, y);
      const blend = ease(dt, 0.07);
      speedX += (x / dt - speedX) * blend;
      speedY += (y / dt - speedY) * blend;
    } else {
      // A flick runs down gently into the resting drift rather than stopping first.
      const slow = ease(dt, zoomTo > 1.3 ? 0.35 : 0.9);
      speedX += ((touring ? 0.1 : pointed || focus || zoomTo > 1.3 ? 0 : DRIFT) - speedX) * slow;
      speedY += (0 - speedY) * slow;
      turn(speedX * dt, speedY * dt);
    }
    const k = still.matches ? 1 : ease(dt, touching.size > 1 ? 0.04 : 0.16);
    zoom += (zoomTo - zoom) * k;
    look = look.map((v, i) => v + (lookTo[i] - v) * k);
    const moving = Math.abs(zoomTo - zoom) > 0.002 || look.some((v, i) => Math.abs(lookTo[i] - v) > 0.02);
    draw(dt);
    if (born < 1.2 || touring || lift > 0.01 || grip || moving || fading || opening || (zoomTo <= 1.3 && !pointed && !focus) || Math.abs(speedX) + Math.abs(speedY) > 0.01) wake();
  }
  function wake() {
    if (frame || !visible || document.hidden) return;
    if (performance.now() - last > 100) last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  // --- Hands
  function at(e) {
    const box = canvas.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  }
  function find([x, y], slack) {
    let best = null, least = Infinity;
    for (const n of nodes) {
      if (n.here < 0.5 || (hits?.length && !n.hit && n.kind !== "tag")) continue;
      let d = Math.hypot(n.sx - x, n.sy - y) - n.size;
      if (n.name) {
        const [left, top, right, bottom] = n.name;
        const off = Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
        d = Math.min(d, off ? off + 2 : -10); // right on the name beats any dot nearby
      }
      const cost = d - n.front * 7 - (n.kind === "tag" && zoomTo < 1.5 ? 6 : 0); // nearer dots win; from afar, hashtags do
      if (d < slack && cost < least) (least = cost), (best = n);
    }
    return best;
  }
  function point(n) {
    if (n === pointed) return;
    pointed = n;
    stage.style.cursor = n ? "pointer" : "";
    wake();
  }
  const pair = () => {
    const [a, b] = [...touching.values()];
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, gap: Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), 20) };
  };
  let pinch = null;
  function hold(e, moved) {
    grip = { x: e.clientX, y: e.clientY, moved, across: 0 };
    flight = null;
    owedX = owedY = speedX = speedY = 0;
  }
  stage.addEventListener("pointerdown", (e) => {
    if (e.button || touching.size > 1) return;
    stage.setPointerCapture(e.pointerId);
    touching.set(e.pointerId, at(e));
    if (touching.size === 2 && touring) pause();
    if (touching.size === 2) (grip = null), (pinch = pair()), (speedX = speedY = 0);
    else hold(e, 0);
    wake();
  });
  stage.addEventListener("pointermove", (e) => {
    if (!touching.has(e.pointerId)) return e.pointerType === "mouse" && point(find(at(e), 8));
    touching.set(e.pointerId, at(e));
    if (pinch) {
      const now = pair();
      zoomBy(now.gap / pinch.gap, now.x, now.y, now.x - pinch.x, now.y - pinch.y);
      pinch = now;
      focus = null;
    } else if (grip) {
      const dx = e.clientX - grip.x, dy = e.clientY - grip.y;
      grip.moved += Math.hypot(dx, dy);
      grip.across += dx;
      if (grip.moved > 8) point(null);
      const rate = 0.009 / Math.sqrt(zoom);
      owedX += dx * rate;
      owedY -= dy * rate;
      Object.assign(grip, { x: e.clientX, y: e.clientY });
    }
    wake();
  });
  function release(e) {
    if (!touching.delete(e.pointerId)) return;
    if (pinch) {
      pinch = null;
      if (Math.abs(zoomTo - 1) < 0.08) goTo(null);
      const [rest] = touching.values(); // the finger still down goes on turning, but is no tap
      if (rest) {
        const box = canvas.getBoundingClientRect();
        hold({ clientX: rest[0] + box.left, clientY: rest[1] + box.top }, 99);
      }
      return wake();
    }
    const moved = grip?.moved ?? 99;
    const across = grip?.across ?? 0;
    grip = null;
    speedX = clamp(speedX, -7, 7);
    speedY = clamp(speedY, -7, 7);
    if (touring && (moved > 8 || e.type !== "pointerup")) {
      // A swipe turns to the next post found, or back to the one before.
      if (Math.abs(across) > 40 && hits.length > 1) step(Math.sign(across));
      else fly();
    } else if (e.type === "pointerup" && moved <= 8) {
      speedX = speedY = 0;
      const n = find(at(e), e.pointerType === "mouse" ? 8 : 20);
      if (!n && hits?.length && !touring) return fly(); // a tap beside the dots goes between the tour and the whole
      if (touring && (!n || n.kind === "tag")) pause();
      if (!n) goTo(null);
      else if (n.kind === "tag" && zoomTo < 1.5 && focus !== n && tags.length > 1) goTo(n), point(null);
      else {
        point(n);
        location.href = n.url;
      }
    }
    wake();
  }
  stage.addEventListener("pointerup", release);
  stage.addEventListener("pointercancel", release);
  stage.addEventListener("pointerleave", () => !touching.size && point(null));
  // The wheel zooms; pinching a trackpad arrives as a wheel with Ctrl, or as Safari's own gestures.
  stage.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (touring) pause();
    zoomBy(Math.exp(-clamp(e.deltaY, -60, 60) * (e.ctrlKey ? 0.01 : 0.004)), ...at(e));
    focus = null;
    wake();
  }, { passive: false });
  let gesture = 1;
  stage.addEventListener("gesturestart", (e) => (e.preventDefault(), (gesture = 1)));
  stage.addEventListener("gesturechange", (e) => {
    e.preventDefault();
    if (touching.size) return;
    if (touring) pause();
    zoomBy(e.scale / gesture, ...at(e));
    gesture = e.scale;
    wake();
  });

  if (location.pathname === "/search" && box.value) seek(box.value, 0.6);
  measure();
  new ResizeObserver(() => (measure(), wake())).observe(canvas);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => (measure(), wake()));
  document.addEventListener("visibilitychange", wake);
  addEventListener("pageshow", () => (point(null), wake()));
  new IntersectionObserver(([entry]) => ((visible = entry.isIntersecting), wake())).observe(canvas);
})();
