import ScopedMessages from '@/i18n/ScopedMessages'
import PatientShell from './PatientShell'

/** Server layout: sends this portal's messages only, then renders the client shell. */
export default function PatientLayout({ children }: { children: React.ReactNode }) {
  return <ScopedMessages scope='patient'><PatientShell>{children}</PatientShell></ScopedMessages>
}
