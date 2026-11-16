import Link from "next/link";
import { SearchX } from "lucide-react";
import { EmptyState } from "@/components/ui/states";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <EmptyState
      className="mx-auto mt-10 max-w-xl"
      icon={SearchX}
      title="Page not found"
      description="This page does not exist, or it belongs to another team's workspace."
      action={
        <Button asChild variant="outline">
          <Link href="/">Go to my workspace</Link>
        </Button>
      }
    />
  );
}
