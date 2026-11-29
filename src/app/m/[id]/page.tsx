import { SharePage, buildShareMetadata } from "@/components/share/SharePage";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export function generateMetadata(props: Params) {
  return buildShareMetadata("membership", props);
}

export default function Page(props: Params) {
  return <SharePage kind="membership" params={props.params} searchParams={props.searchParams} />;
}
