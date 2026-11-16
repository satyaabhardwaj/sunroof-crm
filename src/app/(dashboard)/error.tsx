"use client";
import { useEffect } from "react";
import { ErrorState } from "@/components/ui/states";

/** A screen crashed. Keeps the shell, explains, and offers to try again. */
export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <ErrorState
      className="mx-auto mt-10 max-w-xl"
      title="This screen could not be shown"
      message="Your data is safe. Try again; if it keeps happening, tell the CRM administrator what you were doing."
      onRetry={reset}
    />
  );
}
