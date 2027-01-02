// The user gave the company or the type of a file already read: matches what was
// read again, without reading again (no credit).
import type { ReadableType, ReadingResult } from "@/lib/ai/reading"
import { createCatalogue, loadCompanies } from "@/lib/ai/server/catalogue"
import { matchFor } from "@/lib/ai/server/company"
import { technicalError, type Usage } from "@/lib/ai/server/openai"
import { guarded, isUuid, openRequest, refuse, reply } from "@/lib/ai/server/request"
import type { Json } from "@/types/database"

export const runtime = "nodejs"
export const maxDuration = 300

const FAILED = "La recherche des correspondances a échoué. Réessayez dans quelques instants."
const TYPES: ReadableType[] = ["purchase_invoice", "receipt", "purchase_quote", "purchase_credit_note", "order"]

export async function POST(request: Request) {
  return guarded(FAILED, () => match(request))
}

function addUp(stored: Json | null, added: Usage): Usage {
  const total: Usage = { models: structuredClone((stored as Usage | null)?.models ?? {}) }
  for (const [model, u] of Object.entries(added.models)) {
    const t = total.models[model] ?? (total.models[model] = { input_tokens: 0, output_tokens: 0, requests: 0 })
    t.input_tokens += u.input_tokens
    t.output_tokens += u.output_tokens
    t.requests += u.requests
  }
  return total
}

async function match(request: Request) {
  const opened = await openRequest(request, (b) => isUuid(b.organization_id) && TYPES.includes(b.type as ReadableType))
  if (opened instanceof Response) return opened
  const { supabase, service, user, body, attachment, ai, setCompany } = opened
  const type = body.type as ReadableType

  const companies = await loadCompanies(supabase, user.id)
  const company = companies.find((c) => c.organization_id === body.organization_id)
  if (!company) return refuse(400, "Vous ne pouvez pas créer de document dans cette société.")

  const { data: reading, error } = await supabase
    .from("ai_readings").select("id, result, usage")
    .eq("attachment_id", attachment.id).eq("status", "done")
    .order("created_at", { ascending: false }).limit(1).maybeSingle()
  if (error) throw error
  const stored = reading?.result as unknown as ReadingResult | null | undefined
  if (!reading || !stored?.document) return refuse(404, "Ce fichier n'a pas encore été lu.")

  await setCompany(company.organization_id)

  const usage: Usage = { models: {} }
  let failed = false
  // What the sorting had said about who the paper is from and for.
  const notForUs = stored.addressed_to?.organization_id === null ? stored.addressed_to.probability : null
  const matching = await matchFor({
    ai, usage, doc: stored.document, type, companies, company,
    parties: { issuedByUs: stored.issued_by_us ? 1 : null, addressedToUs: notForUs === null ? null : 1 - notForUs },
    catalogue: createCatalogue(supabase, company.organization_id, company.tenant_id),
    onError: () => { failed = true },
  })

  const result: ReadingResult = {
    ...stored,
    ...matching,
    company: { id: company.organization_id, probability: 1, by: "exact", suggestions: [] },
    type: { value: type, probability: 1, by: "user" },
  }
  // The status is left as it is, so no credit is counted. A failed matching keeps
  // the stored result; the tokens it used are still recorded.
  const { error: saveError } = await service.from("ai_readings")
    .update({ usage: addUp(reading.usage, usage), ...(failed ? {} : { result: result as unknown as Json }) })
    .eq("id", reading.id)
  if (saveError) {
    console.error("ai match not saved:", technicalError(saveError))
    return refuse(502, FAILED)
  }
  return failed ? refuse(502, FAILED) : reply({ ok: true, reading_id: reading.id, status: "done" })
}
