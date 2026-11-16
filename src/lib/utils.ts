import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * tailwind-merge must know the custom type scale (tailwind.config.ts fontSize); otherwise it reads
 * "text-callout" as a colour and drops a real colour class such as "text-primary-foreground".
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: ["caption", "footnote", "callout", "body", "headline", "title", "title-lg", "display"] }],
      shadow: [{ shadow: ["1", "2", "3"] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
