import * as React from "react";
import { AlertTriangle, Inbox, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./button";

/** Shown when a list or page has nothing in it. Says why, and what to do next when there is something. */
export function EmptyState({
  title,
  description,
  icon: Icon = Inbox,
  action,
  className,
}: {
  title: string;
  description?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center gap-4 rounded-xl border border-border/70 bg-surface px-6 py-14 text-center shadow-1", className)}>
      <span className="flex size-14 items-center justify-center rounded-full bg-gradient-to-br from-sky/50 to-sky text-sky-foreground shadow-1">
        <Icon className="size-7" />
      </span>
      <div className="grid max-w-sm gap-1">
        <p className="text-title tracking-tight">{title}</p>
        {description && <p className="text-callout text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

/** Shown when loading failed. Always offers Try again when there is something to retry. */
export function ErrorState({
  title = "Something went wrong",
  message,
  onRetry,
  retrying,
  className,
}: {
  title?: string;
  message?: string;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}) {
  return (
    <div role="alert" className={cn("flex flex-col items-center gap-3 rounded-lg border border-danger/30 bg-danger-soft px-6 py-10 text-center", className)}>
      <AlertTriangle className="size-6 text-danger" aria-hidden />
      <div className="grid max-w-md gap-1">
        <p className="text-headline text-foreground">{title}</p>
        {message && <p className="text-callout text-muted-foreground">{message}</p>}
      </div>
      {onRetry && (
        <Button variant="outline" onClick={onRetry} loading={retrying}>
          {!retrying && <RefreshCw aria-hidden />}
          Try again
        </Button>
      )}
    </div>
  );
}

/** An inline notice for a form or panel (warning, error, info, success). */
export function Notice({
  tone = "info",
  children,
  className,
}: {
  tone?: "info" | "success" | "warning" | "danger";
  children: React.ReactNode;
  className?: string;
}) {
  const tones = {
    info: "border-info/30 bg-info-soft text-info",
    success: "border-success/30 bg-success-soft text-success",
    warning: "border-warning/30 bg-warning-soft text-warning",
    danger: "border-danger/30 bg-danger-soft text-danger",
  };
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cn("rounded-sm border px-3 py-2 text-callout", tones[tone], className)}>
      {children}
    </div>
  );
}
