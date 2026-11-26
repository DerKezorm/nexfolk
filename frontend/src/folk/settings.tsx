/**
 * nexfolk's own areas of the settings and its cards in the shared ones, built only from the ui kit (plan
 * "Einstellungen"): Address books and accounts, Sharing, Take along and move, Set up Google (server); in Connections
 * the cards nextime (the birthday calendar) and nexmail (a device password); in Notifications the card after "Auf
 * welchem Weg": Birthdays. "On iPhone and more" is `geraete.tsx`.
 */
import { ArrowLeftRight, BookUser, Cloud, Download, FileUp, Inbox, Share2, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { api } from '../api/client'
import { problemText } from '../lib/errors'
import { useAuth } from '../state/auth'
import { Button, Buttons, Card, CheckboxRow, CopyRow, Field, NotifyWays, Row, Rows, SelectField } from '../vendor/nexui'
import { KONTEN } from './data'
import { buchHinzu, nachholenDialog, quelleDialog, teilenDialog, vcardDialog, zurueckDialog } from './dialogs'
import { notiz } from './host'
import {
  standardSetzen, zurueckschreiben, buch, changed, meineBuecher, quellName, recht, S, schreibbareBuecher, useFolk, vorname, zaehle } from './store'
import { sichern } from './quellen'
import { BuchMark } from './ui'

const QN: Record<string, string> = { icloud: 'iCloud', google: 'Google', carddav: 'CardDAV' }

// ---- Address books and accounts (with Befund 3, 4, 7, 8) -----------------------------------------------------------------

export function BooksArea() {
  useFolk()
  const qs = S.quellen.filter((q) => q.besitzer === S.ich)
  const ziele = schreibbareBuecher()
  return (
    <>
      <Card id="books" icon={BookUser} title="Adressbücher" subtitle="Wo ein Kontakt liegt. Das Adressbuch bestimmt, wer ihn sieht und auf welche Geräte er kommt.">
        <Rows label="Adressbücher" testId="books-rows">
          {meineBuecher().map((b) => {
            const r = recht(b)
            const zus = b.mitlesen
              ? `mitgelesen aus ${quellName(b)} (${b.mitlesen.konto}) · Stand ${b.mitlesen.stand} · ${b.mitlesen.schreiben ? 'Änderungen gehen zurück' : 'nur lesen'}`
              : b.besitzer !== S.ich
                ? `von ${(KONTEN[b.besitzer]?.name ?? 'Unbekannt')} · du darfst ${r === 'lesen' ? 'lesen' : 'ändern'}`
                : [b.herkunft, b.freigaben.length ? 'geteilt mit ' + b.freigaben.map((f) => vorname(f.konto)).join(', ') : 'nur du'].filter(Boolean).join(' · ')
            return (
              <Row
                key={b.id}
                lead={<BuchMark b={b} size={16} />}
                name={<Link to={`/buch/${b.id}`} className="text-[var(--nexui-text)] no-underline hover:underline">{b.name}</Link>}
                sub={`${zaehle({ art: 'buch', id: b.id })} Kontakte · ${zus}`}
                testId="book-row"
              />
            )
          })}
        </Rows>
        <div>
          <Button kind="secondary" icon="Plus" onClick={buchHinzu} testId="book-add">Adressbuch hinzufügen</Button>
        </div>
      </Card>

      <Card id="new-contacts" icon={Inbox} title="Neue Kontakte" subtitle="Wohin ein neuer Kontakt geht, wenn gerade kein Adressbuch offen ist. Auf dem Handy entscheidet das Handy selbst (iPhone: Einstellungen › Apps › Kontakte › Standardaccount).">
        <SelectField
          label="Standard-Adressbuch"
          value={S.standardBuch[S.ich] || ziele[0]?.id || ''}
          options={ziele.map((b) => ({ value: b.id, label: b.name }))}
          hints={['Was am Handy im falschen Adressbuch landet, sortierst du unter „Neu vom Handy“ mit einem Klick um.']}
          onChange={(event) => {
            const v = event.target.value
            S.standardBuch[S.ich] = v
            changed()
            void standardSetzen(v)
          }}
        />
      </Card>

      <Card id="sources" icon={Cloud} title="Konten, aus denen nexfolk Kontakte holt" subtitle="Umziehen: einmal holen, danach ist nexfolk die Quelle. Mitlesen: die Quelle bleibt, dein Handy holt diese Kontakte weiter von dort, nexfolk gibt sie nicht noch einmal weiter.">
        {qs.length === 0 ? (
          <p className="m-0 text-sm text-[var(--nexui-text-muted)]">Noch keine Konten verbunden.</p>
        ) : (
          <Rows label="Konten" testId="sources-rows">
            {qs.map((q) => {
              const b = buch(q.buch)
              return (
                <Row
                  key={q.id}
                  icon={Cloud}
                  name={`${QN[q.art]} · ${q.konto}`}
                  sub={q.modus === 'umgezogen' ? `Umgezogen nach „${b?.name ?? ''}“ · ${q.text}` : `Mitgelesen in „${b?.name ?? ''}“ · ${q.text}`}
                  testId="source-row"
                  action={
                    q.modus === 'umgezogen' ? (
                      <Buttons>
                        <Button kind="secondary" icon="Download" size="sm" onClick={() => nachholenDialog(q.id)}>
                          Neue holen{q.neu ? ` (${q.neu})` : ''}
                        </Button>
                        <Button kind="secondary" icon={Undo2} size="sm" onClick={() => zurueckDialog(q.id)}>
                          Zurück nach {QN[q.art]}
                        </Button>
                      </Buttons>
                    ) : undefined
                  }
                  note={
                    q.modus !== 'umgezogen' && b?.mitlesen ? (
                      <CheckboxRow label="Änderungen zurückschreiben" checked={b.mitlesen.schreiben} onChange={(an) => void zurueckschreiben(b, an)} />
                    ) : undefined
                  }
                />
              )
            })}
          </Rows>
        )}
        <Buttons>
          <Button kind="secondary" icon={Cloud} onClick={() => quelleDialog('icloud')}>iCloud verbinden</Button>
          <Button kind="secondary" icon={Cloud} onClick={() => quelleDialog('google')}>Google verbinden</Button>
          <Button kind="secondary" icon="Plug" onClick={() => quelleDialog('carddav')}>CardDAV-Server</Button>
        </Buttons>
      </Card>
    </>
  )
}

// ---- Sharing -------------------------------------------------------------------------------------------------------------

export function SharesArea() {
  useFolk()
  const meine = S.buecher.filter((b) => b.besitzer === S.ich)
  const andere = S.buecher.filter((b) => b.besitzer !== S.ich && b.freigaben.some((f) => f.konto === S.ich))
  return (
    <>
      <Card id="shared-by-me" icon={Share2} title="Was du teilst" subtitle="Wer ein Adressbuch sieht, wählt selbst, ob es auf seine Geräte kommt. Etiketten, Favoriten und Geschenkideen bleiben bei jedem für sich.">
        <Rows label="Was du teilst" testId="shared-rows">
          {meine.map((b) => (
            <Row
              key={b.id}
              lead={<BuchMark b={b} size={16} />}
              name={b.name}
              sub={b.freigaben.length ? b.freigaben.map((f) => `${(KONTEN[f.konto]?.name ?? 'Unbekannt')} (${f.recht === 'lesen' ? 'lesen' : 'ändern'})`).join(', ') : b.mitlesen ? 'Mitgelesen, lässt sich nicht teilen' : 'Nur du'}
              testId="shared-row"
              action={
                <Button kind="secondary" icon={Share2} size="sm" disabled={Boolean(b.mitlesen)} onClick={() => teilenDialog(b)}>
                  Teilen
                </Button>
              }
            />
          ))}
        </Rows>
      </Card>
      <Card id="shared-with-me" icon={Share2} title="Was andere mit dir teilen" subtitle="Wird ein Konto gelöscht, geht ein geteiltes Adressbuch an eine Person, die es ändern darf, statt zu verschwinden.">
        {andere.length === 0 ? (
          <p className="m-0 text-sm text-[var(--nexui-text-muted)]">Niemand teilt ein Adressbuch mit dir.</p>
        ) : (
          <Rows label="Was andere mit dir teilen">
            {andere.map((b) => (
              <Row key={b.id} lead={<BuchMark b={b} size={16} />} name={b.name} sub={`von ${(KONTEN[b.besitzer]?.name ?? 'Unbekannt')} · du darfst ${recht(b) === 'lesen' ? 'lesen' : 'ändern'}`} />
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

type Erinnern = { day: boolean; week: boolean; round: boolean; anniversaries: boolean; hour: string; mail: boolean }
type Abo = { on: boolean; age: boolean; url: string }
const erinnernApi = {
  lesen: () => api<{ reminders: Erinnern; feed: Abo; mail: boolean }>('/api/folk/reminders'),
  setzen: (body: Erinnern) => api<{ reminders: Erinnern; feed: Abo; mail: boolean }>('/api/folk/reminders', { method: 'PUT', body }),
  abo: (on: boolean, age: boolean) => api<Abo>('/api/folk/feed', { method: 'PUT', body: { on, age } }),
  neu: () => api<Abo>('/api/folk/feed/renew', { method: 'POST' }),
}

function useErinnern() {
  const [stand, setStand] = useState<{ reminders: Erinnern; feed: Abo; mail: boolean } | null>(null)
  useEffect(() => {
    erinnernApi.lesen().then(setStand).catch((e) => notiz(problemText(e)))
  }, [])
  return [stand, setStand] as const
}

function Geburtstagskalender() {
  const [stand, setStand] = useErinnern()
  if (!stand) return null
  const abo = stand.feed
  const setzen = (neu: Promise<Abo>) => neu.then((feed) => setStand({ ...stand, feed })).catch((e) => notiz(problemText(e)))
  return (
    <>
      <CheckboxRow label="Geburtstage als Kalender-Abo" hint="Eine geheime Adresse, die nextime oder jede andere Kalender-App abonniert." checked={abo.on} onChange={(an) => void setzen(erinnernApi.abo(an, abo.age))} testId="feed-on" />
      {abo.on && (
        <>
          <CheckboxRow label="Alter im Titel" hint="„Ruth Hollis (80)“" checked={abo.age} onChange={(an) => void setzen(erinnernApi.abo(true, an))} testId="feed-age" />
          <CopyRow label="Adresse des Kalenders" value={abo.url} testId="feed-url" />
          <div>
            <Button kind="secondary" icon="RefreshCw" size="sm" onClick={() => void setzen(erinnernApi.neu())} testId="feed-renew">
              Neue Adresse
            </Button>
          </div>
          <p className="m-0 text-xs text-[var(--nexui-text-muted)]">In nextime: Kalender hinzufügen › Abo-Link, diese Adresse eintragen. Wer die Adresse kennt, sieht die Geburtstage; „Neue Adresse“ macht die alte ungültig. Es kommen alle Adressbücher, die du siehst, mit Jahrestagen.</p>
        </>
      )}
    </>
  )
}

/** What nexfolk keeps for nextime beside the connection (V1 8a, V23): the birthday calendar's secret address, for
 * nextime by hand and for every phone. In the card "nextime" of the module verbinden, open while connected and under
 * "Von Hand verbinden" before. */
export function NextimeFeedPart() {
  return (
    <div className="flex flex-col gap-3" data-testid="nextime-feed">
      <p className="m-0 text-sm text-[var(--nexui-text-muted)]">Geburtstage und Jahrestage als eigener Kalender. So stehen sie auch im Kalender auf dem Handy.</p>
      <Geburtstagskalender />
    </div>
  )
}

/** What nexfolk keeps for nexmail beside the connection (V1 8a, V23): a device password for CardDAV. In the card
 * "nexmail" of the module verbinden. */
export function NexmailCarddavPart() {
  useFolk()
  const navigate = useNavigate()
  return (
    <div className="flex flex-col gap-3" data-testid="nexmail-carddav">
      <p className="m-0 text-sm text-[var(--nexui-text-muted)]">nexmail holt Kontakte über CardDAV, wie aus iCloud. Dafür ist hier nichts zu bauen: in nexmail unter Kontakte › Adressbuch verbinden › Andere CardDAV-Adresse, mit einem Gerätepasswort aus Mein Konto › Auf iPhone und Co.</p>
      <div>
        <Button kind="secondary" icon="Smartphone" onClick={() => navigate('/settings/devices')} testId="nexmail-device">
          Gerätepasswort für nexmail anlegen
        </Button>
      </div>
    </div>
  )
}

/** nexfolk's own card in Connections (plan "Einstellungen", Verbindungen 4): what is still to come with other nex apps
 * (nextime, nexmail and nexdiary have the cards of the module verbinden; their older ways stand inside them). */
export function ConnectionCards() {
  return <Card id="nex-apps-later" icon="Plug" title="nextasks, nexpaper" subtitle="Kontakte an Aufgaben hängen und Absender von Dokumenten verbinden: kommt mit einer eigenen Runde, wenn die nex-Apps weiter verbunden werden." />
}

// ---- Notifications (until the plan "Einstellungen": Reminders) ---------------------------------------------------------------

/**
 * My account › Notifications (E1): first "Auf welchem Weg" of every app with the one way nexfolk has, the mail to the
 * account's address; then nexfolk's own card, the birthdays, with their way by mail and the calendar subscription.
 */
export function NotificationsArea() {
  const { me } = useAuth()
  const navigate = useNavigate()
  const [stand, setStand] = useErinnern()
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
        mail={{
          address: me.email || 'Noch keine Mailadresse',
          confirmed: Boolean(me.email) && me.email_confirmed !== false,
          onChange: () => navigate('/settings/profile'),
        }}
      />
      <Card id="birthdays" icon="Bell" title="Geburtstage" subtitle="Aus allen Adressbüchern, die du siehst.">
        {haken('day', 'Am Tag selbst', `ab ${e.hour}`)}
        {haken('week', 'Eine Woche vorher', 'Zeit für ein Geschenk')}
        {haken('round', 'Runde Geburtstage zwei Wochen vorher', '30, 40, 50 und so weiter, dazu der 18.')}
        {haken('anniversaries', 'Jahrestage genauso')}
        <SelectField label="Uhrzeit" value={e.hour} options={['07:00', '08:00', '09:00', '18:00'].map((x) => ({ value: x, label: x }))} onChange={(event) => void setzen({ hour: event.target.value })} />
        <CheckboxRow label="Per Mail" hint={stand.mail ? 'An die Adresse deines Kontos, einmal am Tag' : 'Dein Konto hat noch keine Mailadresse (Profil).'} checked={e.mail} onChange={(an) => void setzen({ mail: an })} testId="reminder-mail" />
        <p className="m-0 text-xs text-[var(--nexui-text-muted)]">Ist der Geburtstagskalender abonniert (Mein Konto › Verbindungen › nextime), erinnert auch dein Kalender. Dann reicht eines von beiden. Mitteilungen im Browser kommen in einer späteren Runde.</p>
      </Card>
    </>
  )
}

// ---- Take along and move ---------------------------------------------------------------------------------------------------------

export function MoveArea() {
  useFolk()
  const qs = S.quellen.filter((q) => q.besitzer === S.ich && q.modus === 'umgezogen')
  return (
    <>
      <Card id="save-vcard" icon={Download} title="Sichern" subtitle="Als vCard-Datei, die jedes Adressbuch-Programm lesen kann. Was nur in nexfolk lebt, geht nicht mit in die Datei.">
        <Buttons>
          <Button kind="secondary" icon="Download" disabled={!meineBuecher().length} onClick={() => sichern()}>Alle in einer Datei</Button>
          {meineBuecher().map((b) => <Button key={b.id} kind="secondary" icon="Download" onClick={() => sichern(b.id)}>{`${b.name}.vcf`}</Button>)}
        </Buttons>
      </Card>
      <Card id="load-vcard" icon={FileUp} title="Laden" subtitle="Eine .vcf-Datei in ein Adressbuch laden. Gruppen aus der Datei werden Etiketten.">
        <div>
          <Button kind="secondary" icon="Upload" onClick={vcardDialog}>vCard-Datei laden</Button>
        </div>
      </Card>
      <Card id="move-sources" icon={ArrowLeftRight} title="Umziehen und zurück" subtitle="Einmal aus iCloud oder Google holen, später Neues nachholen oder alles zurückschicken. In iCloud und Google wird nie etwas gelöscht.">
        <Buttons>
          <Button kind="secondary" icon={Cloud} onClick={() => quelleDialog('icloud')}>Aus iCloud umziehen</Button>
          <Button kind="secondary" icon="Plug" onClick={() => quelleDialog('carddav')}>Von einem CardDAV-Server umziehen</Button>
          <Button kind="secondary" icon={Cloud} onClick={() => quelleDialog('google')}>Aus Google umziehen</Button>
          {qs.map((q) => <Button key={q.id} kind="secondary" icon={Undo2} onClick={() => zurueckDialog(q.id)}>Zurück nach {QN[q.art]}</Button>)}
        </Buttons>
        <p className="m-0 text-sm">
          <Link to="/erste-schritte" className="text-[var(--nexui-text-muted)] underline">Erste Schritte ansehen</Link>
        </p>
      </Card>
    </>
  )
}

// ---- Google for every account (server) -------------------------------------------------------------------------------------------

export function GoogleArea() {
  return (
    <Card id="google" icon={Cloud} title="Google Kontakte" subtitle="Für „Aus Google“ braucht der Server ein eigenes Projekt in der Google Cloud. Ohne das bleibt der Weg über eine vCard-Datei.">
      <Field label="Client-ID" mono defaultValue="1234567890-abc.apps.googleusercontent.example" />
      <Field label="Client-Geheimnis" type="password" defaultValue="geheim" />
      <p className="m-0 text-xs text-[var(--nexui-text-muted)]">Weiterleitungsadresse für Google: <span className="font-mono">https://folk.hollis.example/api/google/callback</span></p>
      <div>
        <Button kind="primary" icon="Check" onClick={() => notiz('Attrappe: gesichert.')}>Sichern</Button>
      </div>
    </Card>
  )
}
