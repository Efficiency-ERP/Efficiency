"use client"

// Above the review when several files are waiting: where each one stands.
import Link from "next/link"
import { usePending, useTitle } from "@/components/review-status"
import type { QueueItem, ReviewedFile } from "@/contexts/reading-queue"
import type { UnfiledAttachment } from "@/lib/supabase/attachments"
import { cn } from "@/lib/utils"

const BOX = "block min-w-[180px] flex-1 rounded-lg border bg-card p-3"

function Waiting({ file, number }: { file: UnfiledAttachment; number: number }) {
  const { title } = useTitle()(file)
  const pending = usePending(file)
  return (
    <Link href={`/dashboard/files/review?file=${file.id}`} className={cn(BOX, "hover:bg-muted/50")}>
      <span className="block truncate text-sm font-semibold">{number}. {title}</span>
      <span className="block text-xs text-muted-foreground">
        {!pending ? "Vérification..." : "error" in pending ? "Erreur"
          : pending.count === 0 ? "Rien à décider" : `${pending.count} décision${pending.count > 1 ? "s" : ""}`}
      </span>
    </Link>
  )
}

export function FilesBar({ reviewed, files, current, currentTitle, step, reading }: {
  reviewed: ReviewedFile[]
  files: UnfiledAttachment[]            // waiting to be checked, the current one among them
  current: string
  currentTitle: string
  step: number
  reading: QueueItem[]
}) {
  const done = reviewed.filter((r) => !files.some((f) => f.id === r.attachmentId))
  return (
    <nav aria-label="Fichiers à vérifier" className="flex flex-wrap gap-2">
      {done.map((r) => (
        <div key={r.attachmentId} className={BOX}>
          <span className="block truncate text-sm font-semibold text-green-700">✓ {r.title}</span>
          <span className="block text-xs text-muted-foreground">{r.text}</span>
        </div>
      ))}
      {files.map((f, i) => f.id === current ? (
        <div key={f.id} aria-current="true" className={cn(BOX, "border-2 border-foreground")}>
          <span className="block truncate text-sm font-semibold">{done.length + i + 1}. {currentTitle}</span>
          <span className="block text-xs text-muted-foreground">Étape {step} sur 5</span>
        </div>
      ) : <Waiting key={f.id} file={f} number={done.length + i + 1} />)}
      {reading.map((r, i) => (
        <div key={r.key} className={BOX}>
          <span className="block truncate text-sm font-semibold text-muted-foreground">{done.length + files.length + i + 1}. {r.name}</span>
          <span className="block text-xs text-muted-foreground">Lecture en cours</span>
        </div>
      ))}
    </nav>
  )
}
