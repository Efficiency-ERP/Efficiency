import { DocumentScreen } from "@/components/document-screen"
import { DOC_TYPES } from "@/lib/documents/kinds"

// The screen takes the real type (customer return or crates) from the document itself.
export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <DocumentScreen type={DOC_TYPES.client_return} id={id} />
}
