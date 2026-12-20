import type { Metadata } from "next";
import { LoginView } from "@/features/auth/LoginView";
import { getServerLocale } from "@/lib/locale-server";

export async function generateMetadata(): Promise<Metadata> {
  const { messages } = await getServerLocale();
  return { title: messages.nav.login };
}

export default function LoginPage() {
  return <LoginView />;
}
