// The picture page goes on by itself: the next page is fetched before its end comes into view.
// Without this script the arrows at the bottom still work.
(() => {
  const gallery = document.querySelector(".gallery");
  let pager = document.querySelector(".pager");
  if (!gallery || !pager?.querySelector("[rel=next]")) return;
  const key = (a) => a.pathname + a.querySelector("img").getAttribute("src");
  const seen = new Set([...gallery.children].map(key));
  let added = 0, busy = false;

  async function more() {
    const next = pager?.querySelector("[rel=next]");
    if (!next || busy) return false;
    busy = true;
    const html = await fetch(next.href).then((r) => (r.ok ? r.text() : null)).catch(() => null);
    busy = false;
    if (html === null) return pager.classList.remove("waiting"), false; // the arrow is there to try again
    const page = new DOMParser().parseFromString(html, "text/html");
    const cells = [...page.querySelectorAll(".gallery > a")].map((a) => document.importNode(a, true)).filter((a) => !seen.has(key(a)));
    cells.forEach((a) => seen.add(key(a)));
    gallery.append(...cells);
    added++;
    const after = page.querySelector(".pager [rel=next]");
    if (after) next.href = after.href;
    else pager.remove(), (pager = null);
    document.dispatchEvent(new Event("morepictures"));
    return true;
  }

  async function fill() {
    while (pager && pager.getBoundingClientRect().top < innerHeight + 1200) if (!(await more())) break;
  }
  const watch = new IntersectionObserver(([entry]) => entry.isIntersecting && fill(), { rootMargin: "1200px" });

  // Coming back from a post returns to the same spot.
  addEventListener("pagehide", () => history.replaceState({ added, y: scrollY }, ""));
  (async () => {
    pager.classList.add("waiting");
    const { added: before = 0, y = 0 } = history.state ?? {};
    while (added < before) if (!(await more())) break;
    if (before) scrollTo(0, y);
    if (pager) watch.observe(pager);
  })();
})();
