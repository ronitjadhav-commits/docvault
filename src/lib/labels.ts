import {
  Baby,
  Briefcase,
  Building2,
  Car,
  FileText,
  Folder,
  GraduationCap,
  HeartPulse,
  House,
  IdCard,
  Landmark,
  PawPrint,
  Plane,
  Receipt,
  ShieldCheck,
  Smartphone,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import type { Relation } from '@/types'

export const RELATIONS: Relation[] = ['self', 'spouse', 'father', 'mother', 'son', 'daughter', 'brother', 'sister', 'grandfather', 'grandmother', 'other']
export const relationLabel: Record<Relation, string> = {
  self: 'Self',
  spouse: 'Spouse',
  father: 'Dad',
  mother: 'Mom',
  son: 'Son',
  daughter: 'Daughter',
  brother: 'Brother',
  sister: 'Sister',
  grandfather: 'Grandfather',
  grandmother: 'Grandmother',
  other: 'Other',
}

/** category icons (stored by name, so a category keeps its icon) */
export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  'id-card': IdCard,
  'graduation-cap': GraduationCap,
  house: House,
  'shield-check': ShieldCheck,
  car: Car,
  landmark: Landmark,
  'heart-pulse': HeartPulse,
  receipt: Receipt,
  folder: Folder,
  briefcase: Briefcase,
  plane: Plane,
  baby: Baby,
  'file-text': FileText,
  wallet: Wallet,
  'building-2': Building2,
  'paw-print': PawPrint,
  smartphone: Smartphone,
}
export const categoryIcon = (name: string | null | undefined): LucideIcon => CATEGORY_ICONS[name ?? ''] ?? Folder

/** tile colours for people (by position) and categories */
const TONES = [
  'bg-teal-50 text-teal-700 ring-teal-100',
  'bg-sky-50 text-sky-700 ring-sky-100',
  'bg-amber-50 text-amber-700 ring-amber-100',
  'bg-rose-50 text-rose-700 ring-rose-100',
  'bg-violet-50 text-violet-700 ring-violet-100',
  'bg-emerald-50 text-emerald-700 ring-emerald-100',
  'bg-orange-50 text-orange-700 ring-orange-100',
  'bg-indigo-50 text-indigo-700 ring-indigo-100',
]
export const tone = (i: number) => TONES[((i % TONES.length) + TONES.length) % TONES.length]

/** "Ronit Jadhav" → "RJ" */
export function initials(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean)
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? '?').slice(0, 2)).toUpperCase()
}

/** "1 document" / "3 documents" */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
