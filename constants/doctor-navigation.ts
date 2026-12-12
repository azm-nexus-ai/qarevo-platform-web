import { ICONS } from '@/constants/icons'

export type DoctorNavItem = {
  label: string
  icon: string | readonly string[]
  href: string
}

export const DOCTOR_ROUTES = {
  dashboard: '/doctor/dashboard',
  workspace: '/doctor/workspace',
  triage: '/doctor/triage',
  appointments: '/doctor/appointments',
  patients: '/doctor/patients',
  practices: '/doctor/practices',
  independentPractice: '/doctor/independent-practice',
  messages: '/doctor/messages',
  carePlans: '/doctor/care-plans',
  prescriptions: '/doctor/prescriptions',
  labOrders: '/doctor/lab-orders',
  notifications: '/doctor/notifications',
  videoConsultation: '/doctor/video-consultation',
  outcomes: '/doctor/outcomes',
  profile: '/doctor/profile',
  settings: '/doctor/settings',
  support: '/support',
  logout: '/auth/doctor/login',
} as const

export const DOCTOR_SIDEBAR_ITEMS: DoctorNavItem[] = [
  { label: 'Dashboard', icon: ICONS.activity, href: DOCTOR_ROUTES.dashboard },
  { label: 'Workspace', icon: ICONS.steth, href: DOCTOR_ROUTES.workspace },
  { label: 'Triage', icon: ICONS.activity, href: DOCTOR_ROUTES.triage },
  { label: 'Appointments', icon: ICONS.calendar, href: DOCTOR_ROUTES.appointments },
  { label: 'Patients', icon: ICONS.user, href: DOCTOR_ROUTES.patients },
  { label: 'My Practices', icon: ICONS.user, href: DOCTOR_ROUTES.practices },
  { label: 'Independent Practice', icon: ICONS.shield, href: DOCTOR_ROUTES.independentPractice },
  { label: 'Messages', icon: ICONS.message, href: DOCTOR_ROUTES.messages },
  { label: 'Care Plans', icon: ICONS.brain, href: DOCTOR_ROUTES.carePlans },
  { label: 'Prescriptions', icon: ICONS.pill, href: DOCTOR_ROUTES.prescriptions },
  { label: 'Lab Orders', icon: ICONS.cpu, href: DOCTOR_ROUTES.labOrders },
  { label: 'Notifications', icon: ICONS.info, href: DOCTOR_ROUTES.notifications },
  { label: 'Video Consultation', icon: ICONS.video, href: DOCTOR_ROUTES.videoConsultation },
  { label: 'Outcomes', icon: ICONS.heart, href: DOCTOR_ROUTES.outcomes },
  { label: 'Profile', icon: ICONS.shield, href: DOCTOR_ROUTES.profile },
  { label: 'Settings', icon: ICONS.info, href: DOCTOR_ROUTES.settings },
  { label: 'Help & Support', icon: ICONS.help, href: DOCTOR_ROUTES.support },
  { label: 'Logout', icon: ICONS.logout, href: DOCTOR_ROUTES.logout },
]

export function isDoctorNavActive(pathname: string, href: string) {
  if (href === DOCTOR_ROUTES.dashboard) return pathname === DOCTOR_ROUTES.dashboard
  if (href === DOCTOR_ROUTES.workspace) return pathname.startsWith('/doctor/workspace') || pathname.startsWith('/doctor/clinical-records')
  if (href === DOCTOR_ROUTES.appointments) {
    return (
      pathname.startsWith('/doctor/appointments') ||
      pathname.startsWith('/doctor/video-consultation')
    )
  }
  if (href === DOCTOR_ROUTES.triage) return pathname.startsWith('/doctor/triage')
  if (href === DOCTOR_ROUTES.patients) return pathname.startsWith('/doctor/patients')
  if (href === DOCTOR_ROUTES.messages) return pathname.startsWith('/doctor/messages')
  if (href === DOCTOR_ROUTES.carePlans) return pathname.startsWith('/doctor/care-plans')
  if (href === DOCTOR_ROUTES.prescriptions) return pathname.startsWith('/doctor/prescriptions')
  if (href === DOCTOR_ROUTES.labOrders) return pathname.startsWith('/doctor/lab-orders')
  if (href === DOCTOR_ROUTES.videoConsultation) return pathname.startsWith('/doctor/video-consultation')
  if (href === DOCTOR_ROUTES.outcomes) return pathname.startsWith('/doctor/outcomes')
  if (href === DOCTOR_ROUTES.profile) return pathname.startsWith('/doctor/profile')
  if (href === DOCTOR_ROUTES.settings) return pathname.startsWith('/doctor/settings')
  if (href === DOCTOR_ROUTES.support) return pathname.startsWith('/support')
  if (href === DOCTOR_ROUTES.independentPractice) return pathname.startsWith('/doctor/independent-practice')
  return pathname === href
}
