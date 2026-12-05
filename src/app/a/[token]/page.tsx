import type { Metadata } from "next";
import { Suspense } from "react";
import { InsiderView } from "@/components/phone/InsiderView";
import { PhoneShell, PhoneSkeleton } from "@/components/phone/PhoneShell";

export const metadata: Metadata = { title: "Quick question", robots: { index: false } };

export default function InsiderPage({ params }: PageProps<"/a/[token]">) {
  return (
    <Suspense
      fallback={
        <PhoneShell>
          <PhoneSkeleton />
        </PhoneShell>
      }
    >
      {params.then(({ token }) => (
        <InsiderView key={token} token={token} />
      ))}
    </Suspense>
  );
}
