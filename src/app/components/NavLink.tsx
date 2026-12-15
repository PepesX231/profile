"use client";

import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";
import { useLinkStatus } from "next/link";

type NavLinkProps = Omit<ComponentProps<typeof Link>, "children"> & {
  className?: string;
  children: ReactNode;
};

function NavLinkLabel({ children }: { children: ReactNode }) {
  const { pending } = useLinkStatus();
  return (
    <span className={`nav-link-label${pending ? " is-pending" : ""}`}>
      {children}
    </span>
  );
}

export function NavLink({ className = "", children, prefetch = true, ...props }: NavLinkProps) {
  return (
    <Link {...props} prefetch={prefetch} className={className}>
      <NavLinkLabel>{children}</NavLinkLabel>
    </Link>
  );
}
