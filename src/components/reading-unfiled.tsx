"use client"

// "À classer": the files without a document, those being read among them.
import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { confirmAction } from "@/components/confirm-dialog"
import { openAttachment } from "@/components/reading-files"
import { AttachDialog } from "@/components/review-attach-dialog"
import { FileRow, QueueRow } from "@/components/review-file-row"
import { fileKind } from "@/components/review-status"
import { forgetSaved } from "@/components/review-store"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { isBusy, useQueueVersion, useReadingQueue } from "@/contexts/reading-queue"
import { useUser } from "@/contexts/user-context"
import { errorMessage } from "@/lib/errors"
import { deleteAttachment, getUnfiledFiles, type UnfiledAttachment } from "@/lib/supabase/attachments"
import { pagesReadThisMonth } from "@/lib/supabase/readings"

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`

// open: the key of the only file just added, opened once it is read.
export function UnfiledFiles({ open }: { open?: string }) {
  const { organizations } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const router = useRouter()
  const queue = useReadingQueue()
  const version = useQueueVersion()
  const orgFilter = selectedOrgId === "all" ? null : selectedOrgId
  const [files, setFiles] = useState<UnfiledAttachment[] | null>(null)
  const [pages, setPages] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attaching, setAttaching] = useState<UnfiledAttachment | null>(null)
  const [reloads, setReloads] = useState(0)

  useEffect(() => {
    let cancelled = false
    Promise.all([getUnfiledFiles(orgFilter), pagesReadThisMonth()])
      .then(([list, count]) => {
        if (cancelled) return
        // in the order they were added: the review goes through them the same way
        setFiles([...list].sort((a, b) => a.created_at.localeCompare(b.created_at)))
        setPages(count)
        setError(null)
      })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "Le chargement a échoué")) })
    return () => { cancelled = true }
  }, [orgFilter, version, reloads])

  const reload = useCallback(() => setReloads((n) => n + 1), [])

  const opened = queue.items.find((i) => i.key === open)
  useEffect(() => {
    if (opened?.step === "ready" && opened.attachmentId) router.replace(`/dashboard/files/review?file=${opened.attachmentId}`)
  }, [opened?.step, opened?.attachmentId, router])

  const run = async (action: () => Promise<void>) => {
    setError(null)
    try { await action() } catch (err) { setError(errorMessage(err, "L'opération a échoué")) }
  }

  const remove = (file: UnfiledAttachment) => run(async () => {
    if (!(await confirmAction(`Supprimer le fichier « ${file.file_name} » ?`))) return
    try {
      await deleteAttachment(file)
      forgetSaved(file.id)
      queue.dismiss(file.id)
    } finally {
      reload()
    }
  })

  const itemOf = (file: UnfiledAttachment) => queue.items.find((i) => i.attachmentId === file.id)
  const stored = new Set((files ?? []).map((f) => f.id))
  // files being sent, and those sent since the list was loaded
  const pendingItems = queue.items
    .filter((i) => (!i.attachmentId || !stored.has(i.attachmentId)) && (i.step === "error" || isBusy(i)))

  const kinds = (files ?? []).map((f) => {
    const item = itemOf(f)
    if (item && isBusy(item)) return "reading"
    return item?.step === "duplicate" || item?.step === "error" ? "failed" : fileKind(f)
  })
  const count = (kind: string) => kinds.filter((k) => k === kind).length
  const reading = count("reading") + pendingItems.filter(isBusy).length
  const summary = [
    count("review") && `${count("review")} à vérifier`,
    reading && `${reading} en lecture`,
    count("unusable") && plural(count("unusable"), "illisible", "illisibles"),
    count("expense") && plural(count("expense"), "dépense", "dépenses"),
    pages !== null && `${plural(pages, "page lue", "pages lues")} ce mois-ci`,
  ].filter(Boolean).join(" · ")
  const added = queue.items.filter((i) => i.key !== i.attachmentId).length
  const first = files?.find((_, i) => kinds[i] === "review")
  const total = (files?.length ?? 0) + pendingItems.length

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{added > 1 ? `${added} fichiers ajoutés` : "À classer"}</h1>
          <p className="text-sm text-muted-foreground">{summary}</p>
        </div>
        {first && (
          <Button asChild>
            <Link href={`/dashboard/files/review?file=${first.id}`}>Commencer la vérification</Link>
          </Button>
        )}
      </div>
      {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {files === null && pendingItems.length === 0 ? !error && <div className="text-muted-foreground">Chargement...</div> : (
        <Card>
          <CardContent>
            {total === 0 && <p className="text-center text-sm text-muted-foreground">Aucun fichier à classer</p>}
            <ul className="divide-y">
              {(files ?? []).map((f) => (
                <FileRow key={f.id} file={f} item={itemOf(f)} showCompany={organizations.length > 1}
                  onRead={() => queue.read(f)}
                  onOpen={() => void run(() => openAttachment(f))}
                  onAttach={() => setAttaching(f)}
                  onDelete={() => void remove(f)}
                  onReplace={(next) => { forgetSaved(f.id); queue.dismiss(f.id); queue.add([next], undefined, f) }} />
              ))}
              {pendingItems.map((item) => (
                <QueueRow key={item.key} item={item} onAgain={() => queue.again(item.key)} onDismiss={() => queue.dismiss(item.key)} />
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
      {attaching && (
        <AttachDialog file={attaching} onClose={() => setAttaching(null)}
          onDone={() => { forgetSaved(attaching.id); queue.dismiss(attaching.id); setAttaching(null); reload() }} />
      )}
    </div>
  )
}
