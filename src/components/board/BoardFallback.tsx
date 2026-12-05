import { LiveIndicator, Skeleton, Theme } from "@/components/ui";

/** Static shell while the route params resolve (server-rendered, no JS needed). Same frame as the board: map on the field, one glass sheet. */
export function BoardFallback() {
  return (
    <Theme theme="board" root className="flex h-dvh flex-col gap-4 overflow-hidden px-4 py-4 lg:px-8 lg:py-6" aria-busy>
      <header className="flex items-start justify-between gap-6">
        <div className="flex w-full max-w-3xl flex-col gap-3">
          <Skeleton shape="text" width="16rem" />
          <Skeleton shape="text" width="70%" className="h-12" />
        </div>
        <span className="plate inline-flex h-11 items-center rounded-full px-4">
          <LiveIndicator state="connecting" label="Connecting" />
        </span>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="relative min-h-[24rem] overflow-hidden rounded-xl lg:col-span-7">
          <Skeleton className="absolute inset-0 rounded-xl" />
        </div>
        <div className="glass flex min-h-0 flex-col gap-4 rounded-xl p-5 lg:col-span-5">
          <Skeleton className="flex-[3]" />
          <Skeleton className="flex-[2]" />
        </div>
      </div>
    </Theme>
  );
}
