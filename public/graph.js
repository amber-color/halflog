// The posts as groups of dots in space. One finger turns it, two zoom and move it.
// Tap a post to open it; tap a hashtag to go closer, and again to open its page. Plain canvas, no library.
(async () => {
  const canvas = document.querySelector(".graph canvas");
  const response = canvas && (await fetch("/graph.json").catch(() => null));
  if (!response?.ok) return;
  const data = await response.json();
  const pen = canvas.getContext("2d");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (n, low, high) => Math.min(Math.max(n, low), high);

  // --- Layout: each group is a ball around its hashtag, and the balls are packed without touching.
  const nodes = data.nodes.map((n) => ({ ...n, shown: 0, wide: 0, here: 1, near: new Set() }));
  const edges = data.edges.map(([a, b, kind]) => ({ a: nodes[a], b: nodes[b], kind }));
  for (const { a, b, kind } of edges) if (kind !== "time") a.near.add(b), b.near.add(a);
  const groups = new Map();
  for (const n of nodes) {
    if (!groups.has(n.group)) groups.set(n.group, { hub: null, members: [] });
    const g = groups.get(n.group);
    n.home = g;
    if (n.kind === "tag") g.hub = n;
    else g.members.push(n);
  }
  const balls = [...groups.values()].sort((a, b) => b.members.length - a.members.length);
  balls.forEach((g, k) => {
    const count = g.members.length;
    const size = Math.max(13, 6.6 * Math.sqrt(count));
    g.radius = count > 1 || g.hub ? size * 1.12 + 5 : 6;
    let around = 0;
    g.members.forEach((n, i) => {
      const y = count === 1 ? 0 : 1 - (2 * (i + 0.5)) / count;
      const r = Math.sqrt(1 - y * y);
      // Around a hashtag, spread evenly. In a chain, wind down the ball so neighbours stay neighbours.
      around += g.hub ? 2.39996 : 3.6 / Math.sqrt(count) / Math.max(r, 0.25);
      const far = count === 1 && !g.hub ? 0 : size * (g.hub ? 0.84 + 0.28 * ((i * 0.618) % 1) : 1);
      n.off = [far * r * Math.cos(around), far * y, far * r * Math.sin(around)];
    });
    if (g.hub) g.hub.off = [0, 0, 0];
    const y = balls.length === 1 ? 0 : 1 - (2 * (k + 0.5)) / balls.length;
    const r = Math.sqrt(1 - y * y);
    g.at = k ? [90 * r * Math.cos(k * 2.4), 90 * y, 90 * r * Math.sin(k * 2.4)] : [0, 0, 0];
  });
  for (let step = 0; step < 400; step++) {
    for (const g of balls) g.at = g.at.map((v) => v * 0.985);
    for (let i = 0; i < balls.length; i++)
      for (let j = i + 1; j < balls.length; j++) {
        const [a, b] = [balls[i], balls[j]];
        const d = a.at.map((v, k) => v - b.at[k]);
        const apart = Math.hypot(...d) || 1;
        const short = a.radius + b.radius + 9 - apart;
        if (short <= 0) continue;
        const share = b.radius ** 3 / (a.radius ** 3 + b.radius ** 3); // the smaller one gives way
        a.at = a.at.map((v, k) => v + (d[k] / apart) * short * share);
        b.at = b.at.map((v, k) => v - (d[k] / apart) * short * (1 - share));
      }
  }
  const weight = nodes.length || 1;
  const middle = [0, 1, 2].map((k) => balls.reduce((s, g) => s + g.at[k] * (g.members.length + (g.hub ? 1 : 0)), 0) / weight);
  for (const g of balls) g.at = g.at.map((v, k) => v - middle[k]);
  const reach = Math.max(24, ...balls.map((g) => Math.hypot(...g.at) + g.radius));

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
  function measure() {
    const box = canvas.getBoundingClientRect();
    const ratio = Math.min(devicePixelRatio || 1, 2);
    width = box.width; height = box.height;
    base = (Math.min(width, height) * 0.54) / reach;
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
    const [vx, vy] = [x - dx - width / 2, y - dy - height / 2];
    const sx = vx / (base * zoomTo) - (vx + dx) / (base * next);
    const sy = vy / (base * zoomTo) - (vy + dy) / (base * next);
    lookTo = lookTo.map((v, k) => v + m[k] * sx + m[k + 3] * sy);
    const far = Math.hypot(...lookTo);
    const most = reach * (1 - 1 / next); // zoomed right out, the whole figure is centred
    if (far > most) lookTo = lookTo.map((v) => (v * most) / far);
    zoomTo = next;
  }
  let focus = null; // the group last tapped; the others fade until it is left
  function goTo(g) {
    focus = g;
    lookTo = g ? [...g.at] : [0, 0, 0];
    zoomTo = g ? clamp(reach / (g.radius * 1.15), 1.6, MOST) : 1;
  }

  let pointed = null, fading = false;
  function draw(dt) {
    const grown = still.matches ? 1 : 1 - (1 - clamp(born / 1.1, 0, 1)) ** 3;
    const seen = reach / zoom; // how far from the middle still counts as here
    const camera = reach * 3;
    const swell = Math.min(zoom ** 0.45, 2.4) * (nodes.length > 120 && zoom < 1.5 ? 0.85 : 1);
    for (const n of nodes) {
      const [px, py, pz] = [0, 1, 2].map((k) => (n.home.at[k] + n.off[k] * grown) * (0.6 + 0.4 * grown) - look[k]);
      n.depth = m[6] * px + m[7] * py + m[8] * pz;
      n.scale = camera / (camera - n.depth);
      n.sx = width / 2 + (m[0] * px + m[1] * py + m[2] * pz) * base * zoom * n.scale;
      n.sy = height / 2 + (m[3] * px + m[4] * py + m[5] * pz) * base * zoom * n.scale;
      n.front = clamp((n.depth / seen + 1) / 2, 0, 1); // 0 far, 1 near
      // Close up, groups in front of or behind the one looked at step back.
      const goal = clamp(2.2 - Math.abs(n.depth) / seen, 0.12, 1) * (focus && n.home !== focus ? 0.15 : 1);
      n.here += (goal - n.here) * (still.matches ? 1 : 1 - Math.exp(-dt / 0.15));
      n.size = (n.kind === "tag" ? 2.5 + Math.sqrt(n.home.members.length) * 0.5 : n.kind === "post" ? 5 : 3.6) * n.scale * swell;
    }
    const lit = (n) => !pointed || n === pointed || pointed.near.has(n);
    pen.clearRect(0, 0, width, height);
    pen.strokeStyle = color.text;
    for (const { a, b, kind } of edges) {
      const on = pointed && (a === pointed || b === pointed) && kind !== "time";
      if (kind === "also" && !on) continue;
      const depth = (a.front + b.front) / 2;
      pen.globalAlpha = on ? 0.8 : { link: 0.6, home: 0.3, time: 0.4 }[kind] * (0.3 + 0.7 * depth) * (pointed ? 0.4 : 1) * Math.min(a.here, b.here);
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
    const rank = (n) => (n.kind === "tag" ? 2 + n.home.members.length / 1000 : n.front) + n.shown * 0.2;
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
    if (grip) {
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
      speedX += ((still.matches || pointed || zoomTo > 1.3 ? 0 : DRIFT) - speedX) * slow;
      speedY += (0 - speedY) * slow;
      turn(speedX * dt, speedY * dt);
    }
    const k = still.matches ? 1 : ease(dt, touching.size > 1 ? 0.04 : 0.16);
    zoom += (zoomTo - zoom) * k;
    look = look.map((v, i) => v + (lookTo[i] - v) * k);
    const moving = Math.abs(zoomTo - zoom) > 0.002 || look.some((v, i) => Math.abs(lookTo[i] - v) > 0.02);
    draw(dt);
    if (born < 1.2 || grip || moving || fading || (!still.matches && zoomTo <= 1.3 && !pointed) || Math.abs(speedX) + Math.abs(speedY) > 0.01) wake();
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
    canvas.style.cursor = n ? "pointer" : "";
    wake();
  }
  const pair = () => {
    const [a, b] = [...touching.values()];
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, gap: Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), 20) };
  };
  let pinch = null;
  function hold(e, moved) {
    grip = { x: e.clientX, y: e.clientY, moved };
    owedX = owedY = speedX = speedY = 0;
  }
  canvas.addEventListener("pointerdown", (e) => {
    if (e.button || touching.size > 1) return;
    canvas.setPointerCapture(e.pointerId);
    touching.set(e.pointerId, at(e));
    if (touching.size === 2) (grip = null), (pinch = pair()), (speedX = speedY = 0);
    else hold(e, 0);
    wake();
  });
  canvas.addEventListener("pointermove", (e) => {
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
    if (e.type === "pointerup" && moved <= 8) {
      speedX = speedY = 0;
      const n = find(at(e), e.pointerType === "mouse" ? 8 : 20);
      if (!n) goTo(null);
      else if (n.kind === "tag" && zoomTo < 1.5 && balls.length > 1) goTo(n.home), point(null);
      else {
        point(n);
        location.href = n.url;
      }
    }
    wake();
  }
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("pointerleave", () => !touching.size && point(null));
  // Pinching a trackpad arrives as a wheel with Ctrl, or as Safari's own gestures. An ordinary wheel scrolls the page.
  canvas.addEventListener("wheel", (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    zoomBy(Math.exp(-clamp(e.deltaY, -60, 60) * 0.01), ...at(e));
    focus = null;
    if (zoomTo < 1.02) goTo(null);
    wake();
  }, { passive: false });
  let gesture = 1;
  canvas.addEventListener("gesturestart", (e) => (e.preventDefault(), (gesture = 1)));
  canvas.addEventListener("gesturechange", (e) => {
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
