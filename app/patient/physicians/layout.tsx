import { indexable } from '@/lib/seo'

export const metadata = indexable('/patient/physicians')

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
