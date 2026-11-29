import ScopedMessages from '@/i18n/ScopedMessages'
import AdminShell from './AdminShell'

/** Server layout: sends this portal's messages only, then renders the client shell. */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <ScopedMessages scope='admin'><AdminShell>{children}</AdminShell></ScopedMessages>
}
