"use client";

import { useState, type ReactNode } from "react";
import { Button, Toast, type ToastProps } from "@/components/ui";

/** Style-guide helper: remounts its children so CSS entrance motion replays. */
export function Replay({ children, label = "Replay motion" }: { children: ReactNode; label?: string }) {
  const [n, setN] = useState(0);
  return (
    <div className="flex flex-col gap-3">
      <div>
        <Button variant="secondary" size="sm" iconStart="refresh" onClick={() => setN((x) => x + 1)}>
          {label}
        </Button>
      </div>
      <div key={n}>{children}</div>
    </div>
  );
}

/** Style-guide helper: shows the Toast onDismiss variant. */
export function DismissibleToast(props: Omit<ToastProps, "onDismiss">) {
  const [shown, setShown] = useState(true);
  if (!shown)
    return (
      <Button variant="ghost" size="sm" onClick={() => setShown(true)}>
        Show toast again
      </Button>
    );
  return <Toast {...props} onDismiss={() => setShown(false)} />;
}
