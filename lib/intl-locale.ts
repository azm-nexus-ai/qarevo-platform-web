/**
 * The tag for formatting dates and numbers in the app's language: German, or British English
 * (day before month, as in "10 Jul 2030"). Never the browser's own language, which would mix US
 * dates into an English page and differ between devices.
 */
export function intlLocale(locale: string | null | undefined): 'de-DE' | 'en-GB' {
  return typeof locale === 'string' && locale.toLowerCase().startsWith('de') ? 'de-DE' : 'en-GB'
}
