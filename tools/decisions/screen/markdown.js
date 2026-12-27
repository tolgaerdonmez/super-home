// A small Markdown renderer for the decision page. It never trusts the text: every character is
// escaped and only http(s), mailto and tel links become anchors. Raw HTML stays visible text.
const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (ch) => ESCAPES[ch]);

const safeUrl = (url) => {
  const raw = String(url ?? "").trim().replace(/^<|>$/g, "");
  if (!raw || /[\u0000-\u001f\u007f\s]/.test(raw)) return null;
  return /^(https?:\/\/|mailto:|tel:)/i.test(raw) ? raw : null;
};

const link = (href, label, title) =>
  `<a href="${escapeHtml(href)}"${title ? ` title="${escapeHtml(title)}"` : ""} target="_blank" rel="noreferrer noopener">${label}</a>`;

/** Inline Markdown: emphasis, code, links, bare URLs. Newlines become `<br>`. */
function inline(text) {
  const s = String(text ?? "");
  let out = "", i = 0;
  while (i < s.length) {
    const ch = s[i], rest = s.slice(i);
    if (ch === "\n") { out += "<br>"; i++; continue; }
    if (ch === "\\" && i + 1 < s.length && /[\\`*_{}\[\]()#+\-.!>~|]/.test(s[i + 1])) {
      out += escapeHtml(s[i + 1]); i += 2; continue;
    }
    if (ch === "`") {
      let n = 1; while (s[i + n] === "`") n++;
      const fence = "`".repeat(n), close = s.indexOf(fence, i + n);
      if (close !== -1) {
        out += `<code>${escapeHtml(s.slice(i + n, close).replace(/\s*\n\s*/g, " "))}</code>`;
        i = close + n; continue;
      }
    }
    if (rest.startsWith("![")) {
      const m = /^!\[([^\]]*)\]\(\s*(<[^>\n]*>|(?:[^()\s]|\([^()\s]*\))+)(?:\s+(?:"([^"]*)"|'([^']*)'))?\s*\)/.exec(rest);
      if (m) { out += `<span class="md-image">${inline(m[1])}</span>`; i += m[0].length; continue; }
    }
    if (ch === "[") {
      const m = /^\[((?:\\.|[^\]\\])*)\]\(\s*(<[^>\n]*>|(?:[^()\s]|\([^()\s]*\))+)(?:\s+(?:"([^"]*)"|'([^']*)'))?\s*\)/.exec(rest);
      if (m) {
        const href = safeUrl(m[2]), label = inline(m[1]);
        out += href ? link(href, label, m[3] ?? m[4]) : label;
        i += m[0].length; continue;
      }
    }
    if (ch === "<") {
      const m = /^<((?:https?:\/\/|mailto:)[^>\s]+)>/.exec(rest);
      if (m) {
        const href = safeUrl(m[1]);
        if (href) {
          const shown = m[1].startsWith("mailto:") ? m[1].slice(7) : m[1].replace(/^https?:\/\//i, "");
          out += link(href, escapeHtml(shown));
          i += m[0].length; continue;
        }
      }
    }
    if (rest.startsWith("**") || rest.startsWith("__")) {
      const mark = rest.slice(0, 2), end = s.indexOf(mark, i + 2);
      if (end > i + 2 && !/\s/.test(s[i + 2]) && !/\s/.test(s[end - 1])) {
        out += `<strong>${inline(s.slice(i + 2, end))}</strong>`; i = end + 2; continue;
      }
    }
    if (rest.startsWith("~~")) {
      const end = s.indexOf("~~", i + 2);
      if (end > i + 2) { out += `<del>${inline(s.slice(i + 2, end))}</del>`; i = end + 2; continue; }
    }
    if (ch === "*" || (ch === "_" && (i === 0 || !/[\p{L}\p{N}]/u.test(s[i - 1])))) {
      const end = s.indexOf(ch, i + 1);
      if (end > i + 1 && !/\s/.test(s[i + 1]) && !/\s/.test(s[end - 1]) && !(ch === "_" && /[\p{L}\p{N}]/u.test(s[end + 1] ?? ""))) {
        out += `<em>${inline(s.slice(i + 1, end))}</em>`; i = end + 1; continue;
      }
    }
    if (/^https?:\/\//i.test(rest)) {
      const m = /^https?:\/\/[^\s<>"'`)]+/.exec(rest);
      if (m) {
        const url = m[0].replace(/[.,;:!?]+$/, ""), tail = m[0].slice(url.length), href = safeUrl(url);
        if (href) {
          out += link(href, escapeHtml(url.replace(/^https?:\/\/(www\.)?/i, ""))) + escapeHtml(tail);
          i += m[0].length; continue;
        }
      }
    }
    out += escapeHtml(ch); i++;
  }
  return out;
}

const separatorRow = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
function splitRow(line) {
  const text = line.trim().replace(/^\|/, "").replace(/\|$/, ""), cells = [];
  let cur = "";
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\\" && text[i + 1] === "|") { cur += "|"; i++; continue; }
    if (text[i] === "|") { cells.push(cur.trim()); cur = ""; } else cur += text[i];
  }
  cells.push(cur.trim());
  return cells;
}
const isTableStart = (line, next) =>
  Boolean(line?.includes("|") && next?.includes("-") && separatorRow.test(next) && splitRow(line).length === splitRow(next).length);

function listMatch(line) {
  const m = /^(\s*)([-*+]|\d{1,9}[.)])(\s+)(.*)$/.exec(line);
  if (!m) return null;
  let content = m[4], checked;
  const task = /^\[([ xX])\]\s+(.*)$/.exec(content);
  if (task) { checked = task[1].toLowerCase() === "x"; content = task[2]; }
  return { indent: m[1].length, ordered: /\d/.test(m[2]), markerWidth: m[2].length + m[3].length, content, checked };
}

function blocks(text) {
  const lines = text.split("\n");
  let out = "", i = 0;
  const blockStart = (line, next) =>
    /^\s{0,3}(`{3,}|~{3,})/.test(line) || /^\s{0,3}#{1,6}\s+/.test(line) || /^\s{0,3}>/.test(line) ||
    /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line) || Boolean(listMatch(line)) || isTableStart(line, next);

  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*$/.test(line)) { i++; continue; }
    const fence = /^\s{0,3}(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/.exec(line);
    if (fence) {
      const mark = fence[1][0], len = fence[1].length, lang = fence[2] || "", code = [];
      const close = new RegExp(`^\\s{0,3}${mark}{${len},}\\s*$`);
      i++;
      while (i < lines.length && !close.test(lines[i])) { code.push(lines[i]); i++; }
      if (i < lines.length) i++;
      const cls = lang ? ` class="language-${escapeHtml(lang.replace(/[^\w+#.-]/g, ""))}"` : "";
      out += `<pre><code${cls}>${escapeHtml(code.join("\n"))}${code.length ? "\n" : ""}</code></pre>`;
      continue;
    }
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) { const n = heading[1].length; out += `<h${n}>${inline(heading[2])}</h${n}>`; i++; continue; }
    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) { out += "<hr>"; i++; continue; }
    if (/^\s{0,3}>/.test(line)) {
      const inner = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) { inner.push(lines[i].replace(/^\s{0,3}>\s?/, "")); i++; }
      out += `<blockquote>${blocks(inner.join("\n"))}</blockquote>`;
      continue;
    }
    if (isTableStart(line, lines[i + 1])) {
      const headers = splitRow(line), aligns = splitRow(lines[i + 1]).map((cell) =>
        /^:.*:$/.test(cell) ? "center" : /:$/.test(cell) ? "right" : /^:/.test(cell) ? "left" : "");
      i += 2;
      const rows = [];
      while (i < lines.length && !/^\s*$/.test(lines[i]) && lines[i].includes("|")) { rows.push(splitRow(lines[i])); i++; }
      const cell = (tag, content, index) => `<${tag}${aligns[index] ? ` style="text-align:${aligns[index]}"` : ""}>${inline(content ?? "")}</${tag}>`;
      out += `<div class="md-table"><table><thead><tr>${headers.map((c, n) => cell("th", c, n)).join("")}</tr></thead><tbody>` +
        rows.map((row) => `<tr>${headers.map((_, n) => cell("td", row[n], n)).join("")}</tr>`).join("") +
        "</tbody></table></div>";
      continue;
    }
    const first = listMatch(line);
    if (first) {
      const baseIndent = first.indent, ordered = first.ordered, items = [];
      while (i < lines.length) {
        const item = listMatch(lines[i]);
        if (!item || item.indent !== baseIndent || item.ordered !== ordered) break;
        let content = item.content;
        const strip = new RegExp(`^\\s{0,${baseIndent + item.markerWidth}}`);
        i++;
        while (i < lines.length) {
          const next = lines[i], nested = listMatch(next);
          if (/^\s*$/.test(next) || (nested && nested.indent <= baseIndent)) break;
          if (!nested && !/^\s+/.test(next) && blockStart(next, lines[i + 1])) break;
          content += "\n" + next.replace(strip, "");
          i++;
        }
        items.push({ ...item, content });
        if (i < lines.length && /^\s*$/.test(lines[i])) {
          let j = i; while (j < lines.length && /^\s*$/.test(lines[j])) j++;
          const after = j < lines.length && listMatch(lines[j]);
          if (after && after.indent === baseIndent && after.ordered === ordered) { i = j; continue; }
          break;
        }
      }
      const tag = ordered ? "ol" : "ul";
      out += `<${tag}>${items.map((item) => {
        const parts = item.content.split("\n"), head = inline(parts.shift() ?? ""), tail = parts.length ? blocks(parts.join("\n")) : "";
        const box = item.checked === undefined ? "" : item.checked ? '<input type="checkbox" checked disabled aria-label="done"> ' : '<input type="checkbox" disabled aria-label="todo"> ';
        return `<li>${box}${head}${tail ? (head ? "<br>" : "") + tail : ""}</li>`;
      }).join("")}</${tag}>`;
      continue;
    }
    const para = [line];
    i++;
    while (i < lines.length && !/^\s*$/.test(lines[i]) && !blockStart(lines[i], lines[i + 1])) { para.push(lines[i]); i++; }
    out += `<p>${inline(para.join("\n"))}</p>`;
  }
  return out;
}

/** Safe HTML for Markdown `text`; `inline` renders without paragraphs for labels and rows. */
export function renderMarkdown(text, { inline: inlineOnly = false } = {}) {
  const src = String(text ?? "").replace(/\r\n?/g, "\n");
  return inlineOnly ? inline(src) : blocks(src);
}

/** Rough plain text for places that need a one-line label. */
export function markdownText(text) {
  return String(text ?? "")
    .replace(/^```[^\n]*\n?/gm, "").replace(/```/g, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/[*_~]{1,3}/g, "")
    .replace(/^\s{0,3}(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s?)/gm, "")
    .trim();
}
