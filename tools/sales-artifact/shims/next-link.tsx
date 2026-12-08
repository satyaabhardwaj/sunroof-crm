import type { AnchorHTMLAttributes, ReactNode } from "react";
import { hashOf, navigate } from "./router";

/** next/link for the artifact: a link to a page of the artifact goes through its #name; any other stays a plain link. */
export default function Link({ href, children, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode; prefetch?: boolean }) {
  const own = href.startsWith("/sales-head") || href.startsWith("/my-sheet");
  const { prefetch: _p, ...a } = rest as typeof rest & { prefetch?: boolean };
  return (
    <a
      {...a}
      href={own ? hashOf(href) : href}
      onClick={(e) => {
        onClick?.(e);
        if (!own || e.defaultPrevented || e.metaKey || e.ctrlKey) return;
        e.preventDefault();
        navigate(href);
      }}
    >
      {children}
    </a>
  );
}
