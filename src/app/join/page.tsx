import type { Metadata } from "next";
import { Suspense } from "react";
import { JoinView } from "@/components/phone/JoinView";
import { PhoneShell, PhoneSkeleton } from "@/components/phone/PhoneShell";
import { parseSlot } from "@/lib/client/join";

export const metadata: Metadata = { title: "Join the demo", robots: { index: false } };

export default function JoinPage({ searchParams }: PageProps<"/join">) {
  return (
    <Suspense
      fallback={
        <PhoneShell>
          <PhoneSkeleton />
        </PhoneShell>
      }
    >
      {searchParams.then((sp) => (
        <JoinView slot={parseSlot(sp.slot)} />
      ))}
    </Suspense>
  );
}
