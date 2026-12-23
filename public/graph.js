// The posts as groups of dots in space. One finger turns it, two zoom and move it.
// The icons circle around it.
// Tap a post to open it; tap a hashtag to go closer, and again to open its page. Plain canvas, no library.
(async () => {
  const stage = document.querySelector(".graph");
  const canvas = stage?.querySelector("canvas");
  const ring = stage?.querySelector(".ring");
  const response = canvas && (await fetch("/graph.json").catch(() => null));
  if (!response?.ok) return;
  const data = await response.json();
  const pen = canvas.getContext("2d");
  const still = matchMedia("(prefers-reduced-motion: reduce)"); // skips the zooming animations; the slow turn stays
  const clamp = (n, low, high) => Math.min(Math.max(n, low), high);

  // --- Layout. Posts that share the same set of hashtags form a cluster: around the hashtag when it is only one,
  // in between when there are several. Clusters and hashtags are balls joined by springs that may not overlap.
  const nodes = data.nodes.map((n) => ({ ...n, shown: 0, wide: 0, here: 1, near: new Set(), hubs: [] }));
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
  const middle = [0, 1, 2].map((k) => nodes.reduce((s, n) => s + n.ball.at[k] + n.off[k], 0) / (nodes.length || 1));
  for (const g of balls) g.at = g.at.map((v, k) => v - middle[k]);
  const reach = Math.max(24, ...nodes.map((n) => Math.hypot(...n.ball.at.map((v, k) => v + n.off[k])) + 4));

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
  const MOST = Math.max(3, reach / 9);
  let zoom = 1, zoomTo = 1, look = [0, 0, 0], lookTo = [0, 0, 0], born = 0;
  let width = 0, height = 0, base = 1, color = {};
  let midX = 0, midY = 0, wideX = 0, wideY = 0; // the middle of the free space, and the size of the ring
  function measure() {
    const box = canvas.getBoundingClientRect();
    const ratio = Math.min(devicePixelRatio || 1, 2);
    width = box.width; height = box.height;
    const top = document.querySelector("header.site").getBoundingClientRect().bottom;
    midX = width / 2;
    midY = (top + height - 24) / 2;
    wideY = Math.max((height - 24 - top) / 2 - 30, 60);
    wideX = Math.min(width / 2 - 34, wideY * 1.7);
    wideY = Math.min(wideY, wideX * 1.6);
    base = Math.min(wideX, wideY) / reach;
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    const css = getComputedStyle(document.documentElement);
    for (const k of ["text", "soft", "bg"]) color[k] = css.getPropertyValue(`--${k}`).trim();
    color.font = getComputedStyle(document.body).fontFamily;
    for (const n of nodes) n.wide = 0;
  }
  function zoomBy(factor, x, y, dx = 0, dy = 0) {
    // Whatever is under the fingers stays under them.
    const next = clamp(zoomTo * factor, 1, MOST);
    const [vx, vy] = [x - dx - midX, y - dy - midY];
    const sx = vx / (base * zoomTo) - (vx + dx) / (base * next);
    const sy = vy / (base * zoomTo) - (vy + dy) / (base * next);
    lookTo = lookTo.map((v, k) => v + m[k] * sx + m[k + 3] * sy);
    const far = Math.hypot(...lookTo);
    const most = reach * (1 - 1 / next); // zoomed right out, the whole figure is centred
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
    zoomTo = tag ? clamp(reach / (far * 1.1), 1.6, MOST) : 1;
  }

  let pointed = null, fading = false;
  function draw(dt) {
    const grown = still.matches ? 1 : 1 - (1 - clamp(born / 1.1, 0, 1)) ** 3;
    const seen = reach / zoom; // how far from the middle still counts as here
    const camera = reach * 3;
    const swell = Math.min(zoom ** 0.45, 2.4) * (nodes.length > 120 && zoom < 1.5 ? 0.85 : 1);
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
      n.size = (n.kind === "tag" ? 2.5 + Math.sqrt(n.near.size) * 0.5 : n.kind === "post" ? 5 : 3.6) * n.scale * swell;
    }
    const lit = (n) => !pointed || n === pointed || pointed.near.has(n);
    pen.clearRect(0, 0, width, height);
    pen.strokeStyle = color.text;
    for (const { a, b, kind } of edges) {
      const on = pointed && (a === pointed || b === pointed) && kind !== "time";
      const depth = (a.front + b.front) / 2;
      pen.globalAlpha = on ? 0.8 : { link: 0.6, tag: 0.3, time: 0.4 }[kind] * (0.3 + 0.7 * depth) * (pointed ? 0.4 : 1) * Math.min(a.here, b.here);
      pen.lineWidth = kind === "link" ? 1.5 : 1;
      pen.beginPath();
      pen.moveTo(a.sx, a.sy);
      pen.lineTo(b.sx, b.sy);
      pen.stroke();
    }
    const order = [...nodes].sort((a, b) => a.depth - b.depth);
    for (const n of order) {
      pen.beginPath();
      pen.arc(n.sx, n.sy, n.size, 0, 7);
      pen.globalAlpha = n.here;
      pen.fillStyle = color.bg; // hides the lines behind the dot
      pen.fill();
      pen.globalAlpha = (0.25 + 0.75 * n.front) * (lit(n) ? 1 : 0.25) * n.here;
      pen.fillStyle = n.kind === "tag" ? color.soft : color.text;
      pen.fill();
    }

    // Names. From afar only the hashtags, so the figure stays readable; closer in, the posts too.
    const taken = [];
    const chosen = new Set();
    const close = zoom > 1.7 || nodes.length < 16;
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
      if (n.kind !== "tag" && !pointed && (!close || (nodes.length > 15 && n.front + n.shown * 0.1 < 0.55))) continue;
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
      if (!n.shown || !n.wide) continue;
      const [x, top] = place(n);
      pen.font = font(n);
      pen.globalAlpha = 0.85 * n.shown; // a rim in the background colour keeps names readable over lines
      pen.strokeStyle = color.bg;
      pen.strokeText(n.label, x, top);
      pen.globalAlpha = (n === pointed || n.kind === "tag" ? 0.55 + 0.45 * n.front : 0.25 + 0.7 * n.front) * n.shown;
      pen.fillStyle = color.text;
      pen.fillText(n.label, x, top);
    }
    pen.globalAlpha = 1;
  }

  // --- The ring of icons. The lower half passes in front, the upper half behind.
  const stars = [...ring.children];
  ring.classList.add("live");
  let along = 0.35;
  function orbit() {
    const near = clamp((1.9 - zoom) / 0.6, 0, 1); // out of the way when looking closely
    ring.classList.toggle("away", near < 0.5);
    stars.forEach((a, i) => {
      const angle = along + (i / stars.length) * 2 * Math.PI;
      const front = (Math.sin(angle) + 1) / 2;
      const out = 1 + (1 - near) * 0.4;
      a.style.transform = `translate(${midX + Math.cos(angle) * wideX * out}px, ${midY + Math.sin(angle) * wideY * out}px) scale(${0.78 + 0.32 * front})`;
      a.style.opacity = (0.7 + 0.3 * front) * near;
      a.style.zIndex = Math.round(front * 10);
    });
  }

  // --- Motion, measured in seconds, so it is alike at 30, 60 or 120 frames a second.
  const DRIFT = 0.2; // radians a second, only while zoomed out
  const ease = (dt, seconds) => 1 - Math.exp(-dt / seconds);
  const touching = new Map();
  let grip = null, frame = 0, last = 0, visible = false;
  let held = false; // an icon is under the mouse or has the keyboard: wait for it
  let owedX = 0, owedY = 0; // how far the finger is ahead of the figure
  let speedX = 0, speedY = 0;
  function tick(now) {
    frame = 0;
    const dt = clamp(now - last, 1, 50) / 1000;
    last = now;
    born += dt;
    if (grip) {
      // Closing most of the gap each frame hides uneven touch events without feeling late.
      const k = ease(dt, 0.035);
      const x = owedX * k, y = owedY * k;
      owedX -= x; owedY -= y;
      turn(x, y);
      along -= x;
      const blend = ease(dt, 0.07);
      speedX += (x / dt - speedX) * blend;
      speedY += (y / dt - speedY) * blend;
    } else {
      // A flick runs down gently into the resting drift rather than stopping first.
      const slow = ease(dt, zoomTo > 1.3 ? 0.35 : 0.9);
      speedX += ((pointed || held || zoomTo > 1.3 ? 0 : DRIFT) - speedX) * slow;
      speedY += (0 - speedY) * slow;
      turn(speedX * dt, speedY * dt);
      along -= speedX * dt;
    }
    const k = still.matches ? 1 : ease(dt, touching.size > 1 ? 0.04 : 0.16);
    zoom += (zoomTo - zoom) * k;
    look = look.map((v, i) => v + (lookTo[i] - v) * k);
    const moving = Math.abs(zoomTo - zoom) > 0.002 || look.some((v, i) => Math.abs(lookTo[i] - v) > 0.02);
    draw(dt);
    orbit();
    if (born < 1.2 || grip || moving || fading || (zoomTo <= 1.3 && !pointed && !held) || Math.abs(speedX) + Math.abs(speedY) > 0.01) wake();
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
      if (n.here < 0.5) continue;
      const d = Math.hypot(n.sx - x, n.sy - y) - n.size;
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
  let swiped = false;
  function hold(e, moved) {
    grip = { x: e.clientX, y: e.clientY, moved };
    owedX = owedY = speedX = speedY = 0;
  }
  stage.addEventListener("pointerdown", (e) => {
    if (e.button || touching.size > 1) return;
    // An icon keeps its own press, so that it still works as a link.
    if (!e.target.closest("a")) stage.setPointerCapture(e.pointerId);
    touching.set(e.pointerId, at(e));
    if (touching.size === 2) (grip = null), (pinch = pair()), (speedX = speedY = 0);
    else hold(e, 0);
    wake();
  });
  stage.addEventListener("pointermove", (e) => {
    if (!touching.has(e.pointerId)) return e.pointerType === "mouse" && point(e.target.closest("a") ? null : find(at(e), 8));
    touching.set(e.pointerId, at(e));
    if (pinch) {
      const now = pair();
      zoomBy(now.gap / pinch.gap, now.x, now.y, now.x - pinch.x, now.y - pinch.y);
      pinch = now;
      focus = null;
    } else if (grip) {
      const dx = e.clientX - grip.x, dy = e.clientY - grip.y;
      grip.moved += Math.hypot(dx, dy);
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
      if (zoomTo < 1.08) goTo(null);
      const [rest] = touching.values(); // the finger still down goes on turning, but is no tap
      if (rest) {
        const box = canvas.getBoundingClientRect();
        hold({ clientX: rest[0] + box.left, clientY: rest[1] + box.top }, 99);
      }
      return wake();
    }
    const moved = grip?.moved ?? 99;
    grip = null;
    speedX = clamp(speedX, -7, 7);
    speedY = clamp(speedY, -7, 7);
    swiped = moved > 8;
    if (e.type === "pointerup" && !swiped && !e.target.closest("a")) {
      speedX = speedY = 0;
      const n = find(at(e), e.pointerType === "mouse" ? 8 : 20);
      if (!n) goTo(null);
      else if (n.kind === "tag" && zoomTo < 1.5 && tags.length > 1) goTo(n), point(null);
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
  ring.addEventListener("click", (e) => swiped && e.preventDefault()); // a drag that began on an icon is not a tap
  const watch = () => ((held = !!ring.querySelector("a:hover, a:focus-visible") && !touching.size), wake());
  for (const type of ["pointerover", "pointerout", "focusin", "focusout"]) ring.addEventListener(type, () => queueMicrotask(watch));
  // The wheel zooms; pinching a trackpad arrives as a wheel with Ctrl, or as Safari's own gestures.
  stage.addEventListener("wheel", (e) => {
    e.preventDefault();
    zoomBy(Math.exp(-clamp(e.deltaY, -60, 60) * (e.ctrlKey ? 0.01 : 0.004)), ...at(e));
    focus = null;
    if (zoomTo < 1.02) goTo(null);
    wake();
  }, { passive: false });
  let gesture = 1;
  stage.addEventListener("gesturestart", (e) => (e.preventDefault(), (gesture = 1)));
  stage.addEventListener("gesturechange", (e) => {
    e.preventDefault();
    if (touching.size) return;
    zoomBy(e.scale / gesture, ...at(e));
    gesture = e.scale;
    wake();
  });

  measure();
  new ResizeObserver(() => (measure(), wake())).observe(canvas);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => (measure(), wake()));
  document.addEventListener("visibilitychange", wake);
  addEventListener("pageshow", () => (point(null), wake()));
  new IntersectionObserver(([entry]) => ((visible = entry.isIntersecting), wake())).observe(canvas);
})();
