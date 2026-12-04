// Renders the .adoc document it is opened beside; the text editor next to it is where it changes.
// Scrolling follows the text editor both ways (relayed by the plugin's code from the minimap panel);
// Ctrl+click moves the text editor's caret to the clicked word (a heuristic: rendered text is searched in the block's source).
import { load, LoggerManager, MemoryLogger } from "./asciidoctor.js";
import { countWord, locate, wordAt } from "./locate.js";

const RENDER_DELAY_MS = 150;
// A scroll this soon after one we were told to make is its echo, not the user's.
const ECHO_MS = 200;
const LINE_CLASS = /\bline-(\d+)\b/;
const CELLS = ":scope > thead > tr > *, :scope > tbody > tr > *, :scope > tfoot > tr > *";

const content = document.getElementById("content");
const banner = document.getElementById("banner");
const scroller = document.scrollingElement;

function showBanner(lines) {
  banner.hidden = lines.length === 0;
  banner.textContent = lines.join("\n");
}

function describe(message) {
  const line = message.getSourceLocation()?.lineno;
  const text = `${message.getSeverity()}: ${message.getText()}`;
  return line ? `Line ${line}: ${text}` : text;
}

const sourceLine = (el) => Number(el.dataset.line);

/** The 1-based source line of each block as `data-line`: from the role it was given, and for table cells (which the converter gives no role) from the table model, in document order. */
function markLines(tables) {
  for (const el of content.querySelectorAll('[class*="line-"]')) {
    const m = LINE_CLASS.exec(el.className);
    if (m) el.dataset.line = m[1];
  }
  for (const table of tables) {
    const el = content.querySelector(`table[data-line="${table.getLineNumber()}"]`);
    const cells = [...table.rows.head, ...table.rows.body, ...table.rows.foot].flat();
    const domCells = el ? el.querySelectorAll(CELLS) : [];
    if (domCells.length !== cells.length) continue;
    cells.forEach((cell, i) => {
      const line = cell.getLineNumber();
      if (line) domCells[i].dataset.line = String(line);
    });
  }
}

/** The text position under the pointer, in WebKit's and the standard API. */
function caretAt(x, y) {
  if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(x, y);
    return p && { node: p.offsetNode, offset: p.offset };
  }
  const r = document.caretRangeFromPoint?.(x, y);
  return r && { node: r.startContainer, offset: r.startOffset };
}

/** `[{ line, top }]`, 1-based source lines in document order, `top` in scroll coordinates. */
function anchors() {
  return [...content.querySelectorAll("[data-line]")]
    .map((el) => ({ line: sourceLine(el), top: el.getBoundingClientRect().top + scroller.scrollTop }))
    .filter((a) => a.line > 0)
    .sort((a, b) => a.line - b.line);
}

/** Linear between the two anchors around `value`; `from`/`to` name the fields mapped. */
function interpolate(points, value, from, to) {
  if (points.length === 0) return 0;
  let i = points.findLastIndex((p) => p[from] <= value);
  if (i < 0) return points[0][to] * (value / Math.max(points[0][from], 1));
  const a = points[i];
  const b = points[i + 1];
  if (!b || b[from] === a[from]) return a[to];
  return a[to] + ((b[to] - a[to]) * (value - a[from])) / (b[from] - a[from]);
}

function start(bridge) {
  let text = "";
  let name = "";
  let timer = 0;
  let latestRender = 0;
  let echoUntil = 0;
  let pendingFrame = 0;

  async function render() {
    const thisRender = ++latestRender;
    const logger = new MemoryLogger();
    LoggerManager.setLogger(logger);
    try {
      // shortcut: secure mode ignores include:: and the page cannot load the project's images; upgrade with the wasm part reading project files.
      const doc = await load(text, { safe: "secure", sourcemap: true, attributes: { showtitle: "", "env-openidea": "" } });
      for (const block of doc.findBy()) {
        const line = block.getLineNumber();
        if (line) block.addRole(`line-${line}`);
      }
      const html = await doc.convert({ standalone: false });
      if (thisRender !== latestRender) return;
      content.innerHTML = html;
      markLines(doc.findBy({ context: "table" }));
      showBanner(logger.getMessages().map(describe));
    } catch (e) {
      if (thisRender !== latestRender) return;
      showBanner([`The preview failed: ${e instanceof Error ? e.message : String(e)}`]);
    }
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(render, RENDER_DELAY_MS);
  }

  const post = (op, line, column = 0) => bridge.postMessage(JSON.stringify({ op, line, column }));

  /** 0-based `{ line, column }` in the source of the word clicked in `block`; the block's first line when no word is under the pointer. */
  function sourcePosition(block, e) {
    const first = sourceLine(block) - 1;
    const caret = caretAt(e.clientX, e.clientY);
    const hit = caret?.node.nodeType === Node.TEXT_NODE && block.contains(caret.node) && wordAt(caret.node.data, caret.offset);
    if (!hit) return { line: first, column: 0 };
    const before = document.createRange();
    before.setStart(block, 0);
    before.setEnd(caret.node, hit.from);
    const occurrence = countWord(before.toString(), hit.word);
    // The block's source ends where the next block starts.
    const next = anchors().find((a) => a.line > first + 1);
    const last = next ? next.line - 2 : first + 200;
    return locate(text.split("\n"), first, last, hit.word, occurrence);
  }

  content.addEventListener("click", (e) => {
    const link = e.target.closest?.("a[href]");
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const block = e.target.closest?.("[data-line]");
      if (!block) return;
      const { line, column } = sourcePosition(block, e);
      post("goto", line, column);
      return;
    }
    // A followed link would replace the preview inside its frame: only in-page anchors move.
    if (!link) return;
    e.preventDefault();
    const href = link.getAttribute("href");
    if (href.startsWith("#")) document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView();
  });

  window.addEventListener("scroll", () => {
    if (Date.now() < echoUntil || pendingFrame) return;
    pendingFrame = requestAnimationFrame(() => {
      pendingFrame = 0;
      post("scroll", interpolate(anchors(), scroller.scrollTop, "top", "line") - 1);
    });
  });

  bridge.onMessage((raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    // shortcut: matched by file name, so two open files of the same name scroll together; upgrade if that bites.
    if (msg.op !== "scroll" || msg.path?.split(/[\\/]/).pop() !== name) return;
    echoUntil = Date.now() + ECHO_MS;
    scroller.scrollTop = interpolate(anchors(), msg.line + 1, "line", "top");
  });

  bridge.document.onChange((state) => {
    text = state.text;
    schedule();
  });
  bridge.document
    .get()
    .then((doc) => {
      text = doc.text;
      name = doc.name;
      return render();
    })
    .catch((e) => showBanner([`The preview could not start: ${e instanceof Error ? e.message : String(e)}`]));
}

if (window.openidea) start(window.openidea);
else document.body.textContent = "This page runs inside OpenIDEA.";
