// Reads an attached file with AI. The reading is kept in ai_readings; the screens
// make the draft from it.
import { createCatalogue, loadCompanies } from "@/lib/ai/server/catalogue"
import { technicalError, type Usage } from "@/lib/ai/server/openai"
import { FAILED_SENTENCE, ReadFailure, readFile } from "@/lib/ai/server/read"
import { guarded, openRequest, refuse, reply } from "@/lib/ai/server/request"
import type { Json } from "@/types/database"

export const runtime = "nodejs"
export const maxDuration = 300

const DEFAULT_READING_MODEL = "gpt-6.1-terra"

export async function POST(request: Request) {
  return guarded(FAILED_SENTENCE, () => read(request))
}

async function read(request: Request) {
  const opened = await openRequest(request, () => true)
  if (opened instanceof Response) return opened
  const { supabase, service, user, body, attachment, ai, setCompany } = opened

  const download = await service.storage.from("attachments").download(attachment.storage_path)
  if (download.error) throw download.error
  const bytes = new Uint8Array(await download.data.arrayBuffer())

  const companies = await loadCompanies(supabase, user.id)
  const usage: Usage = { models: {} }
  let readingId: string | null = null

  try {
    const outcome = await readFile({ bytes, mime: attachment.mime_type }, {
      ai,
      model: process.env.OPENAI_READING_MODEL ?? DEFAULT_READING_MODEL,
      usage,
      companies,
      fileOrganizationId: attachment.organization_id,
      openedFrom: body.opened_from === "purchase" || body.opened_from === "sale" ? body.opened_from : undefined,
      catalogueFor: (company) => createCatalogue(supabase, company.organization_id, company.tenant_id),
      onCompany: (company) => setCompany(company.organization_id),
      onPages: async (pages) => {
        const { data, error } = await service.from("ai_readings")
          .insert({ organization_id: attachment.organization_id, attachment_id: attachment.id, created_by: user.id, pages })
          .select("id").single()
        if (error) throw error
        readingId = data.id
      },
    })
    const { error: saveError } = await service.from("ai_readings")
      .update({ status: outcome.status, result: outcome.result as unknown as Json, usage })
      .eq("id", readingId!)
    if (saveError) throw saveError
    return reply({ ok: true, reading_id: readingId!, status: outcome.status })
  } catch (error) {
    const technical = error instanceof ReadFailure ? error.message : technicalError(error)
    console.error("ai read failed:", technical)
    if (readingId) {
      const { error: saveError } = await service.from("ai_readings")
        .update({ status: "failed", error: technical, usage })
        .eq("id", readingId)
      if (saveError) console.error("ai read not marked failed:", technicalError(saveError))
    }
    return refuse(502, error instanceof ReadFailure ? error.sentence : FAILED_SENTENCE)
  }
}
