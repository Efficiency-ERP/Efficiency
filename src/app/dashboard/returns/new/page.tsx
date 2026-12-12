import { DocumentScreen } from "@/components/document-screen"
import { DOC_TYPES } from "@/lib/documents/kinds"

// ?type=returnable_back starts a return of crates; anything else, a customer return.
export default async function NewPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const { type } = await searchParams
  return <DocumentScreen type={type === "returnable_back" ? DOC_TYPES.returnable_back : DOC_TYPES.client_return} />
}
