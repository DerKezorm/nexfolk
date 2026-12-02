/**
 * What each area of the settings shows, in the order of the plan "Einstellungen": only cards. The cards stay in their
 * files (`AccountTab`, `AppearanceArea`, `ConnectionsTab`, `GeneralCards`, `keyCards`, `SignInArea`, `MailArea`,
 * `StorageArea`, `AccountsTab`, `LogCard`, `AboutArea`, nexfolk's own in `folk/settings.tsx` and `folk/geraete.tsx`); an
 * area only picks them.
 */
import { ImmichServerCard } from '../../immich/Cards'
import { BooksArea, DevicesArea, GoogleArea, MoveArea, NotificationsArea, SharesArea } from '../../folk/settings'
import { AboutArea } from './AboutArea'
import { AccountsTab } from './AccountsTab'
import { AccountTab } from './AccountTab'
import { AppearanceArea } from './AppearanceArea'
import type { AreaSlug } from './areas'
import { ConnectionsOperatorCard } from './connectCards'
import { ConnectionsTab } from './ConnectionsTab'
import { LanguagesCard } from './GeneralCards'
import { AllKeysCard, InterfacesCard } from './keyCards'
import { LogCard } from './LogCard'
import { MailArea } from './MailArea'
import { SignInArea } from './SignInArea'
import { StorageArea } from './StorageArea'

export function AreaContent({ area }: { area: AreaSlug }) {
  switch (area) {
    case 'profile':
    case 'security':
      return <AccountTab part={area} />
    case 'appearance':
      return <AppearanceArea />
    case 'books':
      return <BooksArea />
    case 'shares':
      return <SharesArea />
    case 'devices':
      return <DevicesArea />
    case 'move':
      return <MoveArea />
    case 'notifications':
      return <NotificationsArea />
    case 'connections':
      return <ConnectionsTab />
    case 'general':
      return <LanguagesCard />
    case 'server-connections':
      // E67: the operator's mirror of My account › Connections: the other nex apps, Immich, then the interfaces.
      return (
        <>
          <ConnectionsOperatorCard />
          <ImmichServerCard />
          <InterfacesCard />
        </>
      )
    case 'sign-in':
      return <SignInArea />
    case 'mail':
      return <MailArea />
    case 'storage':
      return <StorageArea />
    case 'google':
      return <GoogleArea />
    case 'accounts':
      return (
        <>
          <AccountsTab />
          <AllKeysCard />
        </>
      )
    case 'log':
      return <LogCard />
    case 'about':
      return <AboutArea />
  }
}
