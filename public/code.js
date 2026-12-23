// Buttons beside a block of code: copy it all, and fold long lines where there are any.
for (const block of document.querySelectorAll(".code")) {
  const pre = block.querySelector("pre");
  const tools = block.querySelector(".code-tools");
  const [wrap, copy] = tools.children;
  tools.hidden = false;
  let timer;
  copy.addEventListener("click", async () => {
    const done = await navigator.clipboard.writeText(pre.textContent).then(() => true, () => false);
    if (!done) return getSelection().selectAllChildren(pre); // at least leave it selected
    copy.classList.add("done");
    copy.setAttribute("aria-label", "コピーしました");
    clearTimeout(timer);
    timer = setTimeout(() => (copy.classList.remove("done"), copy.setAttribute("aria-label", "コピー")), 1600);
  });
  wrap.addEventListener("click", () => wrap.setAttribute("aria-pressed", pre.classList.toggle("wrap")));
  // Measured against the room beside a lone copy button, so moving the buttons above the code cannot change the answer.
  new ResizeObserver(() => {
    if (pre.classList.contains("wrap")) return;
    const long = pre.firstChild.getBoundingClientRect().width + 76 > block.clientWidth;
    wrap.hidden = !long;
    block.classList.toggle("long", long);
  }).observe(block);
}
