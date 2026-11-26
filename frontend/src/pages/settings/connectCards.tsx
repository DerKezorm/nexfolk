/**
 * The parts of the shared module verbinden (`vendor/nexverbinden`, 0.1.4) in nexfolk's places: the cards of the other
 * nex apps under Mein Konto › Verbindungen (Platz 3: nextime, nexmail, nexdiary, in the catalog's order, with the
 * partners' marks from the module; nexfolk is the host, they read birthdays and contacts here, nexmail also changes
 * contacts), the operator's card "Andere nex-Apps" under Server › Allgemein (switch, own network, addresses), and the pages
 * `/connect/app` (consent) and `/connect/return`. nexfolk's older ways (the birthday calendar's address for nextime,
 * the device password for nexmail) stand open inside the card of the same partner in every state (V23).
 */
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { NexmailCarddavPart, NextimeFeedPart } from '../../folk/settings'
import { formatMoment } from '../../vendor/nexui'
import { ConnectionsArea as SharedArea, ConnectionsOperatorCard as SharedOperator } from '../../vendor/nexverbinden'
import { connectRequest } from './mcpWords'

/** nexfolk's own parts per partner (V23): the older way of each pair. */
const OWN: Record<string, () => ReactNode> = {
  nextime: () => <NextimeFeedPart />,
  nexmail: () => <NexmailCarddavPart />,
}

export function ConnectionsArea() {
  const { t, i18n } = useTranslation()
  return (
    <SharedArea
      app="nexfolk"
      request={connectRequest}
      areaWord={t('mcp.areas')}
      language={i18n.language}
      when={(iso, language) => formatMoment(iso, language)}
      extra={(view) => OWN[view.partner]?.()}
    />
  )
}

export function ConnectionsOperatorCard() {
  const { i18n } = useTranslation()
  return <SharedOperator app="nexfolk" request={connectRequest} language={i18n.language} />
}
