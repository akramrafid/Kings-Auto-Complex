import React from "react";
import { requirePageSession } from "@/lib/auth";
import { AppShell } from "@/components/layout/app-shell";

export const dynamic = "force-dynamic";

export default async function AuthenticatedAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requirePageSession();
  return <AppShell user={user}>{children}</AppShell>;
}
