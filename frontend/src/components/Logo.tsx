import { useTheme } from '../lib/useTheme'

/** The two looks of the mark: the tile, its fine border, the card file in plum (sketch until the icon round). */
// eslint-disable-next-line react-refresh/only-export-components
export const LOGO_COLORS = {
  light: { tile: '#ffffff', border: '#8a4f7d', borderOpacity: 0.4, card: '#8a4f7d', person: '#7a3f6d' },
  dark: { tile: '#170f15', border: '#c48ab5', borderOpacity: 0.45, card: '#c48ab5', person: '#e0bfd6' },
} as const

/** A card on its stand (a rotary card file): the mark of nexfolk, in the look of the app (light or dark). */
export function LogoMark({ size = 32, title }: { size?: number; title?: string }) {
  const theme = useTheme()
  const look = LOGO_COLORS[theme]
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} data-testid="logo-mark" data-look={theme}>
      <rect x="2" y="2" width="60" height="60" rx="16" fill={look.tile} />
      <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="15.3" fill="none" stroke={look.border} strokeOpacity={look.borderOpacity} strokeWidth="1.5" />
      <rect x="12" y="14" width="40" height="28" rx="6" fill="none" stroke={look.card} strokeWidth="4.5" />
      <path d="M22 9v7M42 9v7" stroke={look.card} strokeWidth="4.5" strokeLinecap="round" />
      <circle cx="25" cy="26" r="4.5" fill={look.person} />
      <path d="M34 24h10M34 31h7" stroke={look.person} strokeWidth="3.5" strokeLinecap="round" />
      <path d="M32 42v11M21 54h22" stroke={look.card} strokeWidth="4.5" strokeLinecap="round" />
    </svg>
  )
}

/** The mark with the name, written as the family writes it: NEX in the text's color, FOLK in plum. */
export function Logo({ size = 32, withWordmark = false }: { size?: number; withWordmark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark size={size} title={withWordmark ? undefined : 'nexfolk'} />
      {withWordmark && <Wordmark />}
    </span>
  )
}

export function Wordmark({ className = 'text-lg' }: { className?: string }) {
  return (
    <span className={className + ' font-bold tracking-tight text-mist-100'} data-testid="wordmark" aria-label="nexfolk">
      <span aria-hidden>NEX</span>
      <span aria-hidden className="nn-wordmark-accent">
        FOLK
      </span>
    </span>
  )
}
