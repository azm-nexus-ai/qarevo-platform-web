import ScopedMessages from '@/i18n/ScopedMessages'
import DoctorShell from './DoctorShell'

/** Server layout: sends this portal's messages only, then renders the client shell. */
export default function DoctorLayout({ children }: { children: React.ReactNode }) {
  return <ScopedMessages scope='doctor'><DoctorShell>{children}</DoctorShell></ScopedMessages>
}
