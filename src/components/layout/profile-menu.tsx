"use client";
import { LogOut, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export async function signOut() {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
  location.assign("/login");
}

const ROLE: Record<string, string> = { admin: "Administrator", reader: "View only", assigned: "" };

/** Avatar menu: who is signed in, account security, sign out. */
export function ProfileMenu({ email, role, departmentLabel }: { email: string; role: string; departmentLabel?: string }) {
  const initial = (email.trim()[0] || "?").toUpperCase();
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
