import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { isLinkPreviewBot, shareLinkUrl, type ShareKind } from "@/lib/share-links";
import { loadShareItem } from "@/lib/share-target";

type Params = { params: Promise<{ id: string }> };

export async function buildShareMetadata(kind: ShareKind, { params }: Params): Promise<Metadata> {
  const { id } = await params;
  const item = await loadShareItem(kind, id);
  const url = shareLinkUrl(kind, decodeURIComponent(id));
  const images = item.image ? [{ url: item.image, alt: item.title }] : [{ url: "/fitzone-logo.jpeg", width: 1200, height: 1200, alt: "FitZone" }];
  return {
    title: item.title,
    description: item.description,
    alternates: { canonical: url },
    robots: { index: false, follow: true },
    openGraph: {
      type: "website",
      url,
      siteName: "FitZone نادي سيدات بني سويف",
      title: item.title,
      description: item.description,
      locale: "ar_EG",
      images,
    },
    twitter: { card: "summary_large_image", title: item.title, description: item.description, images: images.map((image) => image.url) },
  };
}

/** People are forwarded at once; link-preview bots get a page that carries the preview tags. */
export async function SharePage({ kind, params }: { kind: ShareKind } & Params) {
  const { id } = await params;
  const item = await loadShareItem(kind, id);
  const userAgent = (await headers()).get("user-agent");
  if (!isLinkPreviewBot(userAgent)) redirect(item.target);
  return (
    <main dir="rtl" style={{ fontFamily: "sans-serif", padding: 24, textAlign: "center" }}>
      <h1 style={{ fontSize: 20 }}>{item.title}</h1>
      <p>{item.description}</p>
      <a href={item.target}>افتحي على موقع FitZone</a>
    </main>
  );
}
