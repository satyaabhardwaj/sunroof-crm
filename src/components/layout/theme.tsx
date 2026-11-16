"use client";
import { useEffect } from "react";
import { useUi } from "@/hooks/use-ui-store";

/** Puts the chosen theme on <html data-theme>. "system" follows the device. */
export function ThemeSync() {
  const theme = useUi((s) => s.theme);
  const hydrate = useUi((s) => s.hydrate);
  useEffect(() => {
    hydrate();
  }, [hydrate]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  return null;
}
