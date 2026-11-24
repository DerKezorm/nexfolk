/**
 * The areas of the settings, each with its own address (`/settings/<slug>`): "My account" for every account, "Server"
 * for the operator only, and "About nexfolk" (`/settings/about`) for everyone at the end of the navigation, outside the
 * groups. `/settings` is the profile; the addresses of the tabs before the areas lead to their area.
 */
import { ArrowLeftRight, Bell, BookUser, Cloud, HardDrive, Info, KeyRound, Mail, Palette, Plug, ScrollText, Share2, ShieldCheck, SlidersHorizontal, Smartphone, UserRound, Users, type LucideIcon } from 'lucide-react'

import type { Me } from '../../api/client'

type Role = Me['role']

export type AreaSlug = 'profile' | 'security' | 'appearance' | 'books' | 'shares' | 'devices' | 'connections' | 'reminders' | 'move' | 'general' | 'sign-in' | 'mail' | 'storage' | 'google' | 'accounts' | 'log' | 'about'
export type AreaGroup = 'account' | 'server'

export type Area = { slug: AreaSlug; group: AreaGroup; icon: LucideIcon; key: string }

/** In the order of the navigation; `key` names the texts `settings.areas.<key>.title` and `.text`. */
export const AREAS: Area[] = [
  { slug: 'profile', group: 'account', icon: UserRound, key: 'profile' },
  { slug: 'security', group: 'account', icon: ShieldCheck, key: 'security' },
  { slug: 'appearance', group: 'account', icon: Palette, key: 'appearance' },
  { slug: 'books', group: 'account', icon: BookUser, key: 'books' },
  { slug: 'shares', group: 'account', icon: Share2, key: 'shares' },
  { slug: 'devices', group: 'account', icon: Smartphone, key: 'devices' },
  { slug: 'connections', group: 'account', icon: Plug, key: 'connections' },
  { slug: 'reminders', group: 'account', icon: Bell, key: 'reminders' },
  { slug: 'move', group: 'account', icon: ArrowLeftRight, key: 'move' },
  { slug: 'general', group: 'server', icon: SlidersHorizontal, key: 'general' },
  { slug: 'sign-in', group: 'server', icon: KeyRound, key: 'signIn' },
  { slug: 'mail', group: 'server', icon: Mail, key: 'mail' },
  { slug: 'storage', group: 'server', icon: HardDrive, key: 'storage' },
  { slug: 'google', group: 'server', icon: Cloud, key: 'google' },
  { slug: 'accounts', group: 'server', icon: Users, key: 'accounts' },
  { slug: 'log', group: 'server', icon: ScrollText, key: 'log' },
]

export const GROUPS: AreaGroup[] = ['account', 'server']

/** "About nexfolk": an area of every account, below the groups (its `group` only says who may open it). */
export const ABOUT_AREA: Area = { slug: 'about', group: 'account', icon: Info, key: 'about' }

/** The area of an address, the groups' and "About nexfolk". */
export function findArea(slug: AreaSlug): Area | undefined {
  return slug === ABOUT_AREA.slug ? ABOUT_AREA : AREAS.find((area) => area.slug === slug)
}

/** The addresses of the tabs before the areas: a saved link still leads to the place it meant. */
const FORMER: Record<string, AreaSlug> = { account: 'profile', server: 'general' }

/** The areas an account may open: the operator all, a member those of its own account. */
export function areasFor(role: Role | undefined): Area[] {
  return role === 'operator' ? AREAS : AREAS.filter((area) => area.group === 'account')
}

export function areaPath(slug: AreaSlug): string {
  return `/settings/${slug}`
}

/**
 * Where an address of the settings leads: the area itself, or the address to go to instead (an address of before, an
 * area the account may not open, which goes to the profile). The answer of a provider after linking (`?linked=`,
 * `?error=`) comes to `/settings` and belongs to Security, where the providers are.
 */
export function resolveArea(asked: string | undefined, role: Role | undefined, search: string): { area: AreaSlug } | { redirect: string } {
  const allowed = areasFor(role)
  if (asked === undefined) {
    const params = new URLSearchParams(search)
    if (params.has('linked') || params.has('error')) return { redirect: areaPath('security') + search }
    return { area: 'profile' }
  }
  if (asked === ABOUT_AREA.slug || allowed.some((area) => area.slug === asked)) return { area: asked as AreaSlug }
  const former = FORMER[asked]
  if (former && allowed.some((area) => area.slug === former)) return { redirect: areaPath(former) + search }
  return { redirect: '/settings' }
}
