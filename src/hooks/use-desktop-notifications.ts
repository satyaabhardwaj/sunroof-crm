"use client";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import type { Notice } from "@/types/sunroof";
import { useUi } from "./use-ui-store";
import { useWorkspace } from "./use-workspace";

/**
 * Laptop notifications (owner, 17 Nov 2026): every new line in the bell also pops up as a system notification on the
 * computer, even while the CRM tab is in the background. Off until the person turns it on (the browser asks once).
 * The choice is kept in this browser; the OS groups repeats from several open tabs by the notice id.
 */
const KEY = "sunrooof.desktopNotifications";
const listeners = new Set<() => void>();
const supported = () => typeof window !== "undefined" && "Notification" in window;

function read(): "on" | "off" {
  try {
    return localStorage.getItem(KEY) === "on" ? "on" : "off";
  } catch {
    return "off";
  }
}
function write(value: "on" | "off") {
  try {
    localStorage.setItem(KEY, value);
  } catch {
    /* private window: the choice lasts until the page closes */
  }
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

export type DesktopState = "unsupported" | "blocked" | "off" | "on";

/** Whether laptop notifications are on, and buttons to change it. */
export function useDesktopNotificationSetting() {
  const choice = useSyncExternalStore(subscribe, read, () => "off" as const);
  const permission = useSyncExternalStore(subscribe, () => (supported() ? Notification.permission : "denied"), () => "default" as NotificationPermission);
  // Read through the store too, so the server and the browser's first draw agree ("off"), then it updates.
  const canShow = useSyncExternalStore(subscribe, supported, () => true);
  const state: DesktopState = !canShow ? "unsupported" : permission === "denied" ? "blocked" : choice === "on" && permission === "granted" ? "on" : "off";
  const turnOn = useCallback(async () => {
    if (!supported()) return;
    const answer = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    write(answer === "granted" ? "on" : "off");
    if (answer === "granted") new Notification("Sunrooof", { body: "Laptop notifications are on. New work and payments will show here.", tag: "sunrooof-on" });
  }, []);
  const turnOff = useCallback(() => write("off"), []);
  return { state, turnOn, turnOff };
}

/** Which notices are new since the last look: pure, so it can be tested. The first look only remembers. */
export function freshNotices(list: Notice[], known: Set<string> | null): { fresh: Notice[]; known: Set<string> } {
  const next = new Set(list.map((n) => n.id));
  if (!known) return { fresh: [], known: next };
  return { fresh: list.filter((n) => n.unread && !known.has(n.id)), known: new Set([...known, ...next]) };
}

/** Mounted once in the app shell: turns new bell lines into laptop notifications while it is on. */
export function useDesktopNotifications(department?: string) {
  const { state } = useDesktopNotificationSetting();
  const on = state === "on";
  // While on, keep checking in the background as well (every 30 s when the tab is hidden), or nothing would arrive.
  const { data } = useWorkspace(department, { background: on });
  const known = useRef<Set<string> | null>(null);
  const router = useRouter();
  const openOrder = useUi((s) => s.openOrder);

  useEffect(() => {
    if (!data) return;
    const result = freshNotices(data.notifications ?? [], known.current);
    known.current = result.known;
    if (!on) return;
    for (const n of result.fresh.slice(0, 5)) {
      const popup = new Notification(n.column === "payments" ? "Sunrooof · Payment" : "Sunrooof · Work", {
        body: n.reference ? `${n.text}\n${n.reference}` : n.text,
        tag: n.id,
        icon: "/sunrooof-logo.png",
      });
      popup.onclick = () => {
        window.focus();
        openOrder(n.orderId);
        router.push("/" + (data.department || department || "design"));
        popup.close();
      };
    }
    if (result.fresh.length > 5) new Notification("Sunrooof", { body: `${result.fresh.length - 5} more new notifications`, tag: "sunrooof-more" });
  }, [data, on, department, openOrder, router]);
}
