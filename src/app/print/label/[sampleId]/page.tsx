import { redirect } from "next/navigation";

/** Old single-label URL — now served by the sized label page. */
export default async function LegacyLabelPage({ params }: { params: Promise<{ sampleId: string }> }) {
  const { sampleId } = await params;
  redirect(`/print/labels?samples=${encodeURIComponent(sampleId)}`);
}
