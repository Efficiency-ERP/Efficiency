"use client"

// Sends and reads the files added with "Lire un document". It lives in the dashboard
// shell, so a reading goes on while the user moves between pages.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useUser } from "@/contexts/user-context"
import type { OpenedFrom } from "@/lib/ai/reading"
import { errorMessage } from "@/lib/errors"
import { deleteAttachment, uploadAttachment, type Duplicate } from "@/lib/supabase/attachments"
import { getReading, readAttachment, resultOf } from "@/lib/supabase/readings"
import type { Attachment } from "@/types/database"

export type QueueItem = {
  key: string
  name: string
  openedFrom?: OpenedFrom
  attachmentId?: string
  step: "waiting" | "upload" | "duplicate" | "reading" | "ready" | "unusable" | "error"
  text?: string
  duplicate?: Duplicate
}

// A file whose review ended during this visit, for the bar above the review.
export type ReviewedFile = { attachmentId: string; title: string; text: string }

type Queue = {
  items: QueueItem[]
  reviewed: ReviewedFile[]
  add: (files: File[], openedFrom?: OpenedFrom, replaced?: Attachment) => string[]
  read: (attachment: Pick<Attachment, "id" | "file_name">) => void
  again: (key: string) => void
  dismiss: (keyOrAttachmentId: string) => void
  markReviewed: (file: ReviewedFile) => void
}

const ReadingQueueContext = createContext<Queue | null>(null)

export const isBusy = (item: QueueItem) => item.step === "waiting" || item.step === "upload" || item.step === "reading"

// Runs the jobs, a few at a time.
function createRunner(limit: number) {
  const jobs: (() => Promise<void>)[] = []
  let running = 0
  const pump = () => {
    while (running < limit && jobs.length) {
      running++
      void jobs.shift()!().finally(() => { running--; pump() })
    }
  }
  return (job: () => Promise<void>) => { jobs.push(job); pump() }
}

export function ReadingQueueProvider({ children }: { children: React.ReactNode }) {
  const { organizations, roles } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const [items, setItems] = useState<QueueItem[]>([])
  const [reviewed, setReviewed] = useState<ReviewedFile[]>([])
  const [enqueue] = useState(() => createRunner(2))
  // what a new try needs when the file never reached the server
  const sources = useRef(new Map<string, { file: File; replaced?: Attachment }>())

  const writable = organizations.filter((o) => roles[o.id] === "admin" || roles[o.id] === "member")
  // the company a file is added in, when there is no doubt; the reading finds it otherwise
  const addedIn = writable.find((o) => o.id === selectedOrgId)?.id ?? (writable.length === 1 ? writable[0].id : null)

  const patch = useCallback((key: string, p: Partial<QueueItem>) =>
    setItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...p } : i))), [])

  const readJob = useCallback(async (key: string, attachmentId: string, openedFrom?: OpenedFrom) => {
    patch(key, { step: "reading", attachmentId, text: undefined })
    try {
      const reading = await getReading((await readAttachment(attachmentId, openedFrom)).reading_id)
      const result = resultOf(reading)
      if (reading?.status === "unusable" || result?.unusable) {
        patch(key, {
          step: "unusable",
          text: result?.unusable === "not_business" ? "Pas un document commercial" : "Le document est illisible",
        })
      } else patch(key, { step: "ready" })
    } catch (err) {
      patch(key, { step: "error", text: errorMessage(err, "La lecture a échoué") })
    }
  }, [patch])

  const uploadJob = async (item: QueueItem) => {
    const source = sources.current.get(item.key)
    if (!source) return
    patch(item.key, { step: "upload", text: undefined })
    try {
      const stored = await uploadAttachment(source.replaced?.organization_id ?? addedIn, source.file, null)
      sources.current.delete(item.key)
      // the file replaced goes only once the new one is kept
      if (source.replaced) await deleteAttachment(source.replaced).catch(() => undefined)
      if (stored.duplicates.length) {
        const duplicate = stored.duplicates.find((d) => d.document) ?? stored.duplicates[0]
        patch(item.key, { step: "duplicate", attachmentId: stored.id, duplicate })
      } else await readJob(item.key, stored.id, item.openedFrom)
    } catch (err) {
      patch(item.key, { step: "error", text: errorMessage(err, "L'envoi a échoué") })
    }
  }

  const add: Queue["add"] = (files, openedFrom, replaced) => files.map((file) => {
    const item: QueueItem = { key: crypto.randomUUID(), name: file.name, openedFrom, step: "waiting" }
    sources.current.set(item.key, { file, replaced })
    setItems((prev) => [...prev, item])
    enqueue(() => uploadJob(item))
    return item.key
  })

  const read: Queue["read"] = (attachment) => {
    const item: QueueItem = { key: attachment.id, name: attachment.file_name, attachmentId: attachment.id, step: "waiting" }
    setItems((prev) => [...prev.filter((i) => i.attachmentId !== attachment.id), item])
    enqueue(() => readJob(item.key, attachment.id))
  }

  const again: Queue["again"] = (key) => {
    const item = items.find((i) => i.key === key)
    if (!item || isBusy(item)) return
    patch(key, { step: "waiting" })
    enqueue(() => (item.attachmentId ? readJob(key, item.attachmentId, item.openedFrom) : uploadJob(item)))
  }

  const dismiss = useCallback((id: string) => {
    sources.current.delete(id)
    setItems((prev) => prev.filter((i) => i.key !== id && i.attachmentId !== id))
  }, [])

  const markReviewed = useCallback((file: ReviewedFile) => {
    setReviewed((prev) => [...prev.filter((f) => f.attachmentId !== file.attachmentId), file])
    dismiss(file.attachmentId)
  }, [dismiss])

  const busy = items.some(isBusy)
  useEffect(() => {
    if (!busy) return
    // closing the tab would lose the files not yet sent
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [busy])

  return (
    <ReadingQueueContext.Provider value={{ items, reviewed, add, read, again, dismiss, markReviewed }}>
      {children}
    </ReadingQueueContext.Provider>
  )
}

export function useReadingQueue(): Queue {
  const queue = useContext(ReadingQueueContext)
  if (!queue) throw new Error("useReadingQueue must be used within a ReadingQueueProvider")
  return queue
}

// Changes each time a file is stored or read: the lists load again then.
export function useQueueVersion(): string {
  const { items, reviewed } = useReadingQueue()
  return useMemo(
    () => [...items.map((i) => `${i.attachmentId ?? ""}:${i.step}`), reviewed.length].join("|"),
    [items, reviewed],
  )
}
