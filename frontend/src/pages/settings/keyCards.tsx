/**
 * The cards of the shared key module (`vendor/nexschluessel`, schluessel 1.0.0) in nexfolk's places (plan
 * "Einstellungen", E27): "API-Schlüssel" under Mein Konto › Verbindungen, "Schnittstellen" under Server › Allgemein,
 * "API-Schlüssel aller Konten" under Server › Konten. nexfolk's keys read only and reach every contact the account sees;
 * nexfolk has no MCP endpoint, so there is no card "KI-Werkzeuge (MCP)" and no MCP switch. The module brings words,
 * order, kinds and sizes; nexfolk hands it its client, its word for its things and the reader's own time.
 */
import { useTranslation } from 'react-i18next'

import { api } from '../../api/client'
import { moment } from '../../lib/time'
import { useAuth } from '../../state/auth'
import { AllKeysCard as SharedAllKeys, ApiKeysCard as SharedApiKeys, InterfacesCard as SharedInterfaces } from '../../vendor/nexschluessel'
import type { KeyRequest } from '../../vendor/nexschluessel/schluessel'

/** The description of the interface for programs (`GET /api/v1/docs`), as the link of nexnotes' cards. */
const DOCS = '/api/v1/docs'

const request: KeyRequest = <T,>(path: string, init: Parameters<KeyRequest>[1] = {}) => api<T>(path, init)

/** A moment in the reader's own time, as everywhere in nexfolk. */
const when = (iso: string, language: string) => moment(iso, language)

export function ApiKeysCard() {
  const { t, i18n } = useTranslation()
  const { me } = useAuth()
  return <SharedApiKeys request={request} things={t('settings.things')} thingsDative={t('settings.thingsDative')} docsHref={DOCS} operator={me?.role === 'operator'} language={i18n.language} when={when} />
}

export function InterfacesCard() {
  const { i18n } = useTranslation()
  return <SharedInterfaces request={request} docsHref={DOCS} language={i18n.language} />
}

export function AllKeysCard() {
  const { i18n } = useTranslation()
  return <SharedAllKeys request={request} language={i18n.language} when={when} />
}
