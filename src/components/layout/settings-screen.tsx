"use client";
import { BellRing, LogOut, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useDesktopNotificationSetting } from "@/hooks/use-desktop-notifications";
import { signOut } from "./profile-menu";

/** Personal settings: notifications and account. Team settings live in the Design Head workspace. */
export function SettingsScreen() {
  const desktop = useDesktopNotificationSetting();
  return (
    <div className="grid max-w-2xl gap-6">
      <h1 className="text-title-lg">Settings</h1>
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
