"use client"

// The file under review: loading it, keeping what was decided, and matching again when
// the type or the company changes.
import { useCallback, useEffect, useState } from "react"
import { useWritable } from "@/components/review-status"
import {
  keepSaved, openReview, partiesFor, withSource, type Saved,
} from "@/components/review-store"
import { useArticlesStore } from "@/contexts/articles-store"
import { useContactsStore } from "@/contexts/contacts-store"
import { useQueueVersion } from "@/contexts/reading-queue"
import { readableType } from "@/lib/ai/reading-choice"
import type { ReadableType } from "@/lib/ai/reading"
import { startReview, type ReviewContext, type ReviewState } from "@/lib/ai/review"
import { loadReviewContext } from "@/lib/ai/review-save"
import { errorMessage } from "@/lib/errors"
import { getUnfiledFiles, type UnfiledAttachment } from "@/lib/supabase/attachments"
import { getReading, matchAttachment, resultOf } from "@/lib/supabase/readings"

type Open = {
  ctx: ReviewContext
  saved: Saved
  changed: boolean                    // only what the user decided is kept in the browser
  contactId: string | null            // the contact the context was loaded for
}

export function useReview(fileId: string) {
  const version = useQueueVersion()
  const { contacts, loading: loadingContacts } = useContactsStore()
  const { loading: loadingArticles } = useArticlesStore()
  const writable = useWritable()
  const [files, setFiles] = useState<UnfiledAttachment[] | null>(null)
  // kept apart from the list: once saved, the file leaves "À classer"
  const [file, setFile] = useState<UnfiledAttachment | null>(null)
  const [open, setOpen] = useState<Open | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [matching, setMatching] = useState(false)
  const [finished, setFinished] = useState(false)

  useEffect(() => {
    let cancelled = false
    getUnfiledFiles(null)
      .then((list) => {
        if (cancelled) return
        const sorted = [...list].sort((a, b) => a.created_at.localeCompare(b.created_at))
        setFiles(sorted)
        setFile((current) => current ?? sorted.find((f) => f.id === fileId) ?? null)
      })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "Le fichier n'a pas pu être chargé")) })
    return () => { cancelled = true }
  }, [fileId, version])

  const result = resultOf(file?.reading)
  const type = readableType(result)
  const organization = writable.find((o) => o.id === result?.company.id) ?? null
  const readingId = file?.reading?.id
  const parties = organization && type ? partiesFor(contacts, organization, type) : []
  const ready = !!result?.document && !!type && !!organization && !loadingContacts && !loadingArticles

  useEffect(() => {
    if (!ready || open || matching || finished || !readingId) return
    let cancelled = false
    openReview({ attachmentId: fileId, readingId, result: result!, type: type!, organization: organization!, parties })
      .then(({ ctx, saved }) => {
        if (!cancelled) setOpen({ ctx, saved, changed: false, contactId: saved.state.contactId })
      })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "La vérification n'a pas pu être préparée")) })
    return () => { cancelled = true }
    // result, type, organization and parties follow from these
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, open, matching, finished, readingId])

  useEffect(() => {
    if (open?.changed && !finished) keepSaved(fileId, open.saved)
  }, [open, finished, fileId])

  // Another contact: its parties, remembered choices and open receipts apply.
  const contactId = open?.saved.state.contactId ?? null
  const stale = !!open && contactId !== open.contactId
  useEffect(() => {
    if (!stale || !result || !type || !organization) return
    let cancelled = false
    const load = async () => {
      const ctx = await loadReviewContext(result, type, organization, contactId, parties)
      const fresh = startReview(result, type, ctx)
      const before = open!.saved.state
      const next = await withSource(result, type, organization, {
        ...before, contactId,
        lines: before.lines.map((l) => ({ ...l, amount: fresh.lines.find((f) => f.index === l.index)?.amount ?? l.amount })),
        taxes: fresh.taxes, total: fresh.total, amountsConfirmed: false,
        received: fresh.received, receiptId: fresh.receiptId,
      })
      if (cancelled) return
      setOpen((o) => o && {
        ...o, ctx, contactId,
        saved: {
          ...o.saved,
          state: {
            ...o.saved.state,
            lines: o.saved.state.lines.map((l) => ({ ...l, amount: next.lines.find((n) => n.index === l.index)?.amount ?? l.amount })),
            taxes: next.taxes, total: next.total, amountsConfirmed: false,
            received: next.received, receiptId: next.receiptId, sourceId: next.sourceId,
          },
        },
      })
    }
    load().catch((err) => { if (!cancelled) setError(errorMessage(err, "Les données du contact n'ont pas pu être lues")) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stale, contactId])

  const update = useCallback((change: (saved: Saved) => Saved) =>
    setOpen((o) => o && { ...o, changed: true, saved: change(o.saved) }), [])

  const patch = useCallback((p: Partial<ReviewState>) =>
    update((s) => ({ ...s, state: { ...s.state, ...p } })), [update])

  // After an article was created: the lists are read again.
  const reload = async () => {
    if (!result || !type || !organization) return
    try {
      const ctx = await loadReviewContext(result, type, organization, contactId, parties, true)
      setOpen((o) => o && { ...o, ctx })
    } catch (err) {
      setError(errorMessage(err, "La liste n'a pas pu être relue"))
    }
  }

  // Step 1: another type or company means matching again, never reading again.
  const match = async (companyId: string, nextType: ReadableType) => {
    const company = writable.find((o) => o.id === companyId)
    if (!company || !file) return false
    let matched = false
    setMatching(true)
    setError(null)
    try {
      const { reading_id } = await matchAttachment({ attachment_id: file.id, organization_id: companyId, type: nextType })
      const reading = await getReading(reading_id)
      const next = resultOf(reading)
      if (!reading || !next) throw new Error("La recherche des correspondances a échoué")
      const chosen = open ? { number: open.saved.state.number, date: open.saved.state.date } : {}
      const opened = await openReview({
        attachmentId: file.id, readingId: reading.id, result: next, type: nextType, organization: company,
        parties: partiesFor(contacts, company, nextType), chosen,
      })
      setFile({ ...file, reading })
      setOpen({ ...opened, changed: true, contactId: opened.saved.state.contactId })
      matched = true
    } catch (err) {
      setError(errorMessage(err, "La recherche des correspondances a échoué"))
    }
    setMatching(false)
    return matched
  }

  return {
    files, file, result, type, organization, writable, open, error, matching, stale,
    patch, update, reload, match, finish: () => setFinished(true),
  }
}
