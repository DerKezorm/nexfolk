/**
 * The context menu of contacts (N1), opened with a right click on a row of the list or the table, at the mouse. On a
 * row that is part of the selection it acts on the whole selection, else on that contact alone (the page decides and
 * hands over the ids). The entries as in the other nex apps; what the account may not do is left out or greyed.
 */
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { Menu } from '../components/Menu'
import { bestaetigen, etikettWahl, verschiebenDialog } from './dialogs'
import { notiz } from './host'
import { exportieren, mailAdressen, mailtoVon, schreibbar } from './mehrere'
import { anzeigeName, buch, kontakt, loeschen, quellName, S, schreibbareBuecher, vorname, welcherBleibt, zusammenfuehren } from './store'

/** Where the menu stands: the point of the right click. */
export type MenuWo = { x: number; y: number }

/** Which entries the menu offers (`zeigen`) and which of them work (`geht`) for `ids`. */
export function menuPunkte(ids: readonly string[]) {
  const ks = ids.map(kontakt).filter((k) => k !== undefined)
  const darf = ks.filter(schreibbar)
  const offline = S.probe.offline
  return {
    oeffnen: ks.length === 1,
    bearbeiten: ks.length === 1 ? { geht: darf.length === 1 && !offline } : null,
    mail: { geht: mailAdressen(ids).length > 0 },
    kopieren: { geht: !offline && schreibbareBuecher().length > 0 },
    verschieben: darf.length > 0 ? { geht: !offline } : null,
    zusammen: ks.length === 2 ? { geht: darf.length > 0 && !offline } : null,
    loeschen: darf.length > 0 ? { geht: !offline } : null,
  }
}

export function KontaktMenu({ wo, ids, hier, zu, fertig }: { wo: MenuWo; ids: string[]; hier: string; zu: () => void; fertig: () => void }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const ks = ids.map(kontakt).filter((k) => k !== undefined)
  const p = menuPunkte(ids)
  const erst = (tun: () => void) => () => {
    zu()
    tun()
  }
  const name = ks.length === 1 ? anzeigeName(ks[0]) : t('folk.menu.several', { count: ks.length })
  const einzig = ks.length === 1 ? ks[0] : undefined
  const b = einzig ? buch(einzig.buch) : undefined

  const zusammen = () => {
    const [x, y] = ks
    const bleibt = welcherBleibt(x, y)
    const geht = bleibt === x ? y : x
    bestaetigen({
      titel: t('folk.menu.mergeTitle', { keep: anzeigeName(bleibt), drop: anzeigeName(geht) }),
      text: t('folk.menu.mergeText', { book: buch(bleibt.buch)?.name ?? '' }),
      ja: t('folk.menu.mergeYes'),
      beiJa: async () => {
        const k = await zusammenfuehren({ a: x.id, b: y.id })
        if (!k) return
        fertig()
        notiz(t('folk.menu.merged', { name: anzeigeName(k) }))
        navigate(`${hier}?k=${encodeURIComponent(k.id)}`)
      },
    })
  }

  const weg = () =>
    bestaetigen({
      titel: einzig ? t('folk.menu.deleteOne', { name: anzeigeName(einzig) }) : t('folk.list.select.deleteTitle', { count: ks.length }),
      // One contact is told of as the contact page tells it ("Der Kontakt verschwindet aus „Familie“ …"), not as many.
      text: einzig && b
        ? t(b.freigaben.length ? 'folk.view.menu.deleteTextShared' : 'folk.view.menu.deleteText', { book: b.name })
        : t('folk.list.select.deleteText'),
      ja: t('folk.list.select.deleteYes'),
      gefahr: true,
      beiJa: async () => {
        if (!(await loeschen([...ids]))) return
        fertig()
        notiz(t('folk.list.select.deleted'))
      },
    })

  return (
    <Menu anchor={wo} onClose={zu} label={name} align="start" testId="contact-menu">
      {p.oeffnen && einzig && (
        <button type="button" role="menuitem" className="nn-menu-item" onClick={erst(() => navigate(`${hier}?k=${encodeURIComponent(einzig.id)}`))}>{t('folk.menu.open')}</button>
      )}
      {p.bearbeiten && einzig && (
        <button type="button" role="menuitem" className="nn-menu-item" disabled={!p.bearbeiten.geht} onClick={erst(() => navigate(`${hier}?k=${encodeURIComponent(einzig.id)}&bearbeiten=1`))}>{t('folk.menu.edit')}</button>
      )}
      <button type="button" role="menuitem" className="nn-menu-item" disabled={!p.mail.geht} onClick={erst(() => window.location.assign(mailtoVon(ids)))}>{t('folk.menu.mail')}</button>
      <div className="my-1 h-px bg-ink-700" />
      <button type="button" role="menuitem" className="nn-menu-item" disabled={!p.kopieren.geht} onClick={erst(() => verschiebenDialog([...ids], fertig, 'kopieren'))}>{t('folk.menu.copy')}</button>
      {p.verschieben && (
        <button type="button" role="menuitem" className="nn-menu-item" disabled={!p.verschieben.geht} onClick={erst(() => verschiebenDialog([...ids], fertig, 'verschieben'))}>{t('folk.menu.move')}</button>
      )}
      <button type="button" role="menuitem" className="nn-menu-item" onClick={erst(() => etikettWahl([...ids]))}>{t('folk.menu.labels')}</button>
      {p.zusammen && (
        <button type="button" role="menuitem" className="nn-menu-item" disabled={!p.zusammen.geht} onClick={erst(zusammen)}>{t('folk.menu.merge')}</button>
      )}
      <button type="button" role="menuitem" className="nn-menu-item" onClick={erst(() => void exportieren(ids))}>{t('folk.menu.export')}</button>
      {p.loeschen && (
        <>
          <div className="my-1 h-px bg-ink-700" />
          <button type="button" role="menuitem" className="nn-menu-item text-bad-500" disabled={!p.loeschen.geht} onClick={erst(weg)}>{t('folk.menu.delete')}</button>
        </>
      )}
      {!p.verschieben && (
        <p className="px-2.5 py-1 text-xs text-mist-500">
          {einzig && b?.mitlesen ? t('folk.menu.readAlong', { source: quellName(b) }) : einzig && b ? t('folk.menu.readOnly', { name: vorname(b.besitzer) }) : t('folk.menu.allReadOnly')}
        </p>
      )}
    </Menu>
  )
}
