"use client";
import * as React from "react";
import { cn } from "@/lib/utils";
import { controlClass } from "./input";
import { rupeesToPaise, formatRupeeInput } from "@/lib/money";

/**
 * Rupee amount field. Accepts "1,50,000", "150000.5" or "₹ 1.5 lakh"-free plain numbers; the value is integer paise.
 * Shows Indian digit grouping when the field is left. null means empty or not a valid amount.
 */
export const MoneyInput = React.forwardRef<
  HTMLInputElement,
  Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
    value: number | null | undefined;
    onChange: (paise: number | null) => void;
  }
>(({ value, onChange, className, onBlur, ...props }, ref) => {
  const [text, setText] = React.useState(() => (value == null ? "" : formatRupeeInput(value)));
  const last = React.useRef(value);
  React.useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      setText(value == null ? "" : formatRupeeInput(value));
    }
  }, [value]);
  return (
    <div className="relative">
      <span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
        ₹
      </span>
      <input
        ref={ref}
        inputMode="decimal"
        autoComplete="off"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const paise = rupeesToPaise(e.target.value);
          last.current = paise;
          onChange(paise);
        }}
        onBlur={(e) => {
          const paise = rupeesToPaise(text);
          if (paise != null) setText(formatRupeeInput(paise));
          onBlur?.(e);
        }}
        className={cn(controlClass, "tabular h-10 py-0 pl-7 [@media(pointer:coarse)]:h-tap", className)}
        {...props}
      />
    </div>
  );
});
MoneyInput.displayName = "MoneyInput";
