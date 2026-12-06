import type { Metadata } from "next";
import { FindManagersView } from "@/components/managers/FindManagersView";

export const metadata: Metadata = { title: "Find a manager", robots: { index: false } };

export default function ManagersPage() {
  return <FindManagersView />;
}
