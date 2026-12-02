/**
 * An address book in the sidebar: its row (a link to its contacts), its menu from the "…" button or a right click (at
 * the mouse, as nexnotes' folders), and contacts dragged from the list dropped on it (N3: asked whether to copy or
 * move them, `kopierenOderVerschieben`).
 */
import { MoreHorizontal } from 'lucide-react'
import i18n from 'i18next'
import { useState, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { NavLink, useNavigate } from 'react-router-dom'

import { Menu, type MenuAnchor } from '../components/Menu'
import { useShareTexts } from '../vendor/nexteilen'
import type { Buch } from './data'
import { bestaetigen, buchDialog, etikettenDruck, kopierenOderVerschieben, teilenDialog } from './dialogs'
import { notiz } from './host'
import { sichern as vcardSichern } from './quellen'
import { abgleichen, buchLoeschen, filterPfad, verlassen as buchVerlassen, quellName, recht, S, vorname, zaehle } from './store'
import { BuchMark, BuchZusatz } from './ui'
import { KONTAKTE_TYP, zeileKlasse } from './zeile'

export function Zahl({ n, hervor = false }: { n: number; hervor?: boolean }) {
  if (hervor) return <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent-500 px-1.5 text-[11px] font-bold text-on-accent">{n}</span>
  return <span className="shrink-0 text-xs text-mist-500 tabular-nums">{n}</span>
}

/** Contacts can be dropped on a book the account may change; one read along without writing back takes nothing. */
const nimmtKontakte = (b: Buch) => !S.probe.offline && recht(b) !== 'lesen'
const traegtKontakte = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes(KONTAKTE_TYP)

/** The ids a dragged row carries, or none when it carries something else. */
function gezogeneIds(event: DragEvent): string[] {
  try {
    const ids: unknown = JSON.parse(event.dataTransfer.getData(KONTAKTE_TYP) || '[]')
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

export function BuchZeile({ b }: { b: Buch }) {
  const { t, i18n: sprache } = useTranslation()
  // "Teilen …" and "Verlassen …" in the words of the module (teilen 0.1.3, decision 10).
  const teilen = useShareTexts(sprache.language)
  const [menu, setMenu] = useState<MenuAnchor | null>(null)
  const [drueber, setDrueber] = useState(false)
  const navigate = useNavigate()
  const r = recht(b)
  const eigen = b.besitzer === S.ich
  const zu = () => setMenu(null)
  const ueber = (event: DragEvent) => {
    if (!traegtKontakte(event) || !nimmtKontakte(b)) return
    // Taken: without this the browser refuses the drop.
    event.preventDefault()
    setDrueber(true)
  }
  return (
    <>
      <NavLink
        to={filterPfad({ art: 'buch', id: b.id })}
        className={(zustand) => zeileKlasse(zustand) + (drueber ? ' bg-accent-wash outline-2 outline-accent-500' : '')}
        title={b.mitlesen ? t('folk.sidebar.readAlong', { source: quellName(b), when: b.mitlesen.stand }) : b.name}
        data-book={b.id}
        data-drop={drueber ? 'on' : undefined}
        onContextMenu={(event) => {
          event.preventDefault()
          // The menu key of a keyboard names no point: the menu then hangs off the row.
          setMenu(event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : event.currentTarget)
        }}
        onDragEnter={ueber}
        onDragOver={ueber}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDrueber(false)
        }}
        onDrop={(event) => {
          setDrueber(false)
          if (!traegtKontakte(event) || !nimmtKontakte(b)) return
          event.preventDefault()
          const ids = gezogeneIds(event)
          if (ids.length) kopierenOderVerschieben(ids, b.id)
        }}
      >
        <BuchMark b={b} />
        <span className="min-w-0 truncate">{b.name}</span>
        <BuchZusatz b={b} />
        <span className="flex-1" />
        <span className="group-hover:hidden group-focus:hidden pointer-coarse:hidden">
          <Zahl n={zaehle({ art: 'buch', id: b.id })} />
        </span>
        <button
          type="button"
          aria-label={t('folk.sidebar.more', { name: b.name })}
          aria-haspopup="menu"
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
            setMenu(event.currentTarget)
          }}
          className="hidden shrink-0 rounded p-0.5 text-mist-400 group-hover:block group-focus:block hover:bg-ink-700 hover:text-mist-100 pointer-coarse:block"
        >
          <MoreHorizontal aria-hidden className="h-4 w-4" />
        </button>
      </NavLink>
      {menu && (
        <Menu anchor={menu} onClose={zu} label={b.name} align={menu instanceof HTMLElement ? 'end' : 'start'} testId="book-menu">
          {eigen && <button type="button" role="menuitem" className="nn-menu-item" onClick={() => { zu(); buchDialog(b) }}>{t('folk.sidebar.book.edit')}</button>}
          {eigen && !b.mitlesen && <button type="button" role="menuitem" className="nn-menu-item" onClick={() => { zu(); teilenDialog(b) }}>{teilen.terms.shareMenu}</button>}
          {r !== 'lesen' && !S.probe.offline && (
            <button type="button" role="menuitem" className="nn-menu-item" onClick={() => { zu(); navigate({ pathname: filterPfad({ art: 'buch', id: b.id }), search: '?neu=1' }) }}>{t('folk.sidebar.book.newContact')}</button>
          )}
          <button type="button" role="menuitem" className="nn-menu-item" onClick={() => { zu(); vcardSichern(b.id) }}>{t('folk.sidebar.book.export')}</button>
          <div className="my-1 h-px bg-ink-700" />
          <button type="button" role="menuitem" className="nn-menu-item" onClick={() => { zu(); etikettenDruck({ art: 'buch', id: b.id }) }}>{t('folk.sidebar.book.printLabels')}</button>
          <button type="button" role="menuitem" className="nn-menu-item" onClick={() => { zu(); navigate('/settings/devices') }}>{t('folk.sidebar.book.devices')}</button>
          {b.mitlesen && (
            <button
              type="button"
              role="menuitem"
              className="nn-menu-item"
              onClick={async () => {
                zu()
                const antwort = await abgleichen(b)
                if (antwort) notiz(antwort.error ? t('folk.sidebar.book.syncFailed', { source: quellName(b), error: antwort.error }) : t('folk.sidebar.book.synced', { name: b.name, source: quellName(b) }))
              }}
            >
              {t('folk.sidebar.book.syncNow')}
            </button>
          )}
          <div className="my-1 h-px bg-ink-700" />
          {eigen ? (
            <button type="button" role="menuitem" className="nn-menu-item text-bad-500" onClick={() => { zu(); buchWeg(b, navigate) }}>{b.mitlesen ? t('folk.sidebar.book.disconnect') : t('folk.sidebar.book.delete')}</button>
          ) : (
            <button type="button" role="menuitem" className="nn-menu-item text-bad-500" onClick={() => { zu(); verlassen(b, navigate) }}>{teilen.terms.leaveMenu}</button>
          )}
          {!eigen && <p className="px-2.5 py-1 text-xs text-mist-500">{t(r === 'lesen' ? 'folk.sidebar.book.fromRead' : 'folk.sidebar.book.fromWrite', { name: vorname(b.besitzer) })}</p>}
        </Menu>
      )}
    </>
  )
}

function buchWeg(b: Buch, navigate: (to: string) => void) {
  const count = zaehle({ art: 'buch', id: b.id })
  bestaetigen({
    titel: i18n.t(b.mitlesen ? 'folk.sidebar.book.disconnectAsk' : 'folk.sidebar.book.deleteAsk', { name: b.name }),
    text: b.mitlesen
      ? i18n.t('folk.sidebar.book.disconnectText', { source: quellName(b) })
      : i18n.t(b.freigaben.length ? 'folk.sidebar.book.deleteTextShared' : 'folk.sidebar.book.deleteText', { count }),
    ja: i18n.t(b.mitlesen ? 'folk.sidebar.book.disconnectYes' : 'folk.sidebar.book.deleteYes'),
    gefahr: true,
    beiJa: async () => {
      if ((await buchLoeschen(b.id)) !== undefined) navigate('/')
    },
  })
}
function verlassen(b: Buch, navigate: (to: string) => void) {
  bestaetigen({
    titel: i18n.t('folk.sidebar.book.leaveAsk', { name: b.name }),
    text: i18n.t('folk.sidebar.book.leaveText', { owner: vorname(b.besitzer) }),
    ja: i18n.t('folk.sidebar.book.leaveYes'),
    gefahr: true,
    beiJa: async () => {
      if ((await buchVerlassen(b)) !== undefined) navigate('/')
    },
  })
}
