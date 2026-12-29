"use client"

// One row of "À classer": a stored file, a file being sent or read, or both.
import Link from "next/link"
import { MoreHorizontal } from "lucide-react"
import { ACCEPTED_FILES } from "@/components/reading-files"
import { fileKind, usePending, useTitle, useWritable } from "@/components/review-status"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { isBusy, type QueueItem } from "@/contexts/reading-queue"
import { useUser } from "@/contexts/user-context"
import { docHref } from "@/lib/documents/kinds"
import { organizationName } from "@/lib/labels"
import type { UnfiledAttachment } from "@/lib/supabase/attachments"
import { resultOf } from "@/lib/supabase/readings"
import { cn } from "@/lib/utils"

const TONES = {
  ok: "bg-green-100 text-green-800", todo: "bg-amber-100 text-amber-800",
  wait: "bg-slate-200 text-slate-700", bad: "bg-red-100 text-red-800",
}

const Chip = ({ tone, children }: { tone: keyof typeof TONES; children: React.ReactNode }) => (
  <span className={cn("rounded-full px-3 py-1 text-sm whitespace-nowrap", TONES[tone])}>{children}</span>
)

const Row = ({ title, subtitle, state, actions }: {
  title: string; subtitle: string; state: React.ReactNode; actions: React.ReactNode
}) => (
  <li className="flex flex-wrap items-center gap-x-6 gap-y-2 py-4" data-testid="file-row">
    <div className="min-w-[220px] flex-1">
      <div className="font-semibold break-all">{title}</div>
      <div className="text-sm break-all text-muted-foreground">{subtitle}</div>
    </div>
    <div className="flex min-w-[220px] flex-1 flex-wrap items-center gap-2">{state}</div>
    <div className="flex w-[190px] items-center justify-end gap-1">{actions}</div>
  </li>
)

export function FileRow({ file, item, showCompany, onRead, onOpen, onAttach, onDelete, onReplace }: {
  file: UnfiledAttachment
  item: QueueItem | undefined
  showCompany: boolean
  onRead: () => void
  onOpen: () => void
  onAttach: () => void
  onDelete: () => void
  onReplace: (file: File) => void
}) {
  const { organizations } = useUser()
  const writable = useWritable()
  const kind = fileKind(file)
  const pending = usePending(file)
  const { title, subtitle } = useTitle()(file)
  const busy = (item && isBusy(item)) || kind === "reading"
  // a file whose company is not known is only seen by who added it
  const allowed = file.organization_id ? writable.some((o) => o.id === file.organization_id) : writable.length > 0
  const company = showCompany
    ? organizationName(organizations.find((o) => o.id === file.organization_id)) || "Société à choisir" : ""

  let state: React.ReactNode
  let primary: React.ReactNode = null
  const readButton = (label: string) => <Button variant="outline" className="w-[130px]" onClick={onRead}>{label}</Button>

  if (busy) {
    state = <Chip tone="wait">Lecture en cours</Chip>
  } else if (item?.step === "duplicate") {
    const earlier = item.duplicate?.document
    state = (
      <>
        <Chip tone="todo">Déjà ajouté</Chip>
        {earlier && <Link className="text-sm underline" href={docHref(earlier)}>Voir le document</Link>}
      </>
    )
    primary = readButton("Lire quand même")
  } else if (item?.step === "error") {
    state = <><Chip tone="bad">Échec</Chip><span className="text-sm text-muted-foreground">{item.text}</span></>
    primary = readButton("Relire")
  } else if (kind === "failed") {
    state = <Chip tone="bad">Lecture échouée</Chip>
    primary = readButton("Relire")
  } else if (kind === "unread") {
    state = <Chip tone="wait">Non lu</Chip>
    primary = readButton("Lire")
  } else if (kind === "unusable") {
    const business = resultOf(file.reading)?.unusable === "not_business"
    state = <Chip tone="bad">{business ? "Pas un document commercial" : "Illisible"}</Chip>
    primary = (
      <Button asChild variant="outline" className="w-[130px]">
        <label className="cursor-pointer focus-within:ring-2">
          Remplacer
          <input type="file" className="sr-only" accept={ACCEPTED_FILES}
            onChange={(e) => {
              const next = e.target.files?.[0]
              e.target.value = ""
              if (next) onReplace(next)
            }} />
        </label>
      </Button>
    )
  } else {
    if (kind === "expense") state = <Chip tone="wait">Dépense</Chip>
    else if (kind === "other") state = <Chip tone="wait">Autre document</Chip>
    else if (!pending) state = <Chip tone="wait">Vérification...</Chip>
    else if ("error" in pending) state = <><Chip tone="bad">Erreur</Chip><span className="text-sm text-muted-foreground">{pending.error}</span></>
    else if (pending.count === 0) state = <Chip tone="ok">Rien à décider</Chip>
    else {
      state = (
        <>
          <Chip tone="todo">{pending.count} décision{pending.count > 1 ? "s" : ""}</Chip>
          <span className="text-sm text-muted-foreground">{pending.text}</span>
        </>
      )
    }
    primary = (
      <Button asChild variant="outline" className="w-[130px]">
        <Link href={`/dashboard/files/review?file=${file.id}`}>Vérifier</Link>
      </Button>
    )
  }

  return (
    <Row
      title={title}
      subtitle={[busy && !subtitle ? "Prêt dans quelques secondes" : subtitle, company].filter(Boolean).join(" · ")}
      state={state}
      actions={
        <>
          {allowed && primary}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`Autres actions : ${file.file_name}`}><MoreHorizontal className="h-4 w-4" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onOpen}>Ouvrir le fichier</DropdownMenuItem>
              {allowed && !busy && kind !== "unread" && <DropdownMenuItem onSelect={onRead}>Relire</DropdownMenuItem>}
              {allowed && !busy && <DropdownMenuItem onSelect={onAttach}>Relier à un document</DropdownMenuItem>}
              {allowed && !busy && <DropdownMenuItem onSelect={onDelete}>Supprimer</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      }
    />
  )
}

// A file not yet stored: being sent, or refused before it was.
export function QueueRow({ item, onAgain, onDismiss }: { item: QueueItem; onAgain: () => void; onDismiss: () => void }) {
  const failed = item.step === "error"
  return (
    <Row
      title={item.name}
      subtitle={failed ? item.text ?? "" : "Prêt dans quelques secondes"}
      state={failed ? <Chip tone="bad">Échec</Chip> : <Chip tone="wait">Lecture en cours</Chip>}
      actions={failed && (
        <>
          <Button variant="outline" className="w-[130px]" onClick={onAgain}>Relire</Button>
          <Button variant="ghost" size="sm" onClick={onDismiss}>Retirer</Button>
        </>
      )}
    />
  )
}
