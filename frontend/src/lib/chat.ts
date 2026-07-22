import type {
  AssistantTextSegment,
  ChatTurn,
  ReasoningSegment,
  RawContentImagePart,
  RawContentTextPart,
  RawChatMessage,
  StreamEventEnvelope,
  StreamPacket,
  ToolNestedEvent,
  ToolSegment,
  TurnSegment,
} from '../types'

const CODE_FILE_PATTERN = /<\|code_file\|>[^<]*?<\/\|code_file(?:\|)?>/g
const OUTPUT_FILE_PATTERN = /<\|output_file\|>[^<]*?<\/\|output_file(?:\|)?>/g
const CODE_FILE_CAPTURE_PATTERN = /<\|code_file\|>([^<]*?)<\/\|code_file(?:\|)?>/g
const OUTPUT_FILE_CAPTURE_PATTERN = /<\|output_file\|>([^<]*?)<\/\|output_file(?:\|)?>/g

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }

  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function rememberRecentString(values: string[], nextValue: string): void {
  const trimmedValue = nextValue.trim()
  if (!trimmedValue) {
    return
  }

  const existingIndex = values.indexOf(trimmedValue)
  if (existingIndex >= 0) {
    values.splice(existingIndex, 1)
  }

  values.push(trimmedValue)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isTextPart(value: unknown): value is RawContentTextPart {
  return isRecord(value) && value.type === 'text' && typeof value.text === 'string'
}

function isImagePart(value: unknown): value is RawContentImagePart {
  return (
    isRecord(value) &&
    value.type === 'image_url' &&
    isRecord(value.image_url) &&
    typeof value.image_url.url === 'string'
  )
}

function cloneSegment(segment: TurnSegment): TurnSegment {
  if (segment.kind === 'text' || segment.kind === 'reasoning') {
    return { ...segment }
  }

  return {
    ...segment,
    nestedEvents: segment.nestedEvents.map((event) => ({ ...event })),
  }
}

function cloneTurn(turn: ChatTurn): ChatTurn {
  return {
    ...turn,
    segments: turn.segments.map(cloneSegment),
  }
}

function createTextSegment(rawText = ''): AssistantTextSegment {
  return {
    kind: 'text',
    id: makeId('text'),
    rawText,
  }
}

function createReasoningSegment(title: string, rawText = ''): ReasoningSegment {
  return {
    kind: 'reasoning',
    id: makeId('reasoning'),
    title,
    rawText,
  }
}

function createToolSegment(toolCallId: string, toolName: string): ToolSegment {
  return {
    kind: 'tool',
    id: makeId('tool'),
    toolCallId,
    toolName: toolName || 'tool',
    status: 'pending',
    argumentsPreview: '',
    detailPreview: '',
    nestedEvents: [],
  }
}

function upsertNestedToolEvent(
  tool: ToolSegment,
  nestedToolCallId: string,
  title: string,
): ToolNestedEvent {
  const existing = tool.nestedEvents.find(
    (item) => item.nestedToolCallId === nestedToolCallId && nestedToolCallId,
  )

  if (existing) {
    if (title) {
      existing.title = title
    }
    return existing
  }

  const event: ToolNestedEvent = {
    id: makeId('tool-nested'),
    nestedToolCallId,
    title,
    status: 'info',
    argumentsPreview: '',
    detailLabel: 'Detail',
    detailPreview: '',
  }
  tool.nestedEvents.push(event)
  return event
}

function appendNarrativeNestedEvent(
  tool: ToolSegment,
  title: string,
  detailLabel: 'Response' | 'Reasoning',
  deltaText: string,
): ToolNestedEvent {
  const lastEvent = tool.nestedEvents.at(-1)
  if (
    lastEvent &&
    lastEvent.title === title &&
    lastEvent.detailLabel === detailLabel &&
    lastEvent.status === 'info'
  ) {
    lastEvent.detailPreview += deltaText
    return lastEvent
  }

  const event: ToolNestedEvent = {
    id: makeId('tool-narrative'),
    nestedToolCallId: makeId('tool-narrative-call'),
    title,
    status: 'info',
    argumentsPreview: '',
    detailLabel,
    detailPreview: deltaText,
  }
  tool.nestedEvents.push(event)
  return event
}

function upsertToolSegment(
  nextTurn: ChatTurn,
  toolCallId: string,
  toolName: string,
): ToolSegment {
  const existing = nextTurn.segments.find(
    (segment): segment is ToolSegment =>
      segment.kind === 'tool' && segment.toolCallId === toolCallId,
  )

  if (existing) {
    if (toolName && !existing.toolName) {
      existing.toolName = toolName
    }
    return existing
  }

  const nextSegment = createToolSegment(toolCallId, toolName)
  nextTurn.segments.push(nextSegment)
  return nextSegment
}

function appendText(
  nextTurn: ChatTurn,
  rawText: string,
  mergeWithPrevious: boolean,
): ChatTurn {
  if (!rawText) {
    return nextTurn
  }

  nextTurn.responseText += rawText

  const lastSegment = nextTurn.segments.at(-1)
  if (mergeWithPrevious && lastSegment?.kind === 'text') {
    lastSegment.rawText += rawText
    return nextTurn
  }

  nextTurn.segments.push(createTextSegment(rawText))
  return nextTurn
}

function appendReasoning(nextTurn: ChatTurn, rawText: string, title = 'Reasoning'): ChatTurn {
  if (!rawText) {
    return nextTurn
  }

  const lastSegment = nextTurn.segments.at(-1)
  if (lastSegment?.kind === 'reasoning' && lastSegment.title === title) {
    lastSegment.rawText += rawText
    return nextTurn
  }

  nextTurn.segments.push(createReasoningSegment(title, rawText))
  return nextTurn
}

export function sanitizeAssistantText(text: string): string {
  return text
    .replace(CODE_FILE_PATTERN, '')
    .replace(OUTPUT_FILE_PATTERN, '')
    .replace(/\n\s*\n\s*\n/g, '\n\n')
    .trim()
}

export function extractArtifactTagPaths(messages: RawChatMessage[]): {
  codePaths: string[]
  modelPaths: string[]
} {
  const codePaths: string[] = []
  const modelPaths: string[] = []

  for (const message of messages) {
    if (message.role !== 'assistant') {
      continue
    }

    const text = contentToText(message.content)
    const codeMatches = text.matchAll(CODE_FILE_CAPTURE_PATTERN)
    const modelMatches = text.matchAll(OUTPUT_FILE_CAPTURE_PATTERN)

    for (const match of codeMatches) {
      if (match[1]) {
        rememberRecentString(codePaths, match[1])
      }
    }

    for (const match of modelMatches) {
      if (match[1]) {
        rememberRecentString(modelPaths, match[1])
      }
    }
  }

  return {
    codePaths: [...codePaths].reverse(),
    modelPaths: [...modelPaths].reverse(),
  }
}

export function contentToText(content: unknown): string {
  if (content == null) {
    return ''
  }

  if (typeof content === 'string') {
    return content
  }

  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (isRecord(item)) {
          if (item.type === 'text') {
            return typeof item.text === 'string' ? item.text : ''
          }
          if (item.type === 'image_url') {
            return '[Image]'
          }
        }

        return String(item)
      })
      .filter(Boolean)
      .join('\n')
      .trim()
  }

  return String(content)
}

export function parseUserMessageContent(content: unknown): {
  text: string
  imageUrls: string[]
} {
  if (typeof content === 'string') {
    return { text: content, imageUrls: [] }
  }

  if (!Array.isArray(content)) {
    return { text: contentToText(content), imageUrls: [] }
  }

  const textParts: string[] = []
  const imageUrls: string[] = []

  for (const item of content) {
    if (isTextPart(item)) {
      textParts.push(item.text)
      continue
    }

    if (isImagePart(item)) {
      imageUrls.push(item.image_url.url)
    }
  }

  return {
    text: textParts.join('\n').trim(),
    imageUrls,
  }
}

export function compactPreview(value: unknown): string {
  if (value == null) {
    return ''
  }

  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) {
      return ''
    }

    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (typeof parsed === 'object' && parsed !== null) {
        return JSON.stringify(parsed, null, 2)
      }
    } catch {
      return value
    }

    return value
  }

  if (typeof value === 'object') {
    try {
      return JSON.stringify(value, null, 2)
    } catch {
      return String(value)
    }
  }

  return String(value)
}

export function createTurn(userText: string, userImages: string[] = []): ChatTurn {
  return {
    id: makeId('turn'),
    userText,
    userImages,
    responseText: '',
    segments: [],
  }
}

export function appendAssistantTextBlock(turn: ChatTurn, rawText: string): ChatTurn {
  const nextTurn = cloneTurn(turn)
  return appendText(nextTurn, rawText, false)
}

function eventEnvelopeFromPacket(packet: StreamPacket): StreamEventEnvelope | null {
  if (!isRecord(packet.data)) {
    return null
  }

  const nestedEvent = packet.data.event
  if (!isRecord(nestedEvent)) {
    return null
  }

  return nestedEvent as StreamEventEnvelope
}

function nestedEventTitle(data: Record<string, unknown>, fallbackName: string): string {
  const sourceToolName = typeof data.source_tool_name === 'string' ? data.source_tool_name : ''
  const nestedToolName = typeof data.nested_tool_name === 'string' ? data.nested_tool_name : fallbackName
  const subagentLabel = typeof data.subagent_label === 'string' ? data.subagent_label : ''

  if (sourceToolName && sourceToolName !== nestedToolName) {
    return `${sourceToolName} > ${nestedToolName}`
  }

  if (nestedToolName) {
    return nestedToolName
  }

  return subagentLabel || 'step'
}

function applySubagentNestedEvent(
  tool: ToolSegment,
  eventName: string,
  data: unknown,
): ToolSegment {
  if (!isRecord(data)) {
    return tool
  }

  const nestedToolCallId = String(data.nested_tool_call_id ?? '')
  const title = nestedEventTitle(data, 'step')

  if (eventName === 'subagent_tool_start') {
    const nestedEvent = upsertNestedToolEvent(tool, nestedToolCallId, title)
    nestedEvent.status = 'running'
    nestedEvent.argumentsPreview = compactPreview(data.arguments)
    nestedEvent.detailLabel = 'Progress'
    nestedEvent.detailPreview = ''
    return tool
  }

  if (eventName === 'subagent_tool_end') {
    const nestedEvent = upsertNestedToolEvent(tool, nestedToolCallId, title)
    nestedEvent.status = 'completed'
    if (!nestedEvent.argumentsPreview) {
      nestedEvent.argumentsPreview = compactPreview(data.arguments)
    }
    nestedEvent.detailLabel = 'Result'
    nestedEvent.detailPreview = compactPreview(data.result)
    return tool
  }

  if (eventName === 'subagent_tool_error') {
    const nestedEvent = upsertNestedToolEvent(tool, nestedToolCallId, title)
    nestedEvent.status = 'error'
    if (!nestedEvent.argumentsPreview) {
      nestedEvent.argumentsPreview = compactPreview(data.arguments)
    }
    nestedEvent.detailLabel = 'Error'
    nestedEvent.detailPreview = compactPreview(data.error_message)
    return tool
  }

  if (eventName === 'subagent_custom') {
    const title = String(data.custom_event_name ?? 'custom event')
    const nestedEvent = upsertNestedToolEvent(tool, nestedToolCallId, title)
    nestedEvent.status = 'info'
    nestedEvent.detailLabel = 'Detail'
    nestedEvent.detailPreview = compactPreview(data.data)
    return tool
  }

  if (eventName === 'subagent_response') {
    const subagentLabel = String(data.subagent_label ?? 'subagent')
    const deltaText =
      typeof data.delta_text === 'string' ? data.delta_text : compactPreview(data.delta_text)

    appendNarrativeNestedEvent(
      tool,
      `${subagentLabel} response`,
      'Response',
      deltaText,
    )
    return tool
  }

  if (eventName === 'subagent_reasoning') {
    const subagentLabel = String(data.subagent_label ?? 'subagent')
    const deltaReasoning =
      typeof data.delta_reasoning === 'string'
        ? data.delta_reasoning
        : compactPreview(data.delta_reasoning)

    appendNarrativeNestedEvent(
      tool,
      `${subagentLabel} reasoning`,
      'Reasoning',
      deltaReasoning,
    )
    return tool
  }

  if (eventName === 'subagent_status') {
    const title = String(data.phase ?? 'status')
    const subagentLabel = String(data.subagent_label ?? 'subagent')
    const nestedEvent = upsertNestedToolEvent(
      tool,
      `status-${subagentLabel}-${title}`,
      `${subagentLabel} ${title}`,
    )
    nestedEvent.status = title === 'finished' ? 'completed' : 'info'
    nestedEvent.detailLabel = 'Detail'
    nestedEvent.detailPreview = compactPreview(data.message ?? data.target_file_path)
    return tool
  }

  return tool
}

export function applyStreamPacketToTurn(turn: ChatTurn, packet: StreamPacket): ChatTurn {
  const nextTurn = cloneTurn(turn)

  if (packet.event === 'response') {
    if (isRecord(packet.data)) {
      if (typeof packet.data.delta_reasoning === 'string') {
        appendReasoning(nextTurn, packet.data.delta_reasoning)
      }

      if (typeof packet.data.delta_text === 'string') {
        return appendText(nextTurn, packet.data.delta_text, true)
      }
    }
    return nextTurn
  }

  const event = eventEnvelopeFromPacket(packet)
  if (!event) {
    return nextTurn
  }

  const toolCallId = String(event.tool_call_id ?? '')
  const toolName = String(event.tool_name ?? 'tool')

  if (packet.event === 'tool_call_start') {
    const tool = upsertToolSegment(nextTurn, toolCallId, toolName)
    tool.status = 'running'
    tool.argumentsPreview = compactPreview(event.arguments)
    return nextTurn
  }

  if (packet.event === 'tool_call_end') {
    const tool = upsertToolSegment(nextTurn, toolCallId, toolName)
    tool.status = 'completed'
    if (!tool.argumentsPreview) {
      tool.argumentsPreview = compactPreview(event.arguments)
    }
    tool.detailPreview = compactPreview(event.result)
    return nextTurn
  }

  if (packet.event === 'tool_call_error') {
    const tool = upsertToolSegment(nextTurn, toolCallId, toolName)
    tool.status = 'error'
    if (!tool.argumentsPreview) {
      tool.argumentsPreview = compactPreview(event.arguments)
    }
    tool.detailPreview = compactPreview(
      event.error_message ?? event.error ?? 'Tool call failed',
    )
    return nextTurn
  }

  const subagentEventName =
    packet.event === 'custom_event' ? String(event.event_name ?? '') : packet.event

  if (subagentEventName.startsWith('subagent_')) {
    if (!toolCallId) {
      return nextTurn
    }

    const tool = upsertToolSegment(nextTurn, toolCallId, toolName)
    applySubagentNestedEvent(tool, subagentEventName, event.data)
    return nextTurn
  }

  return nextTurn
}

export function buildChatTurns(messages: RawChatMessage[]): ChatTurn[] {
  const turns: ChatTurn[] = []
  let currentTurn: ChatTurn | null = null

  const flushTurn = (): void => {
    if (currentTurn) {
      turns.push(currentTurn)
      currentTurn = null
    }
  }

  for (const message of messages) {
    if (message.role === 'user') {
      flushTurn()
      const parsedUserContent = parseUserMessageContent(message.content)
      currentTurn = createTurn(parsedUserContent.text, parsedUserContent.imageUrls)
      continue
    }

    if (!currentTurn) {
      currentTurn = createTurn('')
    }

    if (message.role === 'assistant') {
      const assistantText = contentToText(message.content)
      if (assistantText) {
        currentTurn = appendAssistantTextBlock(currentTurn, assistantText)
      }

      const toolCalls = message.tool_calls ?? []
      for (const toolCall of toolCalls) {
        const functionInfo = toolCall.function ?? {}
        const tool = upsertToolSegment(
          currentTurn,
          String(toolCall.id ?? ''),
          String(functionInfo.name ?? 'tool'),
        )
        tool.status = 'running'
        tool.argumentsPreview = compactPreview(functionInfo.arguments)
      }
      continue
    }

    if (message.role === 'tool') {
      const tool = upsertToolSegment(
        currentTurn,
        String(message.tool_call_id ?? ''),
        'tool',
      )
      tool.status = 'completed'
      tool.detailPreview = compactPreview(contentToText(message.content))
    }
  }

  flushTurn()
  return turns
}
