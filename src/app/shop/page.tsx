import { optimizedImageUrl } from "@/lib/optimized-image";
import type { Metadata } from "next";
import { SeoShell, PageHero, JsonLd } from "@/components/seo/SeoShell";
import { getSeoProducts, money, SITE } from "@/lib/seo-catalog";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "متجر FitZone — ملابس ومستلزمات رياضية للسيدات في مصر",
  description: "متجر FitZone: ملابس رياضية، مكملات، وأدوات تمرين للسيدات. اطلبي أونلاين وادفعي أونلاين أو عند الاستلام، والتوصيل لكل مصر.",
  alternates: { canonical: "/shop" },
  openGraph: { url: `${SITE}/shop`, title: "متجر FitZone", locale: "ar_EG", type: "website" },
};

export default async function ShopPage() {
  const products = await getSeoProducts();
  const groups = new Map<string, typeof products>();
  for (const p of products) groups.set(p.categoryLabel, [...(groups.get(p.categoryLabel) ?? []), p]);
  const list = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "منتجات متجر FitZone",
    itemListElement: products.slice(0, 100).map((p, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE}/shop/${p.id}`, name: p.name })),
  };
  return (
    <SeoShell crumbs={[{ href: "/shop", label: "المتجر" }]} appHref="/?page=shop" appLabel="تسوقي في المتجر">
      <JsonLd data={list} />
      <PageHero title="متجر FitZone للمنتجات الرياضية" intro="ملابس رياضية، مكملات، وأدوات تمرين مختارة للسيدات. اطلبي من الموقع وادفعي أونلاين أو عند الاستلام." />
      {products.length === 0 ? (
        <p className="text-[#6E4A5C]">المتجر بيتحدّث دلوقتي.</p>
      ) : (
        [...groups.entries()].map(([group, items]) => (
          <section key={group} className="mb-8">
            <h2 className="mb-3 text-xl font-black">{group}</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {items.map((p) => (
                <a key={p.id} href={`/shop/${p.id}`} className="group overflow-hidden rounded-3xl border border-[#F5D0E0] bg-white shadow-sm hover:border-[#E0156F]">
                  <div className="aspect-square bg-[#FFF0F6]">
                    {p.image && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={optimizedImageUrl(p.image, 640)} alt={p.name} loading="lazy" className="h-full w-full object-cover" />
                    )}
                  </div>
                  <div className="p-3">
                    <h3 className="line-clamp-2 text-sm font-bold">{p.name}</h3>
                    <p className="mt-1 text-sm font-black text-[#B0105A]">
                      {money(p.price)}{p.oldPrice && <s className="ms-2 text-xs text-[#9C7A8C]">{money(p.oldPrice)}</s>}
                    </p>
                    {!p.inStock && <p className="text-xs text-[#9C7A8C]">خلصان حاليًا</p>}
                  </div>
                </a>
              ))}
            </div>
          </section>
        ))
      )}
    </SeoShell>
  );
}
