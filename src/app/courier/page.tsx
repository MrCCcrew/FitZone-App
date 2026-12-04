import type { Metadata, Viewport } from "next";
import CourierApp from "./CourierApp";

export const metadata: Metadata = {
  title: "تطبيق المندوب",
  manifest: "/courier.webmanifest",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "FitZone مندوب", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#1a0812",
  width: "device-width",
  initialScale: 1,
};

export default function CourierPage() {
  return <CourierApp />;
}
