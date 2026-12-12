import { StockAdjustmentScreen } from "@/components/stock-adjustment-screen"

export default async function AdjustmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <StockAdjustmentScreen id={id} />
}
