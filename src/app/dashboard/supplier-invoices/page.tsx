import { DocumentList } from "@/components/document-list"
import { DOC_TYPES } from "@/lib/documents/kinds"

// A supplier's credit note may stand alone (a year-end rebate); debit notes start from an invoice.
export default function ListPage() {
  return (
    <DocumentList
      title="Factures fournisseurs"
      types={[DOC_TYPES.purchase_invoice, DOC_TYPES.purchase_credit_note, DOC_TYPES.purchase_debit_note]}
      creatable={[DOC_TYPES.purchase_invoice, DOC_TYPES.purchase_credit_note]}
    />
  )
}
