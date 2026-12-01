import { indexable } from '@/lib/seo'

export const metadata = indexable('/auth/sign-up')

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
