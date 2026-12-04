"use client";

import PwaInstallPrompt from "@/components/PwaInstallPrompt";
import PushPromptModal from "@/components/PushPromptModal";
import PullToRefresh from "@/components/PullToRefresh";
import { LanguageProvider } from "@/lib/language";
import { usePathname } from "next/navigation";

export default function Providers({ children }: { children: React.ReactNode }) {
  // The courier app has its own notifications and isn't installed as the shop's app: no shop prompts there.
  const courierApp = usePathname()?.startsWith("/courier") ?? false;
  return (
    <LanguageProvider>
      {children}
      <PullToRefresh />
      {courierApp ? null : <PwaInstallPrompt />}
      {courierApp ? null : <PushPromptModal />}
    </LanguageProvider>
  );
}
