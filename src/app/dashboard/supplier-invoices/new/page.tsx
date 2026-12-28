import { DocumentScreen } from "@/components/document-screen"
import { InvoicePicker } from "@/components/invoice-picker"
import { DOC_TYPES } from "@/lib/documents/kinds"

// Without ?blank=1 the picker builds the invoice from orders or receipts; with it, an empty
// invoice is started. ?type=purchase_credit_note starts a credit note without an invoice.
export default async function NewPage({ searchParams }: {
  searchParams: Promise<{ type?: string; blank?: string; org?: string; contact?: string }>
}) {
  const { type, blank, org, contact } = await searchParams
  if (type === "purchase_credit_note") return <DocumentScreen type={DOC_TYPES.purchase_credit_note} />
  if (!blank) return <InvoicePicker flow="purchase" />
  return <DocumentScreen type={DOC_TYPES.purchase_invoice} initial={{ organizationId: org, contactId: contact }} />
}
