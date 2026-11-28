/**
 * nexfolk docks onto its frame (`extensions.ts`): "Neuer Kontakt" and the search at the top
 * of the sidebar, the places, the address books like nexfolk' folders, the labels like its tags, the trash at the end;
 * the pages inside the shell; the cards of Settings, Connections; the dialogs and the probe over every page.
 */
import { Cake, Copy, Plus, Search, Smartphone, Sparkles, Star, Trash2, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'

import { Menu } from '../components/Menu'
import { CONNECTION_SECTIONS, FEATURE_ROUTES, SHELL_PARTS, SIDEBAR_SECTIONS } from '../extensions'
import { BuchZeile, Zahl } from './BuchZeile'
import { ContactsPage } from './ContactsPage'
import type { Etikett } from './data'
import { bestaetigen, buchHinzu, etikettDialog, etikettenDruck } from './dialogs'
import { Host, oeffnen } from './host'
import { PushShell } from './mitteilungen'
import { BirthdaysPage, DuplicatesPage, SearchPage, SetupPage, TrashPage } from './pages'
import { GoogleRueckkehr } from './quellen'
import { ConnectionCards } from './settings'
import {
  doppelteSichtbar, laden, vergessen, etikettLoeschen, eigeneBuecher, etiketten, filterPfad, kontakteSichtbar, mitgeleseneBuecher, naechster, datumLesen,
  neuVomHandy, S, schreibbareBuecher, tageBis, useFolk, zaehle,
} from './store'
import { SidebarHead } from './ui'
import { zeileKlasse } from './zeile'

function NeuerKontakt() {
  useFolk()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  return (
    <div className="flex flex-col gap-1 pb-2">
      <button
        type="button"
        className="nn-btn nn-btn-accent w-full"
        disabled={S.probe.offline || !schreibbareBuecher().length}
        onClick={() => navigate({ pathname: location.pathname.startsWith('/buch/') || location.pathname.startsWith('/etikett/') ? location.pathname : '/', search: '?neu=1' })}
        data-testid="new-contact"
      >
        <Plus className="h-4 w-4" strokeWidth={2.4} aria-hidden />
        {t('folk.sidebar.newContact')}
      </button>
    </div>
  )
}

function SuchEintrag() {
  const { t } = useTranslation()
  return (
    <NavLink
      to="/suche"
      className={({ isActive }) =>
        'mb-2 flex h-9 items-center gap-2 rounded-[9px] border px-2.5 text-[13.5px] ' + (isActive ? 'border-accent-500 text-accent-400' : 'border-ink-700 text-mist-500 hover:bg-ink-800 hover:text-mist-100')
      }
    >
      <Search className="h-[15px] w-[15px]" strokeWidth={2} aria-hidden />
      <span className="flex-1">{t('folk.sidebar.search')}</span>
      <kbd className="hidden md:inline">{t('folk.sidebar.searchKey')}</kbd>
    </NavLink>
  )
}

function Orte() {
  useFolk()
  const { t } = useTranslation()
  const bald = kontakteSichtbar().filter((k) => {
    const d = datumLesen(k.geb)
    return d && tageBis(naechster(d)) <= 7
  }).length
  const neu = neuVomHandy().length
  const doppelt = doppelteSichtbar().length
  return (
    <div className="flex flex-col gap-0.5 pb-1">
      {!S.einrichtung.gesehen && (
        <NavLink to="/erste-schritte" className={zeileKlasse}>
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent-400" strokeWidth={2} aria-hidden />
          <span className="min-w-0 flex-1 truncate">{t('folk.sidebar.setup')}</span>
        </NavLink>
      )}
      <NavLink to="/" end className={zeileKlasse}>
        <Users className="h-3.5 w-3.5 shrink-0 text-accent-400" strokeWidth={2} aria-hidden />
        <span className="min-w-0 flex-1 truncate">{t('folk.sidebar.all')}</span>
        <Zahl n={zaehle({ art: 'alle' })} />
      </NavLink>
      <NavLink to="/geburtstage" className={zeileKlasse}>
        <Cake className="h-3.5 w-3.5 shrink-0 text-accent-400" strokeWidth={2} aria-hidden />
        <span className="min-w-0 flex-1 truncate">{t('folk.sidebar.birthdays')}</span>
        {bald > 0 && <Zahl n={bald} hervor />}
      </NavLink>
      <NavLink to="/favoriten" className={zeileKlasse}>
        <Star className="h-3.5 w-3.5 shrink-0 text-accent-400" strokeWidth={2} aria-hidden />
        <span className="min-w-0 flex-1 truncate">{t('folk.sidebar.favourites')}</span>
        <Zahl n={zaehle({ art: 'fav' })} />
      </NavLink>
      {neu > 0 && (
        <NavLink to="/neu" className={zeileKlasse} title={t('folk.sidebar.newFromPhoneHint')}>
          <Smartphone className="h-3.5 w-3.5 shrink-0 text-accent-400" strokeWidth={2} aria-hidden />
          <span className="min-w-0 flex-1 truncate">{t('folk.sidebar.newFromPhone')}</span>
          <Zahl n={neu} hervor />
        </NavLink>
      )}
      {doppelt > 0 && (
        <NavLink to="/doppelte" className={zeileKlasse}>
          <Copy className="h-3.5 w-3.5 shrink-0 text-accent-400" strokeWidth={2} aria-hidden />
          <span className="min-w-0 flex-1 truncate">{t('folk.sidebar.duplicates')}</span>
          <Zahl n={doppelt} />
        </NavLink>
      )}
    </div>
  )
}

function Plus14({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="rounded-md p-1 text-mist-500 hover:bg-ink-800 hover:text-mist-100">
      <Plus aria-hidden className="h-3.5 w-3.5" strokeWidth={2.2} />
    </button>
  )
}

function Buecher() {
  useFolk()
  const { t } = useTranslation()
  const eigene = eigeneBuecher()
  const mit = mitgeleseneBuecher()
  return (
    <div className="pb-2">
      <SidebarHead title={t('folk.sidebar.books')} action={<Plus14 label={t('folk.sidebar.addBook')} onClick={buchHinzu} />} />
      {eigene.length === 0 && <p className="px-2.5 py-2 text-xs text-mist-500">{t('folk.sidebar.noBooks')}</p>}
      <div className="flex flex-col gap-0.5">
        {eigene.map((b) => (
          <BuchZeile key={b.id} b={b} />
        ))}
      </div>
      {mit.length > 0 && (
        <>
          <SidebarHead title={t('folk.sidebar.readAlongHead')} />
          <div className="flex flex-col gap-0.5">
            {mit.map((b) => (
              <BuchZeile key={b.id} b={b} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function EtikettChip({ e }: { e: Etikett }) {
  const { t } = useTranslation()
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const navigate = useNavigate()
  return (
    <li>
      <NavLink
        to={filterPfad({ art: 'etikett', id: e.id })}
        onContextMenu={(event) => {
          event.preventDefault()
          setMenu({ x: event.clientX, y: event.clientY })
        }}
        title={t('folk.sidebar.label.title', { count: zaehle({ art: 'etikett', id: e.id }) })}
        className={({ isActive }) => 'flex max-w-[220px] items-center gap-1.5 truncate rounded-md px-2 py-[3px] text-[12.5px] ' + (isActive ? 'nn-chosen font-semibold' : 'bg-ink-800 text-accent-400 hover:bg-ink-700')}
      >
        <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: e.farbe }} />
        {e.name}
      </NavLink>
      {menu && (
        <Menu anchor={menu} onClose={() => setMenu(null)} label={e.name} align="start">
          <button type="button" role="menuitem" className="nn-menu-item" onClick={() => { setMenu(null); etikettDialog(e) }}>{t('folk.sidebar.label.edit')}</button>
          <button type="button" role="menuitem" className="nn-menu-item" onClick={() => { setMenu(null); etikettenDruck({ art: 'etikett', id: e.id }) }}>{t('folk.sidebar.book.printLabels')}</button>
          <div className="my-1 h-px bg-ink-700" />
          <button
            type="button"
            role="menuitem"
            className="nn-menu-item text-bad-500"
            onClick={() => {
              setMenu(null)
              bestaetigen({ titel: t('folk.sidebar.label.deleteAsk', { name: e.name }), text: t('folk.sidebar.label.deleteText'), ja: t('folk.sidebar.book.deleteYes'), gefahr: true, beiJa: async () => { if ((await etikettLoeschen(e.id)) !== undefined) navigate('/') } })
            }}
          >
            {t('folk.sidebar.label.delete')}
          </button>
        </Menu>
      )}
    </li>
  )
}

function Etiketten() {
  useFolk()
  const { t } = useTranslation()
  const es = etiketten()
  return (
    <section aria-label={t('folk.sidebar.labels')} className="pb-2">
      <SidebarHead title={t('folk.sidebar.labels')} action={<Plus14 label={t('folk.sidebar.newLabel')} onClick={() => etikettDialog()} />} />
      {es.length === 0 ? (
        <p className="px-2.5 py-1 text-xs text-mist-500">{t('folk.sidebar.noLabels')}</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5 px-2.5 py-0.5">
          {es.map((e) => (
            <EtikettChip key={e.id} e={e} />
          ))}
        </ul>
      )}
    </section>
  )
}

function Papierkorb() {
  const { t } = useTranslation()
  return (
    <div className="mt-3 border-t border-ink-700 pt-2 pb-2">
      <NavLink to="/papierkorb" className={({ isActive }) => 'flex h-8 items-center gap-2 rounded-lg px-2.5 text-[13.5px] ' + (isActive ? 'nn-chosen font-semibold' : 'text-mist-300 hover:bg-ink-800 hover:text-mist-100')}>
        <Trash2 className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
        {t('folk.sidebar.trash')}
      </NavLink>
    </div>
  )
}

SIDEBAR_SECTIONS.push(
  { key: 'new-contact', render: () => <NeuerKontakt /> },
  { key: 'search', render: () => <SuchEintrag /> },
  { key: 'places', render: () => <Orte /> },
  { key: 'books', render: () => <Buecher /> },
  { key: 'labels', render: () => <Etiketten /> },
  { key: 'trash', render: () => <Papierkorb /> },
)
FEATURE_ROUTES.push(
  { path: '', element: <ContactsPage /> },
  { path: 'favoriten', element: <ContactsPage /> },
  { path: 'neu', element: <ContactsPage /> },
  { path: 'buch/:id', element: <ContactsPage /> },
  { path: 'etikett/:id', element: <ContactsPage /> },
  { path: 'geburtstage', element: <BirthdaysPage /> },
  { path: 'doppelte', element: <DuplicatesPage /> },
  { path: 'papierkorb', element: <TrashPage /> },
  { path: 'suche', element: <SearchPage /> },
  { path: 'erste-schritte', element: <SetupPage /> },
)
function Laden() {
  useEffect(() => {
    void laden().catch(() => undefined)
    const wieder = () => {
      if (document.visibilityState === 'visible') void laden().catch(() => undefined)
    }
    const takt = setInterval(wieder, 30_000)
    window.addEventListener('focus', wieder)
    return () => {
      clearInterval(takt)
      window.removeEventListener('focus', wieder)
      vergessen()
    }
  }, [])
  return null
}

SHELL_PARTS.push(
  { key: 'folk-host', render: () => <Host /> },
  { key: 'folk-laden', render: () => <Laden /> },
  // Notifications in the browser: signed up again after a new sign-in, a tapped one opens its page here.
  { key: 'folk-push', render: () => <PushShell /> },
  // Back from "Mit Google anmelden": the window "Aus Google" opens again with the Google account's books.
  { key: 'folk-google', render: () => <GoogleRueckkehr /> },
)
CONNECTION_SECTIONS.unshift({ key: 'folk-apps', render: () => <ConnectionCards /> })

// Ctrl/⌘ K opens the search, as in nexfolk.
window.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    window.history.pushState({}, '', '/suche')
    window.dispatchEvent(new PopStateEvent('popstate'))
  }
})
void oeffnen
