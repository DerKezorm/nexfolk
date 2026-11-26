/**
 * Settings, "Connections" (plan "Einstellungen", Verbindungen), in the plan's order as far as nexfolk has it: no iPhone
 * app of its own (no card "Geräte"; the address book programs are "Auf iPhone und Co"), not installable (no card "Auf
 * diesem Gerät installieren"), no connection with a key to another nex app; then nexfolk's own cards, which register in
 * `CONNECTION_SECTIONS` (`extensions.ts`: nextime, nexmail, the round to come), then "API-Schlüssel" of the shared
 * key module and last "KI-Werkzeuge (MCP)" (since the module mcp, MCP plan decision 1).
 */
import { Fragment } from 'react'

import { CONNECTION_SECTIONS } from '../../extensions'
import { ApiKeysCard, ToolsCard } from './keyCards'

export function ConnectionsTab() {
  return (
    <>
      {CONNECTION_SECTIONS.map((section) => (
        <Fragment key={section.key}>{section.render()}</Fragment>
      ))}
      <ApiKeysCard />
      <ToolsCard />
    </>
  )
}
