/**
 * The cards of the module immich in nexfolk's settings: "Immich" under Mein Konto › Verbindungen (after nexfolk's own
 * connections) and under Server › Verbindungen (beside "Andere nex-Apps"). A change of the person's card reaches the
 * contact editor at once ("Aus Immich" appears or goes).
 */
import { useTranslation } from 'react-i18next'

import { useMe } from '../state/auth'
import { ImmichCard, ImmichOperatorCard } from '../vendor/neximmich'
import { immichRequest, keepImmich } from './api'

export function ImmichAccountCard() {
  const { t, i18n } = useTranslation()
  const operator = useMe()?.role === 'operator'
  // nexfolk takes photos for its contacts, no videos, nothing attached: its own words in the card (immich 0.1.2).
  return (
    <ImmichCard
      app="nexfolk"
      subtitle={t('folk.settings.immich.subtitle')}
      how={t('folk.settings.immich.how')}
      request={immichRequest}
      language={i18n.language}
      operator={operator}
      onChange={keepImmich}
    />
  )
}

export function ImmichServerCard() {
  const { i18n } = useTranslation()
  return <ImmichOperatorCard request={immichRequest} language={i18n.language} />
}
