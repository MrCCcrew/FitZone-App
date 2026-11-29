import { SharePage, buildShareMetadata } from "@/components/share/SharePage";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export function generateMetadata(props: Params) {
  return buildShareMetadata("offer", props);
}

export default function Page(props: Params) {
  return <SharePage kind="offer" params={props.params} />;
}
