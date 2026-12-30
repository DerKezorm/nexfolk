/**
 * In den anderen Apps (verbinden 0.1.13, V49 to V53): what the connected nex apps have about the contact looked at,
 * asked when the contact is opened (`GET /api/contacts/<id>/elsewhere`, which only asks apps the account is connected
 * with and keeps the answers a short while). One line per app: nextime the next event, nextasks an open task, nexmail
 * how many mails and when the last came, nexpaper the documents; each opens the place in the other app. Nothing shows
 * while it asks, and nothing when no app has anything.
 */
import i18n from 'i18next'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api } from '../api/client'
import { useTheme } from '../lib/useTheme'
import { markOf } from '../vendor/nexverbinden'

export type Mention = { title: string; at: string }
export type Elsewhere = { app: string; purpose: string; count: number; next: Mention | null; last: Mention | null; open: string | null }
export type Line = { text: string; more: string; right: string }

/** The answers of the connected apps about one contact; `null` while asking (or when asking failed). */
export function useElsewhere(contactId: string): Elsewhere[] | null {
  const [found, setFound] = useState<{ id: string; apps: Elsewhere[] } | null>(null)
  useEffect(() => {
    let current = true
    api<{ apps: Elsewhere[] }>(`/api/contacts/${encodeURIComponent(contactId)}/elsewhere`)
      .then((answer) => {
        if (current) setFound({ id: contactId, apps: answer.apps })
      })
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [contactId])
  return found?.id === contactId ? found.apps : null
}

/** A day of an answer (an ISO date or moment) as the local day it falls on. */
function dayOf(at: string): Date {
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(at)
  const day = plain ? new Date(Number(plain[1]), Number(plain[2]) - 1, Number(plain[3])) : new Date(at)
  day.setHours(0, 0, 0, 0)
  return day
}

/** "25. Dez." in the set language, with the year where it is not this year's. */
function shortDay(at: string, today: Date): string {
  const day = dayOf(at)
  const locale = i18n.language.startsWith('de') ? 'de-DE' : i18n.language.startsWith('fr') ? 'fr-FR' : 'en-GB'
  const year = day.getFullYear() !== today.getFullYear() ? { year: 'numeric' as const } : {}
  return day.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...year })
}

/** "heute", "morgen", "in 31 Tagen", "vor 3 Tagen". */
function distance(at: string, today: Date): string {
  const start = new Date(today)
  start.setHours(0, 0, 0, 0)
  const days = Math.round((dayOf(at).getTime() - start.getTime()) / 86_400_000)
  if (days === 0) return i18n.t('folk.view.soon.today')
  if (days === 1) return i18n.t('folk.view.soon.tomorrow')
  if (days < 0) return i18n.t('folk.view.apps.daysAgo', { count: -days })
  return i18n.t('folk.view.soon.inDays', { count: days })
}

/** What one line says: the main text, the small one below it (after the app's name), the link on the right. */
export function lineOf(found: Elsewhere, today: Date = new Date()): Line {
  const t = (key: string, options?: Record<string, unknown>) => i18n.t(`folk.view.apps.${key}`, options)
  const open = t('open')
  const lastOn = found.last ? t('lastOn', { day: shortDay(found.last.at, today) }) : ''
  const others = found.count > 1 ? t('others', { count: found.count - 1 }) : ''
  switch (found.purpose) {
    case 'events.about':
      if (found.next) {
        return { text: found.next.title || t('events', { count: found.count }), more: [shortDay(found.next.at, today), others].filter(Boolean).join(' · '), right: distance(found.next.at, today) }
      }
      return { text: t('events', { count: found.count }), more: lastOn, right: open }
    case 'tasks.about':
      return {
        text: found.next?.title || t('tasks', { count: found.count }),
        more: found.next?.title ? (others || t('openTask')) : '',
        right: found.next?.at ? t('due', { day: shortDay(found.next.at, today) }) : open,
      }
    case 'mails.about':
      return { text: t('mails', { count: found.count }), more: lastOn, right: open }
    case 'documents.about':
      return {
        text: t('documents', { count: found.count }),
        more: found.last ? (found.last.title ? t('lastDocument', { title: found.last.title, day: shortDay(found.last.at, today) }) : lastOn) : '',
        right: open,
      }
    default:
      return { text: t('found', { count: found.count }), more: '', right: open }
  }
}

/** Only an address of the web opens (the server puts the other app's address in front of its path). */
const webAddress = (open: string | null) => (open && /^https?:\/\//i.test(open) ? open : null)

export function ElsewhereLines({ apps }: { apps: Elsewhere[] }) {
  const { t } = useTranslation()
  const dark = useTheme() === 'dark'
  return (
    <>
      {apps.map((found) => {
        const line = lineOf(found)
        const href = webAddress(found.open)
        const mark = markOf(found.app, dark)
        return (
          <div key={found.app} className="flex items-center gap-2.5 border-t border-ink-700/60 px-4 py-2 text-sm first-of-type:border-t-0" data-testid={`elsewhere-${found.app}`}>
            {mark ? <img src={mark} alt="" className="h-6 w-6 shrink-0 rounded-md" /> : <span className="h-6 w-6 shrink-0 rounded-md bg-ink-700" aria-hidden />}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-mist-100">{line.text}</span>
              <span className="block truncate text-xs text-mist-500">{[found.app, line.more].filter(Boolean).join(' · ')}</span>
            </span>
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer" className="nn-btn-quiet shrink-0 text-[13px]" title={t('folk.view.apps.openIn', { app: found.app })}>
                {line.right}
              </a>
            ) : (
              <span className="shrink-0 text-[13px] text-mist-500">{line.right}</span>
            )}
          </div>
        )
      })}
    </>
  )
}
