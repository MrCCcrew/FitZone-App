import { optimizedImageUrl } from "@/lib/optimized-image";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SeoShell, JsonLd } from "@/components/seo/SeoShell";
import { getSeoProduct, money, SITE } from "@/lib/seo-catalog";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

function short(text: string, max = 155) {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const p = await getSeoProduct(decodeURIComponent(id));
  if (!p) return { title: "منتج غير متاح", robots: { index: false, follow: true } };
  const description = short(p.description || `${p.name} من متجر FitZone بسعر ${money(p.price)}. اطلبيه أونلاين والتوصيل لكل مصر.`);
  return {
    title: `${p.name} — ${money(p.price)}`,
    description,
    alternates: { canonical: `/shop/${p.id}` },
    openGraph: { url: `${SITE}/shop/${p.id}`, title: p.name, description, locale: "ar_EG", type: "website", images: p.image ? [{ url: p.image, alt: p.name }] : undefined },
  };
}

export default async function ProductPage({ params }: Props) {
  const { id } = await params;
  const p = await getSeoProduct(decodeURIComponent(id));
  if (!p) notFound();
  const appHref = `/?page=productDetail&product=${encodeURIComponent(p.id)}`;
  const priceValidUntil = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const product = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: p.name,
    ...(p.description ? { description: short(p.description, 5000) } : {}),
    ...(p.images.length ? { image: p.images } : {}),
    sku: p.id,
    brand: { "@type": "Brand", name: "FitZone" },
    category: p.categoryLabel,
    offers: {
      "@type": "Offer",
      url: `${SITE}/shop/${p.id}`,
      priceCurrency: "EGP",
      price: p.price,
      priceValidUntil,
      availability: p.inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition",
      seller: { "@type": "Organization", name: "FitZone" },
      shippingDetails: {
        "@type": "OfferShippingDetails",
        shippingDestination: { "@type": "DefinedRegion", addressCountry: "EG" },
      },
    },
  };
  const faq = p.faqs.length
    ? { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: p.faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }
    : null;
  return (
    <SeoShell crumbs={[{ href: "/shop", label: "المتجر" }, { href: `/shop/${p.id}`, label: p.name }]} appHref={appHref} appLabel="اطلبيه دلوقتي">
      <JsonLd data={product} />
      {faq && <JsonLd data={faq} />}
      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-3">
          <div className="aspect-square overflow-hidden rounded-[28px] border border-[#F5D0E0] bg-white">
            {p.image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={optimizedImageUrl(p.image, 1080)} alt={p.name} className="h-full w-full object-cover" />
            )}
          </div>
          {p.images.length > 1 && (
            <div className="grid grid-cols-4 gap-2">
              {p.images.slice(1, 5).map((src) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={src} src={optimizedImageUrl(src, 384)} alt={p.name} loading="lazy" className="aspect-square rounded-2xl border border-[#F5D0E0] object-cover" />
              ))}
            </div>
          )}
        </div>
        <div>
          <p className="text-sm font-bold text-[#B0105A]">{p.categoryLabel}</p>
          <h1 className="mt-1 text-2xl font-black md:text-3xl">{p.name}</h1>
          <p className="mt-3 text-3xl font-black text-[#B0105A]">
            {money(p.price)}{p.oldPrice && <s className="ms-3 text-lg text-[#9C7A8C]">{money(p.oldPrice)}</s>}
          </p>
          <p className={`mt-2 text-sm font-bold ${p.inStock ? "text-[#15803D]" : "text-[#9C7A8C]"}`}>{p.inStock ? "متاح" : "خلصان حاليًا"}</p>
          <a href={appHref} className="mt-5 inline-block rounded-full bg-gradient-to-l from-[#B0105A] via-[#E0156F] to-[#FF4D97] px-8 py-3 text-base font-black text-white shadow-lg shadow-pink-200">
            اطلبيه من المتجر
          </a>
          <p className="mt-3 text-xs text-[#6E4A5C]">ادفعي أونلاين أو عند الاستلام · التوصيل لكل مصر</p>
          {p.description && <div className="mt-6 whitespace-pre-line leading-8 text-[#4B3341]">{p.description}</div>}
          {p.importantInfo && <div className="mt-4 rounded-2xl bg-[#FFF0F6] p-4 text-sm leading-7 text-[#4B3341]">{p.importantInfo}</div>}
          {p.faqs.length > 0 && (
            <section className="mt-6">
              <h2 className="text-lg font-black">أسئلة شائعة</h2>
              {p.faqs.map((f) => (
                <details key={f.q} className="mt-2 rounded-2xl border border-[#F5D0E0] bg-white p-4">
                  <summary className="cursor-pointer font-bold">{f.q}</summary>
                  <p className="mt-2 text-sm leading-7 text-[#4B3341]">{f.a}</p>
                </details>
              ))}
            </section>
          )}
        </div>
      </div>
    </SeoShell>
  );
}
