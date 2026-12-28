import type { ReactNode } from "react";
import { cn } from "@/lib/core/utils";

/** Shared native <select> look (consistent rounded-lg card chrome, 44px touch target). */
export const FIELD_SELECT =
  "h-11 w-full rounded-lg border border-border bg-card px-3 py-2.5 text-xs font-medium leading-5 text-foreground shadow-xs transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

export function Chip({
  active,
  onClick,
  children,
  className,
  ariaLabel,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={ariaLabel}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-11 min-w-hit shrink-0 items-center justify-center gap-1.5 rounded-full border px-3 text-xs",
        active
          ? "border-transparent bg-primary text-primary-foreground"
          : "border-border text-muted-foreground hover:text-foreground",
        className,
      )}
    >
      {children}
    </button>
  );
}
