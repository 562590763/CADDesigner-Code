import { type ClipboardEvent, useEffect, useMemo, useRef, useState } from 'react'
import { Brain, ImagePlus, Send, X } from 'lucide-react'

import { sanitizeAssistantText } from '../lib/chat'
import type { ChatTurn, ComposerImageAttachment, ModelInfo } from '../types'
import { AnimatedDisclosure } from './AnimatedDisclosure'
import { StreamingMarkdown } from './StreamingMarkdown'
import { ToolCallCard } from './ToolCallCard'

interface ConversationViewProps {
  turns: ChatTurn[]
  activeConversationId: string
  isStreaming: boolean
  input: string
  attachments: ComposerImageAttachment[]
  models: ModelInfo[]
  selectedModel: string
  errorMessage: string | null
  onInputChange: (value: string) => void
  onAttachImages: (files: File[]) => void
  onRemoveImage: (attachmentId: string) => void
  onModelChange: (value: string) => void
  onSubmit: () => void
}

interface ImagePreviewState {
  src: string
  label: string
}

const AUTO_SCROLL_THRESHOLD = 120
const AUTO_SCROLL_UP_EPSILON = 6

interface ReasoningCardProps {
  title: string
  text: string
  autoOpen: boolean
}

function ReasoningCard({ title, text, autoOpen }: ReasoningCardProps) {
  const [isOpen, setIsOpen] = useState(autoOpen)

  useEffect(() => {
    if (autoOpen) {
      setIsOpen(true)
    }
  }, [autoOpen])

  return (
    <AnimatedDisclosure
      bodyClassName="reasoning-card-body"
      bodyWrapClassName="reasoning-card-body-wrap"
      className="reasoning-card"
      onToggle={setIsOpen}
      open={isOpen}
      summary={
        <div className="reasoning-card-title">
          <Brain size={14} />
          <strong>{title}</strong>
        </div>
      }
      summaryClassName="reasoning-card-summary"
    >
      <StreamingMarkdown pulseOnMount={autoOpen} text={text} />
    </AnimatedDisclosure>
  )
}

function collectImageFiles(files: Iterable<File>): File[] {
  return Array.from(files).filter((file) => file.type.startsWith('image/'))
}

function collectClipboardImages(event: ClipboardEvent<HTMLTextAreaElement>): File[] {
  return Array.from(event.clipboardData.items)
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null)
}

function isNearTimelineBottom(node: HTMLDivElement): boolean {
  return node.scrollHeight - node.scrollTop - node.clientHeight <= AUTO_SCROLL_THRESHOLD
}

export function ConversationView({
  turns,
  activeConversationId,
  isStreaming,
  input,
  attachments,
  models,
  selectedModel,
  errorMessage,
  onInputChange,
  onAttachImages,
  onRemoveImage,
  onModelChange,
  onSubmit,
}: ConversationViewProps) {
  const timelineRef = useRef<HTMLDivElement | null>(null)
  const shouldAutoScrollRef = useRef(true)
  const pendingConversationScrollRef = useRef(false)
  const lastScrollTopRef = useRef(0)
  const [isDraggingFiles, setIsDraggingFiles] = useState(false)
  const [previewImage, setPreviewImage] = useState<ImagePreviewState | null>(null)

  useEffect(() => {
    const node = timelineRef.current
    if (!node) {
      return
    }

    pendingConversationScrollRef.current = true
    shouldAutoScrollRef.current = true
    node.scrollTop = node.scrollHeight
    lastScrollTopRef.current = node.scrollTop
  }, [activeConversationId])

  useEffect(() => {
    const node = timelineRef.current
    if (!node) {
      return
    }

    const shouldSnapToBottom = pendingConversationScrollRef.current || (isStreaming && shouldAutoScrollRef.current)
    if (!shouldSnapToBottom) {
      return
    }

    node.scrollTop = node.scrollHeight
    lastScrollTopRef.current = node.scrollTop

    if (pendingConversationScrollRef.current && turns.length > 0) {
      pendingConversationScrollRef.current = false
    }
  }, [turns, isStreaming])

  useEffect(() => {
    const node = timelineRef.current
    if (!node) {
      return
    }

    const handleScroll = () => {
      const currentScrollTop = node.scrollTop
      const nearBottom = isNearTimelineBottom(node)
      const scrolledUp = currentScrollTop < lastScrollTopRef.current - AUTO_SCROLL_UP_EPSILON

      if (nearBottom) {
        shouldAutoScrollRef.current = true
      } else if (scrolledUp) {
        shouldAutoScrollRef.current = false
      }

      lastScrollTopRef.current = currentScrollTop
    }

    handleScroll()
    node.addEventListener('scroll', handleScroll)

    return () => {
      node.removeEventListener('scroll', handleScroll)
    }
  }, [])

  const streamingTurnId = useMemo(
    () => (isStreaming ? turns.at(-1)?.id : undefined),
    [isStreaming, turns],
  )

  useEffect(() => {
    if (!previewImage) {
      return
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPreviewImage(null)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [previewImage])

  return (
    <section className="panel-shell chat-panel-shell">
      <header className="panel-header">
        <div className="panel-title-group">
          <h2>Chat</h2>
          <p className="panel-caption">
            {activeConversationId
              ? `Conversation ${activeConversationId.slice(0, 8)}`
              : 'New conversation'}
          </p>
        </div>

        <label className="model-select">
          <span>Model</span>
          <select value={selectedModel} onChange={(event) => onModelChange(event.target.value)}>
            {models.map((model) => (
              <option key={model.id} value={model.id}>
                {model.id}
              </option>
            ))}
          </select>
        </label>
      </header>

      <div className="chat-timeline" ref={timelineRef}>
        {turns.length === 0 ? (
          <div className="empty-state chat-empty-state">
            <h3>Start a conversation</h3>
            <p>Describe the part you want, or paste/drag reference images, and the agent will stream text and tool calls in order.</p>
          </div>
        ) : null}

        {turns.map((turn) => {
          const isActiveStreamingTurn = turn.id === streamingTurnId

          return (
            <article className="turn" key={turn.id}>
              <div className="bubble bubble-user">
                <span className="bubble-role">You</span>
                {turn.userImages.length ? (
                  <div className="user-image-grid">
                    {turn.userImages.map((imageUrl, index) => (
                      <img
                        key={`${turn.id}-${index}`}
                        className="user-image-preview"
                        src={imageUrl}
                        alt={`User attachment ${index + 1}`}
                        onClick={() =>
                          setPreviewImage({
                            src: imageUrl,
                            label: `Conversation image ${index + 1}`,
                          })
                        }
                      />
                    ))}
                  </div>
                ) : null}
                {turn.userText ? <p>{turn.userText}</p> : null}
              </div>

              <div className="assistant-sequence">
                {turn.segments.map((segment) => {
                  if (segment.kind === 'tool') {
                    return <ToolCallCard key={`${segment.id}-${segment.status}`} activity={segment} />
                  }

                  if (segment.kind === 'reasoning') {
                    const visibleReasoning = segment.rawText.trim()
                    if (!visibleReasoning) {
                      return null
                    }

                    return (
                      <ReasoningCard
                        autoOpen={isActiveStreamingTurn}
                        key={segment.id}
                        text={visibleReasoning}
                        title={segment.title}
                      />
                    )
                  }

                  const visibleText = sanitizeAssistantText(segment.rawText)
                  if (!visibleText) {
                    return null
                  }

                  return (
                    <div className="bubble bubble-assistant" key={segment.id}>
                      <span className="bubble-role">Agent</span>
                      <StreamingMarkdown text={visibleText} pulseOnMount={isActiveStreamingTurn} />
                    </div>
                  )
                })}

                {isActiveStreamingTurn && !turn.segments.length ? (
                  <div aria-live="polite" className="bubble bubble-assistant bubble-thinking" role="status">
                    <span className="bubble-role">Agent</span>
                    <div className="thinking-indicator">
                      <div className="thinking-indicator-line">
                        <span className="thinking-indicator-text">Thinking</span>
                        <span aria-hidden="true" className="thinking-indicator-dots">
                          <span className="thinking-indicator-dot" />
                          <span className="thinking-indicator-dot" />
                          <span className="thinking-indicator-dot" />
                        </span>
                      </div>
                      <p>Planning the next step, selecting tools, and preparing the first response.</p>
                    </div>
                  </div>
                ) : null}
              </div>
            </article>
          )
        })}
      </div>

      <footer
        className={`chat-composer-shell ${isDraggingFiles ? 'is-dragging-files' : ''}`}
        onDragEnter={(event) => {
          event.preventDefault()
          setIsDraggingFiles(true)
        }}
        onDragOver={(event) => {
          event.preventDefault()
          setIsDraggingFiles(true)
        }}
        onDragLeave={(event) => {
          event.preventDefault()
          const nextTarget = event.relatedTarget
          if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
            setIsDraggingFiles(false)
          }
        }}
        onDrop={(event) => {
          event.preventDefault()
          setIsDraggingFiles(false)
          const files = collectImageFiles(event.dataTransfer.files)
          if (files.length) {
            onAttachImages(files)
          }
        }}
      >
        {errorMessage ? <div className="error-banner">{errorMessage}</div> : null}
        {attachments.length ? (
          <div className="composer-image-list">
            {attachments.map((attachment) => (
              <div className="composer-image-item" key={attachment.id}>
                <img
                  src={attachment.dataUrl}
                  alt={attachment.name}
                  onClick={() =>
                    setPreviewImage({
                      src: attachment.dataUrl,
                      label: attachment.name,
                    })
                  }
                />
                <div className="composer-image-meta">
                  <span>{attachment.name}</span>
                  <button
                    type="button"
                    className="composer-image-remove"
                    onClick={() => onRemoveImage(attachment.id)}
                    disabled={isStreaming}
                    aria-label={`Remove ${attachment.name}`}
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : null}
        <div className="chat-composer-row">
          <label className="composer-attach-button" aria-label="Attach image">
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={(event) => {
                onAttachImages(collectImageFiles(event.target.files ?? []))
                event.currentTarget.value = ''
              }}
              disabled={isStreaming}
            />
            <ImagePlus size={16} />
          </label>
          <textarea
            className="chat-composer"
            value={input}
            onChange={(event) => onInputChange(event.target.value)}
            onPaste={(event) => {
              const imageFiles = collectClipboardImages(event)
              if (!imageFiles.length) {
                return
              }

              const plainText = event.clipboardData.getData('text/plain')
              if (!plainText) {
                event.preventDefault()
              }
              onAttachImages(imageFiles)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                onSubmit()
              }
            }}
            placeholder="Describe dimensions, constraints, or changes. You can also paste or drag images here..."
            rows={3}
            disabled={isStreaming}
          />

          <button
            type="button"
            className="send-button"
            onClick={onSubmit}
            disabled={isStreaming || (!input.trim() && !attachments.length)}
          >
            <Send size={16} />
          </button>
        </div>
      </footer>

      {previewImage ? (
        <div
          className="image-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={previewImage.label}
          onClick={() => setPreviewImage(null)}
        >
          <div className="image-lightbox-content" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              className="image-lightbox-close"
              onClick={() => setPreviewImage(null)}
              aria-label="Close image preview"
            >
              <X size={18} />
            </button>
            <img src={previewImage.src} alt={previewImage.label} className="image-lightbox-image" />
            <p className="image-lightbox-caption">{previewImage.label}</p>
          </div>
        </div>
      ) : null}
    </section>
  )
}
