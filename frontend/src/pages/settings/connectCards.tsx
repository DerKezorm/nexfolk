/**
 * The parts of the shared module verbinden (`vendor/nexverbinden`, 0.1.1) in nexfolk's places: the cards of the other
 * nex apps under Mein Konto › Verbindungen (Platz 3: nextime, nexmail, nexdiary, in the catalog's order; nexfolk is the
 * host, they read birthdays and contacts here, nexmail also changes contacts), the operator's card "Andere nex-Apps"
 * under Server › Allgemein (switch and addresses), and the pages `/connect/app` (consent) and `/connect/return`.
 * nexfolk's older ways (the birthday calendar's address for nextime, the device password for nexmail) stand inside the
 * card of the same partner (V23): open while connected, under "Von Hand verbinden" before.
 *
 * TODO verbinden 0.1.1: the module's `ConnectionsArea` sets its cards 12 px apart (`gap-3`), the kit's list of cards
 * 24 px (`gap-6`, as every other card of the settings). Until the module has it, nexfolk lists the module's
 * `ConnectionCard`s itself, exactly as `ConnectionsArea` does, with the kit's spacing (einst-fragen/nexfolk-module.md).
 * TODO verbinden 0.1.1: `ConnectionCard` shows `children` only while connected; V23 wants them open in any state, so
 * until then the same part is also the card's `manual`.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { NexmailCarddavPart, NextimeFeedPart } from '../../folk/settings'
import { moment } from '../../lib/time'
import { Notice } from '../../vendor/nexui'
import {
  ConnectionCard,
  ConnectionsOperatorCard as SharedOperator,
  refusalText,
  useVerbindenTexts,
  VERBINDEN_BASE,
  type PartnerView,
} from '../../vendor/nexverbinden'
import { connectRequest } from './mcpWords'

/** nexfolk's own parts per partner (V23): the older way of each pair. */
const OWN: Record<string, () => ReactNode> = {
  nextime: () => <NextimeFeedPart />,
  nexmail: () => <NexmailCarddavPart />,
}

export function ConnectionsArea() {
  const { t, i18n } = useTranslation()
  const { texts } = useVerbindenTexts(i18n.language)
  const [views, setViews] = useState<PartnerView[] | null>(null)
  const [problem, setProblem] = useState<string>()

  useEffect(() => {
    let live = true
    connectRequest<PartnerView[]>(`${VERBINDEN_BASE}/partners`).then(
      (found) => {
        if (live) setViews(found)
      },
      (failure: unknown) => {
        if (live) setProblem(refusalText(texts, failure, 'nexfolk'))
      },
    )
    return () => {
      live = false
    }
  }, [texts])

  if (problem) {
    return (
      <div data-testid="connections-area">
        <Notice tone="danger">{problem}</Notice>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-6" data-testid="connections-area">
      {(views ?? []).map((view) => (
        <ConnectionCard
          key={view.partner}
          app="nexfolk"
          view={view}
          request={connectRequest}
          areaWord={t('mcp.areas')}
          language={i18n.language}
          when={(iso, language) => moment(iso, language)}
          onChange={(changed) => setViews((all) => (all ?? []).map((one) => (one.partner === changed.partner ? changed : one)))}
          manual={OWN[view.partner]?.()}
        >
          {OWN[view.partner]?.()}
        </ConnectionCard>
      ))}
    </div>
  )
}

export function ConnectionsOperatorCard() {
  const { i18n } = useTranslation()
  return <SharedOperator app="nexfolk" request={connectRequest} language={i18n.language} />
}
