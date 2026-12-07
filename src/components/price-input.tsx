"use client"

// A price field with a "TTC" tick. What is stored is always HT; when the
// typed price includes tax, it is converted with the article's taxes.
import { Input } from "@/components/ui/input"
import { formatAmount } from "@/lib/labels"
import { toHt, toTtc } from "@/lib/pricing"

export type PriceValue = { text: string; includesTax: boolean }

export const emptyPrice = (includesTax = false): PriceValue => ({ text: "", includesTax })

export function PriceInput({ value, onChange, factor, className }: {
  value: PriceValue
  onChange: (v: PriceValue) => void
  factor: number            // TTC = HT × factor (1 when no article chosen yet)
  className?: string
}) {
  const ht = toHt(value.text, value.includesTax, factor)
  return (
    <div className={className}>
      <div className="flex items-center gap-2">
        <Input
          className="w-[130px]"
          inputMode="decimal"
          placeholder={value.includesTax ? "Prix TTC" : "Prix HT"}
          value={value.text}
          onChange={(e) => onChange({ ...value, text: e.target.value })}
        />
        <label className="flex items-center gap-1 text-sm text-muted-foreground whitespace-nowrap">
          <input
            type="checkbox"
            checked={value.includesTax}
            onChange={(e) => onChange({ ...value, includesTax: e.target.checked })}
          />
          TTC
        </label>
      </div>
      {ht !== null && factor !== 1 && (
        <p className="mt-1 text-xs text-muted-foreground">
          {value.includesTax
            ? `Enregistré ${formatAmount(ht)} HT (= ${formatAmount(toTtc(ht, factor))} TTC)`
            : `= ${formatAmount(toTtc(ht, factor))} TTC`}
        </p>
      )}
    </div>
  )
}
