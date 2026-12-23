"use client";

import { AppWindow, House } from "lucide-react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { OverflowMenu } from "@/components/ui/overflow-menu";
import { groupItems, type MenuRow } from "@/lib/core/menu-groups";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { homeNativeFloats } from "@/lib/desktop/native-float";
import { useAtrium } from "@/lib/state/store";
import { WIDGET_LABEL, type WidgetKind } from "@/lib/core/types";
import { useFloatsAllowed } from "@/lib/core/use-platform";
import { cn } from "@/lib/core/utils";

/** Shared look for the page-header Float buttons (44×44, desktop only). */
const FLOAT_BTN =
  "hidden size-hit items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground lg:flex";
const FLOAT_BTN_COMPACT =
  "hidden size-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:inline-flex";

export function FloatBtn({ kind, compact = false }: { kind: WidgetKind; compact?: boolean }) {
  const openWindow = useAtrium((s) => s.openWindow);
  const on = useAtrium((s) => s.windows.some((w) => w.kind === kind));
  const floats = useFloatsAllowed();
  const label = on ? "On desk" : "Float";
  if (!floats) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className={cn(
            compact ? FLOAT_BTN_COMPACT : FLOAT_BTN,
            on && "text-foreground",
          )}
          aria-label={label}
          onClick={() => openWindow(kind)}
        >
          <AppWindow className={compact ? "size-3" : "size-4"} />
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function DeskMenu() {
  const floats = useFloatsAllowed();
  const { openWindow, windows, closeWindow, closeAllWindows, homeWindows, modules, notes, pinAllNotes, unpinAllNotes } =
    useAtrium(
      useShallow((s) => ({
        openWindow: s.openWindow,
        windows: s.windows,
        closeWindow: s.closeWindow,
        closeAllWindows: s.closeAllWindows,
        homeWindows: s.homeWindows,
        modules: s.modules,
        notes: s.notes,
        pinAllNotes: s.pinAllNotes,
        unpinAllNotes: s.unpinAllNotes,
      })),
    );
  const kinds: WidgetKind[] = [
    ...(modules.weather !== false ? (["weather"] as const) : []),
    "calendar",
    ...(modules.clock !== false ? (["clock"] as const) : []),
  ];
  const afterNotes: WidgetKind[] = [
    ...(modules.quotes !== false ? (["quote"] as const) : []),
    ...(modules.finance ? (["finance"] as const) : []),
    ...(modules.news ? (["news"] as const) : []),
    ...(modules.system !== false ? (["system"] as const) : []),
  ];
  const pinnedN = notes.filter((n) => n.pinned).length;
  const showNotes = modules.notes !== false;
  const row = (label: string, on: boolean) => (
    <span className="flex w-full items-center justify-between">
      <span>{label}</span>
      <span className="text-xs text-muted-foreground">{on ? "Close" : "Open"}</span>
    </span>
  );
  const slot = (kind: WidgetKind): MenuRow => {
    const win = windows.find((w) => w.kind === kind);
    return { label: row(WIDGET_LABEL[kind], Boolean(win)), onSelect: () => (win ? closeWindow(win.id) : openWindow(kind)) };
  };
  const any = windows.length > 0 || pinnedN > 0;
  // Card 216 step 4: the shared OverflowMenu (no hand-rolled role=menu); groups per §5.
  const items = groupItems({
    window: [
      ...kinds.map(slot),
      ...(showNotes ? [{ label: row("Notes", pinnedN > 0), onSelect: () => (pinnedN ? unpinAllNotes() : pinAllNotes()) }] : []),
      ...afterNotes.map(slot),
    ],
    go: any
      ? [
          {
            label: (
              <span className="flex items-center gap-2">
                <House className="size-3.5" />
                Bring windows home
              </span>
            ),
            onSelect: () => {
              homeWindows();
              const st = useAtrium.getState();
              void homeNativeFloats([
                ...st.windows.map((w) => ({ kind: "widget" as const, id: w.id, x: w.x, y: w.y })),
                ...st.notes.filter((n) => n.pinned).map((n) => ({ kind: "note" as const, id: n.id, x: n.x, y: n.y })),
              ]);
              toast("Brought floating windows back on-screen");
            },
          },
        ]
      : [],
    close: windows.length > 0 ? [{ label: "Close all windows", onSelect: closeAllWindows }] : [],
  });

  const activeCount = windows.length + pinnedN;

  // Card 187/192: the float layer is lg-only on the web and absent in the mobile app.
  if (!floats) return null;
  return (
    <div className="relative hidden lg:block">
      <OverflowMenu
        label="Floating widgets"
        triggerTitle={
          activeCount > 0
            ? `Floating desktop widgets (${activeCount} active)`
            : "Floating desktop widgets"
        }
        icon={
          <span className="inline-flex items-center gap-1.5">
            <AppWindow className="size-4 shrink-0" aria-hidden />
            <span className="hidden text-xs font-medium xl:inline">Desk</span>
            {activeCount > 0 ? (
              <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-foreground px-1 font-mono text-[10px] font-semibold tabular-nums text-background">
                {activeCount}
              </span>
            ) : null}
          </span>
        }
        triggerClassName="h-9 min-h-9 min-w-9 px-2.5 text-foreground shadow-[var(--shadow-border)] hover:bg-muted"
        menuClassName="w-56 z-50"
        items={items}
      />
    </div>
  );
}
