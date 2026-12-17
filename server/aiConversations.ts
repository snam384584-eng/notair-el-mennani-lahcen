import crypto from 'crypto';

export type AiContextScope = 'INTERNAL_STAFF' | 'CLIENT_PORTAL';

export interface AiMessageRecord {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  citedDossierIds: string[];
  citedDocumentIds: string[];
  feedbackRating?: 'UP' | 'DOWN';
  feedbackNote?: string;
  createdAt: string;
}

export interface AiConversationRecord {
  conversationId: string;
  contextScope: AiContextScope;
  dossierId: string | null;
  clientTrackingToken: string | null;
  ownerUid: string | null;
  createdAt: string;
  updatedAt: string;
  messages: AiMessageRecord[];
}

const conversationsStore = new Map<string, AiConversationRecord>();

export function appendAiTurn(input: {
  conversationId?: string;
  contextScope: AiContextScope;
  dossierId?: string | null;
  clientTrackingToken?: string | null;
  ownerUid?: string | null;
  userMessage: string;
  assistantReply: string;
  citedDossierIds: string[];
  citedDocumentIds: string[];
}): { conversation: AiConversationRecord; assistantMessageId: string } {
  const now = new Date().toISOString();
  let conv = input.conversationId
    ? conversationsStore.get(input.conversationId)
    : undefined;

  // Enforce strict scope isolation: never mix INTERNAL_STAFF and CLIENT_PORTAL in the same thread
  if (conv && conv.contextScope !== input.contextScope) {
    conv = undefined;
  }

  if (!conv) {
    const conversationId = `conv-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    conv = {
      conversationId,
      contextScope: input.contextScope,
      dossierId: input.dossierId || null,
      clientTrackingToken: input.clientTrackingToken || null,
      ownerUid: input.ownerUid || null,
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    conversationsStore.set(conversationId, conv);
  }

  const userMsg: AiMessageRecord = {
    id: `msg-u-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    conversationId: conv.conversationId,
    role: 'user',
    content: input.userMessage,
    citedDossierIds: [],
    citedDocumentIds: [],
    createdAt: now,
  };

  const assistantMessageId = `msg-a-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const assistantMsg: AiMessageRecord = {
    id: assistantMessageId,
    conversationId: conv.conversationId,
    role: 'assistant',
    content: input.assistantReply,
    citedDossierIds: input.citedDossierIds,
    citedDocumentIds: input.citedDocumentIds,
    createdAt: now,
  };

  conv.messages.push(userMsg, assistantMsg);
  conv.updatedAt = now;

  return { conversation: conv, assistantMessageId };
}

export function listAiConversations(scope: AiContextScope): AiConversationRecord[] {
  return Array.from(conversationsStore.values())
    .filter((c) => c.contextScope === scope)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 50);
}

export function getAiConversation(conversationId: string): AiConversationRecord | undefined {
  return conversationsStore.get(conversationId);
}

export function recordAiMessageFeedback(input: {
  conversationId: string;
  messageId?: string;
  rating: 'UP' | 'DOWN';
  note?: string;
  expectedScope?: AiContextScope;
}): AiMessageRecord {
  const conv = conversationsStore.get(input.conversationId);
  if (!conv) {
    throw new Error('Conversation not found.');
  }
  if (input.expectedScope && conv.contextScope !== input.expectedScope) {
    throw new Error('Conversation scope mismatch.');
  }

  const target = input.messageId
    ? conv.messages.find((m) => m.id === input.messageId && m.role === 'assistant')
    : [...conv.messages].reverse().find((m) => m.role === 'assistant');

  if (!target) {
    throw new Error('Assistant message not found in conversation.');
  }

  target.feedbackRating = input.rating;
  if (input.note) {
    target.feedbackNote = input.note.trim().slice(0, 300);
  }
  conv.updatedAt = new Date().toISOString();
  return target;
}
