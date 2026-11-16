import * as React from "react";
import { cn } from "@/lib/utils";

export const controlClass =
  "block w-full rounded-sm border border-input bg-surface px-3 text-body text-foreground placeholder:text-muted-foreground transition-shadow duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-danger";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type = "text", ...props }, ref) => (
    <input ref={ref} type={type} className={cn(controlClass, "h-10 py-0 [@media(pointer:coarse)]:h-tap", className)} {...props} />
  ),
);
Input.displayName = "Input";
