import { createContext, useContext } from 'react'

// One change written by the database (trigger private.log_change on every table).
export type LogEntry = {
  id: string
  timestamp: string
  userId: string
  userName: string
  entity: string          // table name, e.g. "contacts"
  entityId: string
  action: 'insert' | 'update' | 'delete'
  label: string           // name of the changed record, read from the row
  organizationId: string | null
}

export type LogsContextType = {
  logs: LogEntry[]
  loading: boolean
  refresh: () => Promise<void>
}

export const LogsContext = createContext<LogsContextType | undefined>(undefined)

export function useLogs() {
  const ctx = useContext(LogsContext)
  if (!ctx) throw new Error('useLogs must be used within a LogsProvider')
  return ctx
}
