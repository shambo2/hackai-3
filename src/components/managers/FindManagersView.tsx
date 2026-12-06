"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { BRAND } from "@/config/brand";
import { Button, Card, ErrorState, Skeleton, SkeletonText, Theme } from "@/components/ui";
import type { FindManagersResponse } from "@/lib/api/contracts";
import { findManagers } from "@/lib/client/api";
import { useLoad } from "@/lib/client/hooks";
import { ManagersResult } from "./ManagersResult";

function Shell({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    // The projector theme (the brief page's neutral field): big type, read from the back row.
    <Theme theme="board" root data-field="neutral" className="px-4 py-8 sm:px-8 lg:py-12 xl:py-8">
      <main className="mx-auto flex w-full max-w-5xl xl:max-w-7xl flex-col gap-8 xl:gap-6" aria-busy={busy || undefined}>
        <header className="flex flex-col gap-3">
          <p className="text-caption font-medium text-ink-subtle">
            <Link href="/" className="inline-flex min-h-11 items-center underline-offset-2 hover:text-ink hover:underline">
              {BRAND.name}
            </Link>
          </p>
          <h1 className="font-serif text-title leading-tight text-ink text-balance">Find a manager through someone you know</h1>
        </header>
        {children}
      </main>
    </Theme>
  );
}

export function FindManagersSkeleton() {
  return (
    <Shell busy>
      <Card tone="glass" padding="lg" className="flex flex-col gap-6">
        <Skeleton shape="text" width="14rem" />
        <Skeleton shape="text" width="70%" className="h-14" />
        <SkeletonText lines={4} />
      </Card>
    </Shell>
  );
}

export function FindManagersView() {
  const page = useLoad<FindManagersResponse>(() => findManagers());

  if (page.loading && !page.data) return <FindManagersSkeleton />;
  if (page.error && !page.data) {
    return (
      <Shell>
        <Card tone="glass" padding="lg">
          <ErrorState
            title="Couldn't load managers"
            description={page.error.message}
            action={
              <Button variant="secondary" iconStart="refresh" onClick={page.reload}>
                Try again
              </Button>
            }
          />
        </Card>
      </Shell>
    );
  }
  return (
    <Shell>
      <ManagersResult data={page.data!} />
    </Shell>
  );
}
