import { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { AGENT_SUGGESTIONS } from '../../lib/workspaceData';
import { hasOwnFile } from '../../lib/workspaceLogic';
import { useDismissOnOutsideClick } from '../../lib/useOutsideClick';
import type { AgentFileEdit, ChatSession, WorkspaceFile } from '../../types/workspace';
import { AgentIcon, ICONS, SvgIcon } from '../Icons';

interface AgentPaneProps {
  files: Record<string, WorkspaceFile>;
  activeChat: ChatSession;
  allChatsCount: number;
  isSending: boolean;
  mode: 'Build' | 'Plan';
  fastMode: boolean;
  onModeChange: (mode: 'Build' | 'Plan') => void;
  onFastModeToggle: () => void;
  onSendMessage: (prompt: string) => Promise<boolean>;
  onCancelSend?: () => void;
  onNewChat: () => void;
  onOpenChatsDrawer: () => void;
  onApplyFileEdit: (messageId: string, edit: AgentFileEdit, editIndex: number) => void;
  onUndoFileEdit?: (messageId: string, edit: AgentFileEdit, editIndex: number) => void;
  onOpenFile?: (fileName: string) => void;
}

export function AgentPane({
  files,
  activeChat,
  allChatsCount,
  isSending,
  mode,
  fastMode,
  onModeChange,
  onFastModeToggle,
  onSendMessage,
  onCancelSend,
  onNewChat,
  onOpenChatsDrawer,
  onApplyFileEdit,
  onUndoFileEdit,
  onOpenFile,
}: AgentPaneProps) {
  const [inputValue, setInputValue] = useState('');
  const [showModeMenu, setShowModeMenu] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeChat.id, activeChat.messages.length, isSending]);

  const dismissModeMenu = useCallback(() => setShowModeMenu(false), []);
  useDismissOnOutsideClick(showModeMenu, dismissModeMenu);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed || isSending) return;
    const sent = await onSendMessage(trimmed);
    if (sent) {
      setInputValue((cur) => (cur.trim() === trimmed ? '' : cur));
    }
  };

  return (
    <div className="flex h-full w-full flex-col bg-[var(--ide-bg-primary)] text-[var(--ide-text-primary)]">
      {/* Sub-header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--ide-border)] px-3 py-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <AgentIcon size={18} />
          <span className="truncate text-sm font-semibold">{activeChat.title}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenChatsDrawer}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-[var(--ide-border)] bg-[var(--ide-bg-secondary)] px-2.5 text-xs font-medium text-[var(--ide-text-secondary)] hover:text-[var(--ide-text-primary)] hover:bg-[var(--ide-surface-hover)] cursor-pointer whitespace-nowrap shrink-0"
          >
            <SvgIcon d={ICONS.history} size={14} />
            <span>Chats ({allChatsCount})</span>
          </button>
          <button
            type="button"
            onClick={onNewChat}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-[var(--ide-border)] bg-[var(--ide-bg-secondary)] px-2.5 text-xs font-medium text-[var(--ide-text-secondary)] hover:text-[var(--ide-text-primary)] hover:bg-[var(--ide-surface-hover)] cursor-pointer whitespace-nowrap shrink-0"
          >
            <SvgIcon d={ICONS.newChat} size={14} />
            <span>New chat</span>
          </button>
        </div>
      </div>

      {/* Messages or Empty State */}
      <div className="flex-1 overflow-y-auto px-3 py-4">
        {activeChat.messages.length === 0 ? (
          <div className="flex h-full flex-col justify-between gap-6">
            <div className="pt-2">
              <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--ide-border)] bg-[var(--ide-bg-secondary)]">
                <AgentIcon size={22} />
              </div>
              <h2 className="text-lg font-semibold tracking-tight text-[var(--ide-text-primary)]">
                What do you want to build or inspect?
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[var(--ide-text-muted)]">
                Agent reads your workspace files and returns explanations or file updates you can
                apply with one click.
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--ide-text-muted)]">
                Suggestions
              </p>
              <div className="flex flex-col gap-2">
                {AGENT_SUGGESTIONS.map((row, rowIdx) => (
                  <div key={rowIdx} className="flex flex-wrap gap-2">
                    {row.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        disabled={isSending}
                        onClick={() => void onSendMessage(suggestion)}
                        className="rounded-lg border border-[var(--ide-border)] bg-[var(--ide-bg-secondary)] px-3 py-2 text-left text-xs font-medium text-[var(--ide-text-secondary)] hover:border-[var(--ide-accent)] hover:text-[var(--ide-text-primary)] disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {activeChat.messages.map((msg) => {
              const isUser = msg.role === 'user';
              const isError = msg.role === 'error';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                      isUser
                        ? 'bg-[var(--ide-accent)] text-white'
                        : isError
                          ? 'border border-red-500/40 bg-red-500/10 text-red-400'
                          : 'border border-[var(--ide-border)] bg-[var(--ide-bg-secondary)] text-[var(--ide-text-primary)]'
                    }`}
                  >
                    {msg.role === 'assistant' ? (
                      <div className="space-y-2 break-words">
                        <ReactMarkdown
                          remarkPlugins={[remarkGfm]}
                          components={{
                            h1: ({ children }) => (
                              <h1 className="text-sm font-bold text-[var(--ide-text-primary)]">
                                {children}
                              </h1>
                            ),
                            h2: ({ children }) => (
                              <h2 className="text-[13px] font-semibold text-[var(--ide-text-primary)]">
                                {children}
                              </h2>
                            ),
                            h3: ({ children }) => (
                              <h3 className="text-xs font-semibold text-[var(--ide-text-primary)]">
                                {children}
                              </h3>
                            ),
                            p: ({ children }) => (
                              <p className="text-[13px] leading-relaxed">{children}</p>
                            ),
                            ul: ({ children }) => (
                              <ul className="list-disc pl-4 space-y-1 text-[13px]">{children}</ul>
                            ),
                            ol: ({ children }) => (
                              <ol className="list-decimal pl-4 space-y-1 text-[13px]">{children}</ol>
                            ),
                            pre: ({ children }) => (
                              <pre className="overflow-x-auto rounded-lg border border-[var(--ide-border)] bg-[var(--ide-bg-editor)] p-2.5 font-mono text-[11px] [&_code]:bg-transparent [&_code]:p-0 [&_code]:rounded-none">
                                {children}
                              </pre>
                            ),
                            code: ({ className, children, ...props }) => {
                              const isBlock = Boolean(className?.includes('language-'));
                              if (isBlock) {
                                return (
                                  <code className={`font-mono text-[11px] ${className ?? ''}`} {...props}>
                                    {children}
                                  </code>
                                );
                              }
                              return (
                                <code
                                  className="rounded bg-[var(--ide-bg-primary)] px-1 py-0.5 font-mono text-[11px]"
                                  {...props}
                                >
                                  {children}
                                </code>
                              );
                            },
                            a: ({ href, children }) => (
                              <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[var(--ide-accent)] underline hover:opacity-80"
                              >
                                {children}
                              </a>
                            ),
                          }}
                        >
                          {msg.text}
                        </ReactMarkdown>
                      </div>
                    ) : (
                      <div className="whitespace-pre-wrap break-words">{msg.text}</div>
                    )}

                    {msg.fileEdits && msg.fileEdits.length > 0 && (
                      <div className="mt-3 space-y-2 border-t border-[var(--ide-border)] pt-2.5">
                        {msg.fileEdits.map((edit, idx) => {
                          const existsInWorkspace = hasOwnFile(files, edit.fileName);
                          return (
                            <div
                              key={`${msg.id}-${idx}-${edit.fileName}`}
                              className="flex items-center justify-between gap-2 rounded-lg border border-[var(--ide-border)] bg-[var(--ide-bg-primary)] px-2.5 py-2"
                            >
                              <div className="flex min-w-0 items-center gap-1.5">
                                {existsInWorkspace ? (
                                  <button
                                    type="button"
                                    onClick={() => onOpenFile?.(edit.fileName)}
                                    className="truncate font-mono text-xs font-medium text-[var(--ide-accent)] hover:underline cursor-pointer"
                                  >
                                    {edit.fileName}
                                  </button>
                                ) : (
                                  <span className="truncate font-mono text-xs font-medium text-[var(--ide-text-primary)]">
                                    {edit.fileName}{' '}
                                    <span className="font-sans text-[10px] text-[var(--ide-text-muted)]">
                                      (new file)
                                    </span>
                                  </span>
                                )}
                                {edit.partial && (
                                  <span className="shrink-0 text-[10px] font-medium text-amber-500">
                                    (partial)
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {edit.applied &&
                                  edit.previousContent !== undefined &&
                                  onUndoFileEdit && (
                                    <button
                                      type="button"
                                      onClick={() => onUndoFileEdit(msg.id, edit, idx)}
                                      className="h-7 rounded-md border border-[var(--ide-border)] px-2 text-xs font-medium text-[var(--ide-text-secondary)] hover:bg-[var(--ide-surface-hover)] cursor-pointer whitespace-nowrap"
                                    >
                                      Undo
                                    </button>
                                  )}
                                <button
                                  type="button"
                                  disabled={edit.applied}
                                  onClick={() => onApplyFileEdit(msg.id, edit, idx)}
                                  className={`h-7 rounded-md px-2.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                                    edit.applied
                                      ? 'bg-emerald-500/15 text-emerald-500 cursor-default'
                                      : 'bg-[var(--ide-accent)] text-white hover:bg-[var(--ide-accent-hover)]'
                                  }`}
                                >
                                  {edit.applied ? 'Applied' : 'Apply change'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {isSending && (
              <div className="flex items-center gap-2.5 rounded-xl border border-[var(--ide-border)] bg-[var(--ide-bg-secondary)] px-3.5 py-2.5 text-xs text-[var(--ide-text-secondary)] w-fit">
                <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--ide-accent)] border-t-transparent" />
                <span>
                  {mode === 'Plan'
                    ? 'Agent is planning...'
                    : `Agent is reviewing workspace (${fastMode ? 'Fast' : 'Deep'})...`}
                </span>
                {onCancelSend && (
                  <button
                    type="button"
                    onClick={onCancelSend}
                    className="ml-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-red-400 hover:bg-red-500/10 cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="border-t border-[var(--ide-border)] bg-[var(--ide-bg-secondary)] p-3 shrink-0"
      >
        <div className="rounded-xl border border-[var(--ide-border)] bg-[var(--ide-bg-primary)] p-2.5 focus-within:border-[var(--ide-accent)] transition-colors">
          <textarea
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder={
              mode === 'Build'
                ? 'Ask Agent to edit files, fix bugs, or explain code...'
                : 'Ask Agent to outline an architecture or step-by-step plan...'
            }
            rows={2}
            aria-label="Prompt Agent"
            className="borderless-focus w-full bg-transparent text-[13px] text-[var(--ide-text-primary)] placeholder:text-[var(--ide-text-muted)]"
          />

          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {/* Mode Selector */}
              <div className="relative" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  aria-expanded={showModeMenu}
                  onClick={() => setShowModeMenu((v) => !v)}
                  className="flex h-8 items-center gap-1.5 rounded-lg border border-[var(--ide-border)] bg-[var(--ide-bg-secondary)] px-2.5 text-xs font-medium text-[var(--ide-text-primary)] hover:bg-[var(--ide-surface-hover)] cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>{mode}</span>
                  <SvgIcon d={ICONS.chevronDown} size={13} className="text-[var(--ide-text-muted)]" />
                </button>
                {showModeMenu && (
                  <div className="menu-animate absolute bottom-9 left-0 z-30 w-44 rounded-lg border border-[var(--ide-border)] bg-[var(--ide-bg-secondary)] p-1 shadow-xl">
                    {(['Build', 'Plan'] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          onModeChange(opt);
                          setShowModeMenu(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-xs cursor-pointer ${
                          mode === opt
                            ? 'bg-[var(--ide-surface-active)] font-semibold text-[var(--ide-text-primary)]'
                            : 'text-[var(--ide-text-secondary)] hover:bg-[var(--ide-surface-hover)]'
                        }`}
                      >
                        <span>{opt}</span>
                        {mode === opt && (
                          <SvgIcon d={ICONS.check} size={14} className="text-[var(--ide-accent)]" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Fast Mode Toggle */}
              <button
                type="button"
                aria-pressed={fastMode}
                onClick={onFastModeToggle}
                className={`flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  fastMode
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-500'
                    : 'border-[var(--ide-border)] bg-[var(--ide-bg-secondary)] text-[var(--ide-text-muted)] hover:text-[var(--ide-text-primary)]'
                }`}
              >
                <SvgIcon d={ICONS.bolt} size={13} />
                <span>Fast</span>
              </button>
            </div>

            {isSending && onCancelSend ? (
              <button
                type="button"
                onClick={onCancelSend}
                aria-label="Cancel agent request"
                className="flex h-8 items-center justify-center rounded-lg bg-red-600 px-2.5 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer shrink-0"
              >
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!inputValue.trim() || isSending}
                aria-label="Send message to Agent"
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors shrink-0 ${
                  inputValue.trim() && !isSending
                    ? 'bg-[var(--ide-accent)] text-white hover:bg-[var(--ide-accent-hover)] cursor-pointer'
                    : 'bg-[var(--ide-bg-tertiary)] text-[var(--ide-text-muted)] cursor-not-allowed'
                }`}
              >
                <SvgIcon d={ICONS.arrowUp} size={16} />
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
