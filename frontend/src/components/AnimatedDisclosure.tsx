import { type ReactNode, useId, useLayoutEffect, useRef, useState } from 'react'

interface AnimatedDisclosureProps {
  className: string
  summaryClassName: string
  bodyWrapClassName: string
  bodyClassName: string
  open: boolean
  onToggle: (nextOpen: boolean) => void
  summary: ReactNode
  children: ReactNode
}

export function AnimatedDisclosure({
  className,
  summaryClassName,
  bodyWrapClassName,
  bodyClassName,
  open,
  onToggle,
  summary,
  children,
}: AnimatedDisclosureProps) {
  const bodyId = useId()
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const [contentHeight, setContentHeight] = useState(0)

  useLayoutEffect(() => {
    const node = bodyRef.current
    if (!node) {
      return
    }

    const measure = () => {
      setContentHeight(node.scrollHeight)
    }

    measure()

    if (typeof ResizeObserver === 'undefined') {
      return
    }

    const observer = new ResizeObserver(() => {
      measure()
    })
    observer.observe(node)
    return () => {
      observer.disconnect()
    }
  }, [children])

  return (
    <section className={`${className} ${open ? 'is-open' : ''}`.trim()}>
      <button
        aria-controls={bodyId}
        aria-expanded={open}
        className={summaryClassName}
        onClick={() => onToggle(!open)}
        type="button"
      >
        {summary}
      </button>

      <div className={bodyWrapClassName} id={bodyId} style={{ height: open ? `${contentHeight}px` : '0px' }}>
        <div className={bodyClassName} ref={bodyRef}>
          {children}
        </div>
      </div>
    </section>
  )
}
