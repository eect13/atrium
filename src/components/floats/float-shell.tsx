"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Layers, Lock } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useNoteFloatTools } from "@/components/notes/note-float-tools";
import { NoteInk } from "@/components/notes/note-ink";
import { NoteEditor, NoteFormat, NotePhotos, addNotePhotos, useInkRedo } from "@/components/notes/note-pad";
import { WidgetBody } from "@/components/widgets/widgets";
import { WeatherCardWash } from "@/components/weather/weather-panel";
import { TitleBar } from "@/components/floats/widget-shell";
import { WidgetBarControls } from "@/components/floats/widget-bar-controls";
import { useFloatWidgetGroups } from "@/lib/state/widget-menu";
import { mergeGroups } from "@/lib/core/menu-groups";
import { openInAtrium } from "@/lib/desktop/open-in-atrium";
import { toggleDeskFlag } from "@/lib/desktop/desk-flags";
import { cn } from "@/lib/core/utils";
import { shouldOpenContextMenu, type ContextPoint } from "@/lib/core/context-menu";
import { inkOnPaper } from "@/lib/core/format";
import { applyDeskFlags, attachNativeSnap, closeThisWindow, resizeThisWindow, revealThisWindow, setNativeAlwaysOnTop, snapThisWindow, startNativeResize, watchNativeBounds, watchNativeClose, type NativeResizeDir } from "@/lib/desktop/native-float";
import { cardAlpha, cardShadow, deskNeighbours, effectiveShadowStrength, snapBox, widgetSizePresets } from "@/lib/desktop/desk-snap";
import { refreshWidgetData, widgetHasRefresh } from "@/lib/state/widget-refresh";
import { widgetLook, type DeskSnap } from "@/lib/state/widget-prefs";
import { useAtrium } from "@/lib/state/store";
import { startRealmSync } from "@/lib/state/realm-wire";
import type { NewsItem } from "@/lib/core/types";
import { WIDGET_LABEL } from "@/lib/core/types";
import { stripHtmlText } from "@/lib/feed/headline";

const NEWS_SNAP = "atrium.news.snap";
const EMPTY_NEWS_SNAP: { items: NewsItem[]; all: NewsItem[]; missed: string[] } = { items: [], all: [], missed: [] };

const NATIVE_RESIZE_HANDLES: { dir: NativeResizeDir; box: string; cursor: string; corner?: boolean }[] = [
  { dir: "North", box: "left-6 right-6 top-0 h-3", cursor: "cursor-n-resize" },
  { dir: "South", box: "left-6 right-6 bottom-0 h-3.5", cursor: "cursor-s-resize" },
  { dir: "East", box: "top-6 bottom-6 right-0 w-3.5", cursor: "cursor-e-resize" },
  { dir: "West", box: "top-6 bottom-6 left-0 w-3.5", cursor: "cursor-w-resize" },
  { dir: "NorthWest", box: "left-0 top-0 size-6", cursor: "cursor-nw-resize" },
  { dir: "NorthEast", box: "right-0 top-0 size-6", cursor: "cursor-ne-resize" },
  { dir: "SouthWest", box: "bottom-0 left-0 size-6", cursor: "cursor-sw-resize" },
  { dir: "SouthEast", box: "bottom-0 right-0 size-8", cursor: "cursor-se-resize", corner: true },
];

function NativeResizeHandles() {
  return (
    <>
      {NATIVE_RESIZE_HANDLES.map((h) => (
        <div
          key={h.dir}
          aria-hidden="true"
          data-no-drag
          data-native-resize={h.dir}
          className={cn(
            "absolute z-[5] touch-none",
            h.corner
              ? "flex items-end justify-end p-2.5 text-muted-foreground opacity-0 transition-opacity group-hover/nf:opacity-50 hover:opacity-100!"
              : "bg-transparent",
            h.box,
            h.cursor,
          )}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            void startNativeResize(h.dir);
          }}
        >
          {h.corner ? (
            <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
              <path d="M9.5 1.5L1.5 9.5M9.5 5.5L5.5 9.5M9.5 9.5H9.51" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          ) : null}
        </div>
      ))}
    </>
  );
}

function readNewsSnapshot(): { items: NewsItem[]; all: NewsItem[]; missed: string[] } {
  try {
    const raw = JSON.parse(localStorage.getItem(NEWS_SNAP) ?? "null") as { items?: NewsItem[]; all?: NewsItem[]; missed?: string[] };
    const cleanStory = (it: NewsItem): NewsItem => ({
      ...it,
      title: stripHtmlText(it.title) || it.title,
      desc: stripHtmlText(it.desc),
    });
    const items = Array.isArray(raw?.items) ? raw.items.map(cleanStory) : [];
    const all = Array.isArray(raw?.all) && raw.all.length ? raw.all.map(cleanStory) : items;
    return {
      items,
      all,
      missed: Array.isArray(raw?.missed) ? raw.missed : [],
    };
  } catch {
    return { items: [], all: [], missed: [] };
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
  const [ctxPt, setCtxPt] = useState<ContextPoint | null>(null);
  const queryClient = useQueryClient();
  const [focused, setFocused] = useState(() => (typeof document === "undefined" ? true : document.hasFocus()));
  const pinnedTop = useAtrium((s) => (kind === "note" ? s.notes.find((n) => n.id === id)?.onTop : s.windows.find((w) => w.id === id)?.onTop) === true);
  const note = notes.find((n) => n.id === id);
  const win = windows.find((w) => w.id === id);
  const isNewsFloat = kind === "widget" && win?.kind === "news";
  const [newsSnap, setNewsSnap] = useState(() => (isNewsFloat ? readNewsSnapshot() : EMPTY_NEWS_SNAP));
  const inkRedo = useInkRedo();
  const compact = useAtrium((s) => widgetLook(s.dashPrefs).compact);
  const deskOpacity = useAtrium((s) => widgetLook(s.dashPrefs).deskOpacity);
  const deskShadow = useAtrium((s) => widgetLook(s.dashPrefs).deskShadow);
  const deskShadowOn = useAtrium((s) => widgetLook(s.dashPrefs).deskShadowOn);
  const deskShadowStyle = useAtrium((s) => widgetLook(s.dashPrefs).deskShadowStyle);
  const deskDim = useAtrium((s) => widgetLook(s.dashPrefs).deskDim);
  const deskSnap = useAtrium((s) => widgetLook(s.dashPrefs).deskSnap);
  const theme = useAtrium((s) => s.theme);
  const setWidgetLook = useAtrium((s) => s.setWidgetLook);
  const liveSnapRef = useRef(false);

  useEffect(() => {
    let dead = false;
    void attachNativeSnap(deskSnap).then((ok) => {
      if (!dead) liveSnapRef.current = ok;
    });
    return () => {
      dead = true;
    };
  }, [deskSnap]);

  useEffect(() => {
    const onFocus = () => setFocused(true);
    const onBlur = () => setFocused(false);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    let dead = false;
    let unlisten: (() => void) | null = null;
    void import("@tauri-apps/api/webviewWindow")
      .then(({ getCurrentWebviewWindow }) =>
        getCurrentWebviewWindow().onFocusChanged((e) => setFocused(e.payload)),
      )
      .then((fn) => {
        if (dead) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      dead = true;
      unlisten?.();
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  useEffect(() => {
    if (!isNewsFloat) return;
    setNewsSnap(readNewsSnapshot());
    const onStorage = (e: StorageEvent) => {
      if (e.key === NEWS_SNAP || e.key === null) setNewsSnap(readNewsSnapshot());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [isNewsFloat]);

  useEffect(() => {
    if (kind === "note") void setNativeAlwaysOnTop(pinnedTop);
  }, [kind, pinnedTop]);
  useEffect(() => {
    // Transparent outer window so CSS drop shadows inside the 8px padding never clip.
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    // Reveal hidden float only after first paint to eliminate WebView2 white/black flash.
    let dead = false;
    const f1 = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!dead) void revealThisWindow();
      });
    });
    return () => {
      dead = true;
      cancelAnimationFrame(f1);
    };
  }, []);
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
      if (liveSnapRef.current) return;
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

  const sharedGroups = useFloatWidgetGroups(win?.kind ?? "quote");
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
        className={cn("inline-flex size-6 items-center justify-center rounded-full hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", on ? "text-foreground" : "text-muted-foreground")}
        onClick={onSelect}
      >
        <Icon className="size-3" />
      </button>
    ),
  });
  const goHome = (v: Parameters<typeof openInAtrium>[0]) => ({ label: "Open in Atrium", onSelect: () => void openInAtrium(v, (x) => useAtrium.getState().setView(x)) });

  if (kind === "note" && note) {
    const ink = inkOnPaper(note.color);
    return (
      <div className="group/nf relative h-dvh max-h-dvh p-2">
        <article
          data-note-surface
          className="widget-reveal group/w relative flex h-full flex-col overflow-hidden rounded-[18px] border border-black/15"
          style={{ background: note.color, color: ink, boxShadow: cardShadow(effectiveShadowStrength({ deskShadow, deskShadowOn }), { light: theme === "light", nativeFloat: true, noInset: true, style: deskShadowStyle }), "--note-bg": note.color } as CSSProperties}
          onContextMenu={(e) => {
            if (!shouldOpenContextMenu(e)) return;
            e.preventDefault();
            setCtxPt({ x: e.clientX, y: e.clientY });
          }}
        >
          <TitleBar
            className="cursor-grab border-b border-current/15 px-2 pl-3 active:cursor-grabbing"
            data-tauri-drag-region
            title="Note"
            titleClassName="text-current opacity-75"
            titleProps={{ "data-tauri-drag-region": true }}
            desk
            actions={[noteTools.colorAction]}
            menuLabel="Note menu"
            contextPoint={ctxPt}
            onContextClose={() => setCtxPt(null)}
            groups={{
              window: [{ label: "Keep on top", checked: pinnedTop, onSelect: togglePin }],
              go: [{ label: "Back to board", onSelect: () => void dismiss(() => unpinNote(note.id)) }, goHome("notes")],
              close: [{ label: "Close", onSelect: () => void dismiss(() => unpinNote(note.id)) }],
              danger: [noteTools.deleteRow],
            }}
          />
          {noteTools.anchors}
          <div data-no-drag className={cn("scroll-auto relative flex min-h-0 flex-1 flex-col", drawing && "overflow-hidden")}>
            <NoteInk
              strokes={note.ink ?? []}
              color={ink}
              active={drawing}
              onChange={(inkStrokes) => {
                inkRedo.forget(note.id);
                updateNote(note.id, { ink: inkStrokes });
              }}
              onDone={() => setDrawing(false)}
            />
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
        <NativeResizeHandles />
      </div>
    );
  }

  if (kind === "widget" && win) {
    const flip = (key: "locked" | "behind" | "frame" | "onTop" | "ghost") => {
      const patch = toggleDeskFlag(win, key);
      updateWindow(win.id, patch);
    };
    const applySize = (w: number, h: number) => {
      updateWindow(win.id, { w, h });
      void resizeThisWindow(w, h);
    };
    const isGhost = Boolean(win.ghost);
    const sizeRows = widgetSizePresets(win.kind).map((p) => ({
      label: p.label,
      checked: Math.abs(win.w - p.w) <= 16 && Math.abs(win.h - p.h) <= 16,
      radio: true,
      onSelect: () => applySize(p.w, p.h),
    }));
    const snapRows = (
      [
        ["off", "Snap: Off"],
        ["edges", "Snap: Edges"],
        ["grid", "Snap: Grid"],
      ] as [DeskSnap, string][]
    ).map(([mode, label]) => ({
      label,
      checked: deskSnap === mode,
      radio: true,
      onSelect: () => setWidgetLook({ deskSnap: mode }),
    }));
    return (
      <div className="group/nf relative h-dvh max-h-dvh p-2">
        <div
          data-tauri-drag-region={!win.locked ? true : undefined}
          className={cn(
            "widget-reveal group/w @container relative flex h-full flex-col overflow-hidden rounded-[18px] text-card-foreground transition-shadow",
            isGhost
              ? "widget-ghost hover:ring-1 hover:ring-border/35"
              : "widget-glass",
            !isGhost && win.frame && "ring-1 ring-foreground/20",
            deskDim && !focused && "widget-unfocused",
          )}
          style={isGhost ? { background: "transparent" } : { background: cardAlpha(deskOpacity), boxShadow: cardShadow(effectiveShadowStrength({ deskShadow, deskShadowOn }), { light: theme === "light", nativeFloat: true, style: deskShadowStyle }) }}
          data-locked={win.locked ? "" : undefined}
          data-ghost={isGhost ? "" : undefined}
          data-compact={compact ? "" : undefined}
          onContextMenu={(e) => {
            if (!shouldOpenContextMenu(e)) return;
            e.preventDefault();
            setCtxPt({ x: e.clientX, y: e.clientY });
          }}
        >
          {win.kind === "weather" && !isGhost ? <WeatherCardWash /> : null}
          <TitleBar
            desk
            overlay
            compact={compact}
            data-tauri-drag-region={!win.locked ? true : undefined}
            className={cn("relative z-[1]", !win.locked && "cursor-grab active:cursor-grabbing")}
            title={WIDGET_LABEL[win.kind]}
            titleProps={win.locked ? {} : { "data-tauri-drag-region": true }}
            trail={win.locked ? <Lock aria-hidden className="pointer-events-none size-3 shrink-0 text-muted-foreground opacity-55" /> : null}
            modeSlot={<WidgetBarControls kind={win.kind} />}
            menuLabel={`${WIDGET_LABEL[win.kind]} menu`}
            onRefresh={widgetHasRefresh(win.kind) ? () => refreshWidgetData(win.kind, queryClient) : undefined}
            contextPoint={ctxPt}
            onContextClose={() => setCtxPt(null)}
            actions={[
              flagAction("lock", Lock, "Lock position", Boolean(win.locked), () => flip("locked")),
              flagAction("behind", Layers, "Stay behind windows", Boolean(win.behind), () => flip("behind")),
            ]}
            groups={mergeGroups(sharedGroups, {
              window: [
                ...sizeRows,
                ...snapRows,
                { label: "Shadow", checked: deskShadowOn, onSelect: () => setWidgetLook({ deskShadowOn: !deskShadowOn }) },
                { label: "Ghost mode", checked: isGhost, onSelect: () => flip("ghost") },
                { label: "Frame", checked: Boolean(win.frame), onSelect: () => flip("frame") },
                { label: "Keep on top", checked: pinnedTop && !win.behind, onSelect: () => flip("onTop") },
              ],
              close: [{ label: "Close", onSelect: () => void dismiss(() => closeWindow(win.id)) }],
            })}
          />
          <div data-no-drag className={cn("scroll-auto relative z-[1] flex min-h-0 flex-1 flex-col", compact ? "px-2.5 pb-2 pt-0" : "px-3.5 pb-3.5 pt-0.5")}>
            <WidgetBody kind={win.kind} headlines={newsSnap.items} allHeadlines={newsSnap.all} newsMissed={newsSnap.missed} />
          </div>
        </div>
        {!win.locked ? <NativeResizeHandles /> : null}
      </div>
    );
  }

  return null;
}
