import { BRAND } from "@/config/brand";
import { Theme } from "@/components/ui";
import { HomeStart } from "@/components/home/HomeStart";

export default function Home() {
  return (
    <Theme theme="auto" root className="flex justify-center px-4 pb-10 pt-[max(2.5rem,12vh)] sm:px-8">
      <main className="w-full max-w-xl">
        <p className="mb-5 px-1 text-caption font-semibold text-ink-subtle">{BRAND.name}</p>
        <HomeStart />
      </main>
    </Theme>
  );
}
