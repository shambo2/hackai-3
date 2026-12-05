import type { Metadata } from "next";
import { BRAND } from "@/config/brand";
import { Theme } from "@/components/ui";
import { ConnectView } from "@/components/connect/ConnectView";

export const metadata: Metadata = { title: "Where your network comes from", robots: { index: false } };

export default function ConnectPage() {
  return (
    <Theme theme="auto" root className="flex justify-center px-4 pb-10 pt-[max(2.5rem,10vh)] sm:px-8">
      <main className="w-full max-w-xl">
        <p className="mb-5 text-micro font-semibold uppercase tracking-[0.14em] text-ink-subtle">{BRAND.name}</p>
        <ConnectView />
      </main>
    </Theme>
  );
}
