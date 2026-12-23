// Lists and pictures float up into place as they come into view.
// A picture still on its way shows a passing light, then comes into focus.
// Loaded in the head so nothing is painted before it hides them; without it everything is simply there.
(() => {
  document.documentElement.classList.add("rise");
  const watch = new IntersectionObserver((entries) => {
    let turn = 0;
    for (const { isIntersecting, target, boundingClientRect: box } of entries) {
      const passed = box.bottom < 0; // returning to a page part-way down
      if (!isIntersecting && !passed) continue;
      watch.unobserve(target);
      if (!passed) target.style.animationDelay = `${Math.min(turn++, 11) * 60}ms`; // one after another
      target.classList.add(passed ? "there" : "up");
    }
  }, { rootMargin: "0px 0px -5% 0px" });
  function wait(img) {
    if (img.complete && (img.naturalWidth || img.loading !== "lazy")) return; // already here: no show
    img.classList.add("loading");
    const end = (name) => () => (img.classList.remove("loading"), name && img.classList.add(name));
    img.addEventListener("load", () => img.decode().catch(() => {}).then(end("loaded")), { once: true });
    img.addEventListener("error", end(), { once: true });
  }
  const met = new WeakSet();
  const look = () => {
    document.querySelectorAll("main img").forEach((img) => met.has(img) || (met.add(img), wait(img)));
    document.querySelectorAll("main article:not(.single, .up, .there), .gallery > a:not(.up, .there)").forEach((e) => watch.observe(e));
  };
  document.addEventListener("DOMContentLoaded", look);
  document.addEventListener("morepictures", look);
})();
