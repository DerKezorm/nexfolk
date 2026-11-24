/** nexfolk's areas of the settings, in nexfolk' cards (`Card`, `Toggle`, `Select`). */
import { ArrowLeftRight, Bell, BookUser, Cloud, Download, FileUp, Inbox, Plug, Share2, Undo2 } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Card, Select, Toggle } from '../pages/settings/ui'
import { KONTEN } from './data'
import { buchHinzu, nachholenDialog, quelleDialog, teilenDialog, vcardDialog, zurueckDialog } from './dialogs'
import { notiz } from './host'
import {
  standardSetzen, buch, changed, meineBuecher, quellName, recht, S, schreibbareBuecher, useFolk, vorname, zaehle } from './store'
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
                      <input type="checkbox" className="h-5 w-5 accent-[var(--color-accent-500)]" checked={b.mitlesen.schreiben} onChange={(e) => { b.mitlesen!.schreiben = e.target.checked; changed() }} />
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

export function ConnectionCards() {
  useFolk()
  const v = S.verbindungen
  const knopf = (app: 'nextime' | 'nextasks' | 'nexpaper' | 'nexdiary') => (
    <button type="button" className={v[app].an ? 'nn-btn-quiet text-[13px] text-bad-500' : 'nn-btn nn-btn-ghost h-9 px-3'} onClick={() => { v[app].an = !v[app].an; changed(); notiz(v[app].an ? `Mit ${app} verbunden. (In der Attrappe ohne Schlüssel.)` : `${app} getrennt.`) }}>
      {v[app].an ? 'Trennen' : 'Verbinden'}
    </button>
  )
  return (
    <div className="space-y-6">
      <Card icon={Plug} title="nextime" text="Geburtstage und Jahrestage als eigener Kalender „Geburtstage“. So stehen sie auch im Kalender auf dem Handy.">
        {v.nextime.an ? (
          <>
            <Toggle label="Alter im Titel" hint="„Ruth Hollis (80)“" checked={v.nextime.alter} onChange={(an) => { v.nextime.alter = an; changed() }} />
            <div className="flex flex-wrap gap-1.5">
              {meineBuecher().map((b) => {
                const an = v.nextime.buecher.includes(b.id)
                return <button key={b.id} type="button" aria-pressed={an} onClick={() => { v.nextime.buecher = an ? v.nextime.buecher.filter((x) => x !== b.id) : [...v.nextime.buecher, b.id]; changed() }} className={'rounded-md px-2 py-[3px] text-[12.5px] ' + (an ? 'nn-chosen font-semibold' : 'bg-ink-800 text-mist-300')}>{b.name}</button>
              })}
            </div>
          </>
        ) : null}
        {knopf('nextime')}
      </Card>
      <Card icon={Plug} title="nexmail" text="nexmail holt Kontakte über CardDAV, wie aus iCloud. Dafür ist hier nichts zu bauen: in nexmail unter Kontakte ein CardDAV-Adressbuch verbinden, mit einem Gerätepasswort.">
        <Link to="/settings/devices" className="nn-btn nn-btn-ghost inline-flex w-fit">Gerätepasswort für nexmail anlegen</Link>
      </Card>
      <Card icon={Plug} title="nextasks" text="Kontakte an Aufgaben hängen. „Klempner anrufen“ zeigt dann Nummer und Adresse.">{knopf('nextasks')}</Card>
      <Card icon={Plug} title="nexpaper" text="Absender von Dokumenten mit Kontakten verbinden. Der Kontakt zeigt dann seine Rechnungen und Verträge.">{knopf('nexpaper')}</Card>
      <Card icon={Plug} title="nexdiary" text="Personen im Tagebuch erwähnen. Der Kontakt zeigt keine Tage, das Tagebuch bleibt privat.">{knopf('nexdiary')}</Card>
    </div>
  )
}

// ---- Reminders -------------------------------------------------------------------------------------------------------------------

export function RemindersArea() {
  useFolk()
  const e = S.erinnern
  const t = (k: keyof typeof e, label: string, hint?: string) => <Toggle label={label} hint={hint} checked={Boolean(e[k])} onChange={(an) => { (e as Record<string, unknown>)[k] = an; changed() }} />
  return (
    <div className="space-y-6">
      <Card icon={Bell} title="Geburtstage" text="Aus allen Adressbüchern, die du siehst.">
        {t('tag', 'Am Tag selbst', `um ${e.uhr}`)}
        {t('woche', 'Eine Woche vorher', 'Zeit für ein Geschenk')}
        {t('rund', 'Runde Geburtstage zwei Wochen vorher', '30, 40, 50 und so weiter, dazu der 18.')}
        {t('tageAuch', 'Jahrestage genauso')}
        <Select label="Uhrzeit" value={e.uhr} options={['07:00', '08:00', '09:00', '18:00'].map((x) => ({ value: x, label: x }))} onChange={(v) => { e.uhr = v; changed() }} />
      </Card>
      <Card icon={Bell} title="Wie" text="Ist der Geburtstagskalender in nextime verbunden, erinnert auch dein Kalender. Dann reicht hier eines von beiden.">
        {t('browser', 'Mitteilung im Browser und in der installierten Web-App')}
        {t('mail', 'Mail', KONTEN[S.ich].mail)}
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
