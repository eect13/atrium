/**
 * Strict allowlist HTML sanitizer for sticky notes (rich text + checklists).
 * Protects the privileged Tauri WebView against pasted or restored XSS payloads.
 */

const ALLOWED_TAGS = new Set([
  "B",
  "STRONG",
  "I",
  "EM",
  "U",
  "S",
  "STRIKE",
  "BR",
  "P",
  "DIV",
  "UL",
  "OL",
  "LI",
  "SPAN",
]);

const DROP_SUBTREE_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "IFRAME",
  "OBJECT",
  "EMBED",
  "SVG",
  "MATH",
  "TEMPLATE",
  "NOSCRIPT",
  "HEAD",
]);

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function sanitizeNode(node: Node): string {
  if (node.nodeType === 3) {
    return escapeHtml(node.textContent ?? "");
  }
  if (node.nodeType !== 1) return "";
  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  if (DROP_SUBTREE_TAGS.has(tag)) return "";
  const inner = Array.from(el.childNodes).map(sanitizeNode).join("");
  if (!ALLOWED_TAGS.has(tag)) return inner;
  const lower = tag.toLowerCase();
  if (lower === "br") return "<br>";
  let attrs = "";
  if (lower === "ul" && el.classList.contains("note-checks")) {
    attrs += ' class="note-checks"';
  }
  if (lower === "li") {
    const done = el.getAttribute("data-done");
    if (done === "true" || done === "false" || done === "1") attrs += ` data-done="${done}"`;
  }
  return `<${lower}${attrs}>${inner}</${lower}>`;
}

/**
 * Sanitize note HTML into a strict safe subset of formatting tags.
 * Falls back to tag-stripping regex when DOMParser is unavailable (Node tests).
 */
export function sanitizeNoteHtml(raw: string | undefined | null): string {
  const input = typeof raw === "string" ? raw : "";
  if (!input) return "";
  if (typeof DOMParser !== "undefined") {
    try {
      const doc = new DOMParser().parseFromString(`<body>${input}</body>`, "text/html");
      return Array.from(doc.body.childNodes).map(sanitizeNode).join("");
    } catch {
      /* fallback below */
    }
  }
  // Safe fallback for non-DOM environments: drop dangerous blocks and strip unknown tags/attrs.
  return input
    .replace(/<(script|style|iframe|object|embed|svg|math|template|noscript)[\s\S]*?<\/\1>/gi, "")
    .replace(/<(\/?)([a-z0-9-]+)([^>]*)>/gi, (_m, slash: string, tag: string, rest: string) => {
      const upper = tag.toUpperCase();
      if (!ALLOWED_TAGS.has(upper)) return "";
      const lower = upper.toLowerCase();
      if (slash) return lower === "br" ? "" : `</${lower}>`;
      if (lower === "br") return "<br>";
      let attrs = "";
      if (lower === "ul" && /\bclass=["'][^"']*\bnote-checks\b[^"']*["']/i.test(rest)) {
        attrs += ' class="note-checks"';
      }
      if (lower === "li") {
        const m = /\bdata-done=["'](true|false|1)["']/i.exec(rest);
        if (m) attrs += ` data-done="${m[1]}"`;
      }
      return `<${lower}${attrs}>`;
    });
}
