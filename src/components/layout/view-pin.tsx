"use client";
import { Pin, PinOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { toast } from "@/components/ui/toaster";
import { useUi, type ViewId } from "@/hooks/use-ui-store";

/**
 * Pin the view showing now as the one this screen opens in, for this person.
 * Pressed when the view showing is the pinned one; pressing again unpins.
 */
export function ViewPin({ screen, view, label, screenLabel }: { screen: string; view: ViewId; label: string; screenLabel: string }) {
  const pinned = useUi((s) => s.pinned[screen]);
  const togglePin = useUi((s) => s.togglePin);
  const on = pinned === view;
  const text = on ? `${label} is pinned: ${screenLabel} always opens here` : `Pin ${label}: open ${screenLabel} in this view every time`;
  return (
    <Tooltip content={text}>
      <Button
        variant={on ? "secondary" : "ghost"}
        size="icon"
        aria-pressed={on}
        aria-label={on ? `Unpin ${label} view` : `Pin ${label} view as my default`}
        onClick={() => {
          togglePin(screen, view);
          toast.success(on ? `${screenLabel} will open in the last view you used` : `${screenLabel} will always open in ${label}`);
        }}
      >
        {on ? <Pin className="fill-current" aria-hidden /> : <PinOff aria-hidden />}
      </Button>
    </Tooltip>
  );
}
