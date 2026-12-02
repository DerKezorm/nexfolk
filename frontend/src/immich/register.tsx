/**
 * "Aus Immich" (module immich) docks onto the frame: its card in Einstellungen › Verbindungen, right after nexfolk's
 * own connections. The operator's card stands under Server › Verbindungen (`pages/settings/SettingsAreas.tsx`), "Aus
 * Immich" itself beside "Bild wählen" in the contact editor (`folk/ContactEditor.tsx`).
 */
import { CONNECTION_SECTIONS } from '../extensions'
import { ImmichAccountCard } from './Cards'

if (!CONNECTION_SECTIONS.some((section) => section.key === 'immich')) {
  const apps = CONNECTION_SECTIONS.findIndex((section) => section.key === 'folk-apps')
  const section = { key: 'immich', render: () => <ImmichAccountCard /> }
  if (apps === -1) CONNECTION_SECTIONS.push(section)
  else CONNECTION_SECTIONS.splice(apps + 1, 0, section)
}
