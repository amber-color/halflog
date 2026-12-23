// Lists and pictures float up into place as they come into view.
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
  const look = () => document.querySelectorAll("main article:not(.single, .up, .there), .gallery > a:not(.up, .there)").forEach((e) => watch.observe(e));
  document.addEventListener("DOMContentLoaded", look);
  document.addEventListener("morepictures", look);
})();
