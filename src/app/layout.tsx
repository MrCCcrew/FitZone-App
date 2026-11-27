import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono, Cairo, Tajawal, Alexandria, IBM_Plex_Sans_Arabic } from "next/font/google";
import Providers from "./Providers";
import ProfilePhoneCompletion from "@/components/profile/ProfilePhoneCompletion";
import AnalyticsTracker from "@/components/analytics/AnalyticsTracker";
import { getHydrationServerSessionMarker, isHydrationAuthDebugEnabled } from "@/lib/hydration-auth-debug-server";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const cairo = Cairo({
  variable: "--font-cairo",
  subsets: ["arabic", "latin"],
  weight: ["300", "400", "600", "700", "900"],
  display: "swap",
  preload: false,
});

// 2027 design: Alexandria for headings, IBM Plex Sans Arabic for body text.
const fzDisplay = Alexandria({
  variable: "--font-fz-display",
  subsets: ["arabic", "latin"],
  weight: ["500", "700", "800", "900"],
  display: "swap",
  preload: true,
});

const fzBody = IBM_Plex_Sans_Arabic({
  variable: "--font-fz-body",
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  preload: true,
});

const tajawal = Tajawal({
  variable: "--font-tajawal",
  subsets: ["arabic", "latin"],
  weight: ["300", "400", "500", "700", "900"],
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: {
    default: "FitZone | أفضل نادي سيدات في بني سويف ومصر",
    template: "%s | FitZone نادي سيدات بني سويف",
  },
  description:
    "FitZone أفضل نادي رياضي للسيدات والأطفال في بني سويف، مصر. كلاسات يوجا، زومبا، بيلاتس، باقات اشتراك بأسعار مناسبة، مدربات متخصصات، ومتجر منتجات رياضية. سجّلي الآن!",
  metadataBase: new URL("https://fitzoneland.com"),
  alternates: {
    canonical: "https://fitzoneland.com",
  },
  applicationName: "FitZone",
  keywords: [
    // بني سويف — أعلى أولوية
    "أفضل نادي سيدات بني سويف",
    "أفضل جيم سيدات بني سويف",
    "نادي سيدات بني سويف",
    "جيم سيدات بني سويف",
    "نادي رياضي للسيدات بني سويف",
    "جيم للبنات بني سويف",
    "جيم بني سويف",
    "نادي لياقة بني سويف",
    "كلاسات يوجا بني سويف",
    "كلاسات زومبا بني سويف",
    "كلاسات بيلاتس بني سويف",
    "نادي أطفال بني سويف",
    "جيم أطفال بني سويف",
    "اشتراكات جيم بني سويف",
    "باقات جيم بني سويف",
    "عروض جيم بني سويف",
    "مدربات لياقة بني سويف",
    "متجر مكملات رياضية بني سويف",
    "منتجات رياضية بني سويف",
    // مصر — عام
    "نادي سيدات في مصر",
    "جيم سيدات في مصر",
    "أفضل نادي سيدات في مصر",
    "أفضل جيم للسيدات في مصر",
    "نادي رياضي للسيدات مصر",
    "جيم للبنات مصر",
    "نادي لياقة للسيدات مصر",
    "نادي سيدات وأطفال مصر",
    "كلاسات رياضية للسيدات مصر",
    "أفضل نادي سيدات",
    "أفضل جيم للسيدات",
    "نادي لياقة سيدات",
    // العلامة التجارية
    "فيت زون",
    "فيت زون بني سويف",
    "نادي فيت زون",
    "FitZone",
    "FitZone Beni Suef",
    // English
    "best women gym Beni Suef",
    "ladies gym Beni Suef",
    "women fitness club Beni Suef",
    "kids gym Beni Suef",
    "yoga classes Beni Suef",
    "zumba classes Beni Suef",
    "gym memberships Beni Suef",
    "fitness club Beni Suef",
    "women gym Egypt",
    "ladies gym Egypt",
    "best women gym Egypt",
  ],
  category: "fitness",
  openGraph: {
    type: "website",
    url: "https://fitzoneland.com",
    siteName: "FitZone نادي سيدات بني سويف",
    title: "FitZone | أفضل نادي سيدات في بني سويف ومصر",
    description:
      "أفضل نادي رياضي للسيدات والأطفال في بني سويف، مصر. كلاسات يوجا وزومبا وبيلاتس، باقات اشتراك، مدربات متخصصات، ومتجر رياضي.",
    locale: "ar_EG",
    images: [
      {
        url: "/fitzone-logo.jpeg",
        width: 1200,
        height: 1200,
        alt: "FitZone أفضل نادي سيدات بني سويف",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "FitZone | أفضل نادي سيدات في بني سويف ومصر",
    description:
      "أفضل نادي رياضي للسيدات والأطفال في بني سويف، مصر. كلاسات يوجا وزومبا وبيلاتس، باقات اشتراك، ومتجر رياضي.",
    images: ["/fitzone-logo.jpeg"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  manifest: "/manifest.json",
  icons: {
    icon: "/fitzone-logo.jpeg",
    shortcut: "/fitzone-logo.jpeg",
    apple: "/fitzone-logo.jpeg",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "FitZone",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  minimumScale: 1,
  maximumScale: 5,
  themeColor: "#e91e63",
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  if (isHydrationAuthDebugEnabled()) {
    const session = await getHydrationServerSessionMarker();
    console.info("[Hydration auth debug server]", {
      component: "layout",
      hasSession: session.hasSession,
      role: session.role,
      lang: "ar",
      dir: "rtl",
      currentPage: "root",
      conditionalComponents: ["Providers", "AnalyticsTracker"],
    });
  }
  const organizationJsonLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "FitZone Fitness Club",
    alternateName: "فيت زون بني سويف",
    url: "https://fitzoneland.com",
    logo: "https://fitzoneland.com/fitzone-logo.jpeg",
    image: "https://fitzoneland.com/fitzone-logo.jpeg",
    address: {
      "@type": "PostalAddress",
      addressLocality: "بني سويف",
      addressCountry: "EG",
    },
    sameAs: [
      "https://www.facebook.com/fitzoneland",
      "https://www.instagram.com/fitzoneland",
    ],
  };

  const websiteJsonLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "FitZone | نادي سيدات بني سويف",
    url: "https://fitzoneland.com",
    inLanguage: ["ar", "en"],
  };

  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://pub-0379158b967c4c599f9d754b82418d72.r2.dev" />
        <link rel="dns-prefetch" href="https://pub-0379158b967c4c599f9d754b82418d72.r2.dev" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd) }}
        />
      </head>
      <body className={`${geistSans.variable} ${geistMono.variable} ${cairo.variable} ${tajawal.variable} ${fzDisplay.variable} ${fzBody.variable} antialiased`}>
        <Providers><Suspense fallback={null}><AnalyticsTracker /></Suspense>{children}<ProfilePhoneCompletion /></Providers>
      </body>
    </html>
  );
}
