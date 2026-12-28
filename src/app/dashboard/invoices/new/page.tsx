import { DocumentScreen } from "@/components/document-screen"
import { InvoicePicker } from "@/components/invoice-picker"
import { DOC_TYPES } from "@/lib/documents/kinds"

// Without ?blank=1 the picker builds the invoice from orders, delivery notes or quotes;
// with it, an empty invoice is started (company and customer may come from the picker).
export default async function NewPage({ searchParams }: { searchParams: Promise<{ blank?: string; org?: string; contact?: string }> }) {
  const { blank, org, contact } = await searchParams
  if (!blank) return <InvoicePicker />
  return <DocumentScreen type={DOC_TYPES.invoice} initial={{ organizationId: org, contactId: contact }} />
}
