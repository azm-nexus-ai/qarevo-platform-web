'use client'
import { useRef, type ReactNode } from 'react'

/**
 * Tilts its card a few degrees towards a mouse pointer, with a soft highlight. Touch, keyboard and
 * reduced-motion users get the flat card; nothing about the content changes.
 */
export default function Tilt3D({ children, max = 6, className, style }: { children: ReactNode; max?: number; className?: string; style?: React.CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null)
  const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const move = (event: React.PointerEvent<HTMLDivElement>) => {
    const node = ref.current
    if (!node || event.pointerType !== 'mouse' || reduced()) return
    const box = node.getBoundingClientRect(), x = (event.clientX - box.left) / box.width - .5, y = (event.clientY - box.top) / box.height - .5
    node.style.transform = `perspective(900px) rotateX(${(-y * max).toFixed(2)}deg) rotateY(${(x * max).toFixed(2)}deg) translateZ(0)`
    node.style.setProperty('--glare-x', `${((x + .5) * 100).toFixed(0)}%`); node.style.setProperty('--glare-y', `${((y + .5) * 100).toFixed(0)}%`)
  }
  const leave = () => { const node = ref.current; if (node) node.style.transform = '' }
  return <div ref={ref} className={`tilt-3d ${className ?? ''}`} style={style} onPointerMove={move} onPointerLeave={leave}>{children}</div>
}
