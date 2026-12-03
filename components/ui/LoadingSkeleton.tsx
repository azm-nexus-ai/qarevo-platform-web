import type { CSSProperties } from 'react'

/** One placeholder shape in the page's own colours; it shimmers only when motion is allowed. */
export function Skeleton({ className = '', style }: { className?: string; style?: CSSProperties }) {
  return <span aria-hidden='true' className={`q-skeleton ${className}`} style={style} />
}

type Variant = 'list' | 'cards' | 'detail' | 'dashboard'
const keys = (count: number) => Array.from({ length: count }, (_, index) => index)

/**
 * The shape of the content that is on its way, instead of a lone "Loading" line. Assistive technology
 * hears the label once through a status; sighted users see where rows, cards or fields will appear.
 */
export function LoadingSkeleton({ label, variant = 'list', rows, className = '' }: { label: string; variant?: Variant; rows?: number; className?: string }) {
  return <div aria-busy='true' className={`min-w-0 ${className}`}>
    <p role='status' className='sr-only'>{label}</p>
    {variant === 'cards' && <div aria-hidden='true' className='grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr))]'>
      {keys(rows ?? 3).map(key => <div key={key} className='grid gap-3 rounded-2xl border border-theme bg-surface p-4'>
        <Skeleton className='h-3.5 w-1/2 rounded-md' /><Skeleton className='h-8 w-2/5 rounded-lg' /><Skeleton className='h-3 w-4/5 rounded-md' />
      </div>)}
    </div>}
    {variant === 'detail' && <div aria-hidden='true' className='grid gap-5 rounded-2xl border border-theme bg-surface p-5 sm:p-6'>
      <div className='flex items-center gap-4'><Skeleton className='size-14 shrink-0 rounded-full' />
        <div className='grid flex-1 gap-2'><Skeleton className='h-5 w-2/5 rounded-md' /><Skeleton className='h-3.5 w-3/5 rounded-md' /></div></div>
      <div className='grid gap-4 sm:grid-cols-2'>
        {keys(rows ?? 4).map(key => <div key={key} className='grid gap-2'><Skeleton className='h-3 w-1/3 rounded-md' /><Skeleton className='h-11 w-full rounded-xl' /></div>)}
      </div>
    </div>}
    {variant === 'dashboard' && <div aria-hidden='true' className='grid gap-5'>
      <div className='grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr))]'>
        {keys(4).map(key => <div key={key} className='grid gap-3 rounded-2xl border border-theme bg-surface p-4'><Skeleton className='h-3.5 w-1/2 rounded-md' /><Skeleton className='h-8 w-1/3 rounded-lg' /></div>)}
      </div>
      <div className='grid gap-5 lg:grid-cols-2'>
        {keys(2).map(key => <div key={key} className='grid gap-3 rounded-2xl border border-theme bg-surface p-5'>
          <Skeleton className='h-5 w-1/3 rounded-md' />{keys(3).map(line => <Skeleton key={line} className='h-12 w-full rounded-xl' />)}
        </div>)}
      </div>
    </div>}
    {variant === 'list' && <ul aria-hidden='true' className='m-0 grid list-none gap-2 p-0'>
      {keys(rows ?? 4).map(key => <li key={key} className='flex items-center gap-3 rounded-xl border border-theme bg-surface p-3'>
        <Skeleton className='size-10 shrink-0 rounded-full' />
        <span className='grid min-w-0 flex-1 gap-2'><Skeleton className='h-3.5 rounded-md' style={{ width: `${62 - (key % 4) * 8}%` }} /><Skeleton className='h-3 w-1/3 rounded-md' /></span>
        <span className='hidden shrink-0 sm:block'><Skeleton className='h-8 w-20 rounded-lg' /></span>
      </li>)}
    </ul>}
  </div>
}
