/**
 * The cards of the shared key module (`vendor/nexschluessel`, schluessel 1.1.0) in nexfolk's places (plan
 * "Einstellungen", E27): "API-Schlüssel" and "KI-Werkzeuge (MCP)" under Mein Konto › Verbindungen, "Schnittstellen"
 * under Server › Verbindungen (E67), "API-Schlüssel aller Konten" under Server › Konten. nexfolk's API keys read only and reach
 * every contact the account sees. With the module mcp (1.1.0, MCP plan decision 1) the card "KI-Werkzeuge (MCP)" lists
 * the programs connected by OAuth and the MCP keys made by hand (limited to address books where the account chooses),
 * each with "Rechte je Werkzeug" (`ToolRights`), and the requests waiting for the account's yes (`PendingRequests`);
 * "Schnittstellen" has the switch "MCP-Zugang" and below it the operator's settings of the module
 * (`McpOperatorSettings`). The modules bring words, order, kinds and sizes; nexfolk hands them its client, its words
 * for its things and tools and the reader's own time.
 */
import { useTranslation } from 'react-i18next'

import { api } from '../../api/client'
import { formatMoment } from '../../vendor/nexui'
import { useAuth } from '../../state/auth'
import { McpOperatorSettings, PendingRequests, ToolRights } from '../../vendor/nexmcp'
import { AllKeysCard as SharedAllKeys, ApiKeysCard as SharedApiKeys, InterfacesCard as SharedInterfaces, ToolsCard as SharedToolsCard } from '../../vendor/nexschluessel'
import type { KeyRequest } from '../../vendor/nexschluessel/schluessel'
import { mcpRequest, useMcpWords } from './mcpWords'

/** The description of the interface for programs (`GET /api/v1/docs`), as the link of nexnotes' cards. */
const DOCS = '/api/v1/docs'

const request: KeyRequest = <T,>(path: string, init: Parameters<KeyRequest>[1] = {}) => api<T>(path, init)

/** A moment in the one form of all nex apps (ui 1.1.2, E65), in the reader's own time. */
const when = (iso: string, language: string) => formatMoment(iso, language)

export function ApiKeysCard() {
  const { t, i18n } = useTranslation()
  const { me } = useAuth()
  return <SharedApiKeys request={request} things={t('settings.things')} thingsDative={t('settings.thingsDative')} docsHref={DOCS} operator={me?.role === 'operator'} language={i18n.language} when={when} />
}

/** "KI-Werkzeuge (MCP)": programs and MCP keys, their rights per tool, the requests waiting. */
export function ToolsCard() {
  const { i18n } = useTranslation()
  const words = useMcpWords()
  return (
    <SharedToolsCard
      request={request}
      words={words.keys}
      language={i18n.language}
      when={when}
      extra={(key) => <ToolRights request={mcpRequest} keyId={key.id} words={words.tools} language={i18n.language} />}
    >
      <PendingRequests request={mcpRequest} words={words.tools} language={i18n.language} when={when} viewHref={(entry) => `/mcp/requests/${entry.id}`} />
    </SharedToolsCard>
  )
}

export function InterfacesCard() {
  const { i18n } = useTranslation()
  const words = useMcpWords()
  return (
    <SharedInterfaces
      request={request}
      docsHref={DOCS}
      language={i18n.language}
      after={{ mcp: <McpOperatorSettings request={mcpRequest} words={words.tools} language={i18n.language} /> }}
    />
  )
}

export function AllKeysCard() {
  const { i18n } = useTranslation()
  return <SharedAllKeys request={request} language={i18n.language} when={when} />
}
