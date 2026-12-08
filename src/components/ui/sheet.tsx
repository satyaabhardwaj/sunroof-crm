"use client";
import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/** Side sheet for an order's details (desktop: from the right; phone: full screen); side="bottom" for short phone sheets such as filters. Glass chrome, solid content. */
export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;
export const SheetTitle = DialogPrimitive.Title;
export const SheetDescription = DialogPrimitive.Description;

export const SheetContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { header?: React.ReactNode; width?: string; side?: "right" | "bottom" }
>(({ className, children, header, width = "sm:max-w-2xl", side = "right", ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className="fixed inset-0 z-overlay bg-foreground/25 data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out dark:bg-black/55" />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        "fixed z-modal flex w-full flex-col bg-background shadow-3 focus:outline-none",
        side === "bottom"
          ? "inset-x-0 bottom-0 max-h-[85dvh] overflow-hidden rounded-t-xl data-[state=open]:animate-sheet-up data-[state=closed]:animate-sheet-down"
          : cn("inset-y-0 right-0 data-[state=open]:animate-sheet-in data-[state=closed]:animate-sheet-out sm:border-l sm:border-border", width),
        className,
      )}
      {...props}
    >
      <div className="material-glass sticky top-0 z-sticky flex min-h-14 items-center gap-3 border-b px-4 pt-[env(safe-area-inset-top)]">
        <div className="min-w-0 flex-1">{header}</div>
        <DialogPrimitive.Close className="inline-flex size-tap items-center justify-center rounded-full text-muted-foreground hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
          <X className="size-5" aria-hidden />
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
      </div>
      <div className="flex-1 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6">{children}</div>
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
));
SheetContent.displayName = "SheetContent";
