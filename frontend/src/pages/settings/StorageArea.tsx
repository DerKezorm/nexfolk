/**
 * Server › Storage and backups: the cards "Speicher" and "Sicherung" of the shared module sicherung
 * (`vendor/nexsicherung`, bauplaene/sicherung 1.0.1) over its routes (`/api/server/storage`). nexfolk hands it its
 * sentence of what a backup holds, the counts of an entry (contacts in their address books, photos) and what a
 * restore changes in the contacts (numbers for all, names only of contacts in the asking account's own books), and its
 * way of writing a moment (the reader's own time, as everywhere in nexfolk).
 */
import { useTranslation } from 'react-i18next'

import { tabId } from '../../api/client'
import { formatMoment } from '../../vendor/nexui'
import { useAuth } from '../../state/auth'
import { StorageArea as SharedStorageArea } from '../../vendor/nexsicherung/StorageArea'
import { makeSicherungApi, type Brief, type Entry } from '../../vendor/nexsicherung/sicherung'
import { languageOf } from '../../vendor/nexui'

/** nexfolk's own client for the module: every request names its tab (changes are refused without it). */
const api = makeSicherungApi((path, init) => {
  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/json')
  headers.set('X-Nexfolk-Client', tabId())
  return fetch(path, { ...init, headers })
}, '/api/server/storage')

const number = (value: unknown) => (typeof value === 'number' ? value : 0)
const names = (value: unknown) => (Array.isArray(value) ? value.map(String) : [])

export function StorageArea() {
  const { t, i18n } = useTranslation()
  const { me } = useAuth()
  const holds = (facts: Record<string, unknown>) => {
    const contacts = t('server.countContacts', { count: number(facts.contacts) })
    return number(facts.books) ? t('server.countContactsInBooks', { contacts, books: t('server.countBooks', { count: number(facts.books) }) }) : contacts
  }
  const facts = (entry: Entry) =>
    entry.facts && ('contacts' in entry.facts || 'files' in entry.facts)
      ? t('server.backupContent', { contacts: holds(entry.facts), files: t('server.countFiles', { count: number(entry.facts.files) }) })
      : null
  const details = (brief: Brief) => {
    const found = brief.details ?? {}
    const kinds = (['add', 'change', 'remove'] as const).filter((kind) => names(found[`contacts_${kind}_names`]).length > 0)
    return (
      <div className="flex flex-col gap-1" data-testid="restore-contacts">
        <p className="m-0">
          {t('server.restoreChanges', {
            add: t('server.countFiles', { count: number(found.would_add) }),
            change: t('server.countFiles', { count: number(found.would_change) }),
            remove: t('server.countFiles', { count: number(found.would_remove) }),
          })}
        </p>
        <p className="m-0">{t('server.restoreContacts', { add: number(found.contacts_add), change: number(found.contacts_change), remove: number(found.contacts_remove) })}</p>
        {kinds.map((kind) => (
          <p key={kind} className="m-0 text-xs">
            {t(`server.restoreNames.${kind}`, { names: names(found[`contacts_${kind}_names`]).map((name) => name || t('server.unnamed')).join(', ') })}
          </p>
        ))}
        {kinds.length > 0 && <p className="m-0 text-xs">{t('server.restoreNames.own')}</p>}
      </div>
    )
  }
  return (
    <SharedStorageArea
      app="nexfolk"
      things={t('settings.things')}
      holds={t('server.backupHolds')}
      api={api}
      password={me?.sign_in === 'password'}
      facts={facts}
      details={details}
      language={languageOf(i18n.language)}
      when={(iso, language) => formatMoment(iso, language)}
    />
  )
}
