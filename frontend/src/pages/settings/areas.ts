/**
 * The areas of the settings, each with its own address (`/settings/<slug>`, plan "Einstellungen"): "Mein Konto" for
 * every account (Profile, Security, Appearance, then nexfolk's own areas in its order: Address books and accounts,
 * Sharing, On iPhone and more, Take along and move; then Notifications, Connections), "Server" for the operator only
 * (General, Connections, Sign-in, Mail, Storage and backups, then nexfolk's own Set up Google, Accounts, Log), and "Über nexfolk"
 * (`/settings/about`) for everyone, set apart at the end. Titles and lines of the shared areas come from the ui kit
 * (`areaText`); nexfolk's own keep theirs. `/settings` alone is the list on a phone and the profile beside it on a
 * wider page; the addresses of before lead to their area (the tabs `account` and `server`, `reminders`, which is
 * Notifications now). Server › Connections (`server-connections`, plan E67, ui 1.2.1) holds "Andere nex-Apps" and
 * "Schnittstellen", which stood under General before: `/settings/general#nex-apps` and `#interfaces` lead there.
 */
import { ArrowLeftRight, BookUser, Cloud, Share2 } from 'lucide-react'

import type { GeneralPart, IconLike } from '../../vendor/nexui'
import type { Me } from '../../api/client'

type Role = Me['role']

/** The cards of Server › General, in their order (`SettingsAreas.tsx`); its line names only these (ui 1.1.3, U-3).
 * nexfolk has no limits, no features for all accounts and no web push there; "Schnittstellen" and "Andere nex-Apps"
 * stand under Server › Connections since E67. */
export const GENERAL_PARTS: readonly GeneralPart[] = ['languages']

export type AreaSlug =
  | 'profile' | 'security' | 'appearance' | 'books' | 'shares' | 'devices' | 'move' | 'notifications' | 'connections'
  | 'general' | 'server-connections' | 'sign-in' | 'mail' | 'storage' | 'google' | 'accounts' | 'log' | 'about'
export type AreaGroup = 'account' | 'server'

/** `own`: an area of nexfolk alone, its title and line under `settings.areas.<slug>` of nexfolk's words. */
export type Area = { slug: AreaSlug; group: AreaGroup; icon: IconLike; own?: boolean }

/** In the order of the navigation (plan "Einstellungen", "Reihenfolge Mein Konto" and "Reihenfolge Server"). */
export const AREAS: Area[] = [
  { slug: 'profile', group: 'account', icon: 'UserRound' },
  { slug: 'security', group: 'account', icon: 'ShieldCheck' },
  { slug: 'appearance', group: 'account', icon: 'Palette' },
  { slug: 'books', group: 'account', icon: BookUser, own: true },
  { slug: 'shares', group: 'account', icon: Share2, own: true },
  { slug: 'devices', group: 'account', icon: 'Smartphone', own: true },
  { slug: 'move', group: 'account', icon: ArrowLeftRight, own: true },
  { slug: 'notifications', group: 'account', icon: 'Bell' },
  { slug: 'connections', group: 'account', icon: 'Plug' },
  { slug: 'general', group: 'server', icon: 'SlidersHorizontal' },
  { slug: 'server-connections', group: 'server', icon: 'Plug' },
  { slug: 'sign-in', group: 'server', icon: 'KeyRound' },
  { slug: 'mail', group: 'server', icon: 'Mail' },
  { slug: 'storage', group: 'server', icon: 'HardDrive' },
  { slug: 'google', group: 'server', icon: Cloud, own: true },
  { slug: 'accounts', group: 'server', icon: 'Users' },
  { slug: 'log', group: 'server', icon: 'ScrollText' },
]

export const GROUPS: AreaGroup[] = ['account', 'server']

/** "Über nexfolk": an area of every account, below the groups (its `group` only says who may open it). */
export const ABOUT_AREA: Area = { slug: 'about', group: 'account', icon: 'Info' }

/** The area of an address, the groups' and "Über nexfolk". */
export function findArea(slug: AreaSlug): Area | undefined {
  return slug === ABOUT_AREA.slug ? ABOUT_AREA : AREAS.find((area) => area.slug === slug)
}

/** The addresses of before: a saved link still leads to the place it meant. "Erinnerungen" is "Benachrichtigungen"
 * since the plan "Einstellungen" (E1). */
const FORMER: Record<string, AreaSlug> = { account: 'profile', server: 'general', reminders: 'notifications' }

/** The cards that left Server › General for Server › Connections (E67), by their anchor. */
const MOVED_FROM_GENERAL = new Set(['#nex-apps', '#interfaces'])

/** The areas an account may open: the operator all, a member those of its own account. */
export function areasFor(role: Role | undefined): Area[] {
  return role === 'operator' ? AREAS : AREAS.filter((area) => area.group === 'account')
}

export function areaPath(slug: AreaSlug): string {
  return `/settings/${slug}`
}

/**
 * Where an address of the settings leads: the area itself, or the address to go to instead (an address of before, an
 * area the account may not open, which goes to the settings' start). `/settings` alone shows the profile (and on a
 * phone the list). The answer of a provider after linking (`?linked=`, `?error=`) comes to `/settings` and belongs to
 * Security, where the providers are.
 */
export function resolveArea(asked: string | undefined, role: Role | undefined, search: string, hash = ''): { area: AreaSlug } | { redirect: string } {
  const allowed = areasFor(role)
  // E67: a link to a card that moved (the cards' "Einrichten" of before, saved links) lands at its new place.
  if (asked === 'general' && MOVED_FROM_GENERAL.has(hash) && allowed.some((area) => area.slug === 'server-connections')) {
    return { redirect: areaPath('server-connections') + search + hash }
  }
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
