"use client"

// "Lire un document" on Achats and Ventes: the dialog only picks the files. They are
// read by the queue and checked from "À classer".
import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import * as Dialog from "@radix-ui/react-dialog"
import { Button } from "@/components/ui/button"
import { ACCEPTED_FILES } from "@/components/reading-files"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useQueueVersion, useReadingQueue } from "@/contexts/reading-queue"
import { useUser } from "@/contexts/user-context"
import type { OpenedFrom } from "@/lib/ai/reading"
import { countUnfiledFiles } from "@/lib/supabase/attachments"

export function ReadDocumentButton({ openedFrom }: { openedFrom: OpenedFrom }) {
  const { organizations, roles } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const { add } = useReadingQueue()
  const version = useQueueVersion()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [unfiled, setUnfiled] = useState(0)
  const writable = organizations.some((o) => roles[o.id] === "admin" || roles[o.id] === "member")

  useEffect(() => {
    let cancelled = false
    countUnfiledFiles(selectedOrgId === "all" ? null : selectedOrgId)
      .then((n) => { if (!cancelled) setUnfiled(n) })
      .catch(() => { if (!cancelled) setUnfiled(0) })
    return () => { cancelled = true }
  }, [selectedOrgId, version])

  const pick = (files: File[]) => {
    if (files.length === 0) return
    const keys = add(files, openedFrom)
    setOpen(false)
    // a single file is opened as soon as it is read
    router.push(keys.length === 1 ? `/dashboard/files?open=${keys[0]}` : "/dashboard/files")
  }

  const picker = (label: string, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <Button asChild variant="outline" size="sm">
      <label className="cursor-pointer focus-within:ring-2">
        {label}
        <input type="file" className="sr-only" {...props}
          onChange={(e) => {
            pick(Array.from(e.target.files ?? []))
            e.target.value = ""
          }} />
      </label>
    </Button>
  )

  return (
    <div className="flex flex-wrap gap-2">
      {unfiled > 0 && <Button asChild variant="outline"><Link href="/dashboard/files">À classer ({unfiled})</Link></Button>}
      {writable && <Button onClick={() => setOpen(true)}>Lire un document</Button>}
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <Dialog.Content className="bg-background fixed top-1/2 left-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 space-y-4 overflow-y-auto rounded-lg border p-6 shadow-lg">
            <Dialog.Title className="text-lg font-semibold">Lire un document</Dialog.Title>
            <Dialog.Description className="text-sm text-muted-foreground">
              Le fichier est envoyé à OpenAI pour être lu. Vous le vérifiez ensuite avant tout enregistrement.
            </Dialog.Description>
            <div
              className="space-y-3 rounded-md border border-dashed p-6 text-center text-sm"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); pick(Array.from(e.dataTransfer.files)) }}
            >
              <p className="text-muted-foreground">Déposez des PDF ou des photos ici (10 Mo par fichier).</p>
              <div className="flex flex-wrap justify-center gap-2">
                {picker("Choisir des fichiers", { multiple: true, accept: ACCEPTED_FILES })}
                {picker("Prendre une photo", { accept: "image/*", capture: "environment" })}
              </div>
            </div>
            <div className="flex justify-end">
              <Button variant="outline" onClick={() => setOpen(false)}>Fermer</Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}
