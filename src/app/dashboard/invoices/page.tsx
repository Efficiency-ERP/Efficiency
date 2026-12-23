import { DocumentList } from "@/components/document-list"
import { DOC_TYPES } from "@/lib/documents/kinds"

// Invoices, credit notes and debit notes in one list; only invoices are started here.
export default function ListPage() {
  return (
    <DocumentList
      title="Factures"
      types={[DOC_TYPES.invoice, DOC_TYPES.credit_note, DOC_TYPES.debit_note]}
      creatable={[DOC_TYPES.invoice]}
      tabs={null}
    />
  )
}
