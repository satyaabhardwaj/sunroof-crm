import { Bell } from "lucide-react";

/** The bell, quiet: notifications come from the live CRM. */
export function NotificationBell(_: { department: string }) {
  return (
    <span title="Notifications are in the live CRM" className="grid size-9 place-items-center rounded-full text-white/60">
      <Bell aria-hidden className="size-[18px]" />
    </span>
  );
}
