/** nexfolk's areas of the settings, in nexfolk' cards (`Card`, `Toggle`, `Select`). */
import { ArrowLeftRight, Bell, BookUser, Cloud, Download, FileUp, Inbox, Plug, Share2, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { api } from '../api/client'
import { copyText } from '../lib/copy'
import { problemText } from '../lib/errors'

import { Card, Select, Toggle } from '../pages/settings/ui'
import { KONTEN } from './data'
import { buchHinzu, nachholenDialog, quelleDialog, teilenDialog, vcardDialog, zurueckDialog } from './dialogs'
import { notiz } from './host'
import {
  standardSetzen, zurueckschreiben, buch, changed, meineBuecher, quellName, recht, S, schreibbareBuecher, useFolk, vorname, zaehle } from './store'
import { sichern } from './quellen'
import { BuchMark } from './ui'

const ZEILE = 'flex flex-wrap items-center gap-3 rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-3 text-sm'
const QN: Record<string, string> = { icloud: 'iCloud', google: 'Google', carddav: 'CardDAV' }

// ---- Address books and accounts (with Befund 3, 4, 7, 8) -----------------------------------------------------------------

export function BooksArea() {
  useFolk()
  const qs = S.quellen.filter((q) => q.besitzer === S.ich)
  const ziele = schreibbareBuecher()
  return (
    <div className="space-y-6">
      <Card icon={BookUser} title="Adressbücher" text="Wo ein Kontakt liegt. Das Adressbuch bestimmt, wer ihn sieht und auf welche Geräte er kommt.">
        <div className="space-y-2">
          {meineBuecher().map((b) => {
            const r = recht(b)
            const zus = b.mitlesen
              ? `mitgelesen aus ${quellName(b)} (${b.mitlesen.konto}) · Stand ${b.mitlesen.stand} · ${b.mitlesen.schreiben ? 'Änderungen gehen zurück' : 'nur lesen'}`
              : b.besitzer !== S.ich
                ? `von ${(KONTEN[b.besitzer]?.name ?? 'Unbekannt')} · du darfst ${r === 'lesen' ? 'lesen' : 'ändern'}`
                : [b.herkunft, b.freigaben.length ? 'geteilt mit ' + b.freigaben.map((f) => vorname(f.konto)).join(', ') : 'nur du'].filter(Boolean).join(' · ')
            return (
              <Link key={b.id} to={`/buch/${b.id}`} className={ZEILE + ' hover:border-ink-600'}>
                <BuchMark b={b} size={16} />
                <span className="min-w-0 flex-1"><span className="block font-semibold text-mist-100">{b.name}</span><span className="block text-xs text-mist-500">{zaehle({ art: 'buch', id: b.id })} Kontakte · {zus}</span></span>
              </Link>
            )
          })}
        </div>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={buchHinzu}>Adressbuch hinzufügen</button>
      </Card>

      <Card icon={Inbox} title="Neue Kontakte" text="Wohin ein neuer Kontakt geht, wenn gerade kein Adressbuch offen ist. Auf dem Handy entscheidet das Handy selbst (iPhone: Einstellungen › Apps › Kontakte › Standardaccount).">
        <Select
          label="Standard-Adressbuch"
          value={S.standardBuch[S.ich] || ziele[0]?.id || ''}
          options={ziele.map((b) => ({ value: b.id, label: b.name }))}
          onChange={(v) => {
            S.standardBuch[S.ich] = v
            changed()
            void standardSetzen(v)
          }}
        />
        <p className="text-xs text-mist-500">Was am Handy im falschen Adressbuch landet, sortierst du unter „Neu vom Handy“ mit einem Klick um.</p>
      </Card>

      <Card icon={Cloud} title="Konten, aus denen nexfolk Kontakte holt" text="Umziehen: einmal holen, danach ist nexfolk die Quelle. Mitlesen: die Quelle bleibt, dein Handy holt diese Kontakte weiter von dort, nexfolk gibt sie nicht noch einmal weiter.">
        {qs.length === 0 && <p className="text-sm text-mist-500">Noch keine Konten verbunden.</p>}
        <div className="space-y-2">
          {qs.map((q) => {
            const b = buch(q.buch)
            return (
              <div key={q.id} className={ZEILE}>
                <Cloud className="h-4 w-4 shrink-0 text-accent-400" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-mist-100">{QN[q.art]} · {q.konto}</span>
                  <span className="block text-xs text-mist-500">{q.modus === 'umgezogen' ? `Umgezogen nach „${b?.name ?? ''}“ · ${q.text}` : `Mitgelesen in „${b?.name ?? ''}“ · ${q.text}`}</span>
                </span>
                {q.modus === 'umgezogen' ? (
                  <span className="flex flex-wrap gap-2">
                    <button type="button" className="nn-btn nn-btn-ghost h-9 px-3" onClick={() => nachholenDialog(q.id)}>
                      <Download className="h-4 w-4" aria-hidden />
                      Neue holen{q.neu ? ` (${q.neu})` : ''}
                    </button>
                    <button type="button" className="nn-btn nn-btn-ghost h-9 px-3" onClick={() => zurueckDialog(q.id)}>
                      <Undo2 className="h-4 w-4" aria-hidden />
                      Zurück nach {QN[q.art]}
                    </button>
                  </span>
                ) : (
                  b?.mitlesen && (
                    <label className="flex items-center gap-2 text-xs text-mist-300">
                      <input type="checkbox" className="h-5 w-5 accent-[var(--color-accent-500)]" checked={b.mitlesen.schreiben} onChange={(e) => void zurueckschreiben(b, e.target.checked)} />
                      Änderungen zurückschreiben
                    </label>
                  )
                )}
              </div>
            )
          })}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="nn-btn nn-btn-ghost" onClick={() => quelleDialog('icloud')}>iCloud verbinden</button>
          <button type="button" className="nn-btn nn-btn-ghost" onClick={() => quelleDialog('google')}>Google verbinden</button>
          <button type="button" className="nn-btn nn-btn-ghost" onClick={() => quelleDialog('carddav')}>CardDAV-Server</button>
        </div>
      </Card>
    </div>
  )
}

// ---- Sharing -------------------------------------------------------------------------------------------------------------

export function SharesArea() {
  useFolk()
  const meine = S.buecher.filter((b) => b.besitzer === S.ich)
  const andere = S.buecher.filter((b) => b.besitzer !== S.ich && b.freigaben.some((f) => f.konto === S.ich))
  return (
    <div className="space-y-6">
      <Card icon={Share2} title="Was du teilst" text="Wer ein Adressbuch sieht, wählt selbst, ob es auf seine Geräte kommt. Etiketten, Favoriten und Geschenkideen bleiben bei jedem für sich.">
        <div className="space-y-2">
          {meine.map((b) => (
            <div key={b.id} className={ZEILE}>
              <BuchMark b={b} size={16} />
              <span className="min-w-0 flex-1"><span className="block font-semibold text-mist-100">{b.name}</span><span className="block text-xs text-mist-500">{b.freigaben.length ? b.freigaben.map((f) => `${(KONTEN[f.konto]?.name ?? 'Unbekannt')} (${f.recht === 'lesen' ? 'lesen' : 'ändern'})`).join(', ') : b.mitlesen ? 'Mitgelesen, lässt sich nicht teilen' : 'Nur du'}</span></span>
              <button type="button" className="nn-btn nn-btn-ghost h-9 px-3" disabled={Boolean(b.mitlesen)} onClick={() => teilenDialog(b)}>Teilen</button>
            </div>
          ))}
        </div>
      </Card>
      <Card icon={Share2} title="Was andere mit dir teilen">
        {andere.length === 0 ? (
          <p className="text-sm text-mist-500">Niemand teilt ein Adressbuch mit dir.</p>
        ) : (
          <div className="space-y-2">
            {andere.map((b) => (
              <div key={b.id} className={ZEILE}>
                <BuchMark b={b} size={16} />
                <span className="min-w-0 flex-1"><span className="block font-semibold text-mist-100">{b.name}</span><span className="block text-xs text-mist-500">von {(KONTEN[b.besitzer]?.name ?? 'Unbekannt')} · du darfst {recht(b) === 'lesen' ? 'lesen' : 'ändern'}</span></span>
              </div>
            ))}
          </div>
        )}
        <p className="text-xs text-mist-500">Wird ein Konto gelöscht, geht ein geteiltes Adressbuch an eine Person, die es ändern darf, statt zu verschwinden.</p>
      </Card>
    </div>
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
  const [kopiert, setKopiert] = useState(false)
  if (!stand) return null
  const abo = stand.feed
  const setzen = (neu: Promise<Abo>) => neu.then((feed) => setStand({ ...stand, feed })).catch((e) => notiz(problemText(e)))
  return (
    <>
      <Toggle label="Geburtstage als Kalender-Abo" hint="Eine geheime Adresse, die nextime oder jede andere Kalender-App abonniert." checked={abo.on} onChange={(an) => setzen(erinnernApi.abo(an, abo.age))} />
      {abo.on && (
        <>
          <Toggle label="Alter im Titel" hint="„Ruth Hollis (80)“" checked={abo.age} onChange={(an) => setzen(erinnernApi.abo(true, an))} />
          <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-ink-700 bg-ink-900 px-3 py-2 text-sm">
            <span className="min-w-0 flex-1 font-mono text-xs break-all text-mist-200">{abo.url}</span>
            <button type="button" className="nn-btn nn-btn-ghost h-8 px-2.5 text-xs" onClick={() => void copyText(abo.url).then(setKopiert)}>{kopiert ? 'Kopiert' : 'Kopieren'}</button>
            <button type="button" className="nn-btn nn-btn-ghost h-8 px-2.5 text-xs" onClick={() => setzen(erinnernApi.neu())}>Neue Adresse</button>
          </div>
          <p className="text-xs text-mist-500">In nextime: Kalender hinzufügen › Abonnieren, diese Adresse eintragen. Wer die Adresse kennt, sieht die Geburtstage; „Neue Adresse“ macht die alte ungültig. Es kommen alle Adressbücher, die du siehst, mit Jahrestagen.</p>
        </>
      )}
    </>
  )
}

export function ConnectionCards() {
  useFolk()
  return (
    <div className="space-y-6">
      <Card icon={Plug} title="nextime" text="Geburtstage und Jahrestage als eigener Kalender. So stehen sie auch im Kalender auf dem Handy.">
        <Geburtstagskalender />
      </Card>
      <Card icon={Plug} title="nexmail" text="nexmail holt Kontakte über CardDAV, wie aus iCloud. Dafür ist hier nichts zu bauen: in nexmail unter Kontakte ein CardDAV-Adressbuch verbinden, mit einem Gerätepasswort.">
        <Link to="/settings/devices" className="nn-btn nn-btn-ghost inline-flex w-fit">Gerätepasswort für nexmail anlegen</Link>
      </Card>
      <Card icon={Plug} title="nextasks, nexpaper, nexdiary" text="Kontakte an Aufgaben hängen, Absender von Dokumenten verbinden, Personen im Tagebuch erwähnen: kommt mit einer eigenen Runde, wenn die nex-Apps untereinander verbunden werden.">{null}</Card>
    </div>
  )
}

// ---- Reminders -------------------------------------------------------------------------------------------------------------------

export function RemindersArea() {
  const [stand, setStand] = useErinnern()
  if (!stand) return null
  const e = stand.reminders
  const setzen = (patch: Partial<Erinnern>) =>
    erinnernApi.setzen({ ...e, ...patch }).then(setStand).catch((err) => notiz(problemText(err)))
  const t = (k: 'day' | 'week' | 'round' | 'anniversaries', label: string, hint?: string) => <Toggle label={label} hint={hint} checked={e[k]} onChange={(an) => void setzen({ [k]: an })} />
  return (
    <div className="space-y-6">
      <Card icon={Bell} title="Geburtstage" text="Aus allen Adressbüchern, die du siehst.">
        {t('day', 'Am Tag selbst', `ab ${e.hour}`)}
        {t('week', 'Eine Woche vorher', 'Zeit für ein Geschenk')}
        {t('round', 'Runde Geburtstage zwei Wochen vorher', '30, 40, 50 und so weiter, dazu der 18.')}
        {t('anniversaries', 'Jahrestage genauso')}
        <Select label="Uhrzeit" value={e.hour} options={['07:00', '08:00', '09:00', '18:00'].map((x) => ({ value: x, label: x }))} onChange={(v) => void setzen({ hour: v })} />
      </Card>
      <Card icon={Bell} title="Wie" text="Ist der Geburtstagskalender abonniert (Verbindungen, nextime), erinnert auch dein Kalender. Dann reicht hier eines von beiden.">
        <Toggle label="Mail" hint={stand.mail ? 'An die Adresse deines Kontos, einmal am Tag' : 'Dein Konto hat noch keine Mailadresse (Profil).'} checked={e.mail} onChange={(an) => void setzen({ mail: an })} />
        <p className="text-xs text-mist-500">Mitteilungen im Browser kommen in einer späteren Runde.</p>
      </Card>
    </div>
  )
}

// ---- Take along and move ---------------------------------------------------------------------------------------------------------

export function MoveArea() {
  useFolk()
  const qs = S.quellen.filter((q) => q.besitzer === S.ich && q.modus === 'umgezogen')
  return (
    <div className="space-y-6">
      <Card icon={Download} title="Sichern" text="Als vCard-Datei, die jedes Adressbuch-Programm lesen kann. Was nur in nexfolk lebt, geht nicht mit in die Datei.">
        <div className="flex flex-wrap gap-2">
          <button type="button" className="nn-btn nn-btn-ghost" disabled={!meineBuecher().length} onClick={() => sichern()}>Alle in einer Datei</button>
          {meineBuecher().map((b) => <button key={b.id} type="button" className="nn-btn nn-btn-ghost" onClick={() => sichern(b.id)}>{b.name}.vcf</button>)}
        </div>
      </Card>
      <Card icon={FileUp} title="Laden" text="Eine .vcf-Datei in ein Adressbuch laden. Gruppen aus der Datei werden Etiketten.">
        <button type="button" className="nn-btn nn-btn-ghost w-fit" onClick={vcardDialog}>vCard-Datei laden</button>
      </Card>
      <Card icon={ArrowLeftRight} title="Umziehen und zurück" text="Einmal aus iCloud oder Google holen, später Neues nachholen oder alles zurückschicken. In iCloud und Google wird nie etwas gelöscht.">
        <div className="flex flex-wrap gap-2">
          <button type="button" className="nn-btn nn-btn-ghost" onClick={() => quelleDialog('icloud')}>Aus iCloud umziehen</button>
          <button type="button" className="nn-btn nn-btn-ghost" onClick={() => quelleDialog('carddav')}>Von einem CardDAV-Server umziehen</button>
          <button type="button" className="nn-btn nn-btn-ghost" onClick={() => quelleDialog('google')}>Aus Google umziehen</button>
          {qs.map((q) => <button key={q.id} type="button" className="nn-btn nn-btn-ghost" onClick={() => zurueckDialog(q.id)}>Zurück nach {QN[q.art]}</button>)}
        </div>
        <Link to="/erste-schritte" className="nn-btn-quiet w-fit text-[13px]">Erste Schritte ansehen</Link>
      </Card>
    </div>
  )
}

// ---- Google for every account (server) -------------------------------------------------------------------------------------------

export function GoogleArea() {
  return (
    <Card icon={Cloud} title="Google Kontakte" text="Für „Aus Google“ braucht der Server ein eigenes Projekt in der Google Cloud. Ohne das bleibt der Weg über eine vCard-Datei.">
      <label className="block text-sm"><span className="font-medium text-mist-100">Client-ID</span><input className="nn-field mt-1 font-mono" defaultValue="1234567890-abc.apps.googleusercontent.example" /></label>
      <label className="block text-sm"><span className="font-medium text-mist-100">Client-Geheimnis</span><input className="nn-field mt-1" type="password" defaultValue="geheim" /></label>
      <p className="text-xs text-mist-500">Weiterleitungsadresse für Google: <span className="font-mono">https://folk.hollis.example/api/google/callback</span></p>
      <button type="button" className="nn-btn nn-btn-accent w-fit" onClick={() => notiz('Attrappe: gesichert.')}>Sichern</button>
    </Card>
  )
}
