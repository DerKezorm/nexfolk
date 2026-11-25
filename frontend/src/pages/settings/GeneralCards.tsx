/**
 * Server › General (plan "Einstellungen", "Allgemein"), the cards nexfolk has, in their order: "Schnittstellen" (the
 * shared key module: the interface for members, `keyCards.tsx`) and "Sprachen" (built in, the operator's own as chips,
 * the template, upload by code). nexfolk has no limits and no switches for every account of its own (the frame's
 * attachments, history, trash, link previews and share links do nothing in nexfolk), and no browser notifications:
 * so no "Grenzen", no "Funktionen für alle Konten", no "Web Push". Built only from the ui kit.
 */
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api, type ExtraLocale } from '../../api/client'
import { byName, forgetAddedLanguages, templateFile } from '../../i18n'
import { Button, Buttons, Card, Chip, Field } from '../../vendor/nexui'
import { saveAsFile, useAction } from './actions'
import { Outcome } from './Outcome'

export function LanguagesCard() {
  const { t } = useTranslation()
  const [list, setList] = useState<ExtraLocale[]>([])
  const [code, setCode] = useState('')
  const action = useAction()
  const load = useCallback(() => {
    api<ExtraLocale[]>('/api/locales').then((rows) => setList(rows.sort(byName)), () => undefined)
  }, [])
  useEffect(load, [load])
  const upload = (chosen: File) =>
    void action.run(async () => {
      await api(`/api/locales/${encodeURIComponent(code)}`, { method: 'PUT', raw: chosen })
      forgetAddedLanguages()
      load()
    }, t('server.languageAdded'))
  return (
    <Card id="languages" icon="Globe" title={t('server.languages')} subtitle={t('server.languagesHint')}>
      <div className="flex flex-wrap gap-2" data-testid="languages-list">
        <Chip>{`Deutsch · ${t('server.builtIn')}`}</Chip>
        <Chip>{`English · ${t('server.builtIn')}`}</Chip>
        {list.map((entry) => (
          <Chip
            key={entry.code}
            name={entry.name}
            disabled={action.busy}
            testId={`language-${entry.code}`}
            onRemove={() =>
              void action.run(async () => {
                await api(`/api/locales/${entry.code}`, { method: 'DELETE' })
                forgetAddedLanguages()
                load()
              })
            }
          >
            {`${entry.name} (${entry.code}) · ${t('server.texts', { count: entry.keys })}`}
          </Chip>
        ))}
      </div>
      <Buttons>
        <Button kind="secondary" icon="Download" onClick={() => saveAsFile('nexfolk-language-template.json', templateFile())} testId="language-template">
          {t('server.template')}
        </Button>
      </Buttons>
      <Field
        label={t('server.languageCode')}
        value={code}
        onChange={(event) => setCode(event.target.value.trim())}
        placeholder="nl"
        data-testid="language-code"
        action={
          <Button kind="secondary" icon="Upload" disabled={!code} busy={action.busy} accept="application/json,.json" onFile={upload} testId="language-upload">
            {t('server.upload')}
          </Button>
        }
      />
      <Outcome problem={action.problem} done={action.done} />
    </Card>
  )
}
