// What the AI read. The rows are written by the server; the screens only read them.
import { createClient } from "@/lib/supabase/client"
import type { MatchRequest, OpenedFrom, ReadingResult, ReadRequest, ReadResponse } from "@/lib/ai/reading"
import type { AiReading } from "@/types/database"

const UNREACHABLE = "La lecture n'a pas abouti. Réessayez dans un instant."

type Read = Extract<ReadResponse, { ok: true }>

// Every failure is thrown with a sentence for the user.
async function post(url: string, body: ReadRequest | MatchRequest): Promise<Read> {
  let response: ReadResponse
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    response = await res.json() as ReadResponse
  } catch {
    throw new Error(UNREACHABLE)
  }
  if (!response.ok) throw new Error(response.error || UNREACHABLE)
  return response
}

// Reads a file. openedFrom: the tab it was added from, when the paper does not tell its side.
export const readAttachment = (attachmentId: string, openedFrom?: OpenedFrom) =>
  post("/api/ai/read", { attachment_id: attachmentId, opened_from: openedFrom })

// Matches a file already read again, for the company and type the user gave.
export const matchAttachment = (request: MatchRequest) => post("/api/ai/match", request)

export function resultOf(reading: Pick<AiReading, "result"> | null | undefined): ReadingResult | null {
  const result = reading?.result as unknown as ReadingResult | null | undefined
  return result && result.version === 1 ? result : null
}

export async function getReading(id: string): Promise<AiReading | null> {
  const { data, error } = await createClient().from("ai_readings").select("*").eq("id", id).maybeSingle()
  if (error) throw error
  return data
}

export async function getLatestReading(attachmentId: string): Promise<AiReading | null> {
  const { data, error } = await createClient().from("ai_readings").select("*")
    .eq("attachment_id", attachmentId).eq("status", "done").order("created_at", { ascending: false }).limit(1)
  if (error) throw error
  return data?.[0] ?? null
}

// The latest finished reading of the files of a document.
export async function getDocumentReading(documentId: string): Promise<AiReading | null> {
  const { data, error } = await createClient().from("ai_readings")
    .select("*, attachment:attachments!inner(document_id)")
    .eq("attachment.document_id", documentId).eq("status", "done")
    .order("created_at", { ascending: false }).limit(1)
  if (error) throw error
  return (data?.[0] as AiReading | undefined) ?? null
}

// Pages counted since the first day of the month.
export async function pagesReadThisMonth(): Promise<number> {
  const now = new Date()
  const since = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
  const { data, error } = await createClient().from("ai_readings").select("credits").gte("created_at", since).gt("credits", 0)
  if (error) throw error
  return (data || []).reduce((sum, r) => sum + r.credits, 0)
}
