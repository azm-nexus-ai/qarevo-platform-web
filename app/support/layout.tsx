import SharedRouteShell from '@/components/layout/SharedRouteShell'
import ScopedMessages from '@/i18n/ScopedMessages'
export default function SupportLayout({ children }: { children: React.ReactNode }) {
  return <ScopedMessages scope='support'><SharedRouteShell>{children}</SharedRouteShell></ScopedMessages>
}
