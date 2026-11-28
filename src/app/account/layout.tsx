import type { Metadata } from "next";
import "./account.css";
import "./account-2027.css";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
    noarchive: true,
    nocache: true,
  },
};

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return children;
}
