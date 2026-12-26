"use client";

import { useMemo, useState } from "react";
import { Check, Pin, Plus } from "lucide-react";
import { toast } from "sonner";
import { SHELL_ACTIONS } from "@/lib/state/widget-menu";
import { inkOnPaper, NOTE_COLORS, noteTitle, uid } from "@/lib/core/format";
import { useAtrium } from "@/lib/state/store";
import { extractNoteCheckItems, toggleNoteCheckItem } from "@/lib/notes/note-checks";
import { widgetLook, widgetOpts } from "@/lib/state/widget-prefs";
import { cn } from "@/lib/core/utils";
import { openInAtrium } from "@/lib/desktop/open-in-atrium";
import { resolvedStrokeColor, toSmoothPath } from "@/components/notes/note-ink";

function QuickNoteForm() {
  const addNote = useAtrium((s) => s.addNote);
  const notesLen = useAtrium((s) => s.notes.length);
  const [draft, setDraft] = useState("");
  const [colorIdx, setColorIdx] = useState<number | null>(null);

  function submitQuickNote(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const live = useAtrium.getState().notes;
    const color = NOTE_COLORS[(colorIdx ?? live.length) % NOTE_COLORS.length]!;
    addNote({
      id: uid(),
      text,
      color,
      x: 0,
      y: live.reduce((m, n) => Math.min(m, n.y), 0) - 10,
      z: live.reduce((m, n) => Math.max(m, n.z), 1) + 1,
      w: 280,
      h: 240,
      pinned: false,
    });
    setDraft("");
    toast("Note added");
  }

  return (
    <form onSubmit={submitQuickNote} data-no-drag className="flex shrink-0 items-center gap-1.5 border-t border-border/45 pt-1.5">
      <Plus className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <input
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="Quick note…"
        aria-label="Quick add note"
        className="h-7 min-w-0 flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
      />
      <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity duration-150 focus-within:opacity-100 group-hover/w:opacity-100 [@media(hover:none)]:opacity-100" role="radiogroup" aria-label="Note paper color">
        {NOTE_COLORS.slice(0, 5).map((hex, i) => {
          const active = (colorIdx ?? notesLen % NOTE_COLORS.length) === i;
          return (
            <button
              key={hex}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`Color ${i + 1}`}
              className={cn(
                "size-3.5 rounded-full transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active && "ring-1 ring-foreground ring-offset-1 ring-offset-card",
              )}
              style={{ background: hex }}
              onClick={() => setColorIdx(i)}
            />
          );
        })}
      </div>
      {draft.trim() ? (
        <button
          type="submit"
          className="rounded px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-foreground hover:bg-muted"
        >
          Add
        </button>
      ) : null}
    </form>
  );
}

/** Card 216 N4/N5: tactile mini sticky-paper tiles; tap opens note; inline "+ Quick note" capture. */
export function NotesPeek() {
  const notes = useAtrium((s) => s.notes);
  const dashPrefs = useAtrium((s) => s.dashPrefs);
  const updateNote = useAtrium((s) => s.updateNote);
  const notesOpts = widgetOpts(dashPrefs, "notes");
  const compact = widgetLook(dashPrefs).compact;
  const showSnippets = notesOpts.snippets;
  const maxChecks = compact ? 2 : 3;
  const notesCentered = notesOpts.align === "center";
  const ordered = useMemo(() => [...notes].sort((a, b) => a.y - b.y || a.x - b.x), [notes]);
  const shown = ordered.slice(0, 4);
  const more = ordered.length - shown.length;

  return (
    <div className={cn("@container flex h-full min-h-0 flex-col justify-between", compact ? "gap-1.5" : "gap-2")}>
      <div className={cn("min-h-0 flex-1", notesCentered && "flex flex-col justify-center")}>
        {shown.length ? (
          <div
            className={cn(
              "grid",
              compact ? "gap-1.5" : "gap-2",
              notesCentered
                ? shown.length === 1
                  ? "mx-auto w-full max-w-[260px] grid-cols-1"
                  : shown.length === 2
                    ? "mx-auto w-full max-w-[440px] grid-cols-1 @[220px]:grid-cols-2"
                    : shown.length === 3
                      ? "mx-auto w-full max-w-[640px] grid-cols-1 @[220px]:grid-cols-2 @[460px]:grid-cols-3"
                      : "grid-cols-1 @[220px]:grid-cols-2 @[460px]:grid-cols-4"
                : "grid-cols-1 @[220px]:grid-cols-2 @[460px]:grid-cols-4",
            )}
          >
            {shown.map((n) => {
              const title = noteTitle(n);
              const checks = extractNoteCheckItems(n);
              const body = n.text.trim().replace(/\s+/g, " ");
              const snippet = showSnippets && checks.length === 0 && body && body !== title ? body : "";
              const hasInk = Boolean(n.ink && n.ink.length > 0);
              const ink = inkOnPaper(n.color);
              return (
                <div
                  key={n.id}
                  role="button"
                  tabIndex={0}
                  data-no-drag
                  data-peek-note={n.id}
                  className={cn(
                    "group relative flex cursor-pointer flex-col rounded-lg shadow-xs ring-1 ring-black/10 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    compact ? "min-h-11 p-2" : "min-h-14 p-2.5",
                    notesCentered ? "items-center justify-center gap-1 text-center" : "justify-between text-left",
                  )}
                  style={{ background: n.color, color: ink }}
                  onClick={() => openNote(n.id)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openNote(n.id);
                    }
                  }}
                >
                  <div className={cn("flex w-full items-start gap-1", notesCentered ? "justify-center px-3" : "justify-between")}>
                    <span className="line-clamp-1 text-xs font-semibold leading-snug">{title}</span>
                    {n.pinned ? (
                      <Pin
                        className={cn("size-2.5 shrink-0 opacity-65", notesCentered && "absolute right-2 top-2")}
                        aria-hidden
                      />
                    ) : null}
                  </div>
                  {checks.length > 0 ? (
                    <div className={cn("mt-1.5 space-y-1", notesCentered ? "mx-auto w-fit max-w-full text-left" : "w-full")}>
                      {checks.slice(0, maxChecks).map((item) => (
                        <button
                          key={`${n.id}-chk-${item.index}`}
                          type="button"
                          data-no-drag
                          aria-pressed={item.done}
                          aria-label={`${item.done ? "Uncheck" : "Check"} ${item.text}`}
                          className="flex w-full items-center justify-start gap-1.5 rounded px-0.5 py-0.5 text-left text-[11px] leading-tight transition-opacity hover:bg-black/10 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-current"
                          onClick={(e) => {
                            e.stopPropagation();
                            const patch = toggleNoteCheckItem(n, item.index);
                            if (patch) updateNote(n.id, patch);
                          }}
                        >
                          <span
                            aria-hidden
                            className={cn(
                              "inline-flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border border-current/55",
                              item.done && "bg-current/15",
                            )}
                          >
                            {item.done ? <Check className="size-2.5" strokeWidth={2.5} /> : null}
                          </span>
                          <span className={cn("min-w-0 truncate", item.done && "line-through opacity-60")}>
                            {item.text}
                          </span>
                        </button>
                      ))}
                      {checks.length > maxChecks ? (
                        <span className={cn("block text-[10px] opacity-65", notesCentered && "text-center")}>+{checks.length - maxChecks} more</span>
                      ) : null}
                    </div>
                  ) : hasInk && !snippet ? (
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="xMidYMid meet"
                      aria-hidden
                      className="mt-1 h-10 w-full opacity-85"
                    >
                      {n.ink!.map((s, i) => (
                        <path
                          key={i}
                          fill="none"
                          stroke={resolvedStrokeColor(s.color)}
                          strokeWidth={s.w}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d={toSmoothPath(s.pts)}
                          vectorEffect="non-scaling-stroke"
                        />
                      ))}
                    </svg>
                  ) : snippet ? (
                    <>
                      <span className={cn("mt-0.5 text-[11px] leading-snug opacity-75", compact ? "line-clamp-1" : "line-clamp-2")}>{snippet}</span>
                      {hasInk ? (
                        <svg
                          viewBox="0 0 100 100"
                          preserveAspectRatio="xMidYMid meet"
                          aria-hidden
                          className="mt-1 h-8 w-full opacity-75"
                        >
                          {n.ink!.map((s, i) => (
                            <path
                              key={i}
                              fill="none"
                              stroke={resolvedStrokeColor(s.color)}
                              strokeWidth={s.w}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d={toSmoothPath(s.pts)}
                              vectorEffect="non-scaling-stroke"
                            />
                          ))}
                        </svg>
                      ) : null}
                    </>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex h-full min-h-24 flex-col items-center justify-center gap-1.5 text-center">
            <p className="text-sm text-muted-foreground">No notes yet.</p>
            <button type="button" data-no-drag className="inline-flex min-h-9 items-center gap-1 rounded-sm px-2 text-sm hover:bg-muted" onClick={SHELL_ACTIONS["new-note"]}>
              + New note
            </button>
          </div>
        )}
        {more > 0 ? (
          <button
            type="button"
            data-no-drag
            className={cn("mt-1.5 block min-h-7 w-full font-mono text-[11px] text-muted-foreground hover:text-foreground", notesCentered ? "text-center" : "text-left")}
            onClick={() => void openInAtrium("notes", useAtrium.getState().setView)}
          >
            +{more} more
          </button>
        ) : null}
      </div>
      <QuickNoteForm />
    </div>
  );
}

/** Opens the Notes page on one note: a floating note is brought back to the board first. */
function openNote(id: string) {
  const st = useAtrium.getState();
  if (st.notes.find((n) => n.id === id)?.pinned) st.unpinNote(id);
  void openInAtrium("notes", st.setView);
  st.raise("note", id);
  window.setTimeout(() => {
    const el = document.querySelector<HTMLElement>(`[data-note-id="${CSS.escape(id)}"]`);
    el?.scrollIntoView({ block: "center" });
    el?.querySelector<HTMLElement>("textarea,[contenteditable=true]")?.focus();
  }, 60);
}

