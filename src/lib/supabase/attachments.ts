import { createClient } from "@/lib/supabase/client"
import type { AiReading, Attachment, Document } from "@/types/database"

// Files: a private bucket, one row per file. A file without a document waits in
// "À classer"; its company may not be known yet (then only who added it sees it).

const BUCKET = "attachments"
const MAX_BYTES = 10 * 1024 * 1024          // the bucket's limit
const RECODE_ABOVE = 8 * 1024 * 1024        // bigger images are re-encoded
const LONGEST_SIDE = 3000

const EXTENSIONS: Record<string, string> = {
  "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
}

export type AttachedDocument = Pick<Document, "id" | "kind" | "subtype" | "flow" | "number" | "status">
export type Duplicate = Attachment & { document: AttachedDocument | null }
export type UploadedAttachment = Attachment & { duplicates: Duplicate[] }
export type UnfiledAttachment = Attachment & { reading: AiReading | null }

const DOCUMENT_COLUMNS = "id, kind, subtype, flow, number, status"

const extensionOf = (name: string) => name.split(".").pop()?.toLowerCase() ?? ""

function mimeOf(file: File): string {
  if (file.type) return file.type === "image/jpg" ? "image/jpeg" : file.type
  const ext = extensionOf(file.name)
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg"
  if (ext === "pdf") return "application/pdf"
  return ext ? `image/${ext}` : ""
}

const isHeic = (file: File) => /^image\/hei[cf]/.test(file.type) || ["heic", "heif"].includes(extensionOf(file.name))

const jpegName = (name: string) => `${name.replace(/\.[^.]*$/, "")}.jpg`

async function reencode(blob: Blob): Promise<Blob> {
  const image = await createImageBitmap(blob)
  const scale = Math.min(1, LONGEST_SIDE / Math.max(image.width, image.height))
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(image.width * scale)
  canvas.height = Math.round(image.height * scale)
  const context = canvas.getContext("2d")
  if (!context) throw new Error("L'image n'a pas pu être réduite")
  context.fillStyle = "#fff"
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  const result = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85))
  if (!result) throw new Error("L'image n'a pas pu être réduite")
  return result
}

// The file as it is stored: iPhone photos become JPEG, big images are reduced.
async function prepare(file: File): Promise<{ blob: Blob; name: string; mime: string }> {
  let blob: Blob = file
  let name = file.name
  let mime = mimeOf(file)
  if (isHeic(file)) {
    try {
      const { heicTo } = await import("heic-to")
      blob = await heicTo({ blob: file, type: "image/jpeg", quality: 0.85 })
    } catch {
      throw new Error("Cette photo HEIC n'a pas pu être convertie")
    }
    mime = "image/jpeg"
    name = jpegName(name)
  }
  if (!EXTENSIONS[mime]) throw new Error("Format non accepté : choisissez un PDF ou une photo (JPEG, PNG, WebP, HEIC)")
  if (mime.startsWith("image/") && blob.size > RECODE_ABOVE) {
    blob = await reencode(blob)
    mime = "image/jpeg"
    name = jpegName(name)
  }
  if (blob.size === 0) throw new Error("Ce fichier est vide")
  if (blob.size > MAX_BYTES) throw new Error("Ce fichier dépasse 10 Mo")
  return { blob, name, mime }
}

async function sha256Of(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer())
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")
}

export async function uploadAttachment(
  organizationId: string | null, file: File, documentId: string | null,
): Promise<UploadedAttachment> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Session expirée. Reconnectez-vous.")
  const { blob, name, mime } = await prepare(file)
  const sha256 = await sha256Of(blob)
  const path = `${user.id}/${crypto.randomUUID()}.${EXTENSIONS[mime]}`
  const upload = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: mime })
  if (upload.error) throw upload.error
  const { data, error } = await supabase.from("attachments")
    .insert({
      organization_id: organizationId, document_id: documentId, storage_path: path,
      file_name: name, mime_type: mime, size_bytes: blob.size, sha256,
    })
    .select("*").single()
  if (error) {
    await supabase.storage.from(BUCKET).remove([path])
    throw error
  }
  // over every file the user sees, whatever its company
  const same = await supabase.from("attachments")
    .select(`*, document:documents(${DOCUMENT_COLUMNS})`)
    .eq("sha256", sha256).neq("id", data.id)
    .order("created_at", { ascending: false })
  // the file is stored: a failed search for duplicates must not lose it
  return { ...data, duplicates: same.error ? [] : (same.data || []) as unknown as Duplicate[] }
}

export async function getDocumentFiles(documentId: string): Promise<Attachment[]> {
  const { data, error } = await createClient()
    .from("attachments").select("*").eq("document_id", documentId).order("created_at")
  if (error) throw error
  return data || []
}

// The files of a company and those whose company is not known yet.
const ofCompany = (organizationId: string) => `organization_id.eq.${organizationId},organization_id.is.null`

// Files waiting in "À classer", with their latest reading. organizationId null = all companies.
export async function getUnfiledFiles(organizationId: string | null): Promise<UnfiledAttachment[]> {
  const supabase = createClient()
  let query = supabase.from("attachments").select("*").is("document_id", null).order("created_at", { ascending: false })
  if (organizationId) query = query.or(ofCompany(organizationId))
  const { data, error } = await query
  if (error) throw error
  const files = data || []
  if (files.length === 0) return []
  const readings = await supabase.from("ai_readings").select("*")
    .in("attachment_id", files.map((f) => f.id)).order("created_at", { ascending: false })
  if (readings.error) throw readings.error
  const latest = new Map<string, AiReading>()
  for (const r of readings.data || []) if (r.attachment_id && !latest.has(r.attachment_id)) latest.set(r.attachment_id, r)
  return files.map((f) => ({ ...f, reading: latest.get(f.id) ?? null }))
}

export async function countUnfiledFiles(organizationId: string | null): Promise<number> {
  let query = createClient().from("attachments").select("id", { count: "exact", head: true }).is("document_id", null)
  if (organizationId) query = query.or(ofCompany(organizationId))
  const { count, error } = await query
  if (error) throw error
  return count ?? 0
}

export async function getSignedUrl(storagePath: string): Promise<string> {
  const { data, error } = await createClient().storage.from(BUCKET).createSignedUrl(storagePath, 3600)
  if (error) throw error
  return data.signedUrl
}

// The file takes the document's company with it: it cannot change once attached.
export async function attachToDocument(attachmentId: string, documentId: string, organizationId: string): Promise<void> {
  const { error } = await createClient().from("attachments")
    .update({ organization_id: organizationId, document_id: documentId }).eq("id", attachmentId)
  if (error) throw error
}

// The file first, then the row: the bucket lets go of a file while its row shows
// that it may be removed.
export async function deleteAttachment(attachment: Pick<Attachment, "id" | "storage_path">): Promise<void> {
  const supabase = createClient()
  const removed = await supabase.storage.from(BUCKET).remove([attachment.storage_path])
  if (removed.error) throw removed.error
  const { error } = await supabase.from("attachments").delete().eq("id", attachment.id)
  if (error) throw error
}

export type FoundDocument = AttachedDocument & {
  organization_id: string; external_number: string | null; date: string; contact_id: string | null
}

// Documents of these companies to tie a file to: by our number, theirs, or the contact.
export async function searchDocuments(organizationIds: string[], text: string, contactIds: string[]): Promise<FoundDocument[]> {
  let query = createClient().from("documents")
    .select(`${DOCUMENT_COLUMNS}, organization_id, external_number, date, contact_id`)
    .in("organization_id", organizationIds)
  // characters that have a meaning in the filter syntax are left out
  const wanted = text.replace(/[,()*%\\"]/g, " ").trim()
  if (wanted) {
    const filters = [`number.ilike.*${wanted}*`, `external_number.ilike.*${wanted}*`]
    if (contactIds.length) filters.push(`contact_id.in.(${contactIds.slice(0, 50).join(",")})`)
    query = query.or(filters.join(","))
  }
  const { data, error } = await query.order("date", { ascending: false }).order("created_at", { ascending: false }).limit(20)
  if (error) throw error
  return (data || []) as unknown as FoundDocument[]
}
