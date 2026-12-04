import { optimizedImageUrl } from "@/lib/optimized-image";
import type { Metadata } from "next";
import { SeoShell, PageHero } from "@/components/seo/SeoShell";
import { getSeoTrainers, SITE } from "@/lib/seo-catalog";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "مدربات FitZone — مدربات لياقة للسيدات في بني سويف",
  description: "اتعرفي على مدربات FitZone في بني سويف: مدربات يوجا وزومبا وبيلاتس ولياقة بدنية للسيدات والأطفال، بشهادات وخبرة.",
  alternates: { canonical: "/trainers" },
  openGraph: { url: `${SITE}/trainers`, title: "مدربات FitZone بني سويف", locale: "ar_EG", type: "website" },
};

export default async function TrainersPage() {
  const trainers = await getSeoTrainers();
  return (
    <SeoShell crumbs={[{ href: "/trainers", label: "المدربات" }]} appHref="/?page=trainers" appLabel="احجزي مع مدربتك">
      <PageHero title="مدربات FitZone في بني سويف" intro="فريق مدربات متخصصات في اللياقة واليوجا والزومبا والبيلاتس، بيتابعوكي في كل حصة." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {trainers.map((t) => (
          <article key={t.id} className="flex gap-4 rounded-3xl border border-[#F5D0E0] bg-white p-5 shadow-sm">
            {t.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={optimizedImageUrl(t.image, 256)} alt={t.name} loading="lazy" className="h-20 w-20 shrink-0 rounded-2xl object-cover" />
            ) : (
              <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-[#FFE1EE] text-3xl">💪</span>
            )}
            <div>
              <h2 className="text-lg font-black">{t.name}</h2>
              <p className="text-sm font-bold text-[#B0105A]">{t.specialty}</p>
              {t.bio && <p className="mt-2 text-sm leading-7 text-[#4B3341]">{t.bio}</p>}
              {t.certifications.length > 0 && <p className="mt-2 text-xs text-[#6E4A5C]">🎓 {t.certifications.join(" · ")}</p>}
            </div>
          </article>
        ))}
      </div>
      <p className="mt-8 text-sm leading-7 text-[#4B3341]">شوفي <a className="font-bold text-[#B0105A]" href="/classes">الكلاسات</a> و<a className="font-bold text-[#B0105A]" href="/memberships">الاشتراكات</a>.</p>
    </SeoShell>
  );
}
