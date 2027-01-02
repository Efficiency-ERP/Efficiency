"use client"

// What a file of "À classer" is, and what is left to decide on it.
import { useEffect, useState } from "react"
import { describeDecisions, openReview, partiesFor, partyWord, TYPE_NAMES } from "@/components/review-store"
import { useArticlesStore } from "@/contexts/articles-store"
import { useContactsStore } from "@/contexts/contacts-store"
import { useUser } from "@/contexts/user-context"
import { readableType } from "@/lib/ai/reading-choice"
import { pickedId } from "@/lib/ai/reading-lines"
import type { ReadingResult } from "@/lib/ai/reading"
import { decisionsOf } from "@/lib/ai/review"
import { money } from "@/lib/documents/kinds"
import { errorMessage } from "@/lib/errors"
import type { UnfiledAttachment } from "@/lib/supabase/attachments"
import { resultOf } from "@/lib/supabase/readings"
import type { OrganizationWithContact } from "@/types/database"

export type FileKind = "unread" | "reading" | "failed" | "unusable" | "expense" | "other" | "review"

export function fileKind(file: UnfiledAttachment): FileKind {
  const reading = file.reading
  if (!reading) return "unread"
  if (reading.status === "running") return "reading"
  if (reading.status === "failed") return "failed"
  const result = resultOf(reading)
  if (reading.status === "unusable" || result?.unusable) return "unusable"
  if (!result?.document) return "unread"                 // read before the current format
  if (result.type?.value === "expense") return "expense"
  return result.type?.value === "other" ? "other" : "review"
}

export function useWritable(): OrganizationWithContact[] {
  const { organizations, roles } = useUser()
  return organizations.filter((o) => roles[o.id] === "admin" || roles[o.id] === "member")
}

export function useTitle(): (file: UnfiledAttachment) => { title: string; subtitle: string } {
  const { contacts } = useContactsStore()
  return (file) => {
    const result = resultOf(file.reading)
    const kind = fileKind(file)
    const type = readableType(result)
    if (kind !== "review" || !type) {
      const d = result?.document
      const expense = kind === "expense" && d
        ? [d.issuer.name, d.date, d.total != null ? money(d.total) : null].filter(Boolean).join(" · ") : ""
      return { title: file.file_name, subtitle: expense }
    }
    const party = contacts.find((c) => c.id === pickedId(result!.contact))?.display_name
      ?? result!.document?.issuer.name ?? `${partyWord(type)} inconnu`
    return { title: `${TYPE_NAMES[type]} · ${party}`, subtitle: file.file_name }
  }
}

export type Pending = { count: number; text: string } | { error: string } | null

// null while it is being worked out.
export function usePending(file: UnfiledAttachment): Pending {
  const { contacts, loading } = useContactsStore()
  const { loading: loadingArticles } = useArticlesStore()
  const writable = useWritable()
  const result: ReadingResult | null = fileKind(file) === "review" ? resultOf(file.reading) : null
  const type = readableType(result)
  const organization = writable.find((o) => o.id === result?.company.id)
  const [pending, setPending] = useState<Pending>(null)
  const readingId = file.reading?.id
  const ready = !!result && !!type && !!organization && !loading && !loadingArticles

  useEffect(() => {
    if (!ready || !readingId) return
    let cancelled = false
    openReview({
      attachmentId: file.id, readingId, result: result!, type: type!, organization: organization!,
      parties: partiesFor(contacts, organization!, type!),
    })
      .then(({ ctx, saved }) => {
        if (!cancelled) setPending(describeDecisions(decisionsOf(result!, type!, saved.state, ctx), result!, type!))
      })
      .catch((err) => { if (!cancelled) setPending({ error: errorMessage(err, "Vérification impossible") }) })
    return () => { cancelled = true }
    // the rest follows from these
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, file.id, readingId, contacts])

  if (!result || loading) return null
  // without a type or a company, that is the one thing to decide
  if (!type || !organization) return describeDecisions([{ step: 1, code: "choose" }], result, type)
  return pending
}
