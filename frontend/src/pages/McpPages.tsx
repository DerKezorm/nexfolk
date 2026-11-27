/**
 * The pages of the AI tools (MCP, the shared module `vendor/nexmcp` 1.1.0): "Programm verbinden" at `/oauth/authorize`,
 * where a program that connects by OAuth asks the signed-in account (level, address books), and the page of one
 * request at `/mcp/requests/<id>`, where the account allows or declines what a program asked for. And the pages of
 * the connections with other nex apps (`vendor/nexverbinden` 0.1.1): the consent at `/connect/app`, where another nex
 * app asks to reach nexfolk, and `/connect/return`, where the browser comes back after a connection started here. All
 * only for a browser that is signed in (they come back here after signing in); the parts come from the modules, the
 * frame from nexfolk.
 */
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'

import { Logo } from '../components/Logo'
import { ThemeSwitcher } from '../components/ThemeSwitcher'
import { formatMoment } from '../vendor/nexui'
import { useTitle } from '../lib/title'
import { ConsentPage, RequestPage } from '../vendor/nexmcp'
import { ConsentPage as ConnectConsent, ReturnPage } from '../vendor/nexverbinden'
import { connectRequest, mcpRequest, useMcpWords } from './settings/mcpWords'

/** The frame of the pages before the app (as the sign-in pages): the logo, the theme, the module's card. */
function Frame({ title, children }: { title: string; children: ReactNode }) {
  useTitle(title)
  return (
    <div className="nn-scroll flex min-h-dvh flex-col overflow-y-auto">
      <header className="flex items-center justify-between px-5 py-4">
        <Logo withWordmark />
        <ThemeSwitcher />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-[6vh] pb-10">{children}</main>
    </div>
  )
}

export function McpConsentPage() {
  const { t, i18n } = useTranslation()
  const words = useMcpWords()
  return (
    <Frame title={t('mcp.consentTitle')}>
      <ConsentPage request={mcpRequest} areaWord={t('mcp.areas')} words={words.tools} language={i18n.language} />
    </Frame>
  )
}

// Since verbinden 0.1.8 (V48) the module's pages bring their own frame (the card in the middle of the window, as in
// every app); nexfolk adds only the title of the tab.
export function ConnectConsentPage() {
  const { t, i18n } = useTranslation()
  useTitle(t('mcp.connectTitle'))
  return <ConnectConsent app="nexfolk" request={connectRequest} areaWord={t('mcp.areas')} language={i18n.language} />
}

export function ConnectReturnPage() {
  const { t, i18n } = useTranslation()
  useTitle(t('mcp.connectTitle'))
  return <ReturnPage app="nexfolk" request={connectRequest} language={i18n.language} />
}

export function McpRequestPage() {
  const { t, i18n } = useTranslation()
  const { id = '' } = useParams()
  const words = useMcpWords()
  useTitle(t('mcp.requestTitle'))
  return (
    <div className="nn-scroll flex h-full flex-col overflow-y-auto px-4 py-6">
      <div className="mx-auto w-full max-w-2xl">
        <RequestPage request={mcpRequest} id={id} words={words.tools} language={i18n.language} when={(iso, language) => formatMoment(iso, language)} />
      </div>
    </div>
  )
}
