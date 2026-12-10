import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { useVault } from '@/store/VaultProvider'
import type { Category, DocType, Member } from '@/types'

interface ReferenceValue {
  /** every family member (hidden ones too, flagged is_active false) */
  members: Member[]
  categories: Category[]
  types: DocType[]
  /** the user owns their DocVault: they may do everything in it */
  can: (action: 'view' | 'edit' | 'settings') => boolean
  /** kept for the screens that ask for a reload after a change: the lists follow the open DocVault by themselves */
  reload: () => Promise<void>
}

const ReferenceContext = createContext<ReferenceValue | null>(null)
const byOrder = <T extends { sort_order: number; name: string }>(rows: T[]) => [...rows].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))

/** People, categories and types of the open DocVault, for every page. */
export function ReferenceProvider({ children }: { children: ReactNode }) {
  const { data } = useVault()
  const value = useMemo<ReferenceValue>(
    () => ({
      members: byOrder(data?.members ?? []),
      categories: byOrder(data?.categories ?? []),
      types: byOrder(data?.types ?? []),
      can: () => true,
      reload: async () => {},
    }),
    [data],
  )
  return <ReferenceContext.Provider value={value}>{children}</ReferenceContext.Provider>
}

export function useReference(): ReferenceValue {
  const ctx = useContext(ReferenceContext)
  if (!ctx) throw new Error('useReference must be used inside <ReferenceProvider>')
  return ctx
}
