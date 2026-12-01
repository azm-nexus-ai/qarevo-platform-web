import PracticeRegister from '@/components/practice/PracticeRegister'
import { indexable } from '@/lib/seo'

export const metadata = indexable('/auth/practice/register')
export default function Page() { return <PracticeRegister /> }
