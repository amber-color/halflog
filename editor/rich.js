import { Schema, Node } from "prosemirror-model";
import { EditorState, Plugin, TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { baseKeymap, chainCommands, exitCode, lift, setBlockType, toggleMark, wrapIn } from "prosemirror-commands";
import { keymap } from "prosemirror-keymap";
import { closeHistory, history, redo, undo } from "prosemirror-history";
import { InputRule, inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule } from "prosemirror-inputrules";
import { splitListItem, wrapInList } from "prosemirror-schema-list";
import { gapCursor } from "prosemirror-gapcursor";
import { safeUrl } from "../src/markdown.js";
import { toDoc, toMarkdown } from "./convert.js";

// Only what the saved Markdown can hold, so nothing visible in the editor is lost on saving.
const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*", parseDOM: [{ tag: "p" }], toDOM: () => ["p", 0] },
    heading: {
      group: "block", content: "inline*", defining: true, attrs: { level: { default: 1 } },
      parseDOM: [1, 2, 3, 4, 5, 6].map((n) => ({ tag: `h${n}`, attrs: { level: Math.min(Math.max(n - 1, 1), 4) } })),
      toDOM: (n) => [`h${n.attrs.level + 1}`, 0],
    },
    blockquote: { group: "block", content: "paragraph+", defining: true, parseDOM: [{ tag: "blockquote" }], toDOM: () => ["blockquote", 0] },
    bullet_list: { group: "block", content: "list_item+", parseDOM: [{ tag: "ul" }], toDOM: () => ["ul", 0] },
    ordered_list: {
      group: "block", content: "list_item+", attrs: { start: { default: 1 } },
      parseDOM: [{ tag: "ol", getAttrs: (d) => ({ start: d.start > 0 ? d.start : 1 }) }],
      toDOM: (n) => (n.attrs.start === 1 ? ["ol", 0] : ["ol", { start: n.attrs.start }, 0]),
    },
    list_item: { content: "paragraph", defining: true, parseDOM: [{ tag: "li" }], toDOM: () => ["li", 0] },
    code_block: { group: "block", content: "text*", marks: "", code: true, defining: true, parseDOM: [{ tag: "pre", preserveWhitespace: "full" }], toDOM: () => ["pre", ["code", 0]] },
    horizontal_rule: { group: "block", parseDOM: [{ tag: "hr" }], toDOM: () => ["hr"] },
    image: {
      group: "inline", inline: true, draggable: true, attrs: { src: {}, alt: { default: "" } },
      parseDOM: [{ tag: "img[src]", getAttrs: (d) => (safeUrl(d.getAttribute("src")) ? { src: d.getAttribute("src"), alt: d.alt } : false) }],
      toDOM: (n) => ["img", n.attrs],
    },
    text: { group: "inline" },
  },
  marks: {
    link: {
      inclusive: false, attrs: { href: {} },
      parseDOM: [{ tag: "a[href]", getAttrs: (d) => (safeUrl(d.getAttribute("href")) ? { href: d.getAttribute("href") } : false) }],
      toDOM: (m) => ["a", { href: m.attrs.href }, 0],
    },
    strong: { parseDOM: [{ tag: "strong" }, { tag: "b", getAttrs: (d) => d.style.fontWeight !== "normal" && null }, { style: "font-weight", getAttrs: (v) => /^(bold|[6-9]00)$/.test(v) && null }], toDOM: () => ["strong", 0] },
    code: { excludes: "_", parseDOM: [{ tag: "code" }], toDOM: () => ["code", 0] },
  },
});
const { nodes: N, marks: M } = schema;

const markRule = (pattern, type) =>
  new InputRule(pattern, (state, match, start, end) => {
    if (!state.doc.resolve(start).parent.type.allowsMarkType(type)) return null;
    return state.tr.replaceWith(start, end, schema.text(match[1], [type.create()])).removeStoredMark(type);
  });
const rules = inputRules({
  rules: [
    textblockTypeInputRule(/^(#{1,4}) $/, N.heading, (m) => ({ level: m[1].length })),
    wrappingInputRule(/^> $/, N.blockquote),
    wrappingInputRule(/^[-*] $/, N.bullet_list),
    wrappingInputRule(/^(\d+)\. $/, N.ordered_list, (m) => ({ start: Number(m[1]) })),
    textblockTypeInputRule(/^```$/, N.code_block),
    markRule(/\*\*([^*]+)\*\*$/, M.strong),
    markRule(/`([^`]+)`$/, M.code),
  ],
});

/** There is always an empty line to tap below a code block, list, quote or rule. */
const lastLine = new Plugin({
  appendTransaction: (_, __, state) =>
    state.doc.lastChild.type === N.paragraph ? null : state.tr.insert(state.doc.content.size, N.paragraph.create()),
});

function around(state, type) {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type === type) return $from.node(d);
  return null;
}

const setBlock = (type, attrs) => (state, dispatch) => {
  const here = state.selection.$from.parent;
  const on = here.type === type && (!attrs || here.attrs.level === attrs.level);
  return setBlockType(on ? N.paragraph : type, on ? null : attrs)(state, dispatch);
};

/** Turns a list on, off, or into the other kind. */
const toggleList = (type) => (state, dispatch) => {
  if (around(state, type)) return linesFromList(state, dispatch);
  const { $from } = state.selection;
  const other = type === N.bullet_list ? N.ordered_list : N.bullet_list;
  for (let d = $from.depth; d > 0; d--)
    if ($from.node(d).type === other) {
      dispatch?.(state.tr.setNodeMarkup($from.before(d), type));
      return true;
    }
  if (!$from.sameParent(state.selection.$to)) return listFromLines(type)(state, dispatch);
  return wrapInList(type)(state, dispatch);
};

/** The selected items become ordinary lines; items before and after stay lists. */
const linesFromList = (state, dispatch) => {
  const { $from, $to } = state.selection;
  const list = $from.node(1);
  const first = $from.index(1);
  const last = $to.depth > 0 && $to.before(1) === $from.before(1) ? $to.index(1) : list.childCount - 1;
  if (!dispatch) return true;
  const items = [];
  list.forEach((item) => items.push(item));
  const start = $from.before(1);
  const head = first > 0 ? [list.type.create(list.attrs, items.slice(0, first))] : [];
  const lines = items.slice(first, last + 1).map((item) => item.firstChild);
  const tail = last + 1 < items.length ? [list.type.create(null, items.slice(last + 1))] : [];
  const size = (nodes) => nodes.reduce((n, node) => n + node.nodeSize, 0);
  const tr = state.tr.replaceWith(start, start + list.nodeSize, [...head, ...lines, ...tail]);
  const from = start + size(head) + 1;
  const to = start + size(head) + size(lines) - 1;
  const cursor = from + $from.parentOffset;
  dispatch(tr.setSelection(state.selection.empty ? TextSelection.create(tr.doc, cursor) : TextSelection.create(tr.doc, from, to)));
  return true;
};

/** Several selected lines become one item each. */
const listFromLines = (type) => (state, dispatch) => {
  const { $from, $to } = state.selection;
  if ($from.depth !== 1 || $to.depth !== 1) return false;
  const items = [];
  for (let i = $from.index(0); i <= $to.index(0); i++) {
    const line = state.doc.child(i);
    if (line.type !== N.paragraph) return false;
    if (line.content.size) items.push(N.list_item.create(null, line));
  }
  if (!items.length) return false;
  if (dispatch) {
    const start = $from.before(1);
    const list = type.create(null, items);
    const tr = state.tr.replaceWith(start, $to.after(1), list);
    // Keep the new items selected, so the next tap still applies to them.
    dispatch(tr.setSelection(TextSelection.create(tr.doc, start + 3, start + list.nodeSize - 3)));
  }
  return true;
};

export const commands = {
  heading: setBlock(N.heading, { level: 1 }),
  subheading: setBlock(N.heading, { level: 2 }),
  bold: toggleMark(M.strong),
  bullets: toggleList(N.bullet_list),
  numbers: toggleList(N.ordered_list),
  quote: (state, dispatch) => (around(state, N.blockquote) ? lift(state, dispatch) : wrapIn(N.blockquote)(state, dispatch)),
  code: setBlock(N.code_block),
  rule: (state, dispatch) => {
    if (state.selection.$from.depth !== 1) return false;
    dispatch?.(state.tr.replaceSelectionWith(N.horizontal_rule.create()).scrollIntoView());
    return true;
  },
  undo,
  redo,
};

function active(state, name) {
  const { $from, empty, from, to } = state.selection;
  if (name === "bold") return empty ? !!M.strong.isInSet(state.storedMarks || $from.marks()) : state.doc.rangeHasMark(from, to, M.strong);
  if (name === "link") return empty ? !!M.link.isInSet($from.marks()) : state.doc.rangeHasMark(from, to, M.link);
  if (name === "heading" || name === "subheading") return $from.parent.type === N.heading && $from.parent.attrs.level === (name === "heading" ? 1 : 2);
  const type = { bullets: N.bullet_list, numbers: N.ordered_list, quote: N.blockquote, code: N.code_block }[name];
  return type ? !!around(state, type) : false;
}

/** The stretch of text around the cursor that shares one link. */
function linkRange(state) {
  const { from, to, empty, $from } = state.selection;
  if (!empty) return { from, to };
  const mark = M.link.isInSet($from.marks());
  if (!mark) return { from, to };
  let start = $from.start();
  let range = null;
  $from.parent.forEach((child, offset) => {
    const a = start + offset;
    const b = a + child.nodeSize;
    if (!mark.isInSet(child.marks)) return;
    if (range && range.to === a) range.to = b;
    else if (!range || range.to < from) range = { from: a, to: b };
  });
  return range ?? { from, to };
}

const newState = (markdown) =>
  EditorState.create({
    doc: Node.fromJSON(schema, toDoc(markdown)),
    plugins: [
      rules,
      history(),
      keymap({
        "Mod-z": undo, "Shift-Mod-z": redo, "Mod-y": redo, "Mod-b": commands.bold,
        Enter: splitListItem(N.list_item), Backspace: undoInputRule,
        "Shift-Enter": (s, d, v) => chainCommands(exitCode, splitListItem(N.list_item), baseKeymap.Enter)(s, d, v),
      }),
      keymap(baseKeymap),
      gapCursor(),
      lastLine,
    ],
  });

export function createRich(place, { markdown, label, onChange, onUpdate, onFiles }) {
  const view = new EditorView(place, {
    state: newState(markdown),
    attributes: { class: "body", role: "textbox", "aria-multiline": "true", "aria-label": label },
    // A line break inside pasted text becomes a line of its own.
    transformPastedHTML: (html) => html.replace(/<br[^>]*Apple-interchange-newline[^>]*>/gi, "").replace(/<br[^>]*>/gi, "</p><p>"),
    clipboardTextSerializer: (slice) => slice.content.textBetween(0, slice.content.size, "\n"),
    handlePaste: (_, e) => take(e, e.clipboardData),
    handleDrop: (_, e, __, moved) => !moved && take(e, e.dataTransfer),
    dispatchTransaction(tr) {
      view.updateState(view.state.apply(tr));
      if (tr.docChanged) onChange();
      onUpdate();
    },
  });
  function take(e, data) {
    const files = [...(data?.files ?? [])].filter((f) => f.type.startsWith("image/"));
    // Office apps attach a picture of copied text; the text is what was meant.
    if (!files.length || data.getData("text/plain")) return false;
    e.preventDefault();
    onFiles(files);
    return true;
  }
  return {
    get markdown() {
      return toMarkdown(view.state.doc.toJSON());
    },
    set markdown(text) {
      view.updateState(newState(text));
      onUpdate();
    },
    focus: () => view.focus(),
    run(name) {
      // Each button press is its own undo step, however quickly they follow each other.
      const own = name === "undo" || name === "redo" ? view.dispatch : (tr) => view.dispatch(closeHistory(tr));
      commands[name](view.state, own, view);
      view.focus();
    },
    can: (name) => commands[name]?.(view.state) ?? true,
    active: (name) => active(view.state, name),
    insertImage(src) {
      // Each picture gets a line of its own, with the cursor on the line after it.
      const { $from } = view.state.selection;
      const line = N.paragraph.create(null, N.image.create({ src }));
      const empty = $from.depth === 1 && $from.parent.type === N.paragraph && !$from.parent.content.size;
      const [a, b] = $from.depth === 0 ? [$from.pos, $from.pos] : [empty ? $from.before(1) : $from.after(1), $from.after(1)];
      const tr = view.state.tr.replaceWith(a, b, [line, N.paragraph.create()]);
      tr.setSelection(TextSelection.create(tr.doc, a + line.nodeSize + 1));
      view.dispatch(tr.scrollIntoView());
    },
    linkAt() {
      const { $from, from, to, empty } = view.state.selection;
      let href = empty ? M.link.isInSet($from.marks())?.attrs.href : "";
      if (!empty) view.state.doc.nodesBetween(from, to, (n) => void (href ||= M.link.isInSet(n.marks)?.attrs.href));
      return href ?? "";
    },
    setLink(href) {
      const { from, to } = linkRange(view.state);
      const tr = view.state.tr;
      if (!href) tr.removeMark(from, to, M.link);
      else if (from === to) tr.replaceSelectionWith(schema.text(href, [M.link.create({ href })]), false);
      else tr.removeMark(from, to, M.link).addMark(from, to, M.link.create({ href }));
      view.dispatch(tr);
      view.focus();
    },
  };
}
