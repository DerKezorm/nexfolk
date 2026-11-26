/**
 * The pages of the AI tools (MCP, the shared module `vendor/nexmcp` 1.1.0): "Programm verbinden" at `/oauth/authorize`,
 * where a program that connects by OAuth asks the signed-in account (level, address books), and the page of one
 * request at `/mcp/requests/<id>`, where the account allows or declines what a program asked for. Both only for a
 * browser that is signed in (the consent page comes back here after signing in); the parts come from the module, the
 * frame from nexfolk.
 */
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'

import { Logo } from '../components/Logo'
import { ThemeSwitcher } from '../components/ThemeSwitcher'
import { moment } from '../lib/time'
import { useTitle } from '../lib/title'
import { ConsentPage, RequestPage } from '../vendor/nexmcp'
import { mcpRequest, useMcpWords } from './settings/mcpWords'

export function McpConsentPage() {
  const { t, i18n } = useTranslation()
  const words = useMcpWords()
  useTitle(t('mcp.consentTitle'))
  return (
    <div className="nn-scroll flex min-h-dvh flex-col overflow-y-auto">
      <header className="flex items-center justify-between px-5 py-4">
        <Logo withWordmark />
        <ThemeSwitcher />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-[6vh] pb-10">
        <ConsentPage request={mcpRequest} areaWord={t('mcp.areas')} words={words.tools} language={i18n.language} />
      </main>
    </div>
  )
}

export function McpRequestPage() {
  const { t, i18n } = useTranslation()
  const { id = '' } = useParams()
  const words = useMcpWords()
  useTitle(t('mcp.requestTitle'))
  return (
    <div className="nn-scroll flex h-full flex-col overflow-y-auto px-4 py-6">
      <div className="mx-auto w-full max-w-2xl">
        <RequestPage request={mcpRequest} id={id} words={words.tools} language={i18n.language} when={(iso, language) => moment(iso, language)} />
      </div>
    </div>
  )
}
