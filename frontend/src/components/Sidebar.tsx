import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react'

import type { ConversationSummary } from '../types'

interface SidebarProps {
  collapsed: boolean
  conversations: ConversationSummary[]
  activeConversationId: string
  busy: boolean
  onToggle: () => void
  onCreateConversation: () => void
  onSelectConversation: (conversationId: string) => void
  onDeleteConversation: (conversationId: string) => void
}

function formatDate(value?: string): string {
  if (!value) {
    return 'No activity'
  }

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }

  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function Sidebar({
  collapsed,
  conversations,
  activeConversationId,
  busy,
  onToggle,
  onCreateConversation,
  onSelectConversation,
  onDeleteConversation,
}: SidebarProps) {
  return (
    <aside className={`sidebar ${collapsed ? 'is-collapsed' : ''}`}>
      {collapsed ? (
        <>
          <div className="sidebar-header-actions">
            <button
              type="button"
              className="toolbar-button"
              onClick={onCreateConversation}
              disabled={busy}
              aria-label="Create conversation"
            >
              <Plus size={16} />
            </button>
            <button
              type="button"
              className="toolbar-button"
              onClick={onToggle}
              aria-label="Expand sidebar"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <div className="rail-list">
            {conversations.map((conversation) => {
              const isActive = conversation.conversation_id === activeConversationId
              return (
                <button
                  type="button"
                  key={conversation.conversation_id}
                  className={`rail-item ${isActive ? 'is-active' : ''}`}
                  onClick={() => onSelectConversation(conversation.conversation_id)}
                  disabled={busy}
                  title={conversation.conversation_id}
                >
                  {conversation.conversation_id.slice(0, 2)}
                </button>
              )
            })}
          </div>
        </>
      ) : (
        <>
          <header className="sidebar-header">
            <div className="sidebar-title-block">
              <h1 className="sidebar-title">Conversations</h1>
              <p className="sidebar-caption">{conversations.length} shared sessions</p>
            </div>

            <div className="sidebar-header-actions">
              <button
                type="button"
                className="toolbar-button"
                onClick={onCreateConversation}
                disabled={busy}
                aria-label="Create conversation"
              >
                <Plus size={16} />
              </button>
              <button
                type="button"
                className="toolbar-button"
                onClick={onToggle}
                aria-label="Collapse sidebar"
              >
                <ChevronLeft size={16} />
              </button>
            </div>
          </header>

          <div className="conversation-list">
            {conversations.map((conversation) => {
              const isActive = conversation.conversation_id === activeConversationId
              return (
                <div
                  key={conversation.conversation_id}
                  className={`conversation-row ${isActive ? 'is-active' : ''}`}
                >
                  <button
                    type="button"
                    className={`conversation-item ${isActive ? 'is-active' : ''}`}
                    onClick={() => onSelectConversation(conversation.conversation_id)}
                    disabled={busy}
                  >
                    <div className="conversation-item-primary">
                      <strong>{conversation.conversation_id.slice(0, 8)}</strong>
                      <span>{formatDate(conversation.context_last_activity)}</span>
                    </div>
                    <div className="conversation-item-secondary">
                      {conversation.context_total_messages ?? 0} messages
                    </div>
                  </button>
                  <button
                    type="button"
                    className="conversation-delete-button"
                    onClick={() => onDeleteConversation(conversation.conversation_id)}
                    disabled={busy}
                    aria-label={`Delete conversation ${conversation.conversation_id}`}
                    title="Delete conversation"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )
            })}

            {!conversations.length ? (
              <div className="empty-card">No conversations yet.</div>
            ) : null}
          </div>
        </>
      )}
    </aside>
  )
}
