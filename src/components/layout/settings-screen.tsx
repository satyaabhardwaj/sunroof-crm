"use client";
import { BellRing, LogOut, Monitor, Moon, ShieldCheck, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useDesktopNotificationSetting } from "@/hooks/use-desktop-notifications";
import { useUi, type Theme } from "@/hooks/use-ui-store";
import { cn } from "@/lib/utils";
import { signOut } from "./profile-menu";

/** Personal settings: appearance and account. Team settings live in the Design Head workspace. */
export function SettingsScreen() {
  const theme = useUi((s) => s.theme);
  const setTheme = useUi((s) => s.setTheme);
  const desktop = useDesktopNotificationSetting();
  const options: [Theme, string, typeof Sun][] = [
    ["system", "Match device", Monitor],
    ["light", "Light", Sun],
    ["dark", "Dark", Moon],
  ];
  return (
    <div className="grid max-w-2xl gap-6">
      <h1 className="text-title-lg">Settings</h1>
      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
          <CardDescription>Match device follows your phone or computer setting.</CardDescription>
        </CardHeader>
        <CardContent>
          <div role="radiogroup" aria-label="Appearance" className="grid grid-cols-3 gap-2">
            {options.map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={theme === value}
                onClick={() => setTheme(value)}
                className={cn(
                  "flex min-h-20 flex-col items-center justify-center gap-2 rounded border text-callout focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
                  theme === value ? "border-primary bg-accent font-medium text-accent-foreground" : "border-border hover:bg-surface-2",
                )}
              >
                <Icon className="size-5" aria-hidden />
                {label}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Laptop notifications</CardTitle>
          <CardDescription>
            {desktop.state === "on" ? "On. New work and payments pop up on this computer, even when the CRM tab is in the background."
              : desktop.state === "blocked" ? "Blocked by this browser. Allow notifications for this site in the browser's site settings, then turn them on here."
              : desktop.state === "unsupported" ? "This browser cannot show notifications."
              : "Off. Turn on to see new work and payments as pop-ups on this computer, even when the CRM tab is in the background."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {desktop.state === "on" ? (
            <Button variant="outline" onClick={desktop.turnOff}>Turn off</Button>
          ) : (
            <Button onClick={() => void desktop.turnOn()} disabled={desktop.state === "blocked" || desktop.state === "unsupported"}>
              <BellRing aria-hidden /> Turn on laptop notifications
            </Button>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Account</CardTitle>
          <CardDescription>Password, authenticator app and recovery codes.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => location.assign("/security")}>
            <ShieldCheck aria-hidden /> Account security
          </Button>
          <Button variant="ghost" onClick={() => void signOut()}>
            <LogOut aria-hidden /> Sign out
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
