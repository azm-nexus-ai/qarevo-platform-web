import PracticeRegister from '@/components/practice/PracticeRegister'
import RegistrationPanel from '@/components/marketing/RegistrationPanel'
import { indexable } from '@/lib/seo'

export const metadata = indexable('/auth/practice/register')

/** Practice registration uses the same frame as patient and physician registration. */
export default function Page() {
  return <div className='registration-frame'>
    <RegistrationPanel audience='practices' />
    <div className='registration-frame-main'><PracticeRegister /></div>
  </div>
}
