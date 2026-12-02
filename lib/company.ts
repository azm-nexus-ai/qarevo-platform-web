/** Public company and support details (deliverables 23, 34 and 44, confirmed by the owner on 1-2 Dec 2026). */
export const COMPANY = {
  name: 'Qarevo Health GmbH',
  street: 'Allmendweg 21',
  postalCode: '68809',
  city: 'Neulußheim',
  email: 'info@qarevohealth.com',
  registerCourt: 'Amtsgericht Mannheim',
  registerNumber: 'HRB 754092',
} as const

export const SUPPORT_EMAIL = 'support@qarevohealth.com'
export const COMPANY_DOMAIN = 'qarevohealth.com'
export const companyAddressLine = () => `${COMPANY.name} · ${COMPANY.street} · ${COMPANY.postalCode}\u00a0${COMPANY.city}`
