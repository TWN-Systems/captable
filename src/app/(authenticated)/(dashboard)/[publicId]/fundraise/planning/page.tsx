import type { Metadata } from "next";
import { FinanceWorkspace } from "@/components/dashboard/finance-workspace";
import { api } from "@/trpc/server";

export const metadata: Metadata = { title: "Funding & valuation" };
export default async function FundingPlanningPage({ params }: { params: Promise<{ publicId: string }> }) {
  const { publicId } = await params;
  const { company } = await api.company.getCompany();
  return <FinanceWorkspace companyName={company.name} currency={company.currency} publicId={publicId} title="Funding & valuation" />;
}
