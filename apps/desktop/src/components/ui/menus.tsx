import * as React from 'react'
import { ContextMenu as CM, DropdownMenu as DM, Tooltip as TT, Avatar as AV } from 'radix-ui'
import { cn } from '@/lib/utils'

// Tooltip, dropdown menu, context menu and avatar adapted from the shadcn/ui sources in docs/reference,
// using the single `radix-ui` package and the project's colour tokens.

const popoverPanel = 'z-50 min-w-[10rem] overflow-hidden rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg'
const menuItem =
  'relative flex cursor-default select-none items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0'

// ---- tooltip
export const TooltipProvider = TT.Provider
export const Tooltip = TT.Root
export const TooltipTrigger = TT.Trigger
export const TooltipContent = React.forwardRef<React.ElementRef<typeof TT.Content>, React.ComponentPropsWithoutRef<typeof TT.Content>>(
  ({ className, sideOffset = 6, ...props }, ref) => (
    <TT.Portal>
      <TT.Content ref={ref} sideOffset={sideOffset} className={cn('z-50 rounded-md bg-[#101828] px-2.5 py-1.5 text-xs text-white shadow-md', className)} {...props} />
    </TT.Portal>
  ),
)
TooltipContent.displayName = 'TooltipContent'

// ---- dropdown menu
export const DropdownMenu = DM.Root
export const DropdownMenuTrigger = DM.Trigger
export const DropdownMenuContent = React.forwardRef<React.ElementRef<typeof DM.Content>, React.ComponentPropsWithoutRef<typeof DM.Content>>(
  ({ className, sideOffset = 6, ...props }, ref) => (
    <DM.Portal>
      <DM.Content ref={ref} sideOffset={sideOffset} className={cn(popoverPanel, className)} {...props} />
    </DM.Portal>
  ),
)
DropdownMenuContent.displayName = 'DropdownMenuContent'
export const DropdownMenuItem = React.forwardRef<React.ElementRef<typeof DM.Item>, React.ComponentPropsWithoutRef<typeof DM.Item>>(({ className, ...props }, ref) => (
  <DM.Item ref={ref} className={cn(menuItem, className)} {...props} />
))
DropdownMenuItem.displayName = 'DropdownMenuItem'
export const DropdownMenuLabel = ({ className, ...props }: React.ComponentPropsWithoutRef<typeof DM.Label>) => <DM.Label className={cn('px-2 py-1.5 text-xs font-medium text-muted-foreground', className)} {...props} />
export const DropdownMenuSeparator = ({ className, ...props }: React.ComponentPropsWithoutRef<typeof DM.Separator>) => <DM.Separator className={cn('-mx-1 my-1 h-px bg-border', className)} {...props} />

// ---- context menu
export const ContextMenu = CM.Root
export const ContextMenuTrigger = CM.Trigger
export const ContextMenuContent = React.forwardRef<React.ElementRef<typeof CM.Content>, React.ComponentPropsWithoutRef<typeof CM.Content>>(({ className, ...props }, ref) => (
  <CM.Portal>
    <CM.Content ref={ref} className={cn(popoverPanel, className)} {...props} />
  </CM.Portal>
))
ContextMenuContent.displayName = 'ContextMenuContent'
export const ContextMenuItem = React.forwardRef<React.ElementRef<typeof CM.Item>, React.ComponentPropsWithoutRef<typeof CM.Item>>(({ className, ...props }, ref) => (
  <CM.Item ref={ref} className={cn(menuItem, className)} {...props} />
))
ContextMenuItem.displayName = 'ContextMenuItem'
export const ContextMenuSeparator = ({ className, ...props }: React.ComponentPropsWithoutRef<typeof CM.Separator>) => <CM.Separator className={cn('-mx-1 my-1 h-px bg-border', className)} {...props} />

// ---- avatar (initials only: no external images)
export function Avatar({ name, className }: { name: string; className?: string }) {
  const initials = name.split(/[\s.@_-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '?'
  return (
    <AV.Root className={cn('relative flex size-8 shrink-0 overflow-hidden rounded-full', className)}>
      <AV.Fallback className="flex size-full items-center justify-center rounded-full bg-sidebar-primary text-xs font-semibold text-white">{initials}</AV.Fallback>
    </AV.Root>
  )
}
