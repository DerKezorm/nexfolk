/**
 * Server › General (plan "Einstellungen", "Allgemein"), the cards nexfolk has, in their order: "Schnittstellen" (the
 * shared key module: the interface for members, `keyCards.tsx`) and "Sprachen" (the shared module sprachen: built in,
 * the operator's own as chips, the template, upload by code). nexfolk has no limits and no switches for every account
 * of its own (the frame's attachments, history, trash, link previews and share links do nothing in nexfolk), and no
 * browser notifications: so no "Grenzen", no "Funktionen für alle Konten", no "Web Push". Built only from the ui kit.
 */
import { useTranslation } from 'react-i18next'

import { clientFetch } from '../../api/client'
import { APP_NAME, ENGLISH, own } from '../../i18n'
import { LanguagesCard as SharedLanguages } from '../../vendor/nexsprachen'

/** The page makes the template from its English texts; after a change the language menus ask the server again. */
export function LanguagesCard() {
  const { i18n } = useTranslation()
  return <SharedLanguages app={APP_NAME} base="/api/locales" fetcher={clientFetch} template={ENGLISH} onChange={own.forget} language={i18n.language} />
}
