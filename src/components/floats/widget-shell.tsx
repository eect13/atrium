"use client";

/**
 * Card 216 §4–§6 + 216b: one TitleBar for every widget surface (dashboard card, in-page float,
 * native float). 44px bar · title left, truncates first · actions right in one cluster · ⋯ last.
 * One ResizeObserver sets data-step (xs|sm|md|lg); actions are declared once with a group and
 * either sit inline or in ⋯, never both.
 */
import { useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { OverflowMenu } from "@/components/ui/overflow-menu";
import type { ContextPoint } from "@/lib/core/context-menu";
import type { MenuGroups } from "@/lib/core/menu-groups";
import { SHELL_REVEAL, SHELL_TITLE } from "@/lib/state/widget-menu";
import { splitBar, stepFor, type BarAction, type Step } from "@/lib/state/title-bar";
import { cn } from "@/lib/core/utils";

export type TitleAction = BarAction<ReactNode>;

export function TitleBar({
  title,
  titleClassName,
  titleProps,
  trail,
  modeSlot,
  actions = [],
  groups,
  menuLabel,
  desk = false,
  overlay = false,
  quiet = false,
  alwaysShow = false,
  phone = false,
  compact = false,
  onRefresh,
  contextPoint = null,
  onContextClose,
  className,
  ...rest
}: {
  title: ReactNode;
  titleClassName?: string;
  titleProps?: HTMLAttributes<HTMLElement> & Record<string, unknown>;
  /** Status glyph right of the title (desk lock). */
  trail?: ReactNode;
  /** Optional inline widget mode switcher placed cleanly inside the dedicated top bar (zero content overlap). */
  modeSlot?: ReactNode;
  actions?: TitleAction[];
  groups: MenuGroups;
  menuLabel: string;
  /** Desktop float: ⋯ on hover/focus (always on touch); inline actions only at lg, on hover. */
  desk?: boolean;
  /** Dedicated slim autohide top bar for desktop/in-page floats. */
  overlay?: boolean;
  /** Dedicated slim autohide top bar for Dashboard cards. */
  quiet?: boolean;
  /** Keep the autohide bar visible (e.g., while in Arrange mode). */
  alwaysShow?: boolean;
  phone?: boolean;
  compact?: boolean;
  /** Optional Refresh button rendered inside the hover action pill. */
  onRefresh?: () => void;
  /** Optional pointer coordinates from right-clicking the enclosing card/float. */
  contextPoint?: ContextPoint | null;
  onContextClose?: () => void;
} & HTMLAttributes<HTMLElement>) {
  const ref = useRef<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;
  useIsoLayoutEffect(() => {
    // Card 222 (Critic 221 #5): steps are card widths, so measure the card (the header's parent,
    // border box), not the header, which is ~32 px narrower after its padding/margins.
    const el = ref.current?.parentElement ?? ref.current;
    if (!el) return;
    const syncWidth = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 0) setWidth((prev) => (prev === w ? prev : w));
    };
    syncWidth();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => {
      const next = Math.round(e?.borderBoxSize?.[0]?.inlineSize ?? e?.contentRect.width ?? 0);
      if (next > 0) setWidth((prev) => (prev === next ? prev : next));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const raw: Step = width ? stepFor(width, { phone, compact }) : "xs";
  const step: Step = desk && raw !== "lg" ? "xs" : raw;
  const { inline } = splitBar(actions, groups, step);
  // Keep ⋯ click and right-click strictly identical: always expose the complete menu.
  const fullItems = splitBar(actions, groups, "xs").items;
  const flags = inline.filter((a) => a.group === "flags");
  const rest2 = inline.filter((a) => a.group !== "flags");
  const autohide = overlay || quiet;
  const keepVisible = alwaysShow || menuOpen || Boolean(contextPoint);
  return (
    <header
      ref={ref}
      data-step={step}
      className={cn(
        "relative z-[5] flex shrink-0 items-center gap-2",
        autohide
          ? cn(
              "transition-opacity duration-150 ease-out",
              compact ? "h-6 px-2.5 pr-1.5" : "h-7 px-3.5 pr-2",
              keepVisible
                ? "opacity-100"
                : "opacity-0 focus-within:opacity-100 group-hover/w:opacity-100 [@media(hover:none)]:opacity-100",
            )
          : "h-11",
        className,
      )}
      {...rest}
    >
      <h3
        className={cn(
          SHELL_TITLE,
          autohide && "text-[10px] tracking-[0.14em] opacity-75",
          titleClassName,
        )}
        {...titleProps}
      >
        {title}
      </h3>
      {trail}
      {modeSlot}
      <div
        data-no-drag
        className={cn(
          "relative z-[5] flex shrink-0 items-center transition-opacity duration-150 ease-out",
          autohide ? "gap-0.5" : "gap-2",
          desk && !autohide && SHELL_REVEAL,
        )}
      >
        {rest2.length || flags.length ? (
          <div className={cn("flex shrink-0 items-center", autohide ? "gap-0.5" : "gap-2", quiet && !desk && !autohide && SHELL_REVEAL)}>
            {rest2.map((a) => (
              <span key={a.id} data-action={a.id} className="flex">
                {a.node}
              </span>
            ))}
            {flags.length ? (
              <span className="flex items-center gap-1">
                {flags.map((a) => (
                  <span key={a.id} data-action={a.id} className="flex">
                    {a.node}
                  </span>
                ))}
              </span>
            ) : null}
          </div>
        ) : null}
        {onRefresh ? (
          <button
            type="button"
            aria-label={`Refresh ${typeof title === "string" ? title : "widget"}`}
            className={cn(
              "inline-flex shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              autohide ? "size-6" : "size-9",
            )}
            onClick={(e) => {
              e.stopPropagation();
              setSpinning(true);
              onRefresh();
              window.setTimeout(() => setSpinning(false), 600);
            }}
          >
            <RefreshCw className="size-3" style={spinning ? { animation: "spin 0.6s linear infinite" } : undefined} aria-hidden />
          </button>
        ) : null}
        {fullItems.length ? (
          <div className="flex">
            <OverflowMenu
              label={menuLabel}
              items={fullItems}
              triggerClassName={
                autohide
                  ? "min-h-6 min-w-6 size-6 rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                  : undefined
              }
              menuClassName="w-72 max-w-[calc(100vw-16px)]"
              open={contextPoint ? true : undefined}
              anchorPoint={contextPoint}
              onOpenChange={(next) => {
                setMenuOpen(next);
                if (!next && contextPoint) onContextClose?.();
              }}
            />
          </div>
        ) : null}
      </div>
    </header>
  );
}
