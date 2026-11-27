/**
 * Notifications in the browser in the interface: the boxes "This browser" and "Browsers with notifications" of the
 * kit's card "Auf welchem Weg" (`NotifyWays`, plan "Einstellungen" E57/E59, as nexnotes' `NotificationsArea`), and
 * the part of the frame that signs this browser up again after a new sign-in and follows a tapped notification.
 * The logic is `push.ts`.
 */
import { useCallback, useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { problemText } from '../lib/errors'
import { formatMoment, Notice, type NotifyWays } from '../vendor/nexui'
import { allowBrowser, browserState, listenForOpen, pushApi, renewBrowser, stopBrowser, type BrowserState, type PushDevices } from './push'

type Ways = ComponentProps<typeof NotifyWays>

/** The name of a browser in the list: "Chrome on Windows", or what is known of it. */
export function browserName(entry: { browser: string; system: string }, t: (key: string, values?: Record<string, string>) => string): string {
  if (entry.browser && entry.system) return t('folk.push.browserOn', { browser: entry.browser, system: entry.system })
  return entry.browser || entry.system || t('folk.push.otherBrowser')
}

/** The boxes of the browser for `NotifyWays`, and how many browsers get notifications (the hint in "Birthdays").
 * `null` while loading. */
export function useBrowserWays(): { browser: Ways['browser']; browsers: Ways['browsers']; notices: ReactNode; count: number } | null {
  const { t, i18n } = useTranslation()
  const [devices, setDevices] = useState<PushDevices | null>(null)
  const [here, setHere] = useState<BrowserState | null>(null)
  const [busy, setBusy] = useState(false)
  const [probing, setProbing] = useState(false)
  const [problem, setProblem] = useState('')
  const [done, setDone] = useState('')

  const load = useCallback(() => {
    pushApi.devices().then(setDevices, (error) => setProblem(problemText(error)))
    void browserState().then(setHere)
  }, [])
  useEffect(load, [load])

  const run = async (work: () => Promise<unknown>, success = '') => {
    setBusy(true)
    setProblem('')
    setDone('')
    try {
      await work()
      if (success) setDone(success)
    } catch (error) {
      setProblem(problemText(error))
    } finally {
      setBusy(false)
      load()
    }
  }

  const notices = (
    <>
      {problem && <Notice tone="danger" testId="notify-problem">{problem}</Notice>}
      {done && <Notice tone="ok" testId="notify-done">{done}</Notice>}
    </>
  )
  if (!devices || here === null) return null
  const note = here === 'denied' ? t('folk.push.deniedHelp') : here === 'unsupported' ? t('folk.push.unsupportedHelp') : undefined
  return {
    count: devices.browsers.length,
    notices,
    browser: {
      on: here === 'on',
      onTurnOn: () => void run(async () => setHere(await allowBrowser())),
      onTurnOff: () => void run(async () => setHere(await stopBrowser())),
      onProbe:
        here === 'on'
          ? () => {
              setProbing(true)
              void run(() => pushApi.probe(), t('folk.push.probeSent')).finally(() => setProbing(false))
            }
          : undefined,
      busy,
      probing,
      disabled: here === 'denied' || here === 'unsupported',
      note,
    },
    browsers: {
      items: devices.browsers.map((entry) => ({
        id: String(entry.id),
        name: browserName(entry, t),
        detail: entry.since ? t('folk.push.since', { when: formatMoment(entry.since, i18n.language) }) : undefined,
        current: entry.this,
      })),
      busy,
      onRemove: (id) => {
        const entry = devices.browsers.find((found) => String(found.id) === id)
        if (entry?.this) void run(async () => setHere(await stopBrowser()))
        else void run(() => pushApi.remove(id))
      },
    },
  }
}

/** In the frame while signed in: this browser signed up again after a new sign-in (while its permission stands), and
 * a tapped notification opens its page in this window. */
export function PushShell() {
  const navigate = useNavigate()
  useEffect(() => {
    void renewBrowser().catch(() => undefined)
    return listenForOpen((path) => navigate(path))
  }, [navigate])
  return null
}
