// The posts as a network in space. Drag to turn it, tap a dot to open the post.
// Plain canvas, no library: positions are settled by a small force simulation, then rotated and projected.
(async () => {
  const canvas = document.querySelector(".graph canvas");
  const response = canvas && (await fetch("/graph.json").catch(() => null));
  if (!response?.ok) return;
  const data = await response.json();
  const pen = canvas.getContext("2d");
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  // Start evenly spread over a ball, so the same posts always settle into the same shape.
  const nodes = data.nodes.map((n, i, all) => {
    const y = 1 - (2 * (i + 0.5)) / all.length;
    const r = Math.sqrt(1 - y * y);
    return { ...n, x: 60 * r * Math.cos(i * 2.4), y: 60 * y, z: 60 * r * Math.sin(i * 2.4), vx: 0, vy: 0, vz: 0, shown: 0, wide: 0, near: new Set() };
  });
  const edges = data.edges.map(([a, b, kind]) => ({ a: nodes[a], b: nodes[b], kind }));
  for (const { a, b, kind } of edges) if (kind !== "time") a.near.add(b), b.near.add(a);

  const LENGTH = { link: 34, tag: 34, time: 48 };
  const PULL = { link: 0.09, tag: 0.07, time: 0.02 };
  let heat = 1;
  function settle() {
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
        const f = (260 * heat) / Math.max(dx * dx + dy * dy + dz * dz, 30) ** 1.5;
        a.vx += dx * f; a.vy += dy * f; a.vz += dz * f;
        b.vx -= dx * f; b.vy -= dy * f; b.vz -= dz * f;
      }
      a.vx -= a.x * 0.012 * heat; a.vy -= a.y * 0.012 * heat; a.vz -= a.z * 0.012 * heat;
    }
    for (const { a, b, kind } of edges) {
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const d = Math.hypot(dx, dy, dz) || 1;
      const f = ((d - LENGTH[kind]) / d) * PULL[kind] * heat;
      a.vx += dx * f; a.vy += dy * f; a.vz += dz * f;
      b.vx -= dx * f; b.vy -= dy * f; b.vz -= dz * f;
    }
    for (const n of nodes) {
      n.vx *= 0.8; n.vy *= 0.8; n.vz *= 0.8;
      n.x += n.vx; n.y += n.vy; n.z += n.vz;
    }
    for (const k of ["x", "y", "z"]) {
      const middle = nodes.reduce((sum, n) => sum + n[k], 0) / nodes.length;
      for (const n of nodes) n[k] -= middle;
    }
    heat *= 0.985;
  }

  // Orientation as a 3x3 matrix: turning always follows the finger, whichever way up the figure is.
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

  let width = 0, height = 0, reach = 60, color = {};
  function measure() {
    const box = canvas.getBoundingClientRect();
    const ratio = Math.min(devicePixelRatio || 1, 2);
    width = box.width; height = box.height;
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    const css = getComputedStyle(document.documentElement);
    for (const k of ["text", "soft", "bg"]) color[k] = css.getPropertyValue(`--${k}`).trim();
    color.font = getComputedStyle(document.body).fontFamily;
  }

  let pointed = null;
  function draw(dt) {
    const far = Math.max(...nodes.map((n) => Math.hypot(n.x, n.y, n.z)), 30);
    reach += (far - reach) * 0.1;
    const camera = reach * 3;
    const zoom = (Math.min(width * 0.42, height * 0.43) / reach) * 0.94;
    for (const n of nodes) {
      const x = m[0] * n.x + m[1] * n.y + m[2] * n.z;
      const y = m[3] * n.x + m[4] * n.y + m[5] * n.z;
      n.depth = m[6] * n.x + m[7] * n.y + m[8] * n.z;
      n.scale = camera / (camera - n.depth);
      n.sx = width / 2 + x * zoom * n.scale;
      n.sy = height / 2 + y * zoom * n.scale;
      n.front = Math.min(Math.max((n.depth / reach + 1) / 2, 0), 1); // 0 far, 1 near
      n.size = { post: 5.5, note: 4, tag: 2.5 }[n.kind] * n.scale * (nodes.length > 120 ? 0.75 : 1);
    }
    const lit = (n) => !pointed || n === pointed || pointed.near.has(n);
    pen.clearRect(0, 0, width, height);
    pen.strokeStyle = color.text;
    for (const { a, b, kind } of edges) {
      const on = pointed && (a === pointed || b === pointed) && kind !== "time";
      const depth = (a.front + b.front) / 2;
      pen.globalAlpha = on ? 0.9 : ({ link: 0.55, tag: 0.4, time: nodes.length > 14 ? 0.15 : 0.4 }[kind] * (0.3 + 0.7 * depth) * (pointed ? 0.4 : 1));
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
      pen.globalAlpha = 1;
      pen.fillStyle = color.bg; // hides the lines behind the dot
      pen.fill();
      pen.globalAlpha = (0.25 + 0.75 * n.front) * (lit(n) ? 1 : 0.25);
      pen.fillStyle = n.kind === "tag" ? color.soft : color.text;
      pen.fill();
    }
    // Names from front to back, leaving out any that would overlap. One already showing goes first
    // and each fades in and out, so names do not flicker as the figure turns.
    const taken = [];
    const chosen = new Set();
    const many = nodes.length > 14 && !pointed;
    const named = pointed ? [pointed, ...pointed.near] : [...nodes].sort((a, b) => b.front + b.shown * 0.2 - a.front - a.shown * 0.2);
    pen.textAlign = "center";
    pen.textBaseline = "top";
    pen.lineJoin = "round";
    pen.lineWidth = 3;
    const font = (n) => `${n.kind === "post" ? 600 : 400} ${n.kind === "tag" ? 10 : 11}px ${color.font}`;
    for (const n of named) {
      if (many && (n.front + n.shown * 0.1 < 0.62 || taken.length >= Math.max(6, width / 60))) continue;
      if (!n.wide) (pen.font = font(n)), (n.wide = pen.measureText(n.label).width);
      const x = Math.min(Math.max(n.sx, n.wide / 2 + 2), width - n.wide / 2 - 2);
      const top = n.sy + n.size + 4;
      const box = [x - n.wide / 2 - 3, top - 2, x + n.wide / 2 + 3, top + 12];
      if (box[3] > height || taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
      taken.push(box);
      chosen.add(n);
    }
    fading = false;
    const step = ease(dt, 0.12);
    for (const n of order) {
      const goal = chosen.has(n) ? 1 : 0;
      n.shown += (goal - n.shown) * step;
      if (Math.abs(goal - n.shown) < 0.02) n.shown = goal;
      else fading = true;
      if (!n.shown) continue;
      const x = Math.min(Math.max(n.sx, n.wide / 2 + 2), width - n.wide / 2 - 2);
      const top = n.sy + n.size + 4;
      pen.font = font(n);
      pen.globalAlpha = 0.85 * n.shown; // a rim in the background colour keeps names readable over lines
      pen.strokeStyle = color.bg;
      pen.strokeText(n.label, x, top);
      pen.globalAlpha = (n === pointed ? 1 : 0.25 + 0.7 * n.front) * n.shown;
      pen.fillStyle = n.kind === "tag" ? color.soft : color.text;
      pen.fillText(n.label, x, top);
    }
    pen.globalAlpha = 1;
  }

  // Everything below is measured in seconds, so it moves alike at 30, 60 or 120 frames a second.
  const DRIFT = 0.28; // radians a second: one turn in about 22 seconds
  const ease = (dt, seconds) => 1 - Math.exp(-dt / seconds);
  let grip = null, frame = 0, last = 0, visible = false, fading = false;
  let owedX = 0, owedY = 0; // how far the finger is ahead of the figure
  let speedX = 0, speedY = 0;
  function tick(now) {
    frame = 0;
    const dt = Math.min(Math.max(now - last, 1), 50) / 1000;
    last = now;
    if (heat > 0.03) settle();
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
      const slow = ease(dt, 0.9);
      speedX += ((still.matches || pointed ? 0 : DRIFT) - speedX) * slow;
      speedY += (0 - speedY) * slow;
      turn(speedX * dt, speedY * dt);
    }
    draw(dt);
    if (heat > 0.03 || grip || fading || !still.matches || Math.abs(speedX) + Math.abs(speedY) > 0.01) wake();
  }
  function wake() {
    if (frame || !visible || document.hidden) return;
    if (performance.now() - last > 100) last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  const at = (e) => {
    const box = canvas.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  };
  function find(e, slack) {
    const [x, y] = at(e);
    let best = null, least = Infinity;
    for (const n of nodes) {
      const d = Math.hypot(n.sx - x, n.sy - y) - n.size - n.front * 4; // the nearer dot wins a tie
      if (d < slack && d < least) (least = d), (best = n);
    }
    return best;
  }
  function point(n) {
    if (n === pointed) return;
    pointed = n;
    canvas.style.cursor = n ? "pointer" : "";
    wake();
  }
  canvas.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary || e.button) return;
    canvas.setPointerCapture(e.pointerId);
    grip = { x: e.clientX, y: e.clientY, moved: 0 };
    owedX = owedY = speedX = speedY = 0;
    wake();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!e.isPrimary) return;
    if (!grip) return e.pointerType === "mouse" && point(find(e, 8));
    const dx = e.clientX - grip.x, dy = e.clientY - grip.y;
    grip.moved += Math.hypot(dx, dy);
    if (grip.moved > 8) point(null);
    owedX += dx * 0.009;
    owedY -= dy * 0.009;
    Object.assign(grip, { x: e.clientX, y: e.clientY });
    wake();
  });
  const release = (e) => {
    if (!grip || !e.isPrimary) return;
    const { moved } = grip;
    grip = null;
    speedX = Math.min(Math.max(speedX, -7), 7);
    speedY = Math.min(Math.max(speedY, -7), 7);
    const n = e.type === "pointerup" && moved <= 8 ? find(e, e.pointerType === "mouse" ? 8 : 18) : null;
    if (n) {
      point(n);
      location.href = n.url;
    }
    wake();
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("pointerleave", () => !grip && point(null));

  measure();
  while (heat > (still.matches ? 0.03 : 0.5)) settle(); // the roughest movement happens before anything is shown
  new ResizeObserver(() => (measure(), wake())).observe(canvas);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => (measure(), wake()));
  document.addEventListener("visibilitychange", wake);
  addEventListener("pageshow", () => (point(null), wake()));
  new IntersectionObserver(([entry]) => ((visible = entry.isIntersecting), wake())).observe(canvas);
})();
