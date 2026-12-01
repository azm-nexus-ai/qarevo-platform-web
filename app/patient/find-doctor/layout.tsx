import { indexable } from '@/lib/seo'

export const metadata = indexable('/patient/find-doctor')

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
