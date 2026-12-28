import "server-only"
// What the two AI routes share: who asks, about which file, and the clients.
import { createClient } from "@supabase/supabase-js"
import OpenAI from "openai"
import type { ReadResponse } from "@/lib/ai/reading"
import { createServerClientInstance } from "@/lib/supabase/server"
import type { Database } from "@/types/database"
import { technicalError } from "./openai"

const RUNNING_MINUTES = 6
// Every call to OpenAI stops by then, so that the request always ends cleanly.
const DEADLINE_MS = 270_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value)
export const reply = (body: ReadResponse, status = 200) => Response.json(body, { status })
export const refuse = (status: number, error: string) => reply({ ok: false, error }, status)

// Any unexpected error becomes a 502 with a sentence.
export async function guarded(sentence: string, work: () => Promise<Response>): Promise<Response> {
  try {
    return await work()
  } catch (error) {
    console.error("ai request failed:", technicalError(error))
    return refuse(502, sentence)
  }
}

// The signed-in user, the body and the file, or the answer that refuses the request.
export async function openRequest(request: Request, valid: (body: Record<string, unknown>) => boolean) {
  const supabase = await createServerClientInstance()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return refuse(401, "Session expirée. Reconnectez-vous.")

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body || !isUuid(body.attachment_id) || !valid(body)) return refuse(400, "Demande invalide.")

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
    .eq("id", body.attachment_id)
    .maybeSingle()
  if (error) throw error
  if (!attachment) return refuse(404, "Fichier introuvable.")
  if (attachment.document_id) return refuse(409, "Ce fichier est déjà joint à un document.")

  const since = new Date(Date.now() - RUNNING_MINUTES * 60_000).toISOString()
  const { data: running, error: runningError } = await supabase
    .from("ai_readings").select("id")
    .eq("attachment_id", attachment.id).eq("status", "running").gt("created_at", since).limit(1)
  if (runningError) throw runningError
  if (running.length > 0) return refuse(409, "Lecture déjà en cours.")

  const deadline = AbortSignal.timeout(DEADLINE_MS)
  const ai = new OpenAI({
    apiKey, timeout: 180_000, maxRetries: 2,
    fetch: (url, init) => fetch(url, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline }),
  })

  // The file takes the company it is matched for, with the user's rights. Its
  // readings follow (database trigger).
  const setCompany = async (organizationId: string) => {
    if (attachment.organization_id === organizationId) return
    const { data, error } = await supabase.from("attachments")
      .update({ organization_id: organizationId }).eq("id", attachment.id).select("id")
    if (error) throw error
    if (data.length === 0) throw new Error("file company not changed")
  }

  return { supabase, service, user, body, attachment, ai, setCompany }
}
