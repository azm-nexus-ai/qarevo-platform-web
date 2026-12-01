import { PracticeLogin } from '@/components/practice/PracticeAuth'
import { indexable } from '@/lib/seo'

export const metadata = indexable('/auth/practice/login')
export default function Page() { return <PracticeLogin /> }
