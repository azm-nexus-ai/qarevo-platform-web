import { indexable } from '@/lib/seo'

export const metadata = indexable('/auth/doctor/login')

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
