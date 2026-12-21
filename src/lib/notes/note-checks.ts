import { notePlain } from "../core/format.ts";
import type { StickyNote } from "../core/types.ts";

export type ParsedCheck = {
  index: number;
  text: string;
  done: boolean;
  source: "html" | "checks" | "text";
};

const MD_CHECK_RE = /^(\s*(?:[-*]\s*)?\[)([ xX])(\]\s+)(.+)$/;
const NOTE_CHECKS_UL_RE = /(<ul\b[^>]*\bclass="[^"]*\bnote-checks\b[^"]*"[^>]*>)([\s\S]*?)(<\/ul>)/gi;
const LI_RE = /<li\b([^>]*)>([\s\S]*?)<\/li>/gi;
const DATA_DONE_RE = /\bdata-done\s*=\s*(?:"(true|false)"|'(true|false)'|(true|false))/i;

function decodeText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
}

export function extractNoteCheckItems(
  note: Pick<StickyNote, "html" | "text" | "checks">,
): ParsedCheck[] {
  const html = note.html ?? "";
  if (html && /\bnote-checks\b/i.test(html)) {
    const out: ParsedCheck[] = [];
    let idx = 0;
    NOTE_CHECKS_UL_RE.lastIndex = 0;
    let ulMatch: RegExpExecArray | null;
    while ((ulMatch = NOTE_CHECKS_UL_RE.exec(html)) !== null) {
      const inner = ulMatch[2] ?? "";
      LI_RE.lastIndex = 0;
      let liMatch: RegExpExecArray | null;
      while ((liMatch = LI_RE.exec(inner)) !== null) {
        const attrs = liMatch[1] ?? "";
        const doneMatch = DATA_DONE_RE.exec(attrs);
        const doneVal = (doneMatch?.[1] ?? doneMatch?.[2] ?? doneMatch?.[3] ?? "false").toLowerCase();
        const text = decodeText(liMatch[2] ?? "");
        if (text) {
          out.push({ index: idx, text, done: doneVal === "true", source: "html" });
        }
        idx += 1;
      }
    }
    if (out.length > 0) return out;
  }

  if (note.checks?.length) {
    return note.checks
      .map((c, index) => ({
        index,
        text: (c.text ?? "").trim(),
        done: Boolean(c.done),
        source: "checks" as const,
      }))
      .filter((c) => c.text.length > 0);
  }

  const out: ParsedCheck[] = [];
  const lines = (note.text ?? "").split(/\r?\n/);
  let idx = 0;
  for (const line of lines) {
    const m = MD_CHECK_RE.exec(line);
    if (!m) continue;
    out.push({
      index: idx,
      text: (m[4] ?? "").trim(),
      done: (m[2] ?? " ").toLowerCase() === "x",
      source: "text",
    });
    idx += 1;
  }
  return out;
}

export function toggleNoteCheckItem(
  note: Pick<StickyNote, "html" | "text" | "checks">,
  targetIndex: number,
): Partial<StickyNote> | null {
  const html = note.html ?? "";
  if (html && /\bnote-checks\b/i.test(html)) {
    let idx = 0;
    let changed = false;
    const nextHtml = html.replace(NOTE_CHECKS_UL_RE, (_full, openTag: string, inner: string, closeTag: string) => {
      const nextInner = inner.replace(LI_RE, (liFull, attrs: string, content: string) => {
        const currentIdx = idx;
        idx += 1;
        if (currentIdx !== targetIndex) return liFull;
        changed = true;
        const doneMatch = DATA_DONE_RE.exec(attrs);
        const curDone = doneMatch
          ? (doneMatch[1] ?? doneMatch[2] ?? doneMatch[3] ?? "false").toLowerCase() === "true"
          : false;
        const nextAttr = `data-done="${curDone ? "false" : "true"}"`;
        const nextAttrs = doneMatch ? attrs.replace(DATA_DONE_RE, nextAttr) : `${attrs} ${nextAttr}`;
        return `<li${nextAttrs}>${content}</li>`;
      });
      return `${openTag}${nextInner}${closeTag}`;
    });
    if (changed) {
      return { html: nextHtml, text: notePlain(nextHtml, note.text) };
    }
  }

  if (note.checks?.length && targetIndex >= 0 && targetIndex < note.checks.length) {
    const nextChecks = note.checks.map((c, i) => (i === targetIndex ? { ...c, done: !c.done } : c));
    return { checks: nextChecks };
  }

  const lines = (note.text ?? "").split(/\r?\n/);
  let idx = 0;
  let changed = false;
  const nextLines = lines.map((line) => {
    const m = MD_CHECK_RE.exec(line);
    if (!m) return line;
    const currentIdx = idx;
    idx += 1;
    if (currentIdx !== targetIndex) return line;
    changed = true;
    const wasDone = (m[2] ?? " ").toLowerCase() === "x";
    return `${m[1]}${wasDone ? " " : "x"}${m[3]}${m[4]}`;
  });
  if (changed) {
    return { text: nextLines.join("\n") };
  }
  return null;
}
