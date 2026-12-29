"use client"

// The five steps, with what is settled under each name.
import { cn } from "@/lib/utils"

export type StepLabel = { name: string; text: string; done: boolean }

export function ReviewStepper({ steps, current, onGo }: {
  steps: StepLabel[]; current: number; onGo: (step: number) => void
}) {
  return (
    <ol className="grid grid-cols-5 gap-2">
      {steps.map((s, i) => {
        const step = i + 1
        const active = step === current
        const done = s.done && !active
        return (
          <li key={s.name}>
            <button type="button" onClick={() => onGo(step)} aria-current={active ? "step" : undefined}
              className={cn("w-full border-t-4 pt-2 text-left",
                active ? "border-foreground" : done ? "border-green-600" : "border-muted")}>
              <span className={cn("block text-sm font-semibold",
                done && "text-green-700", !active && !done && "text-muted-foreground")}>
                {done ? "✓ " : ""}{step}. {s.name}
              </span>
              <span className="hidden truncate text-xs text-muted-foreground sm:block">{s.text}</span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}
