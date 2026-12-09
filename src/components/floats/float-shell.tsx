"use client";

import { useEffect, useState } from "react";
import { Layers, Lock } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useNoteFloatTools } from "@/components/notes/note-float-tools";
import { NoteInk } from "@/components/notes/note-ink";
import { NoteEditor, NoteFormat, NotePhotos, addNotePhotos, useInkRedo } from "@/components/notes/note-pad";
import { WidgetBody } from "@/components/widgets/widgets";
import { TitleBar } from "@/components/floats/widget-shell";
import { SHELL_REVEAL, useViewRows } from "@/lib/state/widget-menu";
import { FLOAT_VIEW } from "@/lib/state/dash";
import { openInAtrium } from "@/lib/desktop/open-in-atrium";
import { toggleDeskFlag } from "@/lib/desktop/desk-flags";
import { cn } from "@/lib/core/utils";
import { inkOnPaper, noteTitle } from "@/lib/core/format";
import { applyDeskFlags, closeThisWindow, setNativeAlwaysOnTop, snapThisWindow, watchNativeBounds, watchNativeClose } from "@/lib/desktop/native-float";
import { cardAlpha, deskNeighbours, snapBox } from "@/lib/desktop/desk-snap";
import { widgetLook } from "@/lib/state/widget-prefs";
import { useAtrium } from "@/lib/state/store";
import { startRealmSync } from "@/lib/state/realm-wire";
import type { NewsItem } from "@/lib/core/types";
import { WIDGET_LABEL } from "@/lib/core/types";

const NEWS_SNAP = "atrium.news.snap";

function readNewsSnapshot(): { items: NewsItem[]; missed: string[] } {
  try {
    const raw = JSON.parse(localStorage.getItem(NEWS_SNAP) ?? "null") as { items?: NewsItem[]; missed?: string[] };
    return {
      items: Array.isArray(raw?.items) ? raw.items : [],
      missed: Array.isArray(raw?.missed) ? raw.missed : [],
    };
  } catch {
    return { items: [], missed: [] };
  }
}

export function FloatShell({ kind, id }: { kind: "note" | "widget"; id: string }) {
  const { notes, windows, updateNote, updateWindow, unpinNote, removeNote, closeWindow } = useAtrium(
    useShallow((s) => ({
      notes: s.notes,
      windows: s.windows,
      updateNote: s.updateNote,
      updateWindow: s.updateWindow,
      unpinNote: s.unpinNote,
      removeNote: s.removeNote,
      closeWindow: s.closeWindow,
    })),
  );
  const [drawing, setDrawing] = useState(false);
  const pinnedTop = useAtrium((s) => (kind === "note" ? s.notes.find((n) => n.id === id)?.onTop : s.windows.find((w) => w.id === id)?.onTop) === true);
  const [newsSnap, setNewsSnap] = useState(readNewsSnapshot);
  const inkRedo = useInkRedo();
  const deskOpacity = useAtrium((s) => widgetLook(s.dashPrefs).deskOpacity);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === NEWS_SNAP || e.key === null) setNewsSnap(readNewsSnapshot());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (kind === "note") void setNativeAlwaysOnTop(pinnedTop);
  }, [kind, pinnedTop]);
  useEffect(() => {
    // Card 204: the widget window is transparent; only the card paints (with its opacity).
    if (kind !== "widget") return;
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
  }, [kind]);
  const note = notes.find((n) => n.id === id);
  const win = windows.find((w) => w.id === id);
  const gone = (kind === "note" && !note) || (kind === "widget" && !win);

  useEffect(() => startRealmSync(useAtrium), []);

  // Card 212: this widget's own window follows its saved desk flags (also after Unlock all).
  const flags = kind === "widget" && win ? `${win.locked ? 1 : 0}${win.behind ? 1 : 0}${win.onTop ? 1 : 0}${win.frame ? 1 : 0}` : "";
  useEffect(() => {
    if (!flags) return;
    void applyDeskFlags({ locked: flags[0] === "1", behind: flags[1] === "1", onTop: flags[2] === "1", frame: flags[3] === "1" });
  }, [flags]);

  useEffect(() => {
    return watchNativeBounds((box) => {
      if (kind === "note") updateNote(id, box);
      else updateWindow(id, box);
      const snap = widgetLook(useAtrium.getState().dashPrefs).deskSnap;
      if (snap !== "off") void snapThisWindow(box, (b, area) => snapBox(b, area, snap, deskNeighbours(useAtrium.getState(), kind, id)));
    });
  }, [kind, id, updateNote, updateWindow]);

  useEffect(() => {
    return watchNativeClose(() => {
      if (kind === "note") unpinNote(id);
      else closeWindow(id);
    });
  }, [kind, id, unpinNote, closeWindow]);

  useEffect(() => {
    if (gone) void closeThisWindow();
  }, [gone]);

  const viewRows = useViewRows(win?.kind ?? "");
  const noteTools = useNoteFloatTools({
    color: note?.color ?? "",
    ink: note ? inkOnPaper(note.color) : undefined,
    onColor: (color) => updateNote(id, { color }),
    onDelete: () => void dismiss(() => removeNote(id)),
  });

  // Card 216 §6: Ctrl+W / Esc close the focused float (Esc is left to open menus and typing).
  useEffect(() => {
    const ac = new AbortController();
    window.addEventListener(
      "keydown",
      (e) => {
        const ctrlW = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "w";
        const overlayOpen = Boolean(
          document.querySelector('[data-desk-menu], [data-overflow-menu], [role="menu"], [role="dialog"], [data-atrium-layer][data-state="open"], [data-confirm-open]'),
        );
        const esc =
          e.key === "Escape" &&
          !overlayOpen &&
          !(e.target as HTMLElement | null)?.closest?.("input,textarea,[contenteditable],[role=menu]");
        if (!ctrlW && !esc) return;
        e.preventDefault();
        if (kind === "note") void dismiss(() => unpinNote(id));
        else void dismiss(() => closeWindow(id));
      },
      { signal: ac.signal },
    );
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, id]);

  async function dismiss(after: () => void) {
    after();
    await closeThisWindow();
  }

  function togglePin() {
    const next = !pinnedTop;
    void setNativeAlwaysOnTop(next);
    if (kind === "note") updateNote(id, { onTop: next });
    else updateWindow(id, { onTop: next });
  }

  // Card 216b: window flags are title-bar actions (inline at ≥420 on hover, else first in ⋯ window group).
  const flagAction = (id: string, Icon: typeof Lock, label: string, on: boolean, onSelect: () => void) => ({
    id,
    group: "flags" as const,
    // Card 230 (Form 229 S2): ⋯ rows are text-only, like every other ⋯ menu and the desktop popup.
    row: { label, checked: on, onSelect },
    node: (
      <button
        type="button"
        aria-label={label}
        aria-pressed={on}
        className={cn("inline-flex size-11 items-center justify-center rounded-md hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", on ? "text-foreground" : "text-muted-foreground")}
        onClick={onSelect}
      >
        <Icon className="size-4" />
      </button>
    ),
  });
  const goHome = (v: Parameters<typeof openInAtrium>[0]) => ({ label: "Open in Atrium", onSelect: () => void openInAtrium(v, (x) => useAtrium.getState().setView(x)) });

  if (kind === "note" && note) {
    const ink = inkOnPaper(note.color);
    return (
      <article data-note-surface className="group/w relative flex h-dvh max-h-dvh flex-col overflow-hidden" style={{ background: note.color, color: ink }}>
        <TitleBar
          className="cursor-grab px-2 pl-3 active:cursor-grabbing"
          data-tauri-drag-region
          title={noteTitle(note)}
          titleClassName="text-current opacity-80"
          titleProps={{ "data-tauri-drag-region": true }}
          desk
          actions={[noteTools.colorAction]}
          menuLabel="Note menu"
          groups={{
            window: [{ label: "Keep on top", checked: pinnedTop, onSelect: togglePin }],
            go: [{ label: "Back to board", onSelect: () => void dismiss(() => unpinNote(note.id)) }, goHome("notes")],
            close: [{ label: "Close", onSelect: () => void dismiss(() => unpinNote(note.id)) }],
            danger: [noteTools.deleteRow],
          }}
        />
        {noteTools.anchors}
        <div className="relative flex min-h-0 flex-1 flex-col overflow-auto">
          <NoteInk strokes={note.ink ?? []} color={ink} active={drawing} onChange={(inkStrokes) => updateNote(note.id, { ink: inkStrokes })} />
          <NotePhotos photos={note.photos ?? []} onRemove={(pid) => updateNote(note.id, { photos: (note.photos ?? []).filter((p) => p.id !== pid) })} />
          <NoteEditor note={note} ink={ink} drawing={drawing} contained onUpdate={(patch) => updateNote(note.id, patch)} />
        </div>
        <NoteFormat
          ink={ink}
          drawing={drawing}
          docked
          canUndo={Boolean(note.ink?.length)}
          canRedo={inkRedo.canRedoFor(note.id)}
          onDraw={() => setDrawing((v) => !v)}
          onUndo={() => inkRedo.pushUndo(note.id, note.ink, (inkStrokes) => updateNote(note.id, { ink: inkStrokes }))}
          onRedo={() => inkRedo.popRedo(note.id, note.ink, (inkStrokes) => updateNote(note.id, { ink: inkStrokes }))}
          onClear={() => {
            inkRedo.forget(note.id);
            updateNote(note.id, { ink: [] });
          }}
          onPhoto={(files) => void addNotePhotos(note.photos, files).then((photos) => updateNote(note.id, { photos }))}
        />
      </article>
    );
  }

  if (kind === "widget" && win) {
    const flip = (key: "locked" | "behind" | "frame" | "onTop") => {
      const patch = toggleDeskFlag(win, key);
      updateWindow(win.id, patch);
    };
    return (
      <div
        className={cn("group/w relative flex h-dvh max-h-dvh flex-col overflow-hidden rounded-xl text-card-foreground", win.frame && "shadow-float ring-1 ring-border")}
        style={{ background: cardAlpha(deskOpacity) }}
        data-locked={win.locked ? "" : undefined}
      >
        <TitleBar
          desk
          className={cn("border-b border-border/40 px-2 pl-4", !win.locked && "cursor-grab active:cursor-grabbing")}
          title={WIDGET_LABEL[win.kind]}
          titleClassName={SHELL_REVEAL}
          titleProps={win.locked ? {} : { "data-tauri-drag-region": true }}
          trail={win.locked ? <Lock aria-hidden className="pointer-events-none size-3 shrink-0 text-muted-foreground opacity-0 group-hover/w:opacity-45" /> : null}
          menuLabel={`${WIDGET_LABEL[win.kind]} menu`}
          actions={[
            flagAction("lock", Lock, "Lock position", Boolean(win.locked), () => flip("locked")),
            flagAction("behind", Layers, "Stay behind windows", Boolean(win.behind), () => flip("behind")),
          ]}
          groups={{
            view: viewRows,
            window: [
              { label: "Frame", checked: Boolean(win.frame), onSelect: () => flip("frame") },
              { label: "Keep on top", checked: pinnedTop && !win.behind, onSelect: () => flip("onTop") },
            ],
            go: [goHome(FLOAT_VIEW[win.kind])],
            close: [{ label: "Close", onSelect: () => void dismiss(() => closeWindow(win.id)) }],
          }}
        />
        <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
          <WidgetBody kind={win.kind} headlines={newsSnap.items} newsMissed={newsSnap.missed} />
        </div>
      </div>
    );
  }

  return null;
}
