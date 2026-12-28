// Reads an attached file with AI. The reading is kept in ai_readings; the screens
// make the draft from it.
import { createClient } from "@supabase/supabase-js"
import OpenAI from "openai"
import type { ReadResponse } from "@/lib/ai/reading"
import { createCatalogue, loadCompanies } from "@/lib/ai/server/catalogue"
import { technicalError, type Usage } from "@/lib/ai/server/openai"
import { FAILED_SENTENCE, ReadFailure, readFile } from "@/lib/ai/server/read"
import { createServerClientInstance } from "@/lib/supabase/server"
import type { Database, Json } from "@/types/database"

export const runtime = "nodejs"
export const maxDuration = 300

const DEFAULT_READING_MODEL = "gpt-6.1-terra"
const RUNNING_MINUTES = 6
// Every call to OpenAI stops by then, so that the reading is always marked done or failed.
const DEADLINE_MS = 270_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const reply = (body: ReadResponse, status = 200) => Response.json(body, { status })
const refuse = (status: number, error: string) => reply({ ok: false, error }, status)

export async function POST(request: Request) {
  try {
    return await read(request)
  } catch (error) {
    console.error("ai read failed:", technicalError(error))
    return refuse(502, FAILED_SENTENCE)
  }
}

async function read(request: Request) {
  const supabase = await createServerClientInstance()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return refuse(401, "Session expirée. Reconnectez-vous.")

  const body = (await request.json().catch(() => null)) as { attachment_id?: unknown } | null
  const attachmentId = body?.attachment_id
  if (typeof attachmentId !== "string" || !UUID.test(attachmentId)) return refuse(400, "Demande invalide.")

  const apiKey = process.env.OPENAI_API_KEY
  const serviceKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!apiKey || !serviceKey) return refuse(503, "La lecture automatique n'est pas encore configurée.")
  // Only for downloading the file and writing ai_readings.
  const service = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // With the user's client: row security decides who may read this file.
  const { data: attachment, error } = await supabase
    .from("attachments")
    .select("id, organization_id, document_id, storage_path, mime_type")
    .eq("id", attachmentId)
    .maybeSingle()
  if (error) throw error
  if (!attachment) return refuse(404, "Fichier introuvable.")
  if (attachment.document_id) return refuse(409, "Ce fichier est déjà joint à un document.")

  const since = new Date(Date.now() - RUNNING_MINUTES * 60_000).toISOString()
  const { data: running, error: runningError } = await supabase
    .from("ai_readings").select("id")
    .eq("organization_id", attachment.organization_id).eq("attachment_id", attachment.id)
    .eq("status", "running").gt("created_at", since).limit(1)
  if (runningError) throw runningError
  if (running.length > 0) return refuse(409, "Lecture déjà en cours.")

  const download = await service.storage.from("attachments").download(attachment.storage_path)
  if (download.error) throw download.error
  const bytes = new Uint8Array(await download.data.arrayBuffer())

  const companies = await loadCompanies(supabase, attachment.organization_id)
  const usage: Usage = { models: {} }
  const deadline = AbortSignal.timeout(DEADLINE_MS)
  let readingId: string | null = null

  try {
    const outcome = await readFile({ bytes, mime: attachment.mime_type }, {
      ai: new OpenAI({
        apiKey, timeout: 180_000, maxRetries: 2,
        fetch: (url, init) => fetch(url, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline }),
      }),
      model: process.env.OPENAI_READING_MODEL ?? DEFAULT_READING_MODEL,
      usage,
      companies,
      catalogue: createCatalogue(supabase, attachment.organization_id, companies.tenant_id),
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
