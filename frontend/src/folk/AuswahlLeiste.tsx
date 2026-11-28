/**
 * The bar of "Auswählen" under the list's head (Befund 5, N5, N6): select all, how many, and what to do with them:
 * move, labels, edit together, print address labels, save as vCard, delete. It only ever gets the ticked contacts
 * the list shows (`auswahl.ts`), so nothing acts on a contact that left the view. On a phone it is the way to what
 * the context menu offers on a computer.
 */
import { useTranslation } from 'react-i18next'

import { Check } from '../components/Check'
import { bestaetigen, etikettenDruck, etikettWahl } from './dialogs'
import { notiz } from './host'
import { inListe } from './listenAktionen'
import { massenDialog } from './MassenDialog'
import { exportieren } from './mehrere'
import { loeschen, S } from './store'

const KNOPF = 'nn-btn nn-btn-ghost h-8 px-3 text-[13px]'

export function AuswahlLeiste({ auswahl, alle, setAuswahl }: { auswahl: string[]; alle: string[]; setAuswahl: (ids: string[] | null) => void }) {
  const { t } = useTranslation()
  const n = auswahl.length
  const fertig = () => setAuswahl(null)
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5" data-testid="selection-bar">
      <label className="mr-auto flex items-center gap-2 text-[13px] text-mist-300">
        <Check checked={n === alle.length && n > 0} onChange={(an) => setAuswahl(an ? [...alle] : [])} aria-label={t('folk.list.select.all')} />
        <span data-testid="selection-count">{t('folk.list.select.count', { count: n })}</span>
      </label>
      <button type="button" className={KNOPF} disabled={!n || S.probe.offline} onClick={() => inListe(auswahl, fertig, 'verschieben')}>{t('folk.list.select.move')}</button>
      <button type="button" className={KNOPF} disabled={!n} onClick={() => etikettWahl(auswahl)}>{t('folk.list.select.labels')}</button>
      <button type="button" className={KNOPF} disabled={!n || S.probe.offline} onClick={() => massenDialog(auswahl)}>{t('folk.list.select.edit')}</button>
      <button type="button" className={KNOPF} disabled={!n || S.probe.offline} onClick={() => etikettenDruck({ art: 'auswahl', ids: auswahl })}>{t('folk.print.selectionButton')}</button>
      <button type="button" className={KNOPF} disabled={!n} onClick={() => void exportieren(auswahl)}>{t('folk.list.select.export')}</button>
      <button
        type="button"
        className={KNOPF + ' text-bad-500'}
        disabled={!n || S.probe.offline}
        onClick={() =>
          bestaetigen({
            titel: t('folk.list.select.deleteTitle', { count: n }),
            text: t('folk.list.select.deleteText'),
            ja: t('folk.list.select.deleteYes'),
            gefahr: true,
            beiJa: () => {
              void loeschen(auswahl)
              fertig()
              notiz(t('folk.list.select.deleted'))
            },
          })
        }
      >
        {t('folk.list.select.delete')}
      </button>
    </div>
  )
}
