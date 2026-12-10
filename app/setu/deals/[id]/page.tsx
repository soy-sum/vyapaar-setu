import { DealPage } from "@/components/setu/DealPage";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DealPage dealId={id} />;
}
