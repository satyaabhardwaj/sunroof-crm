"use client";
import { LogOut, Monitor, Moon, ShieldCheck, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useUi, type Theme } from "@/hooks/use-ui-store";
import { cn } from "@/lib/utils";

export async function signOut() {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
  location.assign("/login");
}

const ROLE: Record<string, string> = { admin: "Administrator", reader: "View only", assigned: "" };

/** Avatar menu: who is signed in, appearance, account security, sign out. */
export function ProfileMenu({ email, role, departmentLabel }: { email: string; role: string; departmentLabel?: string }) {
  const theme = useUi((s) => s.theme);
  const setTheme = useUi((s) => s.setTheme);
  const initial = (email.trim()[0] || "?").toUpperCase();
  const themes: [Theme, string, typeof Sun][] = [
    ["system", "Match device", Monitor],
    ["light", "Light", Sun],
    ["dark", "Dark", Moon],
  ];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Account: ${email}`}>
          <span aria-hidden className="flex size-8 items-center justify-center rounded-full bg-accent text-callout font-semibold text-accent-foreground">
            {initial}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="grid gap-0.5">
          <span className="truncate text-callout font-medium text-foreground">{email}</span>
          <span>{[departmentLabel, ROLE[role]].filter(Boolean).join(" · ") || "Signed in"}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Appearance</DropdownMenuLabel>
        {themes.map(([value, label, Icon]) => (
          <DropdownMenuItem key={value} onSelect={() => setTheme(value)} aria-checked={theme === value} role="menuitemradio">
            <Icon aria-hidden />
            <span className="flex-1">{label}</span>
            <span aria-hidden className={cn("size-2 rounded-full", theme === value ? "bg-primary" : "bg-transparent")} />
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => location.assign("/security")}>
          <ShieldCheck aria-hidden /> Account security
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void signOut()}>
          <LogOut aria-hidden /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
