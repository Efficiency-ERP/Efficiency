"use client"

import * as React from "react"
import { ChevronDown } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"

type ButtonStyle = Pick<React.ComponentProps<typeof Button>, "size" | "variant">

export type SplitButtonPrimary = {
  label: React.ReactNode
  onClick?: () => void
  disabled?: boolean
  loading?: boolean
  title?: string
}

export type SplitButtonItem = {
  key: string
  label: React.ReactNode
  detail?: React.ReactNode                   // muted text on the right
  onSelect: () => void
  disabled?: boolean
  destructive?: boolean
  title?: string
}

type SplitButtonProps = ButtonStyle & {
  primary?: SplitButtonPrimary | null
  items?: SplitButtonItem[]
  loadingLabel?: string
  className?: string
}

function SplitMenu({ items }: { items: SplitButtonItem[] }) {
  const normal = items.filter((i) => !i.destructive)
  const destructive = items.filter((i) => i.destructive)
  const entry = (item: SplitButtonItem) => (
    <DropdownMenuItem
      key={item.key}
      title={item.title}
      disabled={item.disabled}
      variant={item.destructive ? "destructive" : "default"}
      className={cn(item.destructive && "text-destructive")}
      onSelect={item.onSelect}
    >
      <span>{item.label}</span>
      {item.detail && <span className="ml-auto pl-3 text-xs text-muted-foreground">{item.detail}</span>}
    </DropdownMenuItem>
  )
  return (
    <DropdownMenuContent align="end">
      {normal.map(entry)}
      {normal.length > 0 && destructive.length > 0 && <DropdownMenuSeparator />}
      {destructive.map(entry)}
    </DropdownMenuContent>
  )
}

export function SplitButton({
  primary, items = [], size = "sm", variant = "outline", loadingLabel = "En cours...", className,
}: SplitButtonProps) {
  if (!primary && items.length === 0) return null

  if (!primary) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size={size} variant="outline" className={className}>
            Actions
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <SplitMenu items={items} />
      </DropdownMenu>
    )
  }

  const primaryButton = (
    <Button
      size={size} variant={variant} title={primary.title}
      disabled={primary.disabled || primary.loading}
      onClick={primary.onClick}
      className={cn(items.length > 0 && "rounded-r-none", className)}
    >
      {primary.loading ? loadingLabel : primary.label}
    </Button>
  )

  if (items.length === 0) return primaryButton

  return (
    <div className="inline-flex items-center">
      {primaryButton}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size={size} variant={variant} aria-label="Autres actions" title="Autres actions"
            className="-ml-px rounded-l-none px-2"
          >
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <SplitMenu items={items} />
      </DropdownMenu>
    </div>
  )
}
