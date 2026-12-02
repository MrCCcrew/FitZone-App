import type { ReactNode } from "react";
import { clubJsonLd, getSeoContact } from "@/lib/seo-catalog";

const GOOGLE_REVIEW_URL = "https://g.page/r/CR7rlAmWUdvjEBM/review";

/**
 * Frame of the search-engine pages: a light 2027 header with links between the pages,
 * a breadcrumb, the page, and a footer with the club's contact details.
 * Every page also has a clear button that opens the same thing inside the app.
 */

const NAV = [
  { href: "/memberships", label: "الاشتراكات والأسعار" },
  { href: "/classes", label: "الكلاسات" },
  { href: "/shop", label: "المتجر" },
  { href: "/trainers", label: "المدربات" },
];

export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}

export async function SeoShell({ children, crumbs, appHref, appLabel }: {
  children: ReactNode;
  crumbs: { href: string; label: string }[];
  appHref: string;
  appLabel: string;
}) {
  const contact = await getSeoContact();
  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [{ href: "/", label: "FitZone" }, ...crumbs].map((c, i) => ({
      "@type": "ListItem", position: i + 1, name: c.label, item: `https://fitzoneland.com${c.href === "/" ? "" : c.href}`,
    })),
  };
  const wa = contact.whatsapp.replace(/[^\d]/g, "");
  return (
    <div dir="rtl" className="min-h-screen bg-[#FFF6FA] text-[#2B0F1E]" style={{ fontFamily: "var(--fz-font, Cairo, sans-serif)" }}>
      <JsonLd data={clubJsonLd(contact)} />
      <JsonLd data={breadcrumb} />
      <header className="sticky top-0 z-20 border-b border-[#F5D0E0] bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <a href="/" className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/fitzone-logo-200.jpeg" alt="FitZone" width={40} height={40} className="h-10 w-10 rounded-xl object-cover" />
            <span className="leading-tight">
              <b className="block text-base">FitZone</b>
              <span className="text-[11px] text-[#B0105A]">نادي سيدات بني سويف</span>
            </span>
          </a>
          <a href={appHref} className="rounded-full bg-gradient-to-l from-[#B0105A] via-[#E0156F] to-[#FF4D97] px-4 py-2 text-sm font-black text-white shadow-lg shadow-pink-200">
            {appLabel}
          </a>
        </div>
        <nav aria-label="أقسام الموقع" className="mx-auto flex max-w-6xl gap-2 overflow-x-auto px-4 pb-3 text-sm">
          {NAV.map((n) => (
            <a key={n.href} href={n.href} className="shrink-0 rounded-full border border-[#F5D0E0] bg-white px-3 py-1.5 font-bold text-[#7A1048] hover:border-[#E0156F]">{n.label}</a>
          ))}
        </nav>
      </header>

      <nav aria-label="مسار الصفحة" className="mx-auto max-w-6xl px-4 pt-4 text-xs text-[#6E4A5C]">
        <a href="/" className="hover:text-[#B0105A]">الرئيسية</a>
        {crumbs.map((c) => (
          <span key={c.href}> <span aria-hidden="true">›</span> <a href={c.href} className="hover:text-[#B0105A]">{c.label}</a></span>
        ))}
      </nav>

      <main className="mx-auto max-w-6xl px-4 pb-16 pt-4">{children}</main>

      <footer className="border-t border-[#F5D0E0] bg-[#5B1238] text-pink-50">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-10 text-sm md:grid-cols-3">
          <div>
            <p className="text-lg font-black text-white">FitZone فيت زون</p>
            <p className="mt-2 leading-7 text-pink-100/80">نادي رياضي للسيدات والأطفال في بني سويف: اشتراكات، كلاسات، مدربات متخصصات، ومتجر منتجات رياضية.</p>
          </div>
          <div className="space-y-1.5 leading-7">
            {contact.address && <p>📍 {contact.address}</p>}
            {contact.hours && <p>🕘 {contact.hours}</p>}
            {contact.phone && <p>📞 <a href={`tel:${contact.phone.replace(/\s/g, "")}`} dir="ltr">{contact.phone}</a></p>}
            {wa && <p>💬 <a href={`https://wa.me/${wa}`} rel="nofollow">واتساب</a></p>}
          </div>
          <div className="space-y-1.5">
            {NAV.map((n) => <p key={n.href}><a href={n.href} className="hover:text-white">{n.label}</a></p>)}
            <p><a href={GOOGLE_REVIEW_URL} target="_blank" rel="noopener noreferrer" className="font-bold text-white">★ قيّمينا على جوجل</a></p>
            <p><a href="/policy" className="hover:text-white">الشروط والأحكام</a> · <a href="/privacy" className="hover:text-white">الخصوصية</a></p>
          </div>
        </div>
      </footer>
    </div>
  );
}

export function PageHero({ title, intro }: { title: string; intro: string }) {
  return (
    <section className="mb-8 rounded-[28px] border border-[#F5D0E0] bg-white px-6 py-8 shadow-[0_12px_40px_rgba(176,16,90,.08)]">
      <h1 className="text-2xl font-black md:text-3xl">{title}</h1>
      <p className="mt-3 max-w-3xl leading-8 text-[#6E4A5C]">{intro}</p>
    </section>
  );
}
