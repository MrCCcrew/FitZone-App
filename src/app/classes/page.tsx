import { optimizedImageUrl } from "@/lib/optimized-image";
import type { Metadata } from "next";
import { SeoShell, PageHero } from "@/components/seo/SeoShell";
import { getSeoClasses, SITE } from "@/lib/seo-catalog";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "كلاسات يوجا وزومبا وبيلاتس للسيدات في بني سويف",
  description: "كل كلاسات FitZone في بني سويف: يوجا، زومبا، بيلاتس، تمارين قوة وكارديو للسيدات والأطفال، بمدربات متخصصات. شوفي المواعيد واحجزي من الموقع.",
  alternates: { canonical: "/classes" },
  openGraph: { url: `${SITE}/classes`, title: "كلاسات FitZone بني سويف", locale: "ar_EG", type: "website" },
};

const INTENSITY: Record<string, string> = { low: "خفيف", medium: "متوسط", high: "عالي", extreme: "قوي جدًا" };

export default async function ClassesPage() {
  const classes = await getSeoClasses();
  const groups = new Map<string, typeof classes>();
  for (const c of classes) {
    const k = c.category || "كلاسات";
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  return (
    <SeoShell crumbs={[{ href: "/classes", label: "الكلاسات" }]} appHref="/?page=schedule" appLabel="شوفي المواعيد واحجزي">
      <PageHero
        title="كلاسات FitZone للسيدات في بني سويف"
        intro="يوجا، زومبا، بيلاتس، تمارين قوة وكارديو، وكلاسات للأطفال. كل الكلاسات مع مدربات متخصصات، والمواعيد بتتحدّث كل أسبوع على الموقع."
      />
      {classes.length === 0 ? (
        <p className="text-[#6E4A5C]">جدول الكلاسات بيتحدّث دلوقتي.</p>
      ) : (
        [...groups.entries()].map(([group, list]) => (
          <section key={group} className="mb-8">
            <h2 className="mb-3 text-xl font-black">{group}</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((c) => (
                <article key={c.id} className="overflow-hidden rounded-3xl border border-[#F5D0E0] bg-white shadow-sm">
                  {c.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={optimizedImageUrl(c.image, 640)} alt={c.name} loading="lazy" className="h-40 w-full object-cover" />
                  )}
                  <div className="p-5">
                    <h3 className="text-lg font-black">{c.name}</h3>
                    <p className="mt-1 text-sm text-[#6E4A5C]">
                      {c.duration} دقيقة · مجهود {INTENSITY[c.intensity] ?? c.intensity}{c.trainer ? ` · مع ${c.trainer}` : ""}
                    </p>
                    {c.description && <p className="mt-2 text-sm leading-7 text-[#4B3341]">{c.description}</p>}
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))
      )}
      <p className="mt-6 text-sm leading-7 text-[#4B3341]">عايزة تشتركي؟ شوفي <a className="font-bold text-[#B0105A]" href="/memberships">الاشتراكات والأسعار</a>.</p>
    </SeoShell>
  );
}
