import { DocumentScreen } from "@/components/document-screen"
import { DOC_TYPES } from "@/lib/documents/kinds"

// The screen takes the real type (invoice, credit note, debit note) from the loaded document.
export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <DocumentScreen type={DOC_TYPES.purchase_invoice} id={id} />
}
