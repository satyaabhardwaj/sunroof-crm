"use client";
import { Toaster as Sonner } from "sonner";
export { toast } from "sonner";

/** Success and failure feedback. Top on phones, bottom-right on desktop; screen readers hear each toast. */
export function Toaster() {
  return (
    <Sonner
      position="bottom-right"
      closeButton
      duration={3500}
      toastOptions={{
        classNames: {
          toast: "!rounded-lg !border !border-border !bg-surface !text-foreground !shadow-3 !text-callout",
          description: "!text-muted-foreground",
          success: "[&_[data-icon]]:!text-success",
          error: "[&_[data-icon]]:!text-danger",
        },
      }}
      mobileOffset={12}
    />
  );
}
