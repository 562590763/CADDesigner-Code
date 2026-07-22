import type {
  RawMessageContentPart,
  ConversationDetail,
  ConversationSummary,
  LatestArtifactsResponse,
  ModelInfo,
  RawChatMessage,
  StreamPacket,
} from '../types'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, '') ?? ''

function buildUrl(path: string): string {
  if (!API_BASE_URL) {
    return path
  }

  return `${API_BASE_URL}${path}`
}

async function parseError(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as {
      error?: { message?: string }
      message?: string
    }
    return payload.error?.message ?? payload.message ?? response.statusText
  } catch {
    return response.statusText
  }
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(buildUrl(path), {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.headers ?? {}),
    },
  })

  if (!response.ok) {
    throw new Error(await parseError(response))
  }

  return (await response.json()) as T
}

export async function getHealth(): Promise<{ status: string }> {
  return fetchJson('/health')
}

export async function listModels(): Promise<ModelInfo[]> {
  const response = await fetchJson<{ data: ModelInfo[] }>('/v1/models')
  return response.data ?? []
}

export async function listConversations(): Promise<ConversationSummary[]> {
  const response = await fetchJson<{ conversations: ConversationSummary[] }>('/v1/conversations')
  return response.conversations ?? []
}

export async function createConversation(): Promise<{ conversation_id: string }> {
  return fetchJson('/v1/conversations', {
    method: 'POST',
  })
}

export async function deleteConversation(
  conversationId: string,
): Promise<{ deleted: boolean; conversation_id: string }> {
  return fetchJson(`/v1/conversations/${conversationId}`, {
    method: 'DELETE',
  })
}

export async function getConversationDetail(
  conversationId: string,
): Promise<ConversationDetail> {
  return fetchJson(`/v1/conversations/${conversationId}`)
}

export async function getConversationHistory(
  conversationId: string,
): Promise<RawChatMessage[]> {
  const response = await fetchJson<{ messages: RawChatMessage[] }>(
    `/v1/conversations/${conversationId}/history`,
  )
  return response.messages ?? []
}

export async function getLatestArtifacts(
  conversationId: string,
): Promise<LatestArtifactsResponse> {
  return fetchJson(`/v1/conversations/${conversationId}/artifacts/latest`)
}

export function getConversationArtifactUrl(conversationId: string, path: string): string {
  return buildUrl(`/v1/conversations/${conversationId}/artifacts/raw?path=${encodeURIComponent(path)}`)
}

export async function probeConversationArtifact(
  conversationId: string,
  path: string,
): Promise<boolean> {
  try {
    const url = getConversationArtifactUrl(conversationId, path)
    const headResponse = await fetch(url, { method: 'HEAD' })
    if (headResponse.ok) {
      return true
    }

    if (headResponse.status !== 405) {
      return false
    }

    const getResponse = await fetch(url, {
      headers: {
        Accept: '*/*',
      },
    })
    return getResponse.ok
  } catch {
    return false
  }
}

export async function readConversationArtifactText(
  conversationId: string,
  path: string,
): Promise<string | null> {
  try {
    const response = await fetch(getConversationArtifactUrl(conversationId, path), {
      headers: {
        Accept: 'text/plain, text/x-python, */*',
      },
    })

    if (!response.ok) {
      return null
    }

    return await response.text()
  } catch {
    return null
  }
}

function flushPacket(
  currentEvent: string,
  dataLines: string[],
): StreamPacket | null {
  if (!dataLines.length) {
    return null
  }

  const payloadText = dataLines.join('\n')
  let payload: unknown = { raw: payloadText }
  try {
    payload = JSON.parse(payloadText)
  } catch {
    payload = { raw: payloadText }
  }

  return {
    event: currentEvent || 'message',
    data: payload,
  }
}

async function consumeSseStream(
  stream: ReadableStream<Uint8Array>,
  onPacket: (packet: StreamPacket) => void,
): Promise<void> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let currentEvent = 'message'
  let dataLines: string[] = []

  const processLines = (chunk: string): void => {
    const lines = chunk.split(/\r?\n/)
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      if (line === '') {
        const packet = flushPacket(currentEvent, dataLines)
        currentEvent = 'message'
        dataLines = []
        if (packet) {
          onPacket(packet)
        }
        continue
      }

      if (line.startsWith(':')) {
        continue
      }

      if (line.startsWith('event:')) {
        currentEvent = line.slice(6).trim() || 'message'
        continue
      }

      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart())
      }
    }
  }

  while (true) {
    const { value, done } = await reader.read()
    if (done) {
      if (buffer) {
        processLines(`${buffer}\n`)
      }

      const packet = flushPacket(currentEvent, dataLines)
      if (packet) {
        onPacket(packet)
      }
      break
    }

    buffer += decoder.decode(value, { stream: true })
    processLines(buffer)
  }
}

export async function streamChatEvents(options: {
  conversationId?: string
  model: string
  messageContent: string | RawMessageContentPart[]
  onPacket: (packet: StreamPacket) => void
}): Promise<{ conversationId: string }> {
  const response = await fetch(buildUrl('/v1/chat/events'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      ...(options.conversationId
        ? { 'X-Conversation-ID': options.conversationId }
        : {}),
    },
    body: JSON.stringify({
      model: options.model,
      messages: [{ role: 'user', content: options.messageContent }],
      stream: true,
    }),
  })

  if (!response.ok) {
    throw new Error(await parseError(response))
  }

  if (!response.body) {
    throw new Error('Streaming response body is missing')
  }

  await consumeSseStream(response.body, options.onPacket)

  return {
    conversationId:
      response.headers.get('X-Conversation-ID') ?? options.conversationId ?? '',
  }
}
