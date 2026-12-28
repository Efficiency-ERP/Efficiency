import { DocumentList } from "@/components/document-list"
import { DOC_TYPES } from "@/lib/documents/kinds"

export default function ListPage() {
  return <DocumentList title="Commandes fournisseurs" types={[DOC_TYPES.purchase_order]} />
}
