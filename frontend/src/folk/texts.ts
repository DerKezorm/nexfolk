/**
 * The frame's texts spoken for nexfolk: the places where the frame talks of notes
 * (settings areas, keys for programs, column widths). Laid over the shipped texts once, before the first render.
 */
import i18n from 'i18next'

function deepReplace(node: unknown): unknown {
  if (typeof node === 'string') return node.replace(/nexfolk/g, 'nexfolk').replace(/NEXFOLK/g, 'NEXFOLK')
  if (Array.isArray(node)) return node.map(deepReplace)
  if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, deepReplace(v)]))
  return node
}

const de = {
  settings: {
    areas: {
      appearance: { title: 'Darstellung', text: 'Wie nexfolk auf diesem Gerät aussieht und wie Namen erscheinen.' },
      connections: { title: 'Verbindungen', text: 'nextime, nexmail, nextasks und Programme, die mit deinen Kontakten arbeiten.' },
      security: { title: 'Sicherheit', text: 'Anmeldung, Passwort, zweiter Faktor und wo du angemeldet bist.' },
      books: { title: 'Adressbücher und Konten', text: 'Deine Adressbücher, wohin neue Kontakte gehen, und die Konten, aus denen nexfolk Kontakte holt.' },
      shares: { title: 'Freigaben', text: 'Welche Adressbücher du mit wem teilst und was andere mit dir teilen.' },
      devices: { title: 'Auf iPhone und Co', text: 'Deine Adressbücher auf iPhone, Android, Mac, Thunderbird und Outlook.' },
      reminders: { title: 'Erinnerungen', text: 'Wann und wie nexfolk an Geburtstage und Jahrestage erinnert.' },
      move: { title: 'Mitnehmen und umziehen', text: 'Kontakte als vCard sichern, Dateien laden, aus iCloud oder Google umziehen und zurück.' },
      google: { title: 'Google einrichten', text: 'Die Anbindung an Google Kontakte für alle Konten dieses Servers.' },
      general: { title: 'Allgemein', text: 'Grenzen, Funktionen für alle Konten und eigene Sprachen.' },
    },
  },
  columns: { list: 'Breite der Kontaktliste' },
  tokens: {
    section: { text: 'Ein API-Token lässt ein Programm deine Kontakte lesen und, wenn du willst, schreiben, etwa n8n, Home Assistant oder ein Skript. Er darf nie mehr als dein Konto.' },
    list: { foldersAll: 'alle Adressbücher', folders_one: '{{count}} Adressbuch', folders_other: '{{count}} Adressbücher' },
    dialog: { readHint: 'Kontakte, Adressbücher, Etiketten und Suche lesen.', writeHint: 'Dazu Kontakte anlegen, ändern und verschieben.', folders: 'Adressbücher', foldersAll: 'Alle Adressbücher', foldersSome: 'Nur diese Adressbücher …' },
  },
}

const en = {
  settings: {
    areas: {
      books: { title: 'Address books and accounts', text: 'Your address books, where new contacts go, and the accounts nexfolk takes contacts from.' },
      shares: { title: 'Sharing', text: 'Which address books you share with whom, and what others share with you.' },
      devices: { title: 'On iPhone and more', text: 'Your address books on iPhone, Android, Mac, Thunderbird and Outlook.' },
      reminders: { title: 'Reminders', text: 'When and how nexfolk reminds you of birthdays and anniversaries.' },
      move: { title: 'Take along and move', text: 'Save contacts as vCard, load files, move from iCloud or Google and back.' },
      google: { title: 'Set up Google', text: 'The connection to Google Contacts for every account of this server.' },
    },
  },
  columns: { list: 'Width of the contact list' },
}

/** In the frame's own sections "Notizen" become "Kontakte"; the few sentences where that is not enough are set below. */
function kontakteStattNotizen(node: unknown): unknown {
  if (typeof node === 'string') return node.replace(/\{\{count\}\} Notiz\b/g, '{{count}} Kontakt').replace(/Notizen/g, 'Kontakte').replace(/notes/g, 'contacts')
  if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, kontakteStattNotizen(v)]))
  return node
}
const RAHMEN = ['about', 'accounts', 'me', 'server', 'setup', 'session']

const deSaetze = {
  about: { subtitle: 'Kontakte für Familien und kleine Gruppen, selbst gehostet.' },
  server: {
    logHint: 'Vier Stufen. Die beiden tiefen schalten sich nach einer Stunde selbst ab. Nie Inhalte von Kontakten, Passwörter oder Schlüssel.',
    restoreTitles: { own: 'Namen stehen nur bei deinen eigenen Kontakten.' },
    confirm: { backup_download: { text: 'Sie enthält jeden Kontakt und jedes Konto. Sie ist nicht verschlüsselt.' } },
    backupHolds: 'Eine Sicherung enthält alle Adressbücher und Kontakte samt Papierkorb, die Konten mit ihren Freigaben, Geräten und API-Token und die Einstellungen des Servers.',
  },
}

for (const [lang, patch] of [['de', de], ['en', en]] as const) {
  const current = deepReplace(i18n.getResourceBundle(lang, 'translation')) as Record<string, unknown>
  for (const teil of RAHMEN) if (current[teil]) current[teil] = kontakteStattNotizen(current[teil])
  i18n.addResourceBundle(lang, 'translation', current, true, true)
  i18n.addResourceBundle(lang, 'translation', patch, true, true)
  if (lang === 'de') i18n.addResourceBundle(lang, 'translation', deSaetze, true, true)
}
