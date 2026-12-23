// Buttons beside a block of code: copy it all, and fold long lines where there are any.
for (const block of document.querySelectorAll(".code")) {
  const pre = block.querySelector("pre");
  const tools = block.querySelector(".code-tools");
  const [copy, wrap] = tools.children;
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
  new ResizeObserver(() => (wrap.hidden = !pre.classList.contains("wrap") && pre.scrollWidth <= pre.clientWidth)).observe(pre);
}
