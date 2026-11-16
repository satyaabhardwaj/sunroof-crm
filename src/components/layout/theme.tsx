"use client";
import { useEffect } from "react";
import { useUi } from "@/hooks/use-ui-store";

/**
 * Puts the chosen theme on <html data-theme>. "system" follows the device.
 * `forceLight` keeps legacy screens (light-only CSS) readable until they are rebuilt.
 */
export function ThemeSync({ forceLight = false }: { forceLight?: boolean }) {
  const theme = useUi((s) => s.theme);
  const hydrate = useUi((s) => s.hydrate);
  useEffect(() => {
    hydrate();
  }, [hydrate]);
  useEffect(() => {
    document.documentElement.dataset.theme = forceLight ? "light" : theme;
  }, [theme, forceLight]);
  return null;
}
