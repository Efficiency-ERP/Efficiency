import { DocumentList } from "@/components/document-list"
import { DOC_TYPES } from "@/lib/documents/kinds"

export default function ListPage() {
  return <DocumentList title="Retours" types={[DOC_TYPES.client_return, DOC_TYPES.returnable_back]} />
}
