import { FolderLock } from 'lucide-react'
import { cn } from '@/lib/cn'

/** The DocVault mark: a locked folder on a teal tile. */
export function BrandMark({ light = false, className }: { light?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        'flex size-10 shrink-0 items-center justify-center rounded-xl',
        light ? 'bg-white/15 ring-1 ring-inset ring-white/25' : 'bg-linear-to-br from-brand-500 to-brand-800 text-white shadow-[0_2px_8px_-2px_rgb(var(--brand-rgb)/0.6)]',
        className,
      )}
    >
      <FolderLock className="size-5" />
    </span>
  )
}
