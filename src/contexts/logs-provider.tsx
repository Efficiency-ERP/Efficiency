"use client"

import React, { useCallback, useMemo, useState } from "react"
import { LogsContext, type LogsContextType, type LogEntry } from "./logs-context"
import { getLogs, getUserNames } from "@/lib/supabase/logs"
import { useOrganizationSelection } from "@/contexts/organization-context"
import type { Json } from "@/types/database"

// The name shown for a changed record: the first name-like field of the row.
function rowLabel(row: Json | null): string {
  if (!row || typeof row !== "object" || Array.isArray(row)) return ""
  for (const key of ["display_name", "trade_name", "legal_name", "name", "full_name", "code", "role", "barcode"]) {
    const v = row[key]
    if (typeof v === "string" && v) return v
  }
  return ""
}

export function LogsProvider({ children }: { children: React.ReactNode }) {
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [loading, setLoading] = useState(false)
  const { selectedOrgId } = useOrganizationSelection()

  // Loaded when the log screen opens, so it always shows the latest changes.
  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const orgId = selectedOrgId !== "all" ? selectedOrgId : undefined
      const [data, names] = await Promise.all([getLogs(orgId), getUserNames()])
      setLogs(data.map((l) => ({
        id: l.id,
        timestamp: l.at,
        userId: l.user_id || "",
        userName: (l.user_id && names.get(l.user_id)) || "Système",
        entity: l.entity,
        entityId: l.entity_id,
        action: l.action as LogEntry["action"],
        label: rowLabel(l.after) || rowLabel(l.before),
        organizationId: l.organization_id,
      })))
    } catch (err) {
      console.error("Failed to load logs:", err)
    } finally {
      setLoading(false)
    }
  }, [selectedOrgId])

  const value = useMemo<LogsContextType>(() => ({ logs, loading, refresh }), [logs, loading, refresh])

  return <LogsContext.Provider value={value}>{children}</LogsContext.Provider>
}
