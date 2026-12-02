/**
 * nexfolk's own areas of the settings and its cards in the shared ones, built only from the ui kit (plan
 * "Einstellungen"): Address books and accounts, Sharing, Take along and move, Set up Google (server); in Connections
 * the cards nextime (the birthday calendar) and nexmail (a device password); in Notifications the card after "Auf
 * welchem Weg": Birthdays. "On iPhone and more" is `geraete.tsx`.
 */
import { ArrowLeftRight, BookUser, Cloud, Download, FileUp, Inbox, Share2, Undo2 } from 'lucide-react'
import i18n from 'i18next'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'

import { api } from '../api/client'
import { problemText } from '../lib/errors'
import { useAuth } from '../state/auth'
import { ShareMailRow, useShareTexts } from '../vendor/nexteilen'
import { Button, Buttons, Card, CheckboxRow, CopyRow, NexMark, NotifyWays, Row, Rows, SelectField } from '../vendor/nexui'
import { folkApi, type ApiFeed, type ApiReminders, type ApiRemindersState } from './api'
import { KONTEN, type Buch, type KontoId } from './data'
import { buchHinzu, nachholenDialog, quelleDialog, teilenDialog, vcardDialog, zurueckDialog } from './dialogs'
import { notiz } from './host'
import { useBrowserWays } from './mitteilungen'
import {
  standardSetzen, zurueckschreiben, buch, changed, meineBuecher, quellName, recht, S, schreibbareBuecher, useFolk, vorname, zaehle } from './store'
import { sichern } from './quellen'
import { BuchMark } from './ui'

const QN: Record<string, string> = { icloud: 'iCloud', google: 'Google', carddav: 'CardDAV' }

/** The name of an account, or "Unknown" for one that is gone. */
const kontoName = (id: KontoId) => KONTEN[id]?.name ?? i18n.t('folk.settings.unknown')

/** "from Anna · you may read": a book someone else shares, in words. */
const vonWem = (b: Buch, r: string) => `${i18n.t('folk.settings.from', { name: kontoName(b.besitzer) })} · ${i18n.t(r === 'lesen' ? 'folk.settings.mayRead' : 'folk.settings.mayWrite')}`

// ---- Address books and accounts (with Befund 3, 4, 7, 8) -----------------------------------------------------------------

export function BooksArea() {
  useFolk()
  const { t } = useTranslation()
  const qs = S.quellen.filter((q) => q.besitzer === S.ich)
  const ziele = schreibbareBuecher()
  return (
    <>
      <Card id="books" icon={BookUser} title={t('folk.settings.books.title')} subtitle={t('folk.settings.books.subtitle')}>
        <Rows label={t('folk.settings.books.title')} testId="books-rows">
          {meineBuecher().map((b) => {
            const r = recht(b)
            const zus = b.mitlesen
              ? [
                  t('folk.settings.books.readAlongFrom', { source: quellName(b), account: b.mitlesen.konto }),
                  t('folk.settings.books.asOf', { when: b.mitlesen.stand }),
                  t(b.mitlesen.schreiben ? 'folk.settings.books.changesGoBack' : 'folk.settings.books.readOnly'),
                ].join(' · ')
              : b.besitzer !== S.ich
                ? vonWem(b, r)
                : [b.herkunft, b.freigaben.length ? t('folk.settings.books.sharedWith', { names: b.freigaben.map((f) => vorname(f.konto)).join(', ') }) : t('folk.settings.books.onlyYou')].filter(Boolean).join(' · ')
            return (
              <Row
                key={b.id}
                lead={<BuchMark b={b} size={16} />}
                name={<Link to={`/buch/${b.id}`} className="text-[var(--nexui-text)] no-underline hover:underline">{b.name}</Link>}
                sub={`${t('folk.settings.books.countContacts', { count: zaehle({ art: 'buch', id: b.id }) })} · ${zus}`}
                testId="book-row"
              />
            )
          })}
        </Rows>
        <div>
          <Button kind="secondary" icon="Plus" onClick={buchHinzu} testId="book-add">{t('folk.settings.books.add')}</Button>
        </div>
      </Card>

      <Card id="new-contacts" icon={Inbox} title={t('folk.settings.newContacts.title')} subtitle={t('folk.settings.newContacts.subtitle')}>
        <SelectField
          label={t('folk.settings.newContacts.default')}
          value={S.standardBuch[S.ich] || ziele[0]?.id || ''}
          options={ziele.map((b) => ({ value: b.id, label: b.name }))}
          hints={[t('folk.settings.newContacts.hint')]}
          onChange={(event) => {
            const v = event.target.value
            S.standardBuch[S.ich] = v
            changed()
            void standardSetzen(v)
          }}
        />
      </Card>

      <Card id="sources" icon={Cloud} title={t('folk.settings.sources.title')} subtitle={t('folk.settings.sources.subtitle')}>
        {qs.length === 0 ? (
          <p className="m-0 text-sm text-[var(--nexui-text-muted)]">{t('folk.settings.sources.none')}</p>
        ) : (
          <Rows label={t('folk.settings.sources.rows')} testId="sources-rows">
            {qs.map((q) => {
              const b = buch(q.buch)
              return (
                <Row
                  key={q.id}
                  icon={Cloud}
                  name={`${QN[q.art]} · ${q.konto}`}
                  sub={t(q.modus === 'umgezogen' ? 'folk.settings.sources.moved' : 'folk.settings.sources.readAlong', { book: b?.name ?? '', text: q.text })}
                  testId="source-row"
                  action={
                    q.modus === 'umgezogen' ? (
                      <Buttons>
                        <Button kind="secondary" icon="Download" size="sm" onClick={() => nachholenDialog(q.id)}>
                          {t('folk.settings.sources.fetchNew')}
                        </Button>
                        <Button kind="secondary" icon={Undo2} size="sm" onClick={() => zurueckDialog(q.id)}>
                          {t('folk.settings.sources.back', { source: QN[q.art] })}
                        </Button>
                      </Buttons>
                    ) : undefined
                  }
                  note={
                    q.modus !== 'umgezogen' && b?.mitlesen ? (
                      <CheckboxRow label={t('folk.settings.sources.writeBack')} checked={b.mitlesen.schreiben} onChange={(an) => void zurueckschreiben(b, an)} />
                    ) : undefined
                  }
                />
              )
            })}
          </Rows>
        )}
        <Buttons>
          <Button kind="secondary" icon={Cloud} onClick={() => quelleDialog('icloud')}>{t('folk.settings.sources.icloud')}</Button>
          <Button kind="secondary" icon={Cloud} onClick={() => quelleDialog('google')}>{t('folk.settings.sources.google')}</Button>
          <Button kind="secondary" icon="Plug" onClick={() => quelleDialog('carddav')}>{t('folk.settings.sources.carddav')}</Button>
        </Buttons>
      </Card>
    </>
  )
}

// ---- Sharing -------------------------------------------------------------------------------------------------------------

export function SharesArea() {
  useFolk()
  const { t, i18n: sprache } = useTranslation()
  // The lists and the button in the words of the module (teilen 0.1.3, decision 10).
  const teilen = useShareTexts(sprache.language)
  const meine = S.buecher.filter((b) => b.besitzer === S.ich)
  const andere = S.buecher.filter((b) => b.besitzer !== S.ich && b.freigaben.some((f) => f.konto === S.ich))
  return (
    <>
      <Card id="shared-by-me" icon={Share2} title={teilen.terms.sharedByMe} subtitle={t('folk.settings.shares.mineSubtitle')}>
        <Rows label={teilen.terms.sharedByMe} testId="shared-rows">
          {meine.map((b) => (
            <Row
              key={b.id}
              lead={<BuchMark b={b} size={16} />}
              name={b.name}
              sub={b.freigaben.length ? b.freigaben.map((f) => t(f.recht === 'lesen' ? 'folk.settings.shares.read' : 'folk.settings.shares.write', { name: kontoName(f.konto) })).join(', ') : b.mitlesen ? t('folk.settings.shares.readAlong') : t('folk.settings.shares.onlyYou')}
              testId="shared-row"
              action={
                <Button kind="secondary" icon={Share2} size="sm" disabled={Boolean(b.mitlesen)} onClick={() => teilenDialog(b)}>
                  {teilen.terms.share}
                </Button>
              }
            />
          ))}
        </Rows>
      </Card>
      <Card id="shared-with-me" icon={Share2} title={teilen.terms.sharedWithMe} subtitle={t('folk.settings.shares.othersSubtitle')}>
        {andere.length === 0 ? (
          <p className="m-0 text-sm text-[var(--nexui-text-muted)]">{t('folk.settings.shares.none')}</p>
        ) : (
          <Rows label={teilen.terms.sharedWithMe}>
            {andere.map((b) => (
              <Row key={b.id} lead={<BuchMark b={b} size={16} />} name={b.name} sub={vonWem(b, recht(b))} />
            ))}
          </Rows>
        )}
      </Card>
    </>
  )
}

// ---- On iPhone and more: `geraete.tsx` ----

export { DevicesArea } from './geraete'

// ---- Connections (cards before the keys) --------------------------------------------------------------------------------------

type Erinnern = ApiReminders
type Abo = ApiFeed
const erinnernApi = {
  lesen: () => folkApi.reminders(),
  setzen: (body: Erinnern) => api<ApiRemindersState>('/api/folk/reminders', { method: 'PUT', body }),
  abo: (on: boolean, age: boolean) => api<Abo>('/api/folk/feed', { method: 'PUT', body: { on, age } }),
  teilenMail: (on: boolean) => api<ApiRemindersState>('/api/folk/share-mail', { method: 'PUT', body: { on } }),
  neu: () => api<Abo>('/api/folk/feed/renew', { method: 'POST' }),
}

function useErinnern() {
  const [stand, setStand] = useState<ApiRemindersState | null>(null)
  useEffect(() => {
    erinnernApi.lesen().then(setStand).catch((e) => notiz(problemText(e)))
  }, [])
  return [stand, setStand] as const
}

function Geburtstagskalender() {
  const { t } = useTranslation()
  const [stand, setStand] = useErinnern()
  if (!stand) return null
  const abo = stand.feed
  const setzen = (neu: Promise<Abo>) => neu.then((feed) => setStand({ ...stand, feed })).catch((e) => notiz(problemText(e)))
  return (
    <>
      <CheckboxRow label={t('folk.settings.feed.on')} hint={t('folk.settings.feed.onHint')} checked={abo.on} onChange={(an) => void setzen(erinnernApi.abo(an, abo.age))} testId="feed-on" />
      {abo.on && (
        <>
          <CheckboxRow label={t('folk.settings.feed.age')} hint={t('folk.settings.feed.ageHint')} checked={abo.age} onChange={(an) => void setzen(erinnernApi.abo(true, an))} testId="feed-age" />
          <CopyRow label={t('folk.settings.feed.url')} value={abo.url} testId="feed-url" />
          <div>
            <Button kind="secondary" icon="RefreshCw" size="sm" onClick={() => void setzen(erinnernApi.neu())} testId="feed-renew">
              {t('folk.settings.feed.renew')}
            </Button>
          </div>
          <p className="m-0 text-xs text-[var(--nexui-text-muted)]">{t('folk.settings.feed.text')}</p>
        </>
      )}
    </>
  )
}

/** What nexfolk keeps for nextime beside the connection (V1 8a, V23): the birthday calendar's secret address, for
 * nextime by hand and for every phone. Open in the card "nextime" of the module verbinden, in every state. */
export function NextimeFeedPart() {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-3" data-testid="nextime-feed">
      <p className="m-0 text-sm text-[var(--nexui-text-muted)]">{t('folk.settings.feed.nextime')}</p>
      <Geburtstagskalender />
    </div>
  )
}

/** What nexfolk keeps for nexmail beside the connection (V1 8a, V23): a device password for CardDAV. In the card
 * "nexmail" of the module verbinden, open in every state. */
export function NexmailCarddavPart() {
  useFolk()
  const { t } = useTranslation()
  const navigate = useNavigate()
  return (
    <div className="flex flex-col gap-3" data-testid="nexmail-carddav">
      <p className="m-0 text-sm text-[var(--nexui-text-muted)]">{t('folk.settings.nexmail.text')}</p>
      <div>
        <Button kind="secondary" icon="Smartphone" onClick={() => navigate('/settings/devices')} testId="nexmail-device">
          {t('folk.settings.nexmail.device')}
        </Button>
      </div>
    </div>
  )
}

/** nexfolk's own card in Connections (plan "Einstellungen", Verbindungen 4): what is still to come with other nex apps
 * (nextime, nexmail and nexdiary have the cards of the module verbinden; their older ways stand inside them). It speaks
 * of the nex apps as a family, so its head carries the mark of the nex apps, as the module's cards do (ui 1.3.0, B20). */
export function ConnectionCards() {
  const { t } = useTranslation()
  return <Card id="nex-apps-later" mark={<NexMark />} title="nextasks, nexpaper" subtitle={t('folk.settings.later')} />
}

// ---- Notifications (until the plan "Einstellungen": Reminders) ---------------------------------------------------------------

/**
 * My account › Notifications (E1, E57): first "Auf welchem Weg" of every app with the ways nexfolk has, the mail to
 * the account's address, this browser and the browsers with notifications (`mitteilungen.tsx`); then nexfolk's own
 * card, the birthdays, with their ways (by mail, in the browser, or both) and the calendar subscription; last the
 * mail when somebody shares an address book (the module's `ShareMailRow`, teilen 0.1.3: on until switched off).
 */
export function NotificationsArea() {
  const { me } = useAuth()
  const { t, i18n: sprache } = useTranslation()
  const teilen = useShareTexts(sprache.language)
  const navigate = useNavigate()
  const [stand, setStand] = useErinnern()
  const wege = useBrowserWays()
  if (!stand || !me) return null
  const e = stand.reminders
  const setzen = (patch: Partial<Erinnern>) =>
    erinnernApi.setzen({ ...e, ...patch }).then(setStand).catch((err) => notiz(problemText(err)))
  const haken = (k: 'day' | 'week' | 'round' | 'anniversaries', label: string, hint?: string) => (
    <CheckboxRow label={label} hint={hint} checked={e[k]} onChange={(an) => void setzen({ [k]: an })} testId={`reminder-${k}`} />
  )
  return (
    <>
      <NotifyWays
        subtitle={t('folk.push.ways')}
        mail={{
          address: me.email || t('folk.settings.birthdays.noMail'),
          confirmed: Boolean(me.email) && me.email_confirmed !== false,
          onChange: () => navigate('/settings/profile'),
        }}
        browser={wege?.browser}
        browsers={wege?.browsers}
      >
        {wege?.notices}
      </NotifyWays>
      <Card id="birthdays" icon="Bell" title={t('folk.settings.birthdays.title')} subtitle={t('folk.settings.birthdays.subtitle')}>
        {haken('day', t('folk.settings.birthdays.day'), t('folk.settings.birthdays.dayHint', { hour: e.hour }))}
        {haken('week', t('folk.settings.birthdays.week'), t('folk.settings.birthdays.weekHint'))}
        {haken('round', t('folk.settings.birthdays.round'), t('folk.settings.birthdays.roundHint'))}
        {haken('anniversaries', t('folk.settings.birthdays.anniversaries'))}
        <SelectField label={t('folk.settings.birthdays.hour')} value={e.hour} options={['07:00', '08:00', '09:00', '18:00'].map((x) => ({ value: x, label: x }))} onChange={(event) => void setzen({ hour: event.target.value })} />
        <CheckboxRow label={t('folk.settings.birthdays.mail')} hint={t(stand.mail ? 'folk.settings.birthdays.mailHint' : 'folk.settings.birthdays.mailMissing')} checked={e.mail} onChange={(an) => void setzen({ mail: an })} testId="reminder-mail" />
        <CheckboxRow
          label={t('folk.push.birthdays.browser')}
          hint={wege?.count ? t('folk.push.birthdays.on', { count: wege.count }) : t('folk.push.birthdays.none')}
          checked={e.push}
          onChange={(an) => void setzen({ push: an })}
          testId="reminder-push"
        />
        <p className="m-0 text-xs text-[var(--nexui-text-muted)]">{t('folk.settings.birthdays.text')}</p>
      </Card>
      <Card id="sharing" icon={Share2} title={teilen.terms.sharing}>
        <ShareMailRow
          checked={stand.share_mail !== false}
          hint={stand.mail ? undefined : t('folk.settings.birthdays.mailMissing')}
          onChange={(an) => void erinnernApi.teilenMail(an).then(setStand).catch((err) => notiz(problemText(err)))}
        />
      </Card>
    </>
  )
}

// ---- Take along and move ---------------------------------------------------------------------------------------------------------

export function MoveArea() {
  useFolk()
  const { t } = useTranslation()
  const qs = S.quellen.filter((q) => q.besitzer === S.ich && q.modus === 'umgezogen')
  return (
    <>
      <Card id="save-vcard" icon={Download} title={t('folk.settings.move.save')} subtitle={t('folk.settings.move.saveSubtitle')}>
        <Buttons>
          <Button kind="secondary" icon="Download" disabled={!meineBuecher().length} onClick={() => sichern()}>{t('folk.settings.move.all')}</Button>
          {meineBuecher().map((b) => <Button key={b.id} kind="secondary" icon="Download" onClick={() => sichern(b.id)}>{`${b.name}.vcf`}</Button>)}
        </Buttons>
      </Card>
      <Card id="load-vcard" icon={FileUp} title={t('folk.settings.move.load')} subtitle={t('folk.settings.move.loadSubtitle')}>
        <div>
          <Button kind="secondary" icon="Upload" onClick={vcardDialog}>{t('folk.settings.move.loadFile')}</Button>
        </div>
      </Card>
      <Card id="move-sources" icon={ArrowLeftRight} title={t('folk.settings.move.title')} subtitle={t('folk.settings.move.subtitle')}>
        <Buttons>
          <Button kind="secondary" icon={Cloud} onClick={() => quelleDialog('icloud')}>{t('folk.settings.move.icloud')}</Button>
          <Button kind="secondary" icon="Plug" onClick={() => quelleDialog('carddav')}>{t('folk.settings.move.carddav')}</Button>
          <Button kind="secondary" icon={Cloud} onClick={() => quelleDialog('google')}>{t('folk.settings.move.google')}</Button>
          {qs.map((q) => <Button key={q.id} kind="secondary" icon={Undo2} onClick={() => zurueckDialog(q.id)}>{t('folk.settings.sources.back', { source: QN[q.art] })}</Button>)}
        </Buttons>
        <p className="m-0 text-sm">
          <Link to="/erste-schritte" className="text-[var(--nexui-text-muted)] underline">{t('folk.settings.move.firstSteps')}</Link>
        </p>
      </Card>
    </>
  )
}

// ---- Google for every account (server): `google.tsx` ----

export { GoogleArea } from './google'
