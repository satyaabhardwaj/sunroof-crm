"use client";
import { useEffect } from "react";
import { useUi } from "@/hooks/use-ui-store";

/**
 * Puts the chosen theme on <html data-theme>. "system" follows the device.
 * Mounted by the Phase 4 layout once every screen uses the tokens (the legacy screens are light-only).
 */
export function ThemeSync() {
  const theme = useUi((s) => s.theme);
  const hydrate = useUi((s) => s.hydrate);
  useEffect(() => hydrate(), [hydrate]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  return null;
}
