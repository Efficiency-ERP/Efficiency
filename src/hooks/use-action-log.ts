"use client"

import { useCallback } from "react"

// Changes are now logged by the database (trigger on every table), so the
// screens no longer write logs. Kept as a no-op for the legacy screens that
// still call it until their slice moves them to V1.
export function useActionLog(module?: string) {
  void module
  return useCallback(
    (message?: string, targetId?: string, organizationId?: string | null) => {
      void message; void targetId; void organizationId
      return Promise.resolve()
    },
    []
  )
}
