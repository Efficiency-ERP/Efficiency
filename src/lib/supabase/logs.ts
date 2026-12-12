import { createClient } from "@/lib/supabase/client"
import type { Log } from "@/types/database"

// Logs are written by the database itself; the app only reads them.
// With a company selected, shows that company's changes plus the shared
// ones (contacts, shared articles) of its group.
export async function getLogs(organizationId?: string, limit = 300): Promise<Log[]> {
  const supabase = createClient()
  let query = supabase
    .from("logs")
    .select("*")
    .order("at", { ascending: false })
    .limit(limit)

  if (organizationId) {
    query = query.or(`organization_id.eq.${organizationId},organization_id.is.null`)
  }

  const { data, error } = await query
  if (error) throw error
  return data || []
}

export async function getUserNames(): Promise<Map<string, string>> {
  const supabase = createClient()
  const { data, error } = await supabase.from("users").select("id, full_name")
  if (error) throw error
  return new Map((data || []).map((u) => [u.id, u.full_name]))
}
