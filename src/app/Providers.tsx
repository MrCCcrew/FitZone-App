"use client";

import PwaInstallPrompt from "@/components/PwaInstallPrompt";
import PushPromptModal from "@/components/PushPromptModal";
import SiteNotificationToast from "@/components/SiteNotificationToast";
import PullToRefresh from "@/components/PullToRefresh";
import { LanguageProvider } from "@/lib/language";
import { usePathname } from "next/navigation";

export default function Providers({ children }: { children: React.ReactNode }) {
  // The courier app has its own notifications and isn't installed as the shop's app: no shop prompts there.
  // The store team's dashboard is a work screen too.
  const path = usePathname() ?? "";
  // The printable QR stand page is printed: no prompts over it either.
  const courierApp = path.startsWith("/courier") || path.startsWith("/storefitzone") || path.startsWith("/qr-stand");
  return (
    <LanguageProvider>
      {children}
      <PullToRefresh />
      {courierApp ? null : <PwaInstallPrompt />}
      {courierApp ? null : <PushPromptModal />}
      {courierApp || path.startsWith("/admin") ? null : <SiteNotificationToast />}
    </LanguageProvider>
  );
}
