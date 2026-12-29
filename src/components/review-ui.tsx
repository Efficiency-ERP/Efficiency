"use client"

// Small pieces shared by the steps.
import type { ReviewContext, ReviewState } from "@/lib/ai/review"
import type { ReadableType, ReadingResult } from "@/lib/ai/reading"
import { cn } from "@/lib/utils"

export type StepProps = {
  result: ReadingResult
  type: ReadableType
  ctx: ReviewContext
  state: ReviewState
  onChange: (patch: Partial<ReviewState>) => void
}

export const Heading = ({ above, children }: { above?: React.ReactNode; children: React.ReactNode }) => (
  <div>
    {above && <div className="text-sm text-muted-foreground">{above}</div>}
    <h2 className="text-xl font-bold">{children}</h2>
  </div>
)

export const Note = ({ children }: { children: React.ReactNode }) => (
  <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">{children}</p>
)

export const Failure = ({ text }: { text: string | null }) =>
  text ? <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{text}</div> : null

// A large choice button; `selected` marks what is chosen now.
export function Choice({ title, hint, tag, selected, onClick }: {
  title: React.ReactNode; hint?: React.ReactNode; tag?: string; selected?: boolean; onClick: () => void
}) {
  return (
    <button type="button" onClick={onClick} aria-pressed={!!selected}
      className={cn("flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left hover:bg-muted/50",
        selected && "border-2 border-foreground")}>
      <span>
        <span className="block font-semibold">{title}</span>
        {hint && <span className="block text-sm text-muted-foreground">{hint}</span>}
      </span>
      {tag && <span className="text-sm text-muted-foreground">{tag}</span>}
    </button>
  )
}
