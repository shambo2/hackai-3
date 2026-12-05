"use client";

import { Button, ErrorState } from "@/components/ui";
import { PhoneMessage } from "./PhoneShell";

export function BadLink() {
  return (
    <ErrorState
      icon="link"
      title="This link doesn't work"
      description="It may be old or mistyped. Ask the presenter for a fresh QR code."
    />
  );
}

export function LoadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <ErrorState
      title="Couldn't load this page"
      description={message}
      action={
        <Button variant="secondary" size="md" iconStart="refresh" onClick={onRetry}>
          Try again
        </Button>
      }
    />
  );
}

/** Joined, but the ask has not been created yet. The page polls and switches by itself. */
export function Waiting({ name, what }: { name: string; what: string }) {
  return (
    <PhoneMessage icon="spinner" title="You're in. Waiting for the ask…" busy>
      Hi {name}. Keep this page open: {what} shows up here by itself.
    </PhoneMessage>
  );
}
