"use client"

// "Lire un document" on Achats and Ventes: each file is stored, read, and becomes a
// draft or waits in "À classer".
import { useEffect, useState } from "react"
import Link from "next/link"
import * as Dialog from "@radix-ui/react-dialog"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ACCEPTED_FILES } from "@/components/reading-files"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useUser } from "@/contexts/user-context"
import type { OpenedFrom, ReadableType, ReadingResult } from "@/lib/ai/reading"
import { defaultCompany, readableType, suggestedFirst, unfiledReason } from "@/lib/ai/reading-choice"
import { createDraftFromFile, draftForChoice } from "@/lib/ai/to-draft"
import { DOC_TYPES, docHref } from "@/lib/documents/kinds"
import { errorMessage } from "@/lib/errors"
import { organizationName } from "@/lib/labels"
import { countUnfiledFiles, uploadAttachment, type Duplicate } from "@/lib/supabase/attachments"
import { getReading, readAttachment, resultOf } from "@/lib/supabase/readings"

type Item = {
  key: string
  name: string
  step: "waiting" | "upload" | "duplicate" | "reading" | "company" | "draft" | "unfiled" | "error"
  attachmentId?: string
  readingId?: string              // already read: a new try only makes the draft
  duplicate?: Duplicate
  href?: string
  text?: string
  result?: ReadingResult | null   // step "company": what was read
  type?: ReadableType
  companyId?: string              // chosen or found
}

// Runs the jobs, a few at a time.
function createQueue(limit: number) {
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

export function ReadDocumentButton({ openedFrom, onChanged }: { openedFrom: OpenedFrom; onChanged: () => void }) {
  const { organizations, roles } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const writable = organizations.filter((o) => roles[o.id] === "admin" || roles[o.id] === "member")
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<Item[]>([])
  const [enqueue] = useState(() => createQueue(2))
  const [unfiled, setUnfiled] = useState(0)
  const [changes, setChanges] = useState(0)

  // the company a file is added in, when there is no doubt; the reading finds it otherwise
  const addedIn = writable.find((o) => o.id === selectedOrgId)?.id ?? (writable.length === 1 ? writable[0].id : null)

  useEffect(() => {
    let cancelled = false
    countUnfiledFiles(selectedOrgId === "all" ? null : selectedOrgId)
      .then((n) => { if (!cancelled) setUnfiled(n) })
      .catch(() => { if (!cancelled) setUnfiled(0) })
    return () => { cancelled = true }
  }, [selectedOrgId, changes])

  const patch = (key: string, p: Partial<Item>) => setItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...p } : i)))
  const finished = () => { setChanges((n) => n + 1); onChanged() }

  const drafted = (item: Item, readingId: string | undefined, id: string, type: ReadableType, companyId: string) => {
    const target = DOC_TYPES[type]
    const company = writable.length > 1 ? organizationName(writable.find((o) => o.id === companyId)) : ""
    patch(item.key, {
      step: "draft", readingId, text: [target.singular, company].filter(Boolean).join(" — "),
      href: docHref({ id, kind: target.kind, subtype: target.subtype, flow: target.flow }),
    })
  }

  // Reads the stored file (unless already read), then drafts it when its type and company are known.
  const read = async (item: Item, attachmentId: string) => {
    let readingId = item.readingId
    try {
      patch(item.key, { step: "reading", attachmentId, text: undefined })
      if (!readingId) readingId = (await readAttachment(attachmentId, openedFrom)).reading_id
      const reading = await getReading(readingId)
      const result = resultOf(reading)
      const reason = unfiledReason(reading?.status, result)
      const type = readableType(result)
      const organization = writable.find((o) => o.id === result?.company?.id)
      if (reason || !type) {
        patch(item.key, { step: "unfiled", readingId, text: reason ?? "type de document à confirmer" })
      } else if (!organization) {
        const companyId = defaultCompany(null, result, writable.map((o) => o.id))
        patch(item.key, { step: "company", readingId, result, type, companyId })
      } else {
        const id = await createDraftFromFile({ attachmentId, organization, type, reading: result })
        drafted(item, readingId, id, type, organization.id)
      }
    } catch (err) {
      patch(item.key, { step: "error", readingId, text: errorMessage(err, "La lecture a échoué") })
    }
    finished()
  }

  // The company given by the user in the dialog.
  const draftIn = (item: Item) => {
    const organization = writable.find((o) => o.id === item.companyId)
    const { attachmentId, type } = item
    if (!organization || !attachmentId || !type) return
    patch(item.key, { step: "waiting" })
    enqueue(async () => {
      patch(item.key, { step: "reading" })
      try {
        const id = await draftForChoice({ attachmentId, organization, type })
        drafted(item, item.readingId, id, type, organization.id)
      } catch (err) {
        patch(item.key, { step: "error", text: errorMessage(err, "Le brouillon n'a pas pu être créé") })
      }
      finished()
    })
  }

  const upload = async (item: Item, file: File) => {
    patch(item.key, { step: "upload" })
    try {
      const stored = await uploadAttachment(addedIn, file, null)
      if (stored.duplicates.length) {
        const duplicate = stored.duplicates.find((d) => d.document) ?? stored.duplicates[0]
        patch(item.key, { step: "duplicate", attachmentId: stored.id, duplicate })
        finished()
        return
      }
      await read(item, stored.id)
    } catch (err) {
      patch(item.key, { step: "error", text: errorMessage(err, "L'envoi a échoué") })
    }
  }

  const add = (files: File[]) => {
    for (const file of files) {
      const item: Item = { key: crypto.randomUUID(), name: file.name, step: "waiting" }
      setItems((prev) => [...prev, item])
      enqueue(() => upload(item, file))
    }
  }

  const again = (item: Item) => {
    if (!item.attachmentId) return
    patch(item.key, { step: "waiting" })
    enqueue(() => read(item, item.attachmentId!))
  }

  // whose the earlier copy is, when the user has several companies
  const whose = (duplicate: Duplicate | undefined) => (writable.length < 2 ? ""
    : ` (${organizationName(organizations.find((o) => o.id === duplicate?.organization_id)) || "société à choisir"})`)

  const picker = (label: string, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <Button asChild variant="outline" size="sm">
      <label className="cursor-pointer focus-within:ring-2">
        {label}
        <input type="file" className="sr-only" {...props}
          onChange={(e) => {
            add(Array.from(e.target.files ?? []))
            e.target.value = ""
          }} />
      </label>
    </Button>
  )

  return (
    <div className="flex flex-wrap gap-2">
      {unfiled > 0 && <Button asChild variant="outline"><Link href="/dashboard/files">À classer ({unfiled})</Link></Button>}
      {writable.length > 0 && <Button onClick={() => setOpen(true)}>Lire un document</Button>}
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <Dialog.Content className="bg-background fixed top-1/2 left-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 space-y-4 overflow-y-auto rounded-lg border p-6 shadow-lg">
            <Dialog.Title className="text-lg font-semibold">Lire un document</Dialog.Title>
            <Dialog.Description className="text-sm text-muted-foreground">
              Le fichier est envoyé à OpenAI pour être lu.
            </Dialog.Description>
            <div
              className="space-y-3 rounded-md border border-dashed p-6 text-center text-sm"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); add(Array.from(e.dataTransfer.files)) }}
            >
              <p className="text-muted-foreground">Déposez des PDF ou des photos ici (10 Mo par fichier).</p>
              <div className="flex flex-wrap justify-center gap-2">
                {picker("Choisir des fichiers", { multiple: true, accept: ACCEPTED_FILES })}
                {picker("Prendre une photo", { accept: "image/*", capture: "environment" })}
              </div>
            </div>
            <ul className="space-y-2 text-sm">
              {items.map((item) => (
                <li key={item.key} className="space-y-1 rounded-md border p-2">
                  <div className="truncate font-medium">{item.name}</div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {item.step === "waiting" && <span className="text-muted-foreground">En attente</span>}
                    {item.step === "upload" && <span className="text-muted-foreground">Envoi...</span>}
                    {item.step === "reading" && <span className="text-muted-foreground">Lecture...</span>}
                    {item.step === "company" && (
                      <>
                        <span>Pour quelle société ?</span>
                        <span className="flex flex-wrap gap-2">
                          <Select value={item.companyId ?? ""} onValueChange={(v) => patch(item.key, { companyId: v })}>
                            <SelectTrigger className="w-[220px]" aria-label="Société"><SelectValue placeholder="À choisir" /></SelectTrigger>
                            <SelectContent>
                              {suggestedFirst(writable, item.result ?? null).map((o) => (
                                <SelectItem key={o.id} value={o.id}>{organizationName(o)}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Button size="sm" disabled={!item.companyId} onClick={() => draftIn(item)}>Créer le brouillon</Button>
                        </span>
                      </>
                    )}
                    {item.step === "draft" && (
                      <>
                        <span>Brouillon prêt : {item.text}</span>
                        <Button asChild size="sm" variant="outline"><Link href={item.href!}>Ouvrir</Link></Button>
                      </>
                    )}
                    {item.step === "unfiled" && (
                      <>
                        <span>À classer : {item.text}</span>
                        <Button asChild size="sm" variant="outline"><Link href="/dashboard/files">Voir</Link></Button>
                      </>
                    )}
                    {item.step === "duplicate" && (
                      <>
                        <span className="text-amber-800">
                          Ce fichier a déjà été ajouté{whose(item.duplicate)}. La copie attend dans « À classer ».
                        </span>
                        <span className="flex gap-2">
                          <Button asChild size="sm" variant="outline">
                            <Link href={item.duplicate?.document ? docHref(item.duplicate.document) : "/dashboard/files"}>
                              {item.duplicate?.document ? "Voir le document" : "Voir"}
                            </Link>
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => again(item)}>Lire quand même</Button>
                        </span>
                      </>
                    )}
                    {item.step === "error" && (
                      <>
                        <span className="text-destructive">{item.text}</span>
                        {item.attachmentId && <Button size="sm" variant="outline" onClick={() => again(item)}>Relire</Button>}
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <div className="flex justify-end">
              <Button variant="outline" onClick={() => setOpen(false)}>Fermer</Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}
