import { DocumentScreen } from "@/components/document-screen"
import { DOC_TYPES } from "@/lib/documents/kinds"

export default function NewPage() {
  return <DocumentScreen type={DOC_TYPES.purchase_order} />
}
