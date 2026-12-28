import { DocumentList } from "@/components/document-list"
import { DOC_TYPES } from "@/lib/documents/kinds"

export default function ListPage() {
  return <DocumentList title="Devis fournisseurs" types={[DOC_TYPES.purchase_quote]} />
}
