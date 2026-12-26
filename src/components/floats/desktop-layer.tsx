"use client";

import { openInAtrium } from "@/lib/desktop/open-in-atrium";
import { mergeGroups } from "@/lib/core/menu-groups";
import { floatWidgetActionGroups } from "@/lib/state/widget-menu";
import { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { FloatWindow } from "@/components/floats/float-window";
import { useNoteFloatTools } from "@/components/notes/note-float-tools";
import { NoteInk } from "@/components/notes/note-ink";
import { NoteEditor, NoteFormat, NotePhotos, addNotePhotos, useInkRedo } from "@/components/notes/note-pad";
import { WidgetBody } from "@/components/widgets/widgets";
import { boxOffscreen, fitBox } from "@/lib/desktop/desk";
import { deskNeighbours, widgetSizePresets, type SnapGuide } from "@/lib/desktop/desk-snap";
import { widgetLook, type DeskSnap } from "@/lib/state/widget-prefs";
import { inkOnPaper } from "@/lib/core/format";
import { cn } from "@/lib/core/utils";
import { useAtrium } from "@/lib/state/store";
import { WIDGET_LABEL, type NewsItem, type StickyNote, type ViewId, type WidgetKind } from "@/lib/core/types";
import { closeNativeFloat, isTauri, openNativeFloat } from "@/lib/desktop/native-float";
import { floatsAllowed, nativeWindows } from "@/lib/core/platform";

function allowed(kind: WidgetKind, modules: { finance: boolean; news: boolean; quotes: boolean; weather?: boolean; clock?: boolean; system?: boolean }) {
  if (kind === "finance") return modules.finance;
  if (kind === "news") return modules.news;
  if (kind === "quote") return modules.quotes !== false;
  if (kind === "weather") return modules.weather !== false;
  if (kind === "clock") return modules.clock !== false;
  if (kind === "system") return modules.system !== false;
  return true;
}

function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && Boolean(target.closest("input, textarea, select, [contenteditable]"));
}

export function DesktopLayer({
  headlines,
  allHeadlines,
  newsLoading = false,
  newsError = false,
  newsMissed = [],
}: {
  headlines: NewsItem[];
  allHeadlines?: NewsItem[];
  newsLoading?: boolean;
  newsError?: boolean;
  newsMissed?: string[];
}) {
  const setView = useAtrium((s) => s.setView);
  const {
    notes,
    windows,
    modules,
    dashPrefs,
    setWidgetLook,
    updateNote,
    updateWindow,
    closeWindow,
    unpinNote,
    raise,
  } = useAtrium(
    useShallow((s) => ({
      notes: s.notes,
      windows: s.windows,
      modules: s.modules,
      dashPrefs: s.dashPrefs,
      setWidgetLook: s.setWidgetLook,
      updateNote: s.updateNote,
      updateWindow: s.updateWindow,
      closeWindow: s.closeWindow,
      unpinNote: s.unpinNote,
      raise: s.raise,
    })),
  );
  const look = widgetLook(dashPrefs);
  const deskSnap = look.deskSnap;
  const deskShadowOn = look.deskShadowOn;
  const [guides, setGuides] = useState<SnapGuide[]>([]);
  const [inkId, setInkId] = useState<string | null>(null);
  const inkRedo = useInkRedo();
  const liveNative = useRef({ notes: new Set<string>(), wins: new Set<string>() });
  const pinned = modules.notes ? notes.filter((n) => n.pinned) : [];
  const floating = windows.filter((w) => allowed(w.kind, modules));
  const pinnedKey = pinned.map((n) => n.id).join("\0");
  const floatingKey = floating.map((w) => w.id).join("\0");
  const boxesRef = useRef({ pinned, floating });
  boxesRef.current = { pinned, floating };

  useEffect(() => {
    // Card 192: never on Android / iOS (single window); web + desktop Tauri unchanged.
    if (!nativeWindows()) return;
    const { pinned: liveNotes, floating: liveWins } = boxesRef.current;
    const noteIds = new Set(liveNotes.map((n) => n.id));
    const winIds = new Set(liveWins.map((w) => w.id));
    for (const id of liveNative.current.notes) if (!noteIds.has(id)) void closeNativeFloat("note", id);
    for (const id of liveNative.current.wins) if (!winIds.has(id)) void closeNativeFloat("widget", id);
    for (const n of liveNotes) {
      if (liveNative.current.notes.has(n.id)) continue;
      void openNativeFloat("note", n.id, { x: n.x, y: n.y, w: n.w, h: n.h, title: n.title || "Note", pinned: n.onTop }, () => unpinNote(n.id));
    }
    for (const w of liveWins) {
      if (liveNative.current.wins.has(w.id)) continue;
      void openNativeFloat("widget", w.id, { x: w.x, y: w.y, w: w.w, h: w.h, title: WIDGET_LABEL[w.kind], pinned: w.onTop, behind: w.behind, frame: w.frame }, () => closeWindow(w.id));
    }
    liveNative.current = { notes: noteIds, wins: winIds };
  }, [pinnedKey, floatingKey, closeWindow, unpinNote]);

  useEffect(() => {
    const ac = new AbortController();
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key !== "Escape" || isTyping(e.target)) return;
        if (
          document.querySelector(
            '[data-desk-menu], [data-overflow-menu], [role="menu"], [role="dialog"], [data-atrium-layer][data-state="open"], [data-confirm-open]',
          )
        ) {
          return;
        }
        const { pinned: liveNotes, floating: liveWins } = boxesRef.current;
        const topNote = liveNotes.reduce<(typeof liveNotes)[number] | null>((best, n) => (!best || n.z > best.z ? n : best), null);
        const topWin = liveWins.reduce<(typeof liveWins)[number] | null>((best, w) => (!best || w.z > best.z ? w : best), null);
        if (topNote && (!topWin || topNote.z >= topWin.z)) {
          e.preventDefault();
          unpinNote(topNote.id);
        } else if (topWin) {
          e.preventDefault();
          closeWindow(topWin.id);
        }
      },
      { signal: ac.signal },
    );
    return () => ac.abort();
  }, [unpinNote, closeWindow]);

  useEffect(() => {
    if (isTauri() || !floatsAllowed()) return;
    const clampAll = () => {
      const { pinned: liveNotes, floating: liveWins } = boxesRef.current;
      for (const w of liveWins) {
        if (!boxOffscreen(w.x, w.y, w.w, w.h)) continue;
        const next = fitBox(w.x, w.y, w.w, w.h);
        if (next.x !== w.x || next.y !== w.y || next.w !== w.w || next.h !== w.h) updateWindow(w.id, next);
      }
      for (const n of liveNotes) {
        if (!boxOffscreen(n.x, n.y, n.w, n.h)) continue;
        const next = fitBox(n.x, n.y, n.w, n.h);
        if (next.x !== n.x || next.y !== n.y || next.w !== n.w || next.h !== n.h) updateNote(n.id, next);
      }
    };
    clampAll();
    window.addEventListener("resize", clampAll);
    return () => window.removeEventListener("resize", clampAll);
  }, [updateWindow, updateNote]);

  if (isTauri() || !floatsAllowed()) return null;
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
    <div className="pointer-events-none fixed inset-0 z-40">
      {guides.map((g, i) =>
        g.axis === "x" ? (
          <div
            key={`x-${g.pos}-${i}`}
            aria-hidden="true"
            className="pointer-events-none fixed z-[45] w-px bg-primary/55"
            style={{ left: g.pos, top: Math.max(0, g.from), height: Math.max(0, g.to - Math.max(0, g.from)) }}
          />
        ) : (
          <div
            key={`y-${g.pos}-${i}`}
            aria-hidden="true"
            className="pointer-events-none fixed z-[45] h-px bg-primary/55"
            style={{ top: g.pos, left: Math.max(0, g.from), width: Math.max(0, g.to - Math.max(0, g.from)) }}
          />
        ),
      )}
      {floating.map((win) => (
        <div key={win.id} className="pointer-events-auto">
          <FloatWindow
            x={win.x}
            y={win.y}
            z={win.z}
            w={win.w}
            h={win.h}
            title={WIDGET_LABEL[win.kind]}
            ghost={Boolean(win.ghost)}
            locked={Boolean(win.locked)}
            frame={Boolean(win.frame)}
            neighbours={deskNeighbours({ windows: floating, notes: pinned }, "widget", win.id)}
            onGuides={setGuides}
            onMove={(x, y) => updateWindow(win.id, { x, y })}
            onResize={(w, h) => updateWindow(win.id, { w, h })}
            onRaise={() => raise("win", win.id)}
            onClose={() => closeWindow(win.id)}
            viewKind={win.kind}
            menu={mergeGroups(floatWidgetActionGroups(win.kind), {
              window: [
                { label: "Lock position", checked: Boolean(win.locked), onSelect: () => updateWindow(win.id, { locked: !win.locked }) },
                ...widgetSizePresets(win.kind).map((p) => ({
                  label: p.label,
                  checked: Math.abs(win.w - p.w) <= 16 && Math.abs(win.h - p.h) <= 16,
                  radio: true,
                  onSelect: () => updateWindow(win.id, { w: p.w, h: p.h }),
                })),
                ...snapRows,
                { label: "Ghost mode", checked: Boolean(win.ghost), onSelect: () => updateWindow(win.id, { ghost: !win.ghost }) },
                { label: "Frame", checked: Boolean(win.frame), onSelect: () => updateWindow(win.id, { frame: !win.frame }) },
                { label: "Shadow", checked: deskShadowOn, onSelect: () => setWidgetLook({ deskShadowOn: !deskShadowOn }) },
              ],
            })}
          >
            <WidgetBody kind={win.kind} headlines={headlines} allHeadlines={allHeadlines} newsLoading={newsLoading} newsError={newsError} newsMissed={newsMissed} />
          </FloatWindow>
        </div>
      ))}
      {pinned.map((n) => (
        <div key={n.id} className="pointer-events-auto">
          <InPageNote
            n={n}
            drawing={inkId === n.id}
            onDraw={() => setInkId((id) => (id === n.id ? null : n.id))}
            inkRedo={inkRedo}
            setView={setView}
            neighbours={deskNeighbours({ windows: floating, notes: pinned }, "note", n.id)}
            onGuides={setGuides}
          />
        </div>
      ))}
    </div>
  );
}

/** Card 219: one in-page note float (own component so Colour… / Delete hooks run per note). */
function InPageNote({
  n,
  drawing,
  onDraw,
  inkRedo,
  setView,
  neighbours,
  onGuides,
}: {
  n: StickyNote;
  drawing: boolean;
  onDraw: () => void;
  inkRedo: ReturnType<typeof useInkRedo>;
  setView: (v: ViewId) => void;
  neighbours: { x: number; y: number; w: number; h: number }[];
  onGuides: (guides: SnapGuide[]) => void;
}) {
  const { updateNote, unpinNote, removeNote, raise } = useAtrium(
    useShallow((s) => ({ updateNote: s.updateNote, unpinNote: s.unpinNote, removeNote: s.removeNote, raise: s.raise })),
  );
  const ink = inkOnPaper(n.color);
  const tools = useNoteFloatTools({ color: n.color, ink, onColor: (color) => updateNote(n.id, { color }), onDelete: () => removeNote(n.id) });
  return (
      <FloatWindow
        x={n.x}
        y={n.y}
        z={n.z}
        w={n.w}
        h={n.h}
        title="Note"
        paper={n.color}
        neighbours={neighbours}
        onGuides={onGuides}
        minW={200}
        minH={160}
        actions={[tools.colorAction]}
        overlay={tools.anchors}
        onMove={(x, y) => updateNote(n.id, { x, y })}
        onResize={(w, h) => updateNote(n.id, { w, h })}
        onRaise={() => raise("note", n.id)}
        onClose={() => unpinNote(n.id)}
        menu={{ go: [{ label: "Back to board", onSelect: () => unpinNote(n.id) }, { label: "Open in Atrium", onSelect: () => void openInAtrium("notes", setView) }], danger: [tools.deleteRow] }}
      >
        <div className="flex h-full min-h-0 flex-col">
          <div className={cn("relative flex min-h-0 flex-1 flex-col overflow-auto", drawing && "overflow-hidden")}>
            <NoteInk
              strokes={n.ink ?? []}
              color={ink}
              active={drawing}
              onChange={(inkStrokes) => {
                inkRedo.forget(n.id);
                updateNote(n.id, { ink: inkStrokes });
              }}
              onDone={onDraw}
            />
            <NotePhotos
              photos={n.photos ?? []}
              onRemove={(id) => updateNote(n.id, { photos: (n.photos ?? []).filter((p) => p.id !== id) })}
            />
            <NoteEditor
              note={n}
              ink={ink}
              drawing={drawing}
              contained
              onUpdate={(patch) => updateNote(n.id, patch)}
            />
          </div>
          <NoteFormat
            ink={ink}
            drawing={drawing}
            docked
            canUndo={Boolean(n.ink?.length)}
            canRedo={inkRedo.canRedoFor(n.id)}
            onDraw={onDraw}
            onUndo={() => inkRedo.pushUndo(n.id, n.ink, (ink) => updateNote(n.id, { ink }))}
            onRedo={() => inkRedo.popRedo(n.id, n.ink, (ink) => updateNote(n.id, { ink }))}
            onClear={() => {
              inkRedo.forget(n.id);
              updateNote(n.id, { ink: [] });
            }}
            onPhoto={(files) => void addNotePhotos(n.photos, files).then((photos) => updateNote(n.id, { photos }))}
          />
        </div>
      </FloatWindow>
  );
}
