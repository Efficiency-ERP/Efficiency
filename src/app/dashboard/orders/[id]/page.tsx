import { DocumentScreen } from "@/components/document-screen"
import { DOC_TYPES } from "@/lib/documents/kinds"

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <DocumentScreen type={DOC_TYPES.purchase_order} id={id} />
}
