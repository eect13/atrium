"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowDown, ArrowUp, ChevronUp, Layers, LayoutGrid, LayoutList, Palette, PinOff, Plus, Search, X } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { AddColorWheel } from "@/components/notes/note-color";
import { NoteInk } from "@/components/notes/note-ink";
import { NoteTools } from "@/components/notes/note-chrome";
import {
  NoteEditor,
  NoteFormat,
  NotePhotos,
  addNotePhotos,
  useInkRedo,
} from "@/components/notes/note-pad";
import { useFloatsAllowed } from "@/lib/core/use-platform";
import { inkOnPaper, NOTE_COLORS, NOTE_COLOR_NAMES, noteTitle, uid } from "@/lib/core/format";
import { shouldOpenContextMenu, type ContextPoint } from "@/lib/core/context-menu";
import { groupItems } from "@/lib/core/menu-groups";
import { useAtrium } from "@/lib/state/store";
import type { StickyNote } from "@/lib/core/types";
import { cn } from "@/lib/core/utils";
import { Button } from "../ui/button";
import { Chip } from "../ui/chip";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import { OverflowMenu } from "../ui/overflow-menu";

export function NotesView() {
  const { notes, notesLayout, addNote, updateNote, reorderNotes, removeNote, pinNote, unpinNote, unpinAllNotes, raise, setNotesLayout } =
    useAtrium(
      useShallow((s) => ({
        notes: s.notes,
        notesLayout: s.notesLayout,
        addNote: s.addNote,
        updateNote: s.updateNote,
        reorderNotes: s.reorderNotes,
        removeNote: s.removeNote,
        pinNote: s.pinNote,
        unpinNote: s.unpinNote,
        unpinAllNotes: s.unpinAllNotes,
        raise: s.raise,
        setNotesLayout: s.setNotesLayout,
      })),
    );
  const board = useRef<HTMLDivElement>(null);
  const paletteRef = useRef<HTMLDivElement>(null);
  const [inkId, setInkId] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ from: string; to: string } | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [defaultColor, setDefaultColor] = useState<string>(NOTE_COLORS[0]!);
  const [query, setQuery] = useState("");
  const [colorFilter, setColorFilter] = useState<string | null>(null);
  const [groupByColor, setGroupByColor] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<{ noteId: string; point: ContextPoint } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  // Card 192: the mobile app has no floats, so pinned notes stay on the board and the pin is hidden.
  const floats = useFloatsAllowed();
  const boardNotes = useMemo(() => (floats ? notes.filter((n) => !n.pinned) : notes), [floats, notes]);
  const pinned = useMemo(() => (floats ? notes.filter((n) => n.pinned) : []), [floats, notes]);
  const usedColors = useMemo(() => Array.from(new Set(boardNotes.map((n) => n.color.toLowerCase()))), [boardNotes]);
  const layout = notesLayout === "list" ? "list" : "board";
  const ordered = useMemo(() => [...boardNotes].sort((a, b) => a.y - b.y || a.x - b.x), [boardNotes]);
  const q = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      ordered.filter((n) => {
        if (colorFilter && n.color.toLowerCase() !== colorFilter) return false;
        if (q) {
          const hay = `${n.title ?? ""} ${n.text ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      }),
    [ordered, colorFilter, q],
  );
  let shown = filtered;
  if (drag && drag.from !== drag.to) {
    const ids = ordered.map((n) => n.id);
    const from = ids.indexOf(drag.from);
    const to = ids.indexOf(drag.to);
    if (from >= 0 && to >= 0) {
      ids.splice(from, 1);
      ids.splice(to, 0, drag.from);
      const byId = new Map(ordered.map((n) => [n.id, n]));
      const filteredIds = new Set(filtered.map((f) => f.id));
      shown = ids.map((id) => byId.get(id)!).filter((n) => filteredIds.has(n.id));
    }
  }
  const colorName = (c: string) => {
    const idx = NOTE_COLORS.findIndex((p) => p.toLowerCase() === c.toLowerCase());
    return idx >= 0 ? (NOTE_COLOR_NAMES[idx] ?? "Paper") : "Custom";
  };
  const activeFilters = Boolean(q || colorFilter);
  let fullOrder = ordered.map((n) => n.id);
  if (drag && drag.from !== drag.to) {
    const nextIds = [...fullOrder];
    const from = nextIds.indexOf(drag.from);
    const to = nextIds.indexOf(drag.to);
    if (from >= 0 && to >= 0) {
      nextIds.splice(from, 1);
      nextIds.splice(to, 0, drag.from);
      fullOrder = nextIds;
    }
  }
  const fullOrderRef = useRef(fullOrder);
  fullOrderRef.current = fullOrder;

  useEffect(() => {
    if (colorFilter && !usedColors.includes(colorFilter)) {
      setColorFilter(null);
    }
  }, [colorFilter, usedColors]);

  useEffect(() => {
    if (!paletteOpen) return;
    const ac = new AbortController();
    window.addEventListener(
      "pointerdown",
      (e) => {
        if (!paletteRef.current?.contains(e.target as Node)) setPaletteOpen(false);
      },
      { signal: ac.signal },
    );
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") setPaletteOpen(false);
      },
      { signal: ac.signal },
    );
    return () => ac.abort();
  }, [paletteOpen]);

  function spawn(color: string) {
    setDefaultColor(color);
    setPaletteOpen(false);
    setQuery("");
    if (colorFilter && colorFilter !== color.toLowerCase()) setColorFilter(null);
    const y = ordered.reduce((m, n) => Math.min(m, n.y), 0) - 10;
    const id = uid();
    addNote({
      id,
      text: "",
      color,
      x: 0,
      y,
      z: notes.reduce((m, n) => Math.max(m, n.z), 1) + 1,
      w: 280,
      h: 240,
      pinned: false,
    });
    setExpandedId(id);
    // Card 228 B8: hand focus to the new note so typing (and Space) goes into it, not the swatch.
    requestAnimationFrame(() => {
      const t = document.querySelector<HTMLInputElement>(`[data-note-id="${id}"] input[aria-label="Note title"]`);
      t?.focus();
      t?.scrollIntoView({ block: "nearest" });
    });
  }

  function finishDrag() {
    const order = fullOrderRef.current;
    setDrag(null);
    reorderNotes(order);
  }

  function shiftNote(id: string, dir: -1 | 1) {
    const ids = ordered.map((n) => n.id);
    const i = ids.indexOf(id);
    const next = i + dir;
    if (i < 0 || next < 0 || next >= ids.length) return;
    [ids[i], ids[next]] = [ids[next]!, ids[i]!];
    reorderNotes(ids);
  }

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-20 space-y-2.5 border-b border-border/60 bg-background/95 pb-3 pt-1 backdrop-blur">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <h2 className="font-display text-2xl font-medium tracking-tight">Sticky notes</h2>
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {activeFilters ? `${shown.length} / ${ordered.length}` : shown.length}
            </span>
          </div>
          <div className="grow" />
          <div className="flex flex-wrap items-center gap-1.5">
            <Chip active={layout === "list"} onClick={() => setNotesLayout("list")}>
              <LayoutList className="size-3.5" />
              List
            </Chip>
            <Chip active={layout === "board"} onClick={() => setNotesLayout("board")}>
              <LayoutGrid className="size-3.5" />
              Board
            </Chip>
            {layout === "board" && usedColors.length > 1 ? (
              <Chip active={groupByColor} onClick={() => setGroupByColor((v) => !v)}>
                <Layers className="size-3.5" />
                Group
              </Chip>
            ) : null}
          </div>
          <div className="relative flex items-center gap-1.5" ref={paletteRef}>
            <Button type="button" size="sm" onClick={() => spawn(defaultColor)}>
              <Plus className="size-4" />
              New note
            </Button>
            <button
              type="button"
              aria-label="New note color"
              aria-expanded={paletteOpen}
              title="Pick note color"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-foreground shadow-xs hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => setPaletteOpen((v) => !v)}
            >
              <span className="size-3.5 rounded-full ring-1 ring-border" style={{ backgroundColor: defaultColor }} />
              <Palette className="size-3.5 text-muted-foreground" />
            </button>
            {paletteOpen ? (
              <div
                role="dialog"
                aria-label="New note color"
                className="absolute right-0 top-12 z-40 w-60 rounded-xl border border-border bg-card p-3 shadow-[var(--shadow-float)]"
              >
                <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                  Pick paper color
                </p>
                <div className="grid grid-cols-4 gap-2">
                  {NOTE_COLORS.map((c, i) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Add ${NOTE_COLOR_NAMES[i] ?? "colour"} note`}
                      title={`Add ${NOTE_COLOR_NAMES[i] ?? "colour"} note`}
                      className="size-11 mx-auto rounded-full border border-border ring-1 ring-inset ring-black/10 transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      style={{ background: c }}
                      onClick={() => spawn(c)}
                    />
                  ))}
                </div>
                <div className="mt-2.5 flex items-center justify-between border-t border-border/50 pt-2">
                  <span className="text-xs text-muted-foreground">Custom shade</span>
                  <AddColorWheel onPick={spawn} />
                </div>
              </div>
            ) : null}
          </div>
        </div>
        {ordered.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[180px] max-w-xs flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search notes…"
                aria-label="Search notes"
                className="h-8 w-full rounded-full border border-border/75 bg-muted/45 pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus-visible:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {query ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  className="absolute right-1.5 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={() => setQuery("")}
                >
                  <X className="size-3" aria-hidden />
                </button>
              ) : null}
            </div>
            {usedColors.length > 1 ? (
              <div role="group" aria-label="Filter by paper color" className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  aria-pressed={colorFilter === null}
                  onClick={() => setColorFilter(null)}
                  className={cn(
                    "h-7 rounded-full px-2.5 font-mono text-[10px] uppercase tracking-[0.08em] transition-colors",
                    colorFilter === null ? "bg-foreground text-background" : "bg-muted/60 text-muted-foreground hover:text-foreground",
                  )}
                >
                  All
                </button>
                {usedColors.map((c) => {
                  const active = colorFilter === c;
                  const label = colorName(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Filter ${label}`}
                      aria-pressed={active}
                      title={label}
                      onClick={() => setColorFilter(active ? null : c)}
                      className={cn(
                        "size-6 rounded-full border border-border transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        active && "ring-2 ring-foreground ring-offset-2 ring-offset-background",
                      )}
                      style={{ backgroundColor: c }}
                    />
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {pinned.length > 0 ? (
        <section className="rounded-xl border border-border/75 bg-card/65 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
              <PinOff className="size-3" aria-hidden />
              Floating on desk · {pinned.length}
            </h3>
            {pinned.length > 1 ? (
              <button
                type="button"
                className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground hover:text-foreground"
                onClick={() => unpinAllNotes()}
              >
                Unpin all
              </button>
            ) : null}
          </div>
          <div className="divide-y divide-border/45">
            {pinned.map((n) => (
              <div key={n.id} className="flex items-center gap-2.5 py-1.5 first:pt-0 last:pb-0">
                <span className="h-5 w-1.5 shrink-0 rounded-full ring-1 ring-border" style={{ backgroundColor: n.color }} />
                <span className="min-w-0 grow truncate text-sm font-medium">{noteTitle(n)}</span>
                <NoteTools
                  color={n.color}
                  pinned
                  reveal="always"
                  onColor={(color) => updateNote(n.id, { color })}
                  onFloat={() => unpinNote(n.id)}
                  onDelete={() => removeNote(n.id)}
                />
              </div>
            ))}
          </div>
          <p className="mt-1.5 hidden text-[11px] text-muted-foreground lg:block">
            Drag the top bar to move, corners to resize, or unpin to bring back here.
          </p>
        </section>
      ) : null}

      {layout === "list" ? (
        <div ref={board} className="divide-y divide-border/50 overflow-hidden rounded-xl border border-border/80 bg-card shadow-[var(--shadow-card)]">
          {shown.map((n, idx) =>
            expandedId === n.id ? (
              <div key={n.id} className="p-2">
                <BoardNote
                  note={n}
                  drawing={inkId === n.id}
                  dragging={drag?.from === n.id}
                  dropTarget={drag?.to === n.id && drag?.from !== n.id}
                  onDraw={() => setInkId((id) => (id === n.id ? null : n.id))}
                  onDoneDraw={() => setInkId(null)}
                  onRaise={() => raise("note", n.id)}
                  onDragStart={() => setDrag({ from: n.id, to: n.id })}
                  onDragOver={(over) => setDrag((d) => (d?.from === n.id ? { from: n.id, to: over } : d))}
                  onDragEnd={finishDrag}
                  onUpdate={(patch) => updateNote(n.id, patch)}
                  onPin={floats ? () => pinNote(n.id) : undefined}
                  onDelete={() => {
                    if (expandedId === n.id) setExpandedId(null);
                    removeNote(n.id);
                  }}
                  onCollapse={() => setExpandedId(null)}
                  onContextMenu={(e) => {
                    if (!shouldOpenContextMenu(e)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setCtxMenu({ noteId: n.id, point: { x: e.clientX, y: e.clientY } });
                  }}
                />
              </div>
            ) : (
              <ListNoteRow
                key={n.id}
                note={n}
                canMoveUp={idx > 0}
                canMoveDown={idx < shown.length - 1}
                onOpen={() => setExpandedId(n.id)}
                onMoveUp={() => shiftNote(n.id, -1)}
                onMoveDown={() => shiftNote(n.id, 1)}
                onUpdate={(patch) => updateNote(n.id, patch)}
                onPin={floats ? () => pinNote(n.id) : undefined}
                onDelete={() => removeNote(n.id)}
                onContextMenu={(e) => {
                  if (!shouldOpenContextMenu(e)) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setCtxMenu({ noteId: n.id, point: { x: e.clientX, y: e.clientY } });
                }}
              />
            ),
          )}
          {!shown.length ? (
            <p className="p-8 text-sm text-muted-foreground">
              {notes.length
                ? "Pinned notes are floating on the desktop. Click New note to create another."
                : "No notes yet. Click New note or pick a paper color above."}
            </p>
          ) : null}
        </div>
      ) : groupByColor && usedColors.length > 1 ? (
        <div ref={board} className="space-y-5">
          {usedColors
            .map((c) => ({ color: c, items: shown.filter((n) => n.color.toLowerCase() === c) }))
            .filter((g) => g.items.length > 0)
            .map((g) => (
              <section key={g.color} className="space-y-2.5">
                <h3 className="flex items-center gap-2 font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                  <span className="size-2.5 rounded-full border border-border" style={{ backgroundColor: g.color }} />
                  {colorName(g.color)} · {g.items.length}
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {g.items.map((n) => (
                    <BoardNote
                      key={n.id}
                      note={n}
                      drawing={inkId === n.id}
                      dragging={drag?.from === n.id}
                      dropTarget={drag?.to === n.id && drag?.from !== n.id}
                      onDraw={() => setInkId((id) => (id === n.id ? null : n.id))}
                      onDoneDraw={() => setInkId(null)}
                      onRaise={() => raise("note", n.id)}
                      onDragStart={() => setDrag({ from: n.id, to: n.id })}
                      onDragOver={(over) => setDrag((d) => (d?.from === n.id ? { from: n.id, to: over } : d))}
                      onDragEnd={finishDrag}
                      onUpdate={(patch) => updateNote(n.id, patch)}
                      onPin={floats ? () => pinNote(n.id) : undefined}
                      onDelete={() => removeNote(n.id)}
                      onContextMenu={(e) => {
                        if (!shouldOpenContextMenu(e)) return;
                        e.preventDefault();
                        e.stopPropagation();
                        setCtxMenu({ noteId: n.id, point: { x: e.clientX, y: e.clientY } });
                      }}
                    />
                  ))}
                </div>
              </section>
            ))}
          {!shown.length ? (
            <p className="p-8 text-sm text-muted-foreground">
              {activeFilters ? "No notes match your search or color filter." : "No notes yet."}
            </p>
          ) : null}
        </div>
      ) : (
        <div ref={board} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((n) => (
            <BoardNote
              key={n.id}
              note={n}
              drawing={inkId === n.id}
              dragging={drag?.from === n.id}
              dropTarget={drag?.to === n.id && drag?.from !== n.id}
              onDraw={() => setInkId((id) => (id === n.id ? null : n.id))}
              onDoneDraw={() => setInkId(null)}
              onRaise={() => raise("note", n.id)}
              onDragStart={() => setDrag({ from: n.id, to: n.id })}
              onDragOver={(over) => setDrag((d) => (d?.from === n.id ? { from: n.id, to: over } : d))}
              onDragEnd={finishDrag}
              onUpdate={(patch) => updateNote(n.id, patch)}
              onPin={floats ? () => pinNote(n.id) : undefined}
              onDelete={() => removeNote(n.id)}
              onContextMenu={(e) => {
                if (!shouldOpenContextMenu(e)) return;
                e.preventDefault();
                e.stopPropagation();
                setCtxMenu({ noteId: n.id, point: { x: e.clientX, y: e.clientY } });
              }}
            />
          ))}
          {!shown.length && (
            <p className="p-8 text-sm text-muted-foreground sm:col-span-2 xl:col-span-3">
              {activeFilters
                ? "No notes match your search or color filter."
                : notes.length
                  ? "Pinned notes are floating on the desktop. Click New note to create another."
                  : "No notes yet. Click New note or pick a paper color above."}
            </p>
          )}
        </div>
      )}

      {(() => {
        const target = ctxMenu ? shown.find((n) => n.id === ctxMenu.noteId) : undefined;
        const idx = target ? ordered.findIndex((n) => n.id === target.id) : -1;
        const canDrawThis = target && (layout === "board" || expandedId === target.id);
        const items = target
          ? groupItems({
              view: [
                ...(layout === "list"
                  ? [
                      {
                        label: expandedId === target.id ? "Collapse" : "Expand",
                        onSelect: () => setExpandedId((cur) => (cur === target.id ? null : target.id)),
                      },
                    ]
                  : []),
                ...(canDrawThis
                  ? [
                      {
                        label: inkId === target.id ? "Stop drawing" : "Draw",
                        onSelect: () => setInkId((cur) => (cur === target.id ? null : target.id)),
                      },
                    ]
                  : []),
                ...(idx > 0 ? [{ label: "Move up", onSelect: () => shiftNote(target.id, -1) }] : []),
                ...(idx >= 0 && idx < ordered.length - 1 ? [{ label: "Move down", onSelect: () => shiftNote(target.id, 1) }] : []),
              ],
              window: floats ? [{ label: "Float", onSelect: () => pinNote(target.id) }] : [],
              danger: [{ label: "Delete note", destructive: true, onSelect: () => setConfirmDeleteId(target.id) }],
            })
          : [];
        return (
          <OverflowMenu
            hideTrigger
            label="Note menu"
            menuClassName="w-52"
            open={Boolean(target)}
            anchorPoint={ctxMenu?.point ?? null}
            onOpenChange={(open) => {
              if (!open) setCtxMenu(null);
            }}
            items={items}
          />
        );
      })()}

      {(() => {
        const delNote = confirmDeleteId ? notes.find((n) => n.id === confirmDeleteId) : undefined;
        return (
          <Dialog open={Boolean(delNote)} onOpenChange={(open) => { if (!open) setConfirmDeleteId(null); }}>
            <DialogContent className="max-w-sm">
              <DialogHeader>
                <DialogTitle>Delete this note?</DialogTitle>
              </DialogHeader>
              <p className="text-sm text-muted-foreground">
                “{delNote ? noteTitle(delNote) : ""}” will be permanently removed.
              </p>
              <div className="mt-4 flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => setConfirmDeleteId(null)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => {
                    if (delNote) {
                      if (expandedId === delNote.id) setExpandedId(null);
                      removeNote(delNote.id);
                    }
                    setConfirmDeleteId(null);
                  }}
                >
                  Delete
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        );
      })()}
    </div>
  );
}

function ListNoteRow({
  note,
  canMoveUp,
  canMoveDown,
  onOpen,
  onMoveUp,
  onMoveDown,
  onUpdate,
  onPin,
  onDelete,
  onContextMenu,
}: {
  note: StickyNote;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onOpen: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onUpdate: (patch: Partial<StickyNote>) => void;
  onPin?: () => void;
  onDelete: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
}) {
  const title = noteTitle(note);
  const body = note.text.trim().replace(/\s+/g, " ");
  const snippet = body && body !== title ? body : "";
  const extraCount = (note.photos?.length ?? 0) + (note.ink?.length ? 1 : 0);

  return (
    <div
      data-note-id={note.id}
      onContextMenu={onContextMenu}
      className="group flex min-h-14 items-center gap-3 px-3 py-2 transition-colors hover:bg-muted/45"
    >
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={onOpen}
      >
        <span className="h-7 w-1.5 shrink-0 rounded-full ring-1 ring-border/80" style={{ backgroundColor: note.color }} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-foreground">{title}</span>
          {snippet ? <span className="block truncate text-xs text-muted-foreground">{snippet}</span> : null}
        </span>
        {extraCount > 0 ? (
          <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            {note.photos?.length ? `${note.photos.length} img` : ""}
            {note.photos?.length && note.ink?.length ? " · " : ""}
            {note.ink?.length ? "ink" : ""}
          </span>
        ) : null}
      </button>
      <div className="flex shrink-0 items-center gap-0.5 opacity-80 transition-opacity group-hover:opacity-100">
        {canMoveUp ? (
          <button
            type="button"
            aria-label="Move note up"
            className="inline-flex size-9 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={onMoveUp}
          >
            <ArrowUp className="size-3.5" />
          </button>
        ) : null}
        {canMoveDown ? (
          <button
            type="button"
            aria-label="Move note down"
            className="inline-flex size-9 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={onMoveDown}
          >
            <ArrowDown className="size-3.5" />
          </button>
        ) : null}
        <NoteTools
          color={note.color}
          reveal="always"
          onColor={(color) => onUpdate({ color })}
          onFloat={onPin}
          onDelete={onDelete}
        />
      </div>
    </div>
  );
}

function BoardNote({
  note,
  drawing,
  dragging,
  dropTarget = false,
  onDraw,
  onDoneDraw,
  onRaise,
  onDragStart,
  onDragOver,
  onDragEnd,
  onUpdate,
  onPin,
  onDelete,
  onCollapse,
  onContextMenu,
}: {
  note: StickyNote;
  drawing: boolean;
  dragging: boolean;
  dropTarget?: boolean;
  onDraw: () => void;
  onDoneDraw: () => void;
  onRaise: () => void;
  onDragStart: () => void;
  onDragOver: (overId: string) => void;
  onDragEnd: () => void;
  onUpdate: (patch: Partial<StickyNote>) => void;
  onPin?: () => void;
  onDelete: () => void;
  onCollapse?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
}) {
  const ink = inkOnPaper(note.color);
  const boardRedo = useInkRedo();

  function nudgeScroll(clientY: number) {
    const scroller = (document.querySelector("main") as HTMLElement | null) ?? undefined;
    if (!scroller) return;
    const r = scroller.getBoundingClientRect();
    if (clientY > r.bottom - 64) scroller.scrollTop += 22;
    else if (clientY < r.top + 72) scroller.scrollTop -= 22;
  }

  function drag(e: React.PointerEvent) {
    if (e.button !== 0 || drawing) return;
    if ((e.target as HTMLElement).closest("button,input,label,[data-no-drag]")) return;
    onRaise();
    onDragStart();
    const ac = new AbortController();
    const move = (ev: PointerEvent) => {
      nudgeScroll(ev.clientY);
      const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-note-id]");
      const id = hit?.getAttribute("data-note-id");
      if (id && id !== note.id) onDragOver(id);
    };
    const stop = () => {
      ac.abort();
      onDragEnd();
    };
    window.addEventListener("pointermove", move, { signal: ac.signal });
    window.addEventListener("pointerup", stop, { signal: ac.signal });
    window.addEventListener("pointercancel", stop, { signal: ac.signal });
  }

  return (
    <article
      data-note-id={note.id}
      onContextMenu={onContextMenu}
      className={cn(
        "group/note flex h-72 flex-col overflow-hidden rounded-lg shadow-[var(--shadow-border)] transition-shadow",
        dragging && "opacity-70",
        dropTarget && "ring-2 ring-foreground/45",
      )}
      style={{ backgroundColor: note.color, color: ink, "--note-bg": note.color } as CSSProperties}
    >
      <header
        className="group/bar relative z-[2] flex h-11 shrink-0 cursor-grab touch-none items-center gap-1 border-b border-current/15 px-1.5 active:cursor-grabbing"
        onPointerDown={drag}
      >
        <input
          type="text"
          aria-label="Note title"
          placeholder="Untitled"
          disabled={drawing}
          value={note.title ?? ""}
          className={cn(
            "min-w-0 grow bg-transparent px-1.5 text-sm font-semibold leading-snug outline-none placeholder:text-current placeholder:opacity-60",
            drawing && "pointer-events-none",
          )}
          style={{ color: ink }}
          onChange={(e) => onUpdate({ title: e.target.value })}
          onPointerDown={(e) => e.stopPropagation()}
        />
        {onCollapse ? (
          <button
            type="button"
            data-no-drag
            aria-label="Collapse note"
            className="flex size-10 shrink-0 items-center justify-center rounded-sm hover:bg-current/10"
            style={{ color: ink }}
            onClick={onCollapse}
          >
            <ChevronUp className="size-4" />
          </button>
        ) : null}
        <NoteTools
          ink={ink}
          color={note.color}
          reveal="always"
          onColor={(color) => onUpdate({ color })}
          onFloat={onPin}
          onDelete={onDelete}
        />
      </header>
      <div className={cn("relative min-h-0 flex-1", drawing ? "overflow-hidden" : "overflow-auto")}>
        <NoteInk
          strokes={note.ink ?? []}
          color={ink}
          active={drawing}
          onChange={(inkStrokes) => {
            boardRedo.forget(note.id);
            onUpdate({ ink: inkStrokes });
          }}
          onDone={onDoneDraw}
        />
        <div className={cn(drawing && "pt-10")}>
          <NotePhotos
            photos={note.photos ?? []}
            onRemove={(id) => onUpdate({ photos: (note.photos ?? []).filter((p) => p.id !== id) })}
          />
          <NoteEditor note={note} ink={ink} hideTitle drawing={drawing} onUpdate={onUpdate} />
        </div>
      </div>
      <NoteFormat
        ink={ink}
        drawing={drawing}
        docked
        canUndo={Boolean(note.ink?.length)}
        canRedo={boardRedo.canRedoFor(note.id)}
        onDraw={onDraw}
        onUndo={() => boardRedo.pushUndo(note.id, note.ink, (ink) => onUpdate({ ink }))}
        onRedo={() => boardRedo.popRedo(note.id, note.ink, (ink) => onUpdate({ ink }))}
        onClear={() => {
          boardRedo.forget(note.id);
          onUpdate({ ink: [] });
        }}
        onPhoto={(files) => void addNotePhotos(note.photos, files).then((photos) => onUpdate({ photos }))}
      />
    </article>
  );
}
