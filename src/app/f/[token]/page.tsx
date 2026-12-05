import type { Metadata } from "next";
import { Suspense } from "react";
import { MutualView } from "@/components/phone/MutualView";
import { PhoneShell, PhoneSkeleton } from "@/components/phone/PhoneShell";

export const metadata: Metadata = { title: "Pass it on", robots: { index: false } };

export default function MutualPage({ params }: PageProps<"/f/[token]">) {
  return (
    <Suspense
      fallback={
        <PhoneShell>
          <PhoneSkeleton />
        </PhoneShell>
      }
    >
      {params.then(({ token }) => (
        <MutualView key={token} token={token} />
      ))}
    </Suspense>
  );
}
