import type { Metadata } from "next";
import { DashboardView } from "@/features/dashboard/DashboardView";
import { getServerLocale } from "@/lib/locale-server";

export async function generateMetadata(): Promise<Metadata> {
  const { messages } = await getServerLocale();
  return { title: messages.dashboard.title };
}

export default function DashboardPage() {
  return <DashboardView />;
}
