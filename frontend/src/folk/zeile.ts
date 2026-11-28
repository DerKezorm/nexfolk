/** The look of a row in the sidebar (a place, an address book), as nexnotes' rows of folders. */
export const ZEILE = 'group relative flex h-8 items-center gap-2 rounded-lg px-2.5 text-[13.5px] outline-offset-[-2px] pointer-coarse:h-11 '
export const zeileKlasse = ({ isActive }: { isActive: boolean }) => ZEILE + (isActive ? 'nn-chosen font-semibold' : 'text-mist-100 hover:bg-ink-800')

/** What a contact row carries while it is dragged (the list sets it): a JSON array of contact ids. */
export const KONTAKTE_TYP = 'application/x-nexfolk-contacts'
