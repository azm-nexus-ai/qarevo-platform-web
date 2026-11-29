import ScopedMessages from '@/i18n/ScopedMessages'
import PracticeShell from './PracticeShell'

/** Server layout: sends this portal's messages only, then renders the client shell. */
export default function PracticeLayout({ children }: { children: React.ReactNode }) {
  return <ScopedMessages scope='practice'><PracticeShell>{children}</PracticeShell></ScopedMessages>
}
