import { Card, LiveIndicator, Skeleton, Theme } from "@/components/ui";

/** Static shell while the route params resolve (server-rendered, no JS needed). */
export function BoardFallback() {
  return (
    <Theme theme="board" root className="flex h-dvh flex-col gap-4 overflow-hidden px-4 py-4 lg:px-8 lg:py-5" aria-busy>
      <header className="flex items-start justify-between gap-6">
        <div className="flex w-full max-w-3xl flex-col gap-3">
          <Skeleton shape="text" width="16rem" />
          <Skeleton shape="text" width="70%" className="h-12" />
        </div>
        <LiveIndicator state="connecting" label="Connecting" />
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
        <Card padding="none" className="relative min-h-[24rem] overflow-hidden lg:col-span-7">
          <Skeleton className="absolute inset-0 rounded-none" />
        </Card>
        <div className="flex min-h-0 flex-col gap-4 lg:col-span-5">
          <Skeleton className="flex-[3]" />
          <Skeleton className="flex-[2]" />
        </div>
      </div>
    </Theme>
  );
}
