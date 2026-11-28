/**
 * "Bearbeiten" for several contacts at once (N6), from the selection bar: company, department and position (what is
 * left empty stays as it is on each card), every label given to all, taken from all or left alone (with how many have
 * it now), and an address book to move them into. One save sends it all and loads once; the window closes when the
 * server took it and says how many changed and how many could only be read.
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Field, Row, Rows, Segment, SelectField } from '../vendor/nexui'
import { Fenster, Leise } from './fenster'
import { notiz, oeffnen } from './host'
import { aendertEtwas, massenAendern, schreibbareIds, type Aenderung } from './mehrere'
import { etiketten, kontakt, pers, schreibbareBuecher, useFolk } from './store'

type Wahl = 'gleich' | 'an' | 'aus'

export function Massen({ ids, zu }: { ids: string[]; zu: () => void }) {
  const { t } = useTranslation()
  useFolk()
  const [firma, setFirma] = useState('')
  const [abteilung, setAbteilung] = useState('')
  const [position, setPosition] = useState('')
  const [wahl, setWahl] = useState<Record<string, Wahl>>({})
  const [ziel, setZiel] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const ks = ids.map(kontakt).filter((k) => k !== undefined)
  const nurLesen = ks.length - schreibbareIds(ids).length
  const aenderung: Aenderung = {
    firma: firma.trim() || undefined,
    abteilung: abteilung.trim() || undefined,
    position: position.trim() || undefined,
    etiketten: Object.fromEntries(Object.entries(wahl).filter(([, w]) => w !== 'gleich').map(([id, w]) => [id, w === 'an'])),
    buch: ziel || undefined,
  }
  const optionen = [
    { value: 'gleich' as const, label: t('folk.bulk.keep') },
    { value: 'an' as const, label: t('folk.bulk.add') },
    { value: 'aus' as const, label: t('folk.bulk.remove') },
  ]

  const sichern = async () => {
    setLaeuft(true)
    const r = await massenAendern(ids, aenderung)
    setLaeuft(false)
    if (!r) return
    zu()
    notiz(t('folk.bulk.done', { count: r.geaendert }) + (r.uebersprungen ? ', ' + t('folk.bulk.skipped', { count: r.uebersprungen }) : '') + '.')
  }

  return (
    <Fenster
      titel={t('folk.bulk.title', { count: ks.length })}
      zu={zu}
      breit
      testId="bulk-edit"
      knoepfe={
        <>
          <Button kind="secondary" icon="X" onClick={zu}>{t('common.cancel')}</Button>
          <Button kind="primary" icon="Check" busy={laeuft} disabled={!aendertEtwas(aenderung) || !ks.length} onClick={() => void sichern()} testId="bulk-save">
            {t('folk.bulk.save')}
          </Button>
        </>
      }
    >
      <Leise>{t('folk.bulk.intro')}</Leise>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t('folk.bulk.org')} value={firma} placeholder={t('folk.bulk.unchanged')} onChange={(e) => setFirma(e.target.value)} />
        <Field label={t('folk.bulk.department')} value={abteilung} placeholder={t('folk.bulk.unchanged')} onChange={(e) => setAbteilung(e.target.value)} />
        <Field label={t('folk.bulk.position')} value={position} placeholder={t('folk.bulk.unchanged')} onChange={(e) => setPosition(e.target.value)} />
      </div>
      {nurLesen > 0 && <Leise>{t('folk.bulk.readOnly', { count: nurLesen })}</Leise>}
      {etiketten().length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium">{t('folk.bulk.labels')}</span>
          <Rows label={t('folk.bulk.labels')} testId="bulk-labels">
            {etiketten().map((e) => (
              <Row
                key={e.id}
                lead={<span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: e.farbe }} />}
                name={e.name}
                sub={t('folk.bulk.have', { count: ks.filter((k) => pers(k).etiketten.includes(e.id)).length, total: ks.length })}
                action={<Segment label={e.name} hideLabel options={optionen} value={wahl[e.id] ?? 'gleich'} onChange={(w) => setWahl({ ...wahl, [e.id]: w })} testId={`bulk-label-${e.id}`} />}
              />
            ))}
          </Rows>
        </div>
      )}
      <SelectField
        label={t('folk.bulk.book')}
        value={ziel}
        onChange={(e) => setZiel(e.target.value)}
        options={[{ value: '', label: t('folk.bulk.bookUnchanged') }, ...schreibbareBuecher().map((b) => ({ value: b.id, label: b.name }))]}
        hints={[t('folk.bulk.bookHint')]}
      />
    </Fenster>
  )
}

export const massenDialog = (ids: string[]) => oeffnen((zu) => <Massen ids={ids} zu={zu} />)
