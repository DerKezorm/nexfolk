/**
 * My account › Appearance (plan "Einstellungen", "Darstellung"): for nexfolk only the card "Aussehen" of every app
 * (konten's `AppearanceCard`: light, dark, as the system, at the account on every device). nexfolk keeps no look of its
 * own (no paper, no lists to arrange).
 */
import { authApi } from '../../api/client'
import { notiz } from '../../folk/host'
import { problemText } from '../../lib/errors'
import { applyMode } from '../../lib/theme'
import { useAuth } from '../../state/auth'
import { AppearanceCard } from '../../vendor/nexkonten/AccountCards'
import { themeOf } from '../../vendor/nexkonten/konten'

/**
 * Light, dark or as the system, at the account on every device: shown at once, saved at the account
 * (`PUT /api/me/theme`); a refusal puts the choice back.
 */
export function AppearanceArea() {
  const { me, setMe } = useAuth()
  if (!me) return null
  const before = me.theme ?? ''
  return (
    <AppearanceCard
      theme={me.theme}
      onChange={(value) => {
        applyMode(value)
        setMe({ ...me, theme: value })
        authApi.theme(value).then(setMe, (error: unknown) => {
          setMe({ ...me, theme: before })
          applyMode(themeOf(before))
          notiz(problemText(error))
        })
      }}
    />
  )
}
