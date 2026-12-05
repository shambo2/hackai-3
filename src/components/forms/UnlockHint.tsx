import Link from "next/link";
import { ErrorState } from "@/components/ui";

/** Shown when a presenter action returns 401: one plain line, linked to /admin. */
export function UnlockHint() {
  return (
    <ErrorState
      layout="inline"
      icon="shield"
      title={
        <Link href="/admin" className="underline">
          Unlock in /admin first
        </Link>
      }
    />
  );
}
