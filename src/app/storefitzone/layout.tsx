import type { Metadata } from "next";
import "../admin/admin.css";
import "./storefitzone.css";

export const metadata: Metadata = {
  title: "FitZone — تشغيل المتجر",
  robots: { index: false, follow: false, noarchive: true, nocache: true },
};

export default function StoreFitzoneLayout({ children }: { children: React.ReactNode }) {
  return <div className="admin-font">{children}</div>;
}
