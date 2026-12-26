import { LandingView } from "@/features/landing/LandingView";
import { getServerLocale } from "@/lib/locale-server";

export default async function LandingPage() {
  const { locale, messages } = await getServerLocale();
  return <LandingView m={messages} locale={locale} />;
}
