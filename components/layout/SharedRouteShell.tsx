'use client'
import type { ReactNode } from 'react'
import { usePortalRole } from '@/lib/portal-navigation'
import PatientLayout from '@/app/patient/PatientShell'
import DoctorLayout from '@/app/doctor/DoctorShell'
import AdminLayout from '@/app/admin/AdminShell'
import PracticeLayout from '@/app/practice/PracticeShell'

/**
 * Shared authenticated routes inherit their existing role layout and authorization. These are the
 * client shells; the portal's server layout.tsx only adds its messages, which /support provides itself.
 */
export default function SharedRouteShell({ children }: { children: ReactNode }) {
  const role = usePortalRole()
  if (role === 'patient') return <PatientLayout>{children}</PatientLayout>
  if (role === 'doctor') return <DoctorLayout>{children}</DoctorLayout>
  if (role === 'admin') return <AdminLayout>{children}</AdminLayout>
  if (role === 'practice') return <PracticeLayout>{children}</PracticeLayout>
  return <>{children}</>
}
