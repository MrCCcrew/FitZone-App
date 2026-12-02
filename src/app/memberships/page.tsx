import type { Metadata } from "next";
import { SeoShell, PageHero, JsonLd } from "@/components/seo/SeoShell";
import { getSeoMemberships, money, SITE } from "@/lib/seo-catalog";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "اشتراكات وأسعار جيم سيدات بني سويف",
  description: "أسعار اشتراكات FitZone نادي السيدات في بني سويف: اشتراك شهري وربع سنوي وباقات حصص، بمدربات متخصصات وكلاسات يوجا وزومبا وبيلاتس.",
  alternates: { canonical: "/memberships" },
  openGraph: { url: `${SITE}/memberships`, title: "اشتراكات وأسعار FitZone بني سويف", locale: "ar_EG", type: "website" },
};

function durationText(days: number) {
  if (days >= 360) return "سنة";
  if (days >= 175) return "6 شهور";
  if (days >= 85) return "3 شهور";
  if (days >= 28) return "شهر";
  if (days === 21) return "3 أسابيع";
  if (days === 14) return "أسبوعين";
  if (days === 7) return "أسبوع";
  if (days === 1) return "يوم واحد";
  if (days === 2) return "يومين";
  if (days <= 10) return `${days} أيام`;
  return `${days} يوم`;
}

function sessionsText(n: number) {
  if (n === 1) return "حصة واحدة";
  if (n === 2) return "حصتين";
  if (n <= 10) return `${n} حصص`;
  return `${n} حصة`;
}

export default async function MembershipsPage() {
  const plans = await getSeoMemberships();
  const offers = {
    "@context": "https://schema.org",
    "@type": "OfferCatalog",
    name: "اشتراكات FitZone",
    url: `${SITE}/memberships`,
    itemListElement: plans.map((p) => ({
      "@type": "Offer",
      name: p.name,
      price: p.price,
      priceCurrency: "EGP",
      url: `${SITE}/m/${p.id}`,
      availability: "https://schema.org/InStock",
    })),
  };
  return (
    <SeoShell crumbs={[{ href: "/memberships", label: "الاشتراكات والأسعار" }]} appHref="/?page=memberships" appLabel="اشتركي دلوقتي">
      <JsonLd data={offers} />
      <PageHero
        title="اشتراكات وأسعار FitZone — جيم سيدات بني سويف"
        intro="اختاري الاشتراك اللي يناسبك: كل الاشتراكات فيها كلاسات جماعية بمدربات متخصصات في مكان للسيدات بس. تقدري تشتركي وتدفعي أونلاين من الموقع."
      />
      {plans.length === 0 ? (
        <p className="text-[#6E4A5C]">الاشتراكات بتتحدّث دلوقتي، تابعي الموقع.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {plans.map((p) => (
            <article key={p.id} className={`flex flex-col rounded-3xl border bg-white p-5 shadow-sm ${p.isFeatured ? "border-[#E0156F]" : "border-[#F5D0E0]"}`}>
              {p.isFeatured && <span className="mb-2 w-fit rounded-full bg-[#FFE1EE] px-3 py-1 text-xs font-black text-[#B0105A]">الأكثر طلبًا</span>}
              <h2 className="text-lg font-black">{p.name}</h2>
              <p className="mt-1 text-sm text-[#6E4A5C]">
                {durationText(p.duration)}{p.sessionsCount ? ` · ${sessionsText(p.sessionsCount)}` : ""}
              </p>
              <p className="mt-3 text-2xl font-black text-[#B0105A]">
                {money(p.price)}
                {p.priceBefore && <s className="ms-2 text-sm font-bold text-[#9C7A8C]">{money(p.priceBefore)}</s>}
              </p>
              {p.subtitle && <p className="mt-2 text-sm leading-7 text-[#6E4A5C]">{p.subtitle}</p>}
              {p.features.length > 0 && (
                <ul className="mt-3 space-y-1.5 text-sm">
                  {p.features.map((f) => <li key={f}>✓ {f}</li>)}
                </ul>
              )}
              <a href={`/?page=${p.kind === "package" || p.kind === "custom" ? "offers" : "memberships"}&plan=${encodeURIComponent(p.id)}`}
                className="mt-auto pt-4 text-center text-sm font-black text-[#E0156F]">اشتركي في الباقة دي ←</a>
            </article>
          ))}
        </div>
      )}
      <section className="mt-10 rounded-3xl border border-[#F5D0E0] bg-white p-6 leading-8 text-[#4B3341]">
        <h2 className="text-xl font-black text-[#2B0F1E]">ليه FitZone؟</h2>
        <p className="mt-2">FitZone نادي رياضي للسيدات والأطفال في بني سويف. عندنا كلاسات يوجا وزومبا وبيلاتس وتمارين قوة، مدربات متخصصات، ومتابعة مع كوتش ذكي على الموقع. تقدري تحجزي حصصك وتتابعي اشتراكك من حسابك.</p>
        <p className="mt-2">شوفي كمان <a className="font-bold text-[#B0105A]" href="/classes">الكلاسات</a> و<a className="font-bold text-[#B0105A]" href="/trainers">المدربات</a>.</p>
      </section>
    </SeoShell>
  );
}
