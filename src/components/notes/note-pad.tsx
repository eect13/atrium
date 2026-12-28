"use client";

import { useEffect, useRef, useState } from "react";
import {
  Bold,
  Eraser,
  ImagePlus,
  Italic,
  List,
  ListTodo,
  Pencil,
  Strikethrough,
  Underline,
  Undo2,
  Redo2,
} from "lucide-react";
import { Tip } from "@/components/ui/tooltip";
import { foldNoteChecks, inkOnPaper, notePlain, uid } from "@/lib/core/format";
import type { NotePhoto, StickyNote } from "@/lib/core/types";
import { sanitizeNoteHtml } from "@/lib/notes/note-sanitize";
import { cn } from "@/lib/core/utils";

const MAX_PHOTOS = 3;

export async function readNotePhoto(file: File): Promise<NotePhoto | null> {
  if (!file.type.startsWith("image/")) return null;
  const bmp = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 512 / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0, w, h);
    return { id: uid(), src: canvas.toDataURL("image/jpeg", 0.58) };
  } finally {
    bmp.close();
  }
}

function runCmd(cmd: string) {
  document.execCommand(cmd, false);
}

function bodyFrom(el: Element | null) {
  return el?.closest("article, [data-note-surface]")?.querySelector<HTMLElement>(".note-body") ?? null;
}

function placeCaret(body: HTMLElement, node: Node = body) {
  body.focus();
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(node);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

function persistBody(body: HTMLElement | null) {
  body?.dispatchEvent(new Event("input", { bubbles: true }));
}

function ensureBody(from: Element) {
  const body = bodyFrom(from);
  if (!body) return null;
  if (document.activeElement !== body) placeCaret(body);
  return body;
}

function closestList() {
  const node = document.getSelection()?.anchorNode ?? null;
  const el = node instanceof Element ? node : node?.parentElement;
  const ul = el?.closest("ul");
  if (!ul?.closest("[contenteditable]")) return null;
  return ul;
}

function closestItem() {
  const node = document.getSelection()?.anchorNode ?? null;
  const el = node instanceof Element ? node : node?.parentElement;
  const li = el?.closest("li");
  if (!li?.closest("[contenteditable]")) return null;
  return li;
}

function lastList(body: HTMLElement | null) {
  if (!body) return null;
  return [...body.querySelectorAll("ul")].at(-1) ?? null;
}

/** insertUnorderedList toggles — convert in place instead of wiping the list. */
function runBullets(from: Element) {
  const body = ensureBody(from);
  const ul = closestList();
  if (ul?.classList.contains("note-checks")) {
    ul.classList.remove("note-checks");
    persistBody(body);
    return;
  }
  runCmd("insertUnorderedList");
  (closestList() ?? lastList(body))?.classList.remove("note-checks");
  persistBody(body);
}

function runChecklist(from: Element) {
  const body = ensureBody(from);
  const ul = closestList();
  if (ul && !ul.classList.contains("note-checks")) {
    ul.classList.add("note-checks");
    persistBody(body);
    return;
  }
  if (ul) {
    runCmd("insertUnorderedList");
    persistBody(body);
    return;
  }
  const blank = !body?.textContent?.trim();
  if (blank && body) {
    body.innerHTML = '<ul class="note-checks"><li><br></li></ul>';
    const li = body.querySelector("li");
    placeCaret(body, li ?? body);
    persistBody(body);
    return;
  }
  runCmd("insertUnorderedList");
  const next = closestList() ?? lastList(body);
  if (next) next.classList.add("note-checks");
  persistBody(body);
}

export function NoteEditor({
  note,
  ink,
  drawing,
  hideTitle = false,
  onUpdate,
  contained = false,
}: {
  note: StickyNote;
  ink: string;
  drawing: boolean;
  hideTitle?: boolean;
  onUpdate: (patch: Partial<StickyNote>) => void;
  /** Floated note: the body scrolls inside the column instead of covering the toolbar. */
  contained?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const foldRef = useRef({ note, onUpdate });
  foldRef.current = { note, onUpdate };

  useEffect(() => {
    const { note: n, onUpdate: patch } = foldRef.current;
    const folded = foldNoteChecks(n);
    if (folded) patch({ html: folded.html, text: folded.text, checks: [] });
  }, [note.id]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (document.activeElement === el) return;
    const folded = foldNoteChecks({ html: note.html, text: note.text, checks: note.checks });
    const raw = folded?.html
      ? folded.html
      : note.html?.trim()
        ? note.html
        : (note.text || "").replace(/&/g, "&" + "amp;").replace(/</g, "&" + "lt;").replace(/\n/g, "<br>");
    const next = sanitizeNoteHtml(raw);
    if (el.innerHTML !== next) el.innerHTML = next;
  }, [note.id, note.html, note.text, note.checks]);

  function emitBody() {
    const el = ref.current;
    if (!el) return;
    const clean = sanitizeNoteHtml(el.innerHTML);
    onUpdate({ html: clean, text: notePlain(clean, el.innerText) });
  }

  function toggleCheck(e: React.PointerEvent): boolean {
    if (drawing) return false;
    const t = e.target as HTMLElement;
    const li = t.closest("ul.note-checks > li");
    if (!li || !ref.current?.contains(li)) return false;
    const box = li.getBoundingClientRect();
    if (e.clientX - box.left > 32) return false;
    e.preventDefault();
    e.stopPropagation();
    const cur = li.getAttribute("data-done");
    const done = cur === "true" || cur === "1";
    li.setAttribute("data-done", done ? "false" : "true");
    emitBody();
    return true;
  }

  return (
    <div className="relative z-[1] flex min-h-0 flex-1 flex-col">
      {hideTitle ? null : (
        <input
          ref={titleRef}
          type="text"
          aria-label="Note title"
          placeholder="Title"
          disabled={drawing}
          value={note.title ?? ""}
          className={cn(
            "w-full shrink-0 bg-transparent px-3 pb-0.5 pt-1 text-sm font-semibold leading-snug outline-none placeholder:text-current placeholder:opacity-65",
            drawing && "pointer-events-none",
          )}
          style={{ color: ink }}
          onChange={(e) => onUpdate({ title: e.target.value })}
          onPointerDown={(e) => e.stopPropagation()}
        />
      )}
      <div
        ref={ref}
        contentEditable={!drawing}
        role="textbox"
        aria-label="Note body"
        suppressContentEditableWarning
        className={cn(
          "note-body w-full flex-1 bg-transparent px-3 py-1.5 text-sm leading-snug outline-none",
          contained ? "min-h-0 overflow-auto" : "min-h-12",
          drawing && "pointer-events-none",
        )}
        style={{ color: ink }}
        onInput={emitBody}
        onBlur={emitBody}
        onPaste={(e) => {
          e.preventDefault();
          const html = e.clipboardData?.getData("text/html");
          const text = e.clipboardData?.getData("text/plain") ?? "";
          if (html) {
            const safe = sanitizeNoteHtml(html);
            document.execCommand("insertHTML", false, safe);
          } else if (text) {
            document.execCommand("insertText", false, text);
          }
          emitBody();
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          requestAnimationFrame(() => {
            const li = closestItem();
            if (li && !li.textContent?.trim()) li.removeAttribute("data-done");
            emitBody();
          });
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          toggleCheck(e);
        }}
      />
    </div>
  );
}

export function NoteFormat({
  ink,
  drawing,
  canDraw = true,
  canUndo,
  canRedo = false,
  docked = false,
  onDraw,
  onUndo,
  onRedo,
  onClear,
  onPhoto,
}: {
  ink: string;
  drawing: boolean;
  canDraw?: boolean;
  canUndo: boolean;
  canRedo?: boolean;
  docked?: boolean;
  onDraw?: () => void;
  onUndo: () => void;
  onRedo?: () => void;
  onClear: () => void;
  onPhoto: (files: FileList | null) => void;
}) {
  return (
    <div
      className={cn(
        "relative z-[4] flex flex-nowrap items-center gap-0.5 overflow-x-auto border-t border-current/15 px-1.5 py-0.5 transition-opacity duration-150",
        docked
          ? drawing
            ? "opacity-100"
            : "opacity-30 group-hover/note:opacity-100 group-focus-within/note:opacity-100 [@media(hover:none)]:opacity-100"
          : "note-format-autohide shrink-0",
      )}
      style={{ color: ink }}
      onPointerDown={(e) => e.stopPropagation()}
      data-no-drag
    >
      {!drawing ? (
        <>
          {(
            [
              ["bold", Bold, "Bold"],
              ["italic", Italic, "Italic"],
              ["underline", Underline, "Underline"],
              ["strikeThrough", Strikethrough, "Strikethrough"],
            ] as const
          ).map(([cmd, Icon, label]) => (
            <Tip key={cmd} label={label}>
              <button
                type="button"
                aria-label={label}
                className="flex size-9 shrink-0 items-center justify-center rounded-sm hover:bg-current/10"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  ensureBody(e.currentTarget);
                  runCmd(cmd);
                }}
              >
                <Icon className="size-3.5" />
              </button>
            </Tip>
          ))}
          <span aria-hidden className="mx-0.5 h-4 w-px shrink-0 bg-current/15" />
          <Tip label="Bullets">
            <button
              type="button"
              aria-label="Bullets"
              className="flex size-9 shrink-0 items-center justify-center rounded-sm hover:bg-current/10"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                ensureBody(e.currentTarget);
                runBullets(e.currentTarget);
              }}
            >
              <List className="size-3.5" />
            </button>
          </Tip>
          <Tip label="Checklist">
            <button
              type="button"
              aria-label="Checklist"
              className="flex size-9 shrink-0 items-center justify-center rounded-sm hover:bg-current/10"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                ensureBody(e.currentTarget);
                runChecklist(e.currentTarget);
              }}
            >
              <ListTodo className="size-3.5" />
            </button>
          </Tip>
          <span aria-hidden className="mx-0.5 h-4 w-px shrink-0 bg-current/15" />
        </>
      ) : null}
      <Tip label="Add picture">
        <label className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-sm hover:bg-current/10">
          <ImagePlus className="size-3.5" />
          <span className="sr-only">Add picture</span>
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              onPhoto(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
      </Tip>
      {canDraw ? (
        <Tip label={drawing ? "Stop drawing" : "Draw"}>
          <button
            type="button"
            aria-label={drawing ? "Stop drawing" : "Draw"}
            aria-pressed={drawing}
            className={cn("flex size-9 shrink-0 items-center justify-center rounded-sm hover:bg-current/10", drawing && "bg-current/20")}
            onClick={() => onDraw?.()}
          >
            <Pencil className="size-3.5" />
          </button>
        </Tip>
      ) : null}
      {drawing && canDraw && canUndo ? (
        <Tip label="Undo stroke">
          <button type="button" aria-label="Undo stroke" className="flex size-9 shrink-0 items-center justify-center rounded-sm hover:bg-current/10" onClick={onUndo}>
            <Undo2 className="size-3.5" />
          </button>
        </Tip>
      ) : null}
      {drawing && canDraw && canRedo ? (
        <Tip label="Redo stroke">
          <button type="button" aria-label="Redo stroke" className="flex size-9 shrink-0 items-center justify-center rounded-sm hover:bg-current/10" onClick={() => onRedo?.()}>
            <Redo2 className="size-3.5" />
          </button>
        </Tip>
      ) : null}
      {drawing && canDraw && canUndo ? (
        <Tip label="Clear drawing">
          <button type="button" aria-label="Clear drawing" className="flex size-9 shrink-0 items-center justify-center rounded-sm hover:bg-current/10" onClick={onClear}>
            <Eraser className="size-3.5" />
          </button>
        </Tip>
      ) : null}
    </div>
  );
}

export function NotePhotos({
  photos,
  onRemove,
}: {
  photos: NotePhoto[];
  onRemove: (id: string) => void;
}) {
  if (!photos.length) return null;
  return (
    <div className="relative z-[1] flex gap-1 overflow-x-auto px-3 pb-1">
      {photos.map((p) => (
        <div key={p.id} className="group/p relative shrink-0">
          <img src={p.src} alt="" className="h-16 w-16 rounded-sm object-cover" />
          <button
            type="button"
            className="absolute right-0.5 top-0.5 inline-flex size-6 items-center justify-center rounded-full bg-black/70 text-xs font-medium text-white opacity-90 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Remove picture"
            onClick={(e) => {
              e.stopPropagation();
              onRemove(p.id);
            }}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

export async function addNotePhotos(current: NotePhoto[] | undefined, files: FileList | null) {
  if (!files?.length) return current ?? [];
  const extra: NotePhoto[] = [];
  for (const file of [...files]) {
    if (extra.length + (current?.length ?? 0) >= MAX_PHOTOS) break;
    try {
      const photo = await readNotePhoto(file);
      if (photo) extra.push(photo);
    } catch {
      /* skip corrupt/unsupported image file without failing the whole batch */
    }
  }
  return [...(current ?? []), ...extra].slice(0, MAX_PHOTOS);
}

export function noteInkColor(note: StickyNote) {
  return inkOnPaper(note.color);
}

export function useInkRedo() {
  const [redo, setRedo] = useState<Record<string, NonNullable<StickyNote["ink"]>>>({});
  function pushUndo(id: string, ink: StickyNote["ink"], apply: (next: StickyNote["ink"]) => void) {
    const strokes = ink ?? [];
    const last = strokes.at(-1);
    if (!last) return;
    setRedo((r) => ({ ...r, [id]: [...(r[id] ?? []), last] }));
    apply(strokes.slice(0, -1));
  }
  function popRedo(id: string, ink: StickyNote["ink"], apply: (next: StickyNote["ink"]) => void) {
    const stack = redo[id] ?? [];
    const stroke = stack.at(-1);
    if (!stroke) return;
    setRedo((r) => ({ ...r, [id]: stack.slice(0, -1) }));
    apply([...(ink ?? []), stroke]);
  }
  function forget(id: string) {
    setRedo((r) => {
      if (!r[id]?.length) return r;
      const next = { ...r };
      delete next[id];
      return next;
    });
  }
  function canRedoFor(id: string) {
    return Boolean(redo[id]?.length);
  }
  return { pushUndo, popRedo, forget, canRedoFor };
}
