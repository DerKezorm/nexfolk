/**
 * What nexfolk hands the parts of the shared modules mcp (`vendor/nexmcp`) and verbinden (`vendor/nexverbinden`): its
 * client for their routes, and its words for its AI tools and for the address books a key or a connection may reach.
 */
import { useTranslation } from 'react-i18next'

import { api } from '../../api/client'
import type { McpRequest, McpWords } from '../../vendor/nexmcp'
import type { VerbindenRequest } from '../../vendor/nexverbinden'
import type { AppWords } from '../../vendor/nexschluessel/schluessel'

export const mcpRequest: McpRequest = <T,>(path: string, init: Parameters<McpRequest>[1] = {}) => api<T>(path, init)
export const connectRequest: VerbindenRequest = <T,>(path: string, init: Parameters<VerbindenRequest>[1] = {}) => api<T>(path, init)

/** The tools of `backend/app/services/mcp.py`, in its order. */
export const TOOL_NAMES = ['list_address_books', 'search_contacts', 'read_contact', 'upcoming_birthdays', 'list_labels', 'create_contact', 'update_contact', 'set_labels', 'trash_contact', 'merge_contacts'] as const

export function useMcpWords(): { tools: McpWords; keys: AppWords } {
  const { t } = useTranslation()
  return {
    tools: { tools: Object.fromEntries(TOOL_NAMES.map((name) => [name, t(`mcp.tools.${name}`)])) },
    keys: { areas: t('mcp.areas'), areasAll: t('mcp.areasAll'), areasSome: t('mcp.areasSome') },
  }
}
