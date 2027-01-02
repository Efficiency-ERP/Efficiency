"use client"

// Ties a file to an existing document of its company, or of any of the user's
// companies when the file's is not known.
import { useEffect, useState } from "react"
import * as Dialog from "@radix-ui/react-dialog"
import { useWritable } from "@/components/review-status"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useContactsStore } from "@/contexts/contacts-store"
import { useUser } from "@/contexts/user-context"
import { plainText } from "@/lib/ai/reading-lines"
import { docTypeOf, documentNumber, statusLabel } from "@/lib/documents/kinds"
import { errorMessage } from "@/lib/errors"
import { organizationName } from "@/lib/labels"
import { attachToDocument, searchDocuments, type FoundDocument, type UnfiledAttachment } from "@/lib/supabase/attachments"

export function AttachDialog({ file, onClose, onDone }: { file: UnfiledAttachment; onClose: () => void; onDone: () => void }) {
  const { contacts } = useContactsStore()
  const { organizations } = useUser()
  const writable = useWritable()
  // as one text: the search starts again only when the companies change
  const companyIds = file.organization_id ?? writable.map((o) => o.id).join(",")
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
            {found === null && !error && <li className="text-muted-foreground">Recherche...</li>}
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
