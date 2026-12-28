import { DocumentScreen } from "@/components/document-screen"
import { DOC_TYPES } from "@/lib/documents/kinds"

// ?type=supplier_returnable_back starts a return of the supplier's crates; anything else, a return of goods.
export default async function NewPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const { type } = await searchParams
  return <DocumentScreen type={type === "supplier_returnable_back" ? DOC_TYPES.supplier_returnable_back : DOC_TYPES.supplier_return} />
}
