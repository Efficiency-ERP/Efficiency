"use client"

// The files of a document: the "Fichiers" card, and the original shown beside the form.
import { useCallback, useEffect, useState } from "react"
import { ExternalLink, Trash2 } from "lucide-react"
import { confirmAction } from "@/components/confirm-dialog"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { errorMessage } from "@/lib/errors"
import {
  deleteAttachment, getDocumentFiles, getSignedUrl, uploadAttachment,
} from "@/lib/supabase/attachments"
import type { Attachment } from "@/types/database"

export const ACCEPTED_FILES = "application/pdf,image/jpeg,image/png,image/webp"

// Opens a file in a new tab. The tab is opened at once, else the browser blocks it.
export async function openAttachment(attachment: Pick<Attachment, "storage_path">): Promise<void> {
  const tab = window.open("", "_blank")
  if (tab) tab.opener = null
  try {
    const url = await getSignedUrl(attachment.storage_path)
    if (tab) tab.location.href = url
    else window.location.href = url
  } catch (err) {
    tab?.close()
    throw err
  }
}

export function useDocumentFiles(documentId: string | null) {
  const [files, setFiles] = useState<Attachment[]>([])
  const [error, setError] = useState<string | null>(null)
  const reload = useCallback(async () => {
    if (!documentId) return
    try {
      setFiles(await getDocumentFiles(documentId))
      setError(null)
    } catch (err) {
      setError(errorMessage(err, "Les fichiers n'ont pas pu être lus"))
    }
  }, [documentId])
  useEffect(() => {
    if (!documentId) return
    let cancelled = false
    getDocumentFiles(documentId)
      .then((f) => { if (!cancelled) setFiles(f) })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "Les fichiers n'ont pas pu être lus")) })
    return () => { cancelled = true }
  }, [documentId])
  return { files, error, reload }
}

export function FilesCard({ organizationId, documentId, files, loadError, reload, writable, deletable }: {
  organizationId: string
  documentId: string | null
  files: Attachment[]
  loadError: string | null
  reload: () => Promise<void>
  writable: boolean
  deletable: boolean             // only while the document is a draft
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try { await action() } catch (err) { setError(errorMessage(err, "L'opération a échoué")) }
    setBusy(false)
  }

  const add = (list: File[]) => run(async () => {
    if (!documentId) return
    try {
      for (const file of list) await uploadAttachment(organizationId, file, documentId)
    } finally {
      await reload()
    }
  })

  const remove = (file: Attachment) => run(async () => {
    if (!(await confirmAction(`Supprimer le fichier « ${file.file_name} » ?`))) return
    try {
      await deleteAttachment(file)
    } finally {
      await reload()
    }
  })

  return (
    <Card>
      <CardHeader><CardTitle>Fichiers</CardTitle></CardHeader>
      <CardContent className="space-y-2 text-sm">
        {!documentId ? <p className="text-muted-foreground">Enregistrez d&apos;abord le document pour y joindre des fichiers.</p> : (
          <>
            {files.length === 0 && <p className="text-muted-foreground">Aucun fichier.</p>}
            {files.map((f) => (
              <div key={f.id} className="flex items-center justify-between gap-2 rounded-md border p-2">
                <button type="button" className="truncate text-left underline hover:no-underline"
                  onClick={() => run(() => openAttachment(f))}>
                  {f.file_name}
                </button>
                {writable && deletable && (
                  <Button type="button" variant="ghost" size="icon" aria-label="Supprimer le fichier" disabled={busy} onClick={() => remove(f)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            ))}
            {writable && (
              <label className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">{busy ? "Envoi..." : "Ajouter des fichiers"}</span>
                <input type="file" multiple accept={ACCEPTED_FILES} disabled={busy}
                  onChange={(e) => {
                    const list = Array.from(e.target.files ?? [])
                    e.target.value = ""
                    if (list.length) void add(list)
                  }} />
              </label>
            )}
          </>
        )}
        {(error ?? loadError) && <div className="rounded-md bg-destructive/10 p-2 text-destructive">{error ?? loadError}</div>}
      </CardContent>
    </Card>
  )
}

export function Original({ file }: { file: Attachment }) {
  const [loaded, setLoaded] = useState<{ path: string; url: string | null } | null>(null)
  useEffect(() => {
    let cancelled = false
    const path = file.storage_path
    getSignedUrl(path)
      .then((url) => { if (!cancelled) setLoaded({ path, url }) })
      .catch(() => { if (!cancelled) setLoaded({ path, url: null }) })
    return () => { cancelled = true }
  }, [file.storage_path])

  const current = loaded?.path === file.storage_path ? loaded : null
  if (!current) return <div className="text-sm text-muted-foreground">Chargement...</div>
  if (!current.url) return <div className="text-sm text-destructive">Le fichier n&apos;a pas pu être ouvert.</div>
  return (
    <div className="space-y-2">
      <a href={current.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm underline hover:no-underline">
        <ExternalLink className="h-4 w-4" />Ouvrir dans un onglet
      </a>
      {file.mime_type === "application/pdf" ? (
        <iframe src={current.url} title={file.file_name} className="h-[80vh] w-full rounded-md border" />
      ) : (
        <a href={current.url} target="_blank" rel="noreferrer" title="Agrandir">
          {/* a signed link of a private file: nothing for next/image to optimise */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={current.url} alt={file.file_name} className="max-h-[80vh] w-full rounded-md border object-contain" />
        </a>
      )}
    </div>
  )
}

// The form, and its original beside it on wide screens (below it on small ones).
export function OriginalLayout({ files, open, children }: { files: Attachment[]; open: boolean; children: React.ReactNode }) {
  const [chosen, setChosen] = useState<string | null>(null)
  const file = files.find((f) => f.id === chosen) ?? files[0]
  const shown = open && file !== undefined
  return (
    <div className={shown ? "flex flex-col gap-6 xl:flex-row xl:items-start" : undefined}>
      <div className="min-w-0 flex-1">{children}</div>
      {shown && (
        <aside aria-label="Original" className="space-y-2 xl:sticky xl:top-4 xl:w-[440px] xl:shrink-0">
          {files.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {files.map((f) => (
                <Button key={f.id} type="button" size="sm" variant={f.id === file.id ? "default" : "outline"} onClick={() => setChosen(f.id)}>
                  {f.file_name}
                </Button>
              ))}
            </div>
          )}
          <Original file={file} />
        </aside>
      )}
    </div>
  )
}
