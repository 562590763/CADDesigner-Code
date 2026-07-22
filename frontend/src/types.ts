export type MessageRole = 'system' | 'user' | 'assistant' | 'tool'

export interface RawToolCall {
  id?: string
  type?: string
  function?: {
    name?: string
    arguments?: unknown
  }
}

export interface RawContentTextPart {
  type: 'text'
  text: string
}

export interface RawContentImagePart {
  type: 'image_url'
  image_url: {
    url: string
    detail?: string
  }
}

export type RawMessageContentPart = RawContentTextPart | RawContentImagePart

export interface RawChatMessage {
  role: MessageRole
  content?: unknown
  name?: string | null
  tool_calls?: RawToolCall[] | null
  tool_call_id?: string | null
}

export interface ModelInfo {
  id: string
  object: string
  created: number
  owned_by: string
}

export interface ConversationSummary {
  conversation_id: string
  marker_file?: string
  is_active?: boolean
  context_start_time?: string
  context_last_activity?: string
  context_total_messages?: number
  context_has_summary?: boolean
  sketch_total_items?: number
  sketch_max_items?: number
  sketch_memory_usage?: number
}

export interface ConversationDetail {
  conversation_id: string
  created_at: string
  last_accessed: string
  message_count: number
  sketch_stats?: {
    total_items?: number
    total_accesses?: number
    memory_usage_percent?: number
  }
}

export interface ArtifactFileInfo {
  path: string
  content?: string | null
  content_type?: string
  url?: string
}

export interface LatestArtifactsResponse {
  conversation_id: string
  code_file: ArtifactFileInfo | null
  code_files: ArtifactFileInfo[]
  model_file: ArtifactFileInfo | null
  model_files: ArtifactFileInfo[]
  output_files: string[]
}

export type ToolStatus = 'pending' | 'running' | 'completed' | 'error'
export type ToolNestedEventStatus = 'running' | 'completed' | 'error' | 'info'

export interface AssistantTextSegment {
  kind: 'text'
  id: string
  rawText: string
}

export interface ReasoningSegment {
  kind: 'reasoning'
  id: string
  title: string
  rawText: string
}

export interface ToolSegment {
  kind: 'tool'
  id: string
  toolCallId: string
  toolName: string
  status: ToolStatus
  argumentsPreview: string
  detailPreview: string
  nestedEvents: ToolNestedEvent[]
}

export interface ToolNestedEvent {
  id: string
  nestedToolCallId: string
  title: string
  status: ToolNestedEventStatus
  argumentsPreview: string
  detailLabel: string
  detailPreview: string
}

export type TurnSegment = AssistantTextSegment | ReasoningSegment | ToolSegment

export interface ChatTurn {
  id: string
  userText: string
  userImages: string[]
  responseText: string
  segments: TurnSegment[]
}

export interface ComposerImageAttachment {
  id: string
  name: string
  dataUrl: string
}

export interface StreamPacket {
  event: string
  data: unknown
}

export interface StreamEventEnvelope {
  tool_call_id?: string
  tool_name?: string
  arguments?: unknown
  result?: unknown
  error?: string
  error_message?: string
  event_name?: string
  data?: unknown
}
