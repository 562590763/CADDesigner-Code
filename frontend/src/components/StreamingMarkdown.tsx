import { useEffect, useMemo, useRef } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

interface StreamingMarkdownProps {
  text: string
  className?: string
  pulseOnMount?: boolean
}

interface PositionPoint {
  offset?: number
}

interface HastNode {
  type: string
  value?: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
  position?: {
    start?: PositionPoint
    end?: PositionPoint
  }
}

function createDeltaSpanNode(text: string): HastNode {
  return {
    type: 'element',
    tagName: 'span',
    properties: { className: ['stream-delta'] },
    children: [{ type: 'text', value: text }],
  }
}

function splitTextNodeByOffset(node: HastNode, boundary: number): HastNode[] {
  const value = typeof node.value === 'string' ? node.value : ''
  const start = node.position?.start?.offset
  const end = node.position?.end?.offset

  if (!value || typeof start !== 'number' || typeof end !== 'number') {
    return [node]
  }

  if (boundary <= start) {
    return [createDeltaSpanNode(value)]
  }

  if (boundary >= end) {
    return [node]
  }

  const splitIndex = Math.max(0, Math.min(value.length, boundary - start))
  const stableText = value.slice(0, splitIndex)
  const deltaText = value.slice(splitIndex)
  const nextNodes: HastNode[] = []

  if (stableText) {
    nextNodes.push({ ...node, value: stableText })
  }

  if (deltaText) {
    nextNodes.push(createDeltaSpanNode(deltaText))
  }

  return nextNodes.length ? nextNodes : [node]
}

function applyStreamingDelta(node: HastNode, boundary: number): void {
  const children = Array.isArray(node.children) ? node.children : null
  if (!children?.length) {
    return
  }

  const nextChildren: HastNode[] = []
  for (const child of children) {
    if (child.type === 'text') {
      nextChildren.push(...splitTextNodeByOffset(child, boundary))
      continue
    }

    applyStreamingDelta(child, boundary)
    nextChildren.push(child)
  }

  node.children = nextChildren
}

function createStreamingDeltaPlugin(boundary: number | null) {
  return () => (tree: HastNode) => {
    if (boundary === null) {
      return
    }

    applyStreamingDelta(tree, boundary)
  }
}

export function StreamingMarkdown({
  text,
  className = 'markdown-body',
  pulseOnMount = false,
}: StreamingMarkdownProps) {
  const previousTextRef = useRef('')
  const hasCommittedRef = useRef(false)

  const deltaBoundary = useMemo(() => {
    const previousText = previousTextRef.current

    if (!hasCommittedRef.current) {
      if (pulseOnMount && text) {
        return 0
      }
      return null
    }

    if (!text || text === previousText || !text.startsWith(previousText)) {
      return null
    }

    return previousText.length
  }, [pulseOnMount, text])

  const rehypePlugins = useMemo(
    () => [createStreamingDeltaPlugin(deltaBoundary)],
    [deltaBoundary],
  )

  useEffect(() => {
    previousTextRef.current = text
    hasCommittedRef.current = true
  }, [text])

  return (
    <div className={className}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={rehypePlugins}>
        {text}
      </ReactMarkdown>
    </div>
  )
}
