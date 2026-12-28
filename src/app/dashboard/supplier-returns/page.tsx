import { DocumentList } from "@/components/document-list"
import { DOC_TYPES } from "@/lib/documents/kinds"

export default function ListPage() {
  return <DocumentList title="Retours fournisseurs" types={[DOC_TYPES.supplier_return, DOC_TYPES.supplier_returnable_back]} />
}
