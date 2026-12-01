import { indexable } from '@/lib/seo'

export const metadata = indexable('/auth/doctor-register')

export default function DoctorRegisterLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return <>{children}</>
}
