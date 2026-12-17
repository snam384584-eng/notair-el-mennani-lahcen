import { FormEvent, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Lock,
  MessageSquare,
  Send,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';
import { computeLedgerSummary } from '../data/mockDossiers';
import { useI18n } from '../i18n/I18nContext';
import { sendCopilotChat, submitCopilotFeedback } from '../lib/apiClient';
import {
  Dossier,
  OfficeOperatingEntry,
  OfficeSettings,
  UserRole,
} from '../types/notary';

interface SanitizedPortalContext {
  clientToken: string;
  title: string;
  contractType: string;
  stage: string;
  pendingClientDocuments: string[];
  nextAppointment: Dossier['nextAppointment'] | null;
}

interface CopilotWidgetProps {
  modeLocked?: 'CLIENT_SAFE';
  userRole?: UserRole;
  officeSettings: OfficeSettings;
  dossiers?: Dossier[];
  selectedDossier?: Dossier | null;
  operatingEntries?: OfficeOperatingEntry[];
  portalDossier?: SanitizedPortalContext;
  controlledOpen?: boolean;
  onControlledOpenChange?: (open: boolean) => void;
}

interface ChatMessage {
  id: string;
  serverMessageId?: string;
  role: 'user' | 'assistant';
  content: string;
  citedDossierIds?: string[];
  feedback?: 'UP' | 'DOWN';
  isError?: boolean;
}

export function CopilotWidget({
  modeLocked,
  userRole,
  officeSettings,
  dossiers = [],
  selectedDossier,
  operatingEntries = [],
  portalDossier,
  controlledOpen,
  onControlledOpenChange,
}: CopilotWidgetProps) {
  const { dict, t, formatMad, formatNumber } = useI18n();

  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    setInternalOpen(next);
    onControlledOpenChange?.(next);
  };
  const [staffMode, setStaffMode] = useState<'STAFF' | 'CLIENT_SAFE'>(
    modeLocked || 'STAFF'
  );
  const effectiveMode: 'STAFF' | 'CLIENT_SAFE' = modeLocked || staffMode;

  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);

  const quickPrompts =
    effectiveMode === 'CLIENT_SAFE'
      ? dict.copilot.clientPrompts
      : dict.copilot.staffPrompts;

  const contextSummary = useMemo(() => {
    if (effectiveMode === 'CLIENT_SAFE') {
      if (portalDossier) {
        return portalDossier;
      }
      const target = selectedDossier || dossiers[0];
      if (!target) return {};
      return {
        clientToken: target.clientToken,
        title: target.title,
        contractType: target.contractType,
        stage: target.stage,
        pendingClientDocuments: target.checklist
          .filter(
            (c) =>
              c.requiredFrom === 'Client' &&
              (c.status === 'Missing' || c.status === 'Expiring Soon')
          )
          .map((c) => `${c.title} (${c.status})`),
        nextAppointment: target.nextAppointment || null,
      };
    }

    // STAFF mode rich operational context
    const clientDeposits = dossiers.reduce(
      (acc, d) =>
        acc +
        d.ledger
          .filter((l) => l.type === 'credit')
          .reduce((s, l) => s + l.amountMad, 0),
      0
    );
    const clientCharges = dossiers.reduce(
      (acc, d) =>
        acc +
        d.ledger
          .filter(
            (l) => l.type === 'debit' && l.category !== 'Notary Fees (Honoraires)'
          )
          .reduce((s, l) => s + l.amountMad, 0),
      0
    );
    const officeRevenue = operatingEntries
      .filter((o) => o.type === 'revenue')
      .reduce((acc, o) => acc + o.amountMad, 0);
    const officeExpenses = operatingEntries
      .filter((o) => o.type === 'expense')
      .reduce((acc, o) => acc + o.amountMad, 0);

    const includeFinancialContext = userRole !== 'Clerc';

    return {
      office: {
        notaryName: officeSettings.notaryName,
        city: officeSettings.city,
        phone: officeSettings.phone,
        mapsUrl: officeSettings.mapsUrl,
      },
      ...(includeFinancialContext
        ? {
            accountingSnapshot: {
              clientProvisionsMad: formatMad(clientDeposits),
              clientDisbursementsMad: formatMad(clientCharges),
              officeHonorairesMad: formatMad(officeRevenue),
              officeExpensesMad: formatMad(officeExpenses),
            },
          }
        : {}),
      activeDossier: selectedDossier
        ? {
            id: selectedDossier.id,
            title: selectedDossier.title,
            contractType: selectedDossier.contractType,
            stage: selectedDossier.stage,
            regulatory: selectedDossier.regulatory || null,
            missingDocuments: selectedDossier.checklist
              .filter(
                (c) => c.status === 'Missing' || c.status === 'Expiring Soon'
              )
              .map((c) => `${c.title} (${c.status})`),
            workflowBlockers: selectedDossier.workflow
              .filter((w) => !w.completed && (w.slaWarning || w.blockerTag))
              .map((w) => `${w.label}: ${w.blockerTag || ''} ${w.slaWarning || ''}`),
            ...(includeFinancialContext
              ? { ledgerSummary: computeLedgerSummary(selectedDossier) }
              : {}),
          }
        : null,
      dossiersOverview: dossiers.map((d) => ({
        id: d.id,
        title: d.title,
        stage: d.stage,
        dgiStatus: d.regulatory?.dgiStatus || 'Pending Filing',
        ancfccStatus: d.regulatory?.ancfccStatus || 'Pending Deposit',
        missingCount: d.checklist.filter((c) => c.status === 'Missing').length,
      })),
    };
  }, [
    effectiveMode,
    userRole,
    portalDossier,
    selectedDossier,
    dossiers,
    operatingEntries,
    officeSettings,
    formatMad,
  ]);

  const submitMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
    };
    const nextHistory = [...messages, userMsg]
      .filter((m) => !m.isError)
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const res = await sendCopilotChat({
        mode: effectiveMode,
        message: trimmed,
        history: nextHistory.slice(0, -1),
        contextSummary: contextSummary as Record<string, unknown>,
        conversationId,
        dossierId: effectiveMode === 'STAFF' ? selectedDossier?.id : undefined,
      });

      if (res.conversationId) {
        setConversationId(res.conversationId);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          serverMessageId: res.messageId,
          role: 'assistant',
          content: res.reply,
          citedDossierIds: res.citedDossierIds || [],
        },
      ]);
    } catch (err) {
      const errMsg =
        err instanceof Error
          ? err.message
          : 'Unable to reach AI Copilot right now.';
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          content: errMsg,
          isError: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    submitMessage(input);
  };

  return (
    <div className="fixed bottom-4 end-4 sm:bottom-5 sm:end-5 z-40 no-print">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="min-h-[48px] px-4 py-2.5 bg-[#0F172A] hover:bg-slate-800 text-white rounded-xl shadow-lg border border-slate-700 inline-flex items-center gap-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          aria-label={t('copilot.openStaffBtn')}
        >
          <Sparkles className="w-4 h-4 text-amber-400" />
          <span>
            {modeLocked === 'CLIENT_SAFE'
              ? t('copilot.openPortalBtn')
              : t('copilot.openStaffBtn')}
          </span>
        </button>
      ) : (
        <div className="w-[calc(100vw-2rem)] sm:w-[400px] h-[535px] max-h-[82vh] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-4 py-3 bg-[#0F172A] text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4 text-amber-400" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate">
                  {effectiveMode === 'CLIENT_SAFE'
                    ? `${t('copilot.clientTitlePrefix')} — ${officeSettings.notaryName}`
                    : t('copilot.staffTitle')}
                </p>
                <p className="text-[11px] text-slate-300 truncate">
                  {effectiveMode === 'CLIENT_SAFE'
                    ? t('copilot.clientSubtitle')
                    : selectedDossier
                    ? `${t('copilot.staffContextPrefix')} ${selectedDossier.id}`
                    : t('copilot.staffDefaultSubtitle', {
                        count: formatNumber(dossiers.length),
                      })}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-1.5 text-slate-300 hover:text-white rounded-lg cursor-pointer"
              aria-label={t('common.close')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Mode Toggle (Staff Only) & Trust Indicator */}
          <div className="px-4 py-2 bg-[#F8FAFC] border-b border-slate-200 flex items-center justify-between gap-2 text-[11px] shrink-0">
            <span className="inline-flex items-center gap-1 text-[#475569] truncate">
              {effectiveMode === 'CLIENT_SAFE' ? (
                <>
                  <Lock className="w-3 h-3 text-emerald-700 shrink-0" />
                  <span>{t('copilot.clientSafeBadge')}</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-3 h-3 text-[#B45309] shrink-0" />
                  <span>{t('copilot.staffBadge')}</span>
                </>
              )}
            </span>

            {!modeLocked && (
              <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-md p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setStaffMode('STAFF');
                    setMessages([]);
                    setConversationId(undefined);
                  }}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                    staffMode === 'STAFF'
                      ? 'bg-[#0F172A] text-white'
                      : 'text-[#475569]'
                  }`}
                >
                  {t('copilot.modeStaff')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStaffMode('CLIENT_SAFE');
                    setMessages([]);
                    setConversationId(undefined);
                  }}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                    staffMode === 'CLIENT_SAFE'
                      ? 'bg-[#0F172A] text-white'
                      : 'text-[#475569]'
                  }`}
                >
                  {t('copilot.modeClientSafe')}
                </button>
              </div>
            )}
          </div>

          {/* Chat Feed */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-white">
            {messages.length === 0 ? (
              <div className="space-y-3">
                <div className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-xl text-xs text-[#475569] leading-relaxed">
                  {effectiveMode === 'CLIENT_SAFE' ? (
                    <p>
                      {t('copilot.welcomeClient', {
                        notaryName: officeSettings.notaryName,
                        city: officeSettings.city,
                        phone: officeSettings.phone,
                      })}
                    </p>
                  ) : (
                    <p>{t('copilot.welcomeStaff')}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#475569]">
                    {t('copilot.quickQuestions')}
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {quickPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => submitMessage(prompt)}
                        className="text-start px-3 py-2 text-xs font-medium text-[#0F172A] bg-[#F8FAFC] hover:bg-slate-100 border border-slate-200 rounded-lg inline-flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
                        <span>{prompt}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-[#0F172A] text-white'
                        : msg.isError
                        ? 'bg-red-50 border border-red-200 text-red-800 flex items-start gap-2'
                        : 'bg-[#F8FAFC] border border-slate-200 text-[#0F172A]'
                    }`}
                  >
                    {msg.isError && (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    )}
                    <span>{msg.content}</span>
                  </div>

                  {msg.role === 'assistant' && !msg.isError && (
                    <div className="flex flex-wrap items-center gap-2 mt-1 px-1 text-[10px] text-[#475569]">
                      {msg.citedDossierIds && msg.citedDossierIds.length > 0 && (
                        <span className="font-mono-tabular">
                          {t('copilot.sourcesLabel')}{' '}
                          <span dir="ltr" className="inline-block">
                            {msg.citedDossierIds.join(', ')}
                          </span>
                        </span>
                      )}
                      {conversationId && msg.serverMessageId && (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setMessages((prev) =>
                                prev.map((m) =>
                                  m.id === msg.id ? { ...m, feedback: 'UP' } : m
                                )
                              );
                              submitCopilotFeedback(
                                conversationId,
                                msg.serverMessageId!,
                                'UP'
                              ).catch(() => {});
                            }}
                            aria-label={t('copilot.helpfulAria')}
                            className={`p-1 rounded hover:bg-slate-100 cursor-pointer ${
                              msg.feedback === 'UP' ? 'text-emerald-700' : 'text-slate-400'
                            }`}
                          >
                            <ThumbsUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMessages((prev) =>
                                prev.map((m) =>
                                  m.id === msg.id ? { ...m, feedback: 'DOWN' } : m
                                )
                              );
                              submitCopilotFeedback(
                                conversationId,
                                msg.serverMessageId!,
                                'DOWN'
                              ).catch(() => {});
                            }}
                            aria-label={t('copilot.needsImprovementAria')}
                            className={`p-1 rounded hover:bg-slate-100 cursor-pointer ${
                              msg.feedback === 'DOWN' ? 'text-red-700' : 'text-slate-400'
                            }`}
                          >
                            <ThumbsDown className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}

            {loading && (
              <div className="flex justify-start">
                <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-[#475569]">
                  {t('copilot.analyzing')}
                </div>
              </div>
            )}
          </div>

          {/* Input Bar & Verification Disclaimer */}
          <div className="border-t border-slate-200 bg-[#F8FAFC] shrink-0">
            <form
              onSubmit={handleFormSubmit}
              className="p-3 flex items-center gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  effectiveMode === 'CLIENT_SAFE'
                    ? t('copilot.placeholderClient')
                    : t('copilot.placeholderStaff')
                }
                className="flex-1 h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
              />
              <button
                type="submit"
                disabled={!input.trim() || loading}
                className="h-9 w-9 bg-[#0F172A] hover:bg-slate-800 disabled:bg-slate-300 text-white rounded-lg inline-flex items-center justify-center shrink-0 cursor-pointer disabled:cursor-not-allowed"
                aria-label={t('copilot.sendAria')}
              >
                <Send className="w-3.5 h-3.5 rtl:-scale-x-100" />
              </button>
            </form>
            <p className="px-3 pb-2 text-[10px] text-[#475569] text-center">
              {t('copilot.disclaimer')}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
