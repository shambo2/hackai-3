import { BRAND } from "@/config/brand";
import { Theme } from "@/components/ui";
import { StartForm } from "@/components/home/StartForm";

export default function Home() {
  return (
    <Theme theme="auto" root className="flex justify-center px-4 pb-10 pt-[max(2.5rem,12vh)] sm:px-8">
      <main className="w-full max-w-xl">
        <p className="mb-5 text-micro font-semibold uppercase tracking-[0.14em] text-ink-subtle">{BRAND.name}</p>
        <StartForm />
        <p className="mt-8 text-caption text-ink-muted text-pretty">{BRAND.description}</p>
      </main>
    </Theme>
  );
}
