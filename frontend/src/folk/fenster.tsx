/**
 * The frame of nexfolk's windows that open from its settings (and the same windows from the sidebar), built only from
 * the ui kit (plan "Einstellungen"): the kit's `Dialog` with its close button, the content in one column, the buttons
 * at the end on the right, a refusal as a `Notice`.
 */
import type { ReactNode } from 'react'

import { Buttons, Dialog, Notice, useNexuiTexts } from '../vendor/nexui'

export function Fenster({ titel, zu, breit = false, knoepfe, testId, children }: {
  titel: string
  zu: () => void
  breit?: boolean
  knoepfe?: ReactNode
  testId?: string
  children: ReactNode
}) {
  const kit = useNexuiTexts()
  return (
    <Dialog title={titel} onClose={zu} closeLabel={kit.close} wide={breit} testId={testId}>
      <div className="flex flex-col gap-3 text-sm">
        {children}
        {knoepfe && <Buttons end>{knoepfe}</Buttons>}
      </div>
    </Dialog>
  )
}

export function Fehler({ text }: { text: string }) {
  return text ? (
    <div role="alert">
      <Notice tone="danger">{text}</Notice>
    </div>
  ) : null
}

/** A sentence in the muted color of the kit. */
export function Leise({ children }: { children: ReactNode }) {
  return <p className="m-0 text-xs leading-4 text-[var(--nexui-text-muted)]">{children}</p>
}
