/**
 * Imprint details about people (managing directors, a direct phone number) come from server
 * settings, not from this public repository (see REP-008): IMPRINT_REPRESENTATIVES (entries
 * separated by ";"), IMPRINT_PHONE and, once assigned, IMPRINT_VAT_ID. Company facts that are
 * public anyway (name, address, register entry, contact mailbox) live in lib/company.ts.
 */
const PHONE = /^\+?[0-9 ()/-]{6,24}$/
const VAT_ID = /^DE[0-9]{9}$/

export function imprintRepresentatives(): string[] {
  return (process.env.IMPRINT_REPRESENTATIVES || '').split(';').map(entry => entry.trim()).filter(entry => entry && entry.length <= 120).slice(0, 6)
}

export function imprintPhone(): string {
  const value = (process.env.IMPRINT_PHONE || '').trim()
  return PHONE.test(value) ? value : ''
}

export function imprintVatId(): string {
  const value = (process.env.IMPRINT_VAT_ID || '').replace(/\s/g, '').toUpperCase()
  return VAT_ID.test(value) ? value : ''
}

export const telHref = (phone: string) => 'tel:' + phone.replace(/[^+0-9]/g, '')
