"use client"

// "À classer": the files without a document.
import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import * as Dialog from "@radix-ui/react-dialog"
import { confirmAction } from "@/components/confirm-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { openAttachment } from "@/components/reading-files"
import { useContactsStore } from "@/contexts/contacts-store"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useUser } from "@/contexts/user-context"
import type { ReadableType } from "@/lib/ai/reading"
import { defaultCompany, isReadable, READABLE_TYPES, suggestedFirst } from "@/lib/ai/reading-choice"
import { percent, plainText } from "@/lib/ai/reading-lines"
import { draftForChoice } from "@/lib/ai/to-draft"
import { DOC_TYPES, docHref, docTypeOf, documentNumber, money, statusLabel } from "@/lib/documents/kinds"
import { errorMessage } from "@/lib/errors"
import { organizationName } from "@/lib/labels"
import {
  attachToDocument, deleteAttachment, getUnfiledFiles, searchDocuments, type FoundDocument, type UnfiledAttachment,
} from "@/lib/supabase/attachments"
import { pagesReadThisMonth, readAttachment, resultOf } from "@/lib/supabase/readings"
import type { OrganizationWithContact } from "@/types/database"

const typeName = (t: ReadableType) => DOC_TYPES[t].singular

// What the file is, as far as it was read.
function Content({ file }: { file: UnfiledAttachment }) {
  const reading = file.reading
  if (!reading) return <span className="text-muted-foreground">Non lu</span>
  if (reading.status === "running") return <span className="text-muted-foreground">Lecture en cours</span>
  if (reading.status === "failed") return <span>Lecture échouée</span>      // the stored error is technical
  const result = resultOf(reading)
  if (result?.unusable === "not_business") return <span>Pas un document commercial</span>
  if (reading.status === "unusable" || result?.unusable) return <span>Illisible</span>
  const type = result?.type
  if (type?.value === "expense") {
    const d = result?.document
    return (
      <div>
        Dépense
        <div className="text-xs text-muted-foreground">
          {[
            d?.issuer.name, d?.date,
            d?.total != null ? `Total ${money(d.total)}` : null,
            d?.total_vat != null ? `TVA ${money(d.total_vat)}` : null,
          ].filter(Boolean).join(" · ")}
        </div>
      </div>
    )
  }
  if (!type || !isReadable(type.value)) return <span>Autre document{type ? ` (${percent(type.probability)})` : ""}</span>
  return <span>{typeName(type.value)} ({percent(type.probability)})</span>
}

export function UnfiledFiles() {
  const { organizations, roles } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const router = useRouter()
  const orgFilter = selectedOrgId === "all" ? null : selectedOrgId
  const [files, setFiles] = useState<UnfiledAttachment[] | null>(null)
  const [pages, setPages] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [types, setTypes] = useState<Record<string, ReadableType>>({})
  const [companies, setCompanies] = useState<Record<string, string>>({})
  const writable = organizations.filter((o) => roles[o.id] === "admin" || roles[o.id] === "member")
  const writableIds = writable.map((o) => o.id)
  const [attaching, setAttaching] = useState<UnfiledAttachment | null>(null)

  const fetchAll = useCallback(() => Promise.all([getUnfiledFiles(orgFilter), pagesReadThisMonth()]), [orgFilter])

  const reload = useCallback(async () => {
    const [list, count] = await fetchAll()
    setFiles(list)
    setPages(count)
  }, [fetchAll])

  useEffect(() => {
    let cancelled = false
    fetchAll()
      .then(([list, count]) => { if (!cancelled) { setFiles(list); setPages(count) } })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "Le chargement a échoué")) })
    return () => { cancelled = true }
  }, [fetchAll])

  const run = async (id: string, action: () => Promise<void>) => {
    setBusy(id)
    setError(null)
    try { await action() } catch (err) { setError(errorMessage(err, "L'opération a échoué")) }
    setBusy(null)
  }

  const read = (file: UnfiledAttachment) => run(file.id, async () => {
    try {
      await readAttachment(file.id)
    } finally {
      await reload()
    }
  })

  const create = (file: UnfiledAttachment, organization: OrganizationWithContact, type: ReadableType) => run(file.id, async () => {
    let id: string
    try {
      id = await draftForChoice({ attachmentId: file.id, organization, type })
    } catch (err) {
      await reload()        // the file may have changed company on the way
      throw err
    }
    const target = DOC_TYPES[type]
    router.push(docHref({ id, kind: target.kind, subtype: target.subtype, flow: target.flow }))
  })

  const remove = (file: UnfiledAttachment) => run(file.id, async () => {
    if (!(await confirmAction(`Supprimer le fichier « ${file.file_name} » ?`))) return
    try {
      await deleteAttachment(file)
    } finally {
      await reload()
    }
  })

  const showCompany = organizations.length > 1
  const columns = 4 + (showCompany ? 1 : 0)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">À classer</h1>
        {pages !== null && (
          <span className="text-sm text-muted-foreground">
            {pages} {pages > 1 ? "pages lues" : "page lue"} ce mois-ci
          </span>
        )}
      </div>
      {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {files === null ? !error && <div className="text-muted-foreground">Chargement...</div> : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Fichier</TableHead>
                {showCompany && <TableHead>Société</TableHead>}
                <TableHead>Ajouté le</TableHead>
                <TableHead>Contenu</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {files.length === 0 && (
                <TableRow><TableCell colSpan={columns} className="text-center text-muted-foreground">Aucun fichier à classer</TableCell></TableRow>
              )}
              {files.map((f) => {
                const result = resultOf(f.reading)
                // a file whose company is not known is only seen by who added it
                const allowed = f.organization_id ? writableIds.includes(f.organization_id) : writable.length > 0
                const companyId = companies[f.id] ?? defaultCompany(f.organization_id, result, writableIds)
                const organization = writable.find((o) => o.id === companyId)
                const proposed = result?.type?.value
                const type = types[f.id] ?? (isReadable(proposed) ? proposed : undefined)
                return (
                  <TableRow key={f.id}>
                    <TableCell>
                      <button type="button" className="text-left underline hover:no-underline"
                        onClick={() => run(f.id, () => openAttachment(f))}>
                        {f.file_name}
                      </button>
                    </TableCell>
                    {showCompany && (
                      <TableCell>
                        {allowed ? (
                          <Select value={companyId} onValueChange={(v) => setCompanies((prev) => ({ ...prev, [f.id]: v }))}>
                            <SelectTrigger className="w-[180px]" aria-label="Société"><SelectValue placeholder="À choisir" /></SelectTrigger>
                            <SelectContent>
                              {suggestedFirst(writable, result).map((o) => (
                                <SelectItem key={o.id} value={o.id}>{organizationName(o)}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : organizationName(organizations.find((o) => o.id === f.organization_id))}
                      </TableCell>
                    )}
                    <TableCell>{new Date(f.created_at).toLocaleDateString("fr-FR")}</TableCell>
                    <TableCell><Content file={f} /></TableCell>
                    <TableCell>
                      {allowed && (
                        <div className="flex flex-wrap items-center gap-2">
                          <Select value={type ?? ""} onValueChange={(v) => setTypes((prev) => ({ ...prev, [f.id]: v as ReadableType }))}>
                            <SelectTrigger className="w-[190px]" aria-label="Type de document"><SelectValue placeholder="Type de document" /></SelectTrigger>
                            <SelectContent>
                              {READABLE_TYPES.map((t) => <SelectItem key={t} value={t}>{typeName(t)}</SelectItem>)}
                            </SelectContent>
                          </Select>
                          <Button size="sm" disabled={!type || !organization || busy !== null}
                            onClick={() => create(f, organization!, type!)}>Créer le brouillon</Button>
                          <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => read(f)}>
                            {busy === f.id ? "En cours..." : f.reading ? "Relire" : "Lire"}
                          </Button>
                          <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => setAttaching(f)}>Relier à un document</Button>
                          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => remove(f)}>Supprimer</Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
          <p className="border-t px-3 py-2 text-xs text-muted-foreground">« Lire » envoie le fichier à OpenAI.</p>
        </div>
      )}
      {attaching && (
        <AttachDialog file={attaching} onClose={() => setAttaching(null)}
          onDone={() => { setAttaching(null); void reload().catch((err) => setError(errorMessage(err, "Le chargement a échoué"))) }} />
      )}
    </div>
  )
}

// Ties a file to an existing document of its company, or of any of the user's
// companies when the file's is not known.
function AttachDialog({ file, onClose, onDone }: { file: UnfiledAttachment; onClose: () => void; onDone: () => void }) {
  const { contacts } = useContactsStore()
  const { organizations, roles } = useUser()
  // as one text: the search starts again only when the companies change
  const companyIds = file.organization_id
    ?? organizations.filter((o) => roles[o.id] === "admin" || roles[o.id] === "member").map((o) => o.id).join(",")
  const [text, setText] = useState("")
  const [found, setFound] = useState<FoundDocument[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    const wanted = plainText(text)
    const ids = wanted ? contacts.filter((c) => plainText(c.display_name).includes(wanted)).map((c) => c.id) : []
    const timer = setTimeout(() => {
      searchDocuments(companyIds.split(","), text, ids)
        .then((list) => { if (!cancelled) { setFound(list); setError(null) } })
        .catch((err) => { if (!cancelled) setError(errorMessage(err, "La recherche a échoué")) })
    }, 250)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [text, contacts, companyIds])

  const choose = async (document: FoundDocument) => {
    setBusy(true)
    try {
      await attachToDocument(file.id, document.id, document.organization_id)
      onDone()
    } catch (err) {
      setError(errorMessage(err, "Le fichier n'a pas pu être relié"))
      setBusy(false)
    }
  }

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="bg-background fixed top-1/2 left-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 space-y-4 overflow-y-auto rounded-lg border p-6 shadow-lg">
          <Dialog.Title className="text-lg font-semibold">Relier à un document</Dialog.Title>
          <Dialog.Description className="text-sm text-muted-foreground">{file.file_name}</Dialog.Description>
          <Input autoFocus placeholder="Numéro ou nom du contact" value={text} onChange={(e) => setText(e.target.value)} />
          {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}
          <ul className="space-y-2 text-sm">
            {found?.length === 0 && <li className="text-muted-foreground">Aucun document trouvé</li>}
            {found?.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-2 rounded-md border p-2">
                <span>
                  {docTypeOf(d).singular} {documentNumber(d)}
                  {d.external_number ? ` (${d.external_number})` : ""}
                  <span className="block text-xs text-muted-foreground">
                    {[
                      file.organization_id ? null : organizationName(organizations.find((o) => o.id === d.organization_id)),
                      contacts.find((c) => c.id === d.contact_id)?.display_name, d.date, statusLabel(d),
                    ].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => choose(d)}>Relier</Button>
              </li>
            ))}
          </ul>
          <div className="flex justify-end">
            <Button variant="outline" onClick={onClose} disabled={busy}>Annuler</Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
