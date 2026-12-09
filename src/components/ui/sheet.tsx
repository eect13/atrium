import * as DialogPrimitive from "@radix-ui/react-dialog";
import { CloseButton } from "@/components/ui/close-button";
import * as React from "react";
import { cn } from "@/lib/core/utils";
import { escapeConfirmFirst } from "@/components/ui/confirm-row";
import { useFocusReturn } from "@/components/ui/focus-return";

const Sheet = DialogPrimitive.Root;
const SheetTrigger = DialogPrimitive.Trigger;
const SheetClose = DialogPrimitive.Close;

const SheetContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    side?: "left" | "right" | "bottom";
  }
>(({ className, children, side = "right", ...props }, ref) => {
  const focus = useFocusReturn(props);
  return (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-background/90" />
    <DialogPrimitive.Content
      ref={ref}
      data-atrium-layer="sheet"
      className={cn(
        "fixed z-50 bg-card text-card-foreground shadow-[var(--shadow-border)] focus:outline-none",
        side === "left" &&
          "inset-y-0 left-0 h-full w-72 overflow-y-auto p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] scroll-auto",
        side === "right" &&
          "inset-y-0 right-0 h-full w-[min(24rem,100%)] overflow-y-auto p-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] scroll-auto",
        side === "bottom" &&
          "inset-x-0 bottom-0 rounded-t-xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))]",
        className,
      )}
      {...props}
      onEscapeKeyDown={escapeConfirmFirst(props.onEscapeKeyDown)}
      onOpenAutoFocus={focus.onOpenAutoFocus}
      onCloseAutoFocus={focus.onCloseAutoFocus}
    >
      {children}
      <DialogPrimitive.Close asChild>
        <CloseButton
          className={cn(
            "absolute right-2",
            side === "bottom" ? "top-2" : "top-[max(0.5rem,env(safe-area-inset-top))]",
          )}
        />
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
  );
});
SheetContent.displayName = "SheetContent";

const SheetTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("font-display text-lg font-medium tracking-tight", className)}
    {...props}
  />
));
SheetTitle.displayName = "SheetTitle";

export { Sheet, SheetClose, SheetContent, SheetTrigger, SheetTitle };
