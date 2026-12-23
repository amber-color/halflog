// Plays a YouTube video in place of its picture. Without this the picture is an ordinary link.
document.addEventListener("click", (e) => {
  const link = e.target.closest("a[data-video]");
  if (!link || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  const frame = document.createElement("iframe");
  frame.src = `https://www.youtube-nocookie.com/embed/${link.dataset.video}?autoplay=1&playsinline=1&rel=0&start=${link.dataset.start || 0}`;
  frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
  frame.allowFullscreen = true;
  frame.title = link.getAttribute("aria-label") || "YouTube";
  frame.className = "player";
  link.querySelector(".screen").replaceWith(frame);
  frame.focus();
});

// A card whose picture has gone keeps its words.
for (const image of document.querySelectorAll(".card img")) {
  const drop = () => image.remove();
  if (image.complete && !image.naturalWidth) drop();
  else image.addEventListener("error", drop);
}
