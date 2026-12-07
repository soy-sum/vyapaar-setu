import { CallPage } from "@/components/setu/BuyerPage";

export const metadata = { title: "Deal call · Vyapaar Setu" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CallPage callId={id} />;
}
