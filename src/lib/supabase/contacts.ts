import { createClient } from "@/lib/supabase/client"
import type {
  Contact, ContactRoleName, ContactTerms, Insert, Organization, OrganizationWithContact, Update,
} from "@/types/database"
import { organizationName } from "@/lib/labels"

// A contact belongs to the whole group (tenant); its roles say what it is
// (customer, supplier, ...); its terms are set per company.
export type ContactWithRoles = Contact & { roles: ContactRoleName[] }

type ContactRow = Contact & { contact_roles: { role: string }[] | null }

function withRoles(row: ContactRow): ContactWithRoles {
  const { contact_roles, ...contact } = row
  return { ...contact, roles: (contact_roles ?? []).map((r) => r.role as ContactRoleName) }
}

// Every contact of the caller's groups, active or not (the screens filter).
export async function getContacts(): Promise<ContactWithRoles[]> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from("contacts")
    .select("*, contact_roles(role)")
    .order("display_name")
  if (error) throw error
  return (data || []).map((r) => withRoles(r as ContactRow))
}

export async function getContact(id: string): Promise<ContactWithRoles | null> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from("contacts")
    .select("*, contact_roles(role)")
    .eq("id", id)
    .maybeSingle()
  if (error) throw error
  return data ? withRoles(data as ContactRow) : null
}

// Roles are saved as rows: add the missing ones, remove the others.
async function saveRoles(contactId: string, roles: ContactRoleName[]): Promise<void> {
  const supabase = createClient()
  const { data: current, error } = await supabase
    .from("contact_roles").select("id, role").eq("contact_id", contactId)
  if (error) throw error
  const have = new Set((current || []).map((r) => r.role))
  const toAdd = roles.filter((r) => !have.has(r))
  const toRemove = (current || []).filter((r) => !roles.includes(r.role as ContactRoleName)).map((r) => r.id)
  if (toAdd.length) {
    const { error: e } = await supabase.from("contact_roles").insert(toAdd.map((role) => ({ contact_id: contactId, role })))
    if (e) throw e
  }
  if (toRemove.length) {
    const { error: e } = await supabase.from("contact_roles").delete().in("id", toRemove)
    if (e) throw e
  }
}

export async function createContact(contact: Insert<"contacts">, roles: ContactRoleName[]): Promise<ContactWithRoles> {
  const supabase = createClient()
  const { data, error } = await supabase.from("contacts").insert(contact).select().single()
  if (error) throw error
  await saveRoles(data.id, roles)
  return { ...data, roles }
}

export async function updateContact(id: string, patch: Update<"contacts">, roles?: ContactRoleName[]): Promise<ContactWithRoles> {
  const supabase = createClient()
  const { data, error } = await supabase.from("contacts").update(patch).eq("id", id).select("*, contact_roles(role)").single()
  if (error) throw error
  if (roles) {
    await saveRoles(id, roles)
    return { ...withRoles(data as ContactRow), roles }
  }
  return withRoles(data as ContactRow)
}

// Contacts are deactivated, not deleted: documents will refer to them.
export async function setContactActive(id: string, active: boolean): Promise<void> {
  const supabase = createClient()
  const { error } = await supabase.from("contacts").update({ active }).eq("id", id)
  if (error) throw error
}

// ---- Terms per company ------------------------------------------------

export async function getContactTerms(contactId: string): Promise<ContactTerms[]> {
  const supabase = createClient()
  const { data, error } = await supabase.from("contact_terms").select("*").eq("contact_id", contactId)
  if (error) throw error
  return data || []
}

export async function saveContactTerms(terms: Insert<"contact_terms">): Promise<ContactTerms> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from("contact_terms")
    .upsert(terms, { onConflict: "organization_id,contact_id" })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function deleteContactTerms(id: string): Promise<void> {
  const supabase = createClient()
  const { error } = await supabase.from("contact_terms").delete().eq("id", id)
  if (error) throw error
}

// ---- Companies ---------------------------------------------------------

const LOGO_BUCKET = "organization-logos"

export async function updateOrganization(id: string, patch: Update<"organizations">): Promise<Organization> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from("organizations")
    .update(patch)
    .eq("id", id)
    .select()
    .single()

  if (error) throw error
  return data
}

// Logo storage: the V1 bucket and attachments table come with the documents
// slice. Until then these are only used by the hidden print screens.
// Objects are keyed by organization id first.
export async function uploadOrganizationLogo(file: File, organizationId: string): Promise<string> {
  const supabase = createClient()
  const extension = file.name.split(".").pop()
  const filePath = `${organizationId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${extension}`

  const { error } = await supabase.storage.from(LOGO_BUCKET).upload(filePath, file)
  if (error) throw error
  return filePath
}

export async function getOrganizationLogoUrl(filePath: string): Promise<string> {
  const supabase = createClient()
  const { data, error } = await supabase.storage.from(LOGO_BUCKET).createSignedUrl(filePath, 3600)
  if (error) throw error
  return data.signedUrl
}

// The PDF renderer embeds the logo rather than fetching it: a signed URL can
// expire or trip CORS mid-render, and a failed image aborts the whole document.
// Returns null on any failure so a missing logo never blocks an invoice.
export async function getOrganizationLogoDataUrl(filePath: string): Promise<string | null> {
  try {
    const signedUrl = await getOrganizationLogoUrl(filePath)
    const response = await fetch(signedUrl)
    if (!response.ok) return null
    const blob = await response.blob()
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch (err) {
    console.error("Failed to embed organization logo:", err)
    return null
  }
}

export async function deleteOrganizationLogo(filePath: string): Promise<void> {
  const supabase = createClient()
  const { error } = await supabase.storage.from(LOGO_BUCKET).remove([filePath])
  if (error) throw error
}

export async function getOrganization(id: string): Promise<Organization | null> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from("organizations")
    .select("*")
    .eq("id", id)
    .maybeSingle()

  if (error) throw error
  return data
}

// Each company carries its contact (its identity); ordered by name here
// because the name lives on the contact.
export async function getOrganizations(): Promise<OrganizationWithContact[]> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from("organizations")
    .select("*, contact:contacts!organizations_contact_id_fkey(*)")

  if (error) throw error
  return ((data || []) as OrganizationWithContact[]).sort((a, b) =>
    organizationName(a).localeCompare(organizationName(b)))
}

// Adding a company comes in a later slice (the add screen is hidden until
// then). Kept so the hidden legacy screen still builds.
export async function createOrganization(): Promise<never> {
  throw new Error("Adding a company is not available yet")
}
