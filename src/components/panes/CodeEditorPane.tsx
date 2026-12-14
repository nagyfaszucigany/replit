import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computeCursorPosition } from '../../lib/workspaceLogic';
import { useDismissOnOutsideClick } from '../../lib/useOutsideClick';
import type { UserSettingsState, WorkspaceFile } from '../../types/workspace';
import { FileTypeGlyph } from '../FileIcons';
import { ICONS, SvgIcon } from '../Icons';

interface CodeEditorPaneProps {
  file: WorkspaceFile;
  settings: UserSettingsState;
  onChangeContent: (fileName: string, newContent: string) => void;
  onDuplicateFile: (fileName: string) => void;
  onDeleteFile: (fileName: string) => void;
  onRevealInTree: () => void;
  onToggleWrap: () => void;
  onCloseTab: () => void;
  onBack?: () => void;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function CodeEditorPane({
  file,
  settings,
  onChangeContent,
  onDuplicateFile,
  onDeleteFile,
  onRevealInTree,
  onToggleWrap,
  onCloseTab,
  onBack,
}: CodeEditorPaneProps) {
  const [undoStack, setUndoStack] = useState<string[]>([file.content]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });
  const [showFind, setShowFind] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [activeMatchNumber, setActiveMatchNumber] = useState(0);
  const [showMenu, setShowMenu] = useState(false);
  const [showHistoryPopover, setShowHistoryPopover] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState<{ text: string; isError?: boolean } | null>(null);
  const [gutterScrollTop, setGutterScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(600);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const prevFileNameRef = useRef(file.name);
  const lastCommittedRef = useRef(file.content);
  const lastEditAtRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);

  // Sync undo history when switching files OR when external changes (Agent Apply / Shell) mutate content
  useEffect(() => {
    if (prevFileNameRef.current !== file.name) {
      prevFileNameRef.current = file.name;
      lastCommittedRef.current = file.content;
      lastEditAtRef.current = 0;
      setUndoStack([file.content]);
      setHistoryIndex(0);
      setCursorPos({ line: 1, col: 1 });
      setShowMenu(false);
      setShowHistoryPopover(false);
      setActiveMatchNumber(0);
      return;
    }

    if (file.content !== lastCommittedRef.current) {
      lastCommittedRef.current = file.content;
      lastEditAtRef.current = 0;
      setUndoStack((prev) => {
        const sliced = prev.slice(0, historyIndex + 1);
        const updated = [...sliced, file.content].slice(-50);
        setHistoryIndex(updated.length - 1);
        return updated;
      });
    }
  }, [file.name, file.content, historyIndex]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    setViewportHeight(el.clientHeight || 600);
    const ro = new ResizeObserver(() => {
      if (textareaRef.current) {
        setViewportHeight(textareaRef.current.clientHeight || 600);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const dismissPopovers = useCallback(() => {
    setShowMenu(false);
    setShowHistoryPopover(false);
  }, []);
  useDismissOnOutsideClick(showMenu || showHistoryPopover, dismissPopovers);

  const commitChange = (nextContent: string, forceNewEntry = false) => {
    if (nextContent === lastCommittedRef.current) return;
    const now = Date.now();
    const prevSnapshot = undoStack[historyIndex] ?? '';
    const isCoalesceable =
      !forceNewEntry &&
      undoStack.length > 1 &&
      now - lastEditAtRef.current < 600 &&
      Math.abs(nextContent.length - prevSnapshot.length) <= 1;

    lastEditAtRef.current = now;
    lastCommittedRef.current = nextContent;

    if (isCoalesceable) {
      setUndoStack((prev) => {
        const copy = prev.slice(0, historyIndex + 1);
        copy[copy.length - 1] = nextContent;
        return copy;
      });
    } else {
      const sliced = undoStack.slice(0, historyIndex + 1);
      const updated = [...sliced, nextContent].slice(-50);
      setUndoStack(updated);
      setHistoryIndex(updated.length - 1);
    }
    onChangeContent(file.name, nextContent);
  };

  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < undoStack.length - 1;

  const syncCursor = () => {
    const el = textareaRef.current;
    if (!el) return;
    setCursorPos(computeCursorPosition(el.value, el.selectionStart ?? 0));
  };

  const restoreScrollAndCursor = (savedScrollTop: number) => {
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.scrollTop = savedScrollTop;
      if (gutterRef.current) {
        gutterRef.current.scrollTop = savedScrollTop;
      }
      syncCursor();
    });
  };

  const handleUndo = () => {
    if (!canUndo) return;
    const savedScroll = textareaRef.current?.scrollTop ?? 0;
    const nextIdx = historyIndex - 1;
    const snap = undoStack[nextIdx] ?? '';
    lastCommittedRef.current = snap;
    lastEditAtRef.current = 0;
    setHistoryIndex(nextIdx);
    onChangeContent(file.name, snap);
    restoreScrollAndCursor(savedScroll);
  };

  const handleRedo = () => {
    if (!canRedo) return;
    const savedScroll = textareaRef.current?.scrollTop ?? 0;
    const nextIdx = historyIndex + 1;
    const snap = undoStack[nextIdx] ?? '';
    lastCommittedRef.current = snap;
    lastEditAtRef.current = 0;
    setHistoryIndex(nextIdx);
    onChangeContent(file.name, snap);
    restoreScrollAndCursor(savedScroll);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const val = el.value;

    if (e.key === 'Escape') {
      el.blur();
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      setShowFind((v) => !v);
      requestAnimationFrame(() => findInputRef.current?.focus());
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y' && !e.shiftKey) {
      e.preventDefault();
      handleRedo();
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      const indent = ' '.repeat(settings.indentSize);
      const isMultiLine = val.slice(start, end).includes('\n');

      if (e.shiftKey || isMultiLine) {
        const lineStart = val.lastIndexOf('\n', start - 1) + 1;
        const lineEndRaw = val.indexOf('\n', end);
        const blockEnd = lineEndRaw === -1 ? val.length : lineEndRaw;
        const block = val.slice(lineStart, blockEnd);
        const blockLines = block.split('\n');

        let firstLineDelta = 0;
        let totalDelta = 0;
        const transformed = blockLines.map((ln, idx) => {
          if (e.shiftKey) {
            if (ln.startsWith(indent)) {
              if (idx === 0) firstLineDelta = -indent.length;
              totalDelta -= indent.length;
              return ln.slice(indent.length);
            }
            const spacesMatch = ln.match(/^[ ]+/);
            if (spacesMatch?.[0]) {
              const remove = Math.min(spacesMatch[0].length, settings.indentSize);
              if (idx === 0) firstLineDelta = -remove;
              totalDelta -= remove;
              return ln.slice(remove);
            }
            if (ln.startsWith('\t')) {
              if (idx === 0) firstLineDelta = -1;
              totalDelta -= 1;
              return ln.slice(1);
            }
            return ln;
          } else {
            if (idx === 0) firstLineDelta = indent.length;
            totalDelta += indent.length;
            return indent + ln;
          }
        });

        const next = val.slice(0, lineStart) + transformed.join('\n') + val.slice(blockEnd);
        const nextStart = Math.max(lineStart, start + firstLineDelta);
        const nextEnd = Math.max(nextStart, end + totalDelta);
        commitChange(next, true);
        requestAnimationFrame(() => {
          if (textareaRef.current) {
            textareaRef.current.selectionStart = nextStart;
            textareaRef.current.selectionEnd = nextEnd;
            syncCursor();
          }
        });
        return;
      }

      const next = val.slice(0, start) + indent + val.slice(end);
      commitChange(next, true);
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = start + indent.length;
          textareaRef.current.selectionEnd = start + indent.length;
          syncCursor();
        }
      });
      return;
    }

    if (
      e.key === 'Enter' &&
      !e.nativeEvent.isComposing &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      const lineStart = val.lastIndexOf('\n', start - 1) + 1;
      const currentLine = val.slice(lineStart, start);
      const indentMatch = currentLine.match(/^\s*/);
      const leadingIndent = indentMatch ? indentMatch[0] : '';
      const next = val.slice(0, start) + '\n' + leadingIndent + val.slice(end);
      commitChange(next, true);
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          const nextPos = start + 1 + leadingIndent.length;
          textareaRef.current.selectionStart = nextPos;
          textareaRef.current.selectionEnd = nextPos;
          syncCursor();
        }
      });
    }
  };

  const handleScroll = () => {
    if (textareaRef.current && gutterRef.current) {
      const top = textareaRef.current.scrollTop;
      gutterRef.current.scrollTop = top;
      if (lines.length > 400) {
        setGutterScrollTop(top);
      }
    }
  };

  const findMatches = useMemo(() => {
    const q = findQuery;
    if (!q) return [] as { start: number; end: number }[];
    const re = new RegExp(escapeRegExp(q), 'gi');
    const results: { start: number; end: number }[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(file.content)) !== null) {
      results.push({ start: m.index, end: m.index + m[0].length });
      if (m[0].length === 0) re.lastIndex += 1;
    }
    return results;
  }, [file.content, findQuery]);

  const handleFindNext = () => {
    const el = textareaRef.current;
    if (!el || findMatches.length === 0) {
      setActiveMatchNumber(0);
      return;
    }
    const cursorOffset = el.selectionEnd ?? 0;
    let foundIndex = findMatches.findIndex((m) => m.start >= cursorOffset);
    if (foundIndex === -1) {
      foundIndex = 0;
    }
    const match = findMatches[foundIndex]!;
    el.setSelectionRange(match.start, match.end);

    const lineIdx = (el.value.slice(0, match.start).match(/\n/g)?.length ?? 0);
    const lineHeightPx = settings.fontSize * 1.6;
    const targetTop = Math.max(0, lineIdx * lineHeightPx - el.clientHeight / 3);
    el.scrollTop = targetTop;
    if (gutterRef.current) {
      gutterRef.current.scrollTop = targetTop;
    }
    setActiveMatchNumber(foundIndex + 1);
    setCursorPos(computeCursorPosition(el.value, match.start));
  };

  const handleDownloadFile = () => {
    const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const showNotice = (text: string, isError = false) => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    setCopiedNotice({ text, isError });
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedNotice(null);
      copyTimerRef.current = null;
    }, 2000);
  };

  const copyText = async (text: string, label: string) => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      showNotice('Clipboard unavailable', true);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showNotice(label, false);
    } catch {
      showNotice('Clipboard denied', true);
    }
  };

  const lines = useMemo(() => file.content.split('\n'), [file.content]);
  const findCount = findMatches.length;

  const lineHeightPx = settings.fontSize * 1.6;
  const useVirtualizedGutter = lines.length > 400;
  const startLineIdx = useVirtualizedGutter
    ? Math.max(0, Math.floor(gutterScrollTop / lineHeightPx) - 15)
    : 0;
  const visibleLineCount = useVirtualizedGutter
    ? Math.ceil(viewportHeight / lineHeightPx) + 30
    : lines.length;
  const endLineIdx = Math.min(lines.length, startLineIdx + visibleLineCount);

  return (
    <div className="flex h-full w-full flex-col bg-[var(--ide-bg-editor)] text-[var(--ide-text-primary)]">
      {/* Editor Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--ide-border)] bg-[var(--ide-bg-primary)] px-3 py-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back from editor"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--ide-border)] bg-[var(--ide-bg-secondary)] hover:bg-[var(--ide-surface-hover)] cursor-pointer shrink-0"
            >
              <SvgIcon d={ICONS.chevronLeft} size={16} />
            </button>
          )}
          <FileTypeGlyph fileName={file.name} size={17} />
          <span className="truncate font-mono text-xs font-semibold">{file.name}</span>
          {copiedNotice && (
            <span
              className={`text-[11px] font-medium whitespace-nowrap ${
                copiedNotice.isError ? 'text-red-400' : 'text-emerald-500'
              }`}
            >
              {copiedNotice.text}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleUndo}
            disabled={!canUndo}
            aria-label="Undo edit"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ide-text-secondary)] hover:bg-[var(--ide-surface-hover)] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
          >
            <SvgIcon d={ICONS.undo} size={16} />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={!canRedo}
            aria-label="Redo edit"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ide-text-secondary)] hover:bg-[var(--ide-surface-hover)] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
          >
            <SvgIcon d={ICONS.redo} size={16} />
          </button>
          <button
            type="button"
            aria-pressed={showFind}
            onClick={() => {
              setShowFind((v) => {
                const next = !v;
                if (next) requestAnimationFrame(() => findInputRef.current?.focus());
                return next;
              });
            }}
            aria-label="Toggle find in file"
            className={`flex h-8 w-8 items-center justify-center rounded-lg cursor-pointer ${
              showFind
                ? 'bg-[var(--ide-surface-active)] text-[var(--ide-accent)]'
                : 'text-[var(--ide-text-secondary)] hover:bg-[var(--ide-surface-hover)]'
            }`}
          >
            <SvgIcon d={ICONS.search} size={16} />
          </button>

          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              aria-expanded={showMenu}
              onClick={() => {
                setShowHistoryPopover(false);
                setShowMenu((v) => !v);
              }}
              aria-label="File menu"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ide-text-secondary)] hover:bg-[var(--ide-surface-hover)] cursor-pointer"
            >
              <SvgIcon d={ICONS.moreVert} size={16} />
            </button>

            {showMenu && (
              <div className="menu-animate absolute right-0 top-9 z-30 w-48 rounded-lg border border-[var(--ide-border)] bg-[var(--ide-bg-secondary)] p-1 shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    void copyText(file.name, 'Copied file name');
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs text-[var(--ide-text-primary)] hover:bg-[var(--ide-surface-hover)] cursor-pointer"
                >
                  <SvgIcon d={ICONS.clipboard} size={14} className="text-[var(--ide-text-muted)]" />
                  Copy file name
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    onDuplicateFile(file.name);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs text-[var(--ide-text-primary)] hover:bg-[var(--ide-surface-hover)] cursor-pointer"
                >
                  <SvgIcon d={ICONS.duplicate} size={14} className="text-[var(--ide-text-muted)]" />
                  Duplicate file
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    handleDownloadFile();
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs text-[var(--ide-text-primary)] hover:bg-[var(--ide-surface-hover)] cursor-pointer"
                >
                  <SvgIcon d={ICONS.download} size={14} className="text-[var(--ide-text-muted)]" />
                  Download file
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    onRevealInTree();
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs text-[var(--ide-text-primary)] hover:bg-[var(--ide-surface-hover)] cursor-pointer"
                >
                  <SvgIcon d={ICONS.revealInTree} size={14} className="text-[var(--ide-text-muted)]" />
                  Reveal in Files
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    onToggleWrap();
                  }}
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-xs text-[var(--ide-text-primary)] hover:bg-[var(--ide-surface-hover)] cursor-pointer"
                >
                  <span>Word wrap</span>
                  <span className="text-[var(--ide-text-muted)]">
                    {settings.wordWrap ? 'On' : 'Off'}
                  </span>
                </button>
                <div className="my-1 border-t border-[var(--ide-border-subtle)]" />
                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    onDeleteFile(file.name);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs text-red-500 hover:bg-red-500/10 cursor-pointer"
                >
                  <SvgIcon d={ICONS.trash} size={14} />
                  Delete file
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    onCloseTab();
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs text-[var(--ide-text-secondary)] hover:bg-[var(--ide-surface-hover)] cursor-pointer"
                >
                  <SvgIcon d={ICONS.close} size={14} />
                  Close tab
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Find Bar */}
      {showFind && (
        <div className="flex items-center gap-2 border-b border-[var(--ide-border)] bg-[var(--ide-bg-secondary)] px-3 py-2 shrink-0">
          <input
            ref={findInputRef}
            type="text"
            value={findQuery}
            onChange={(e) => {
              setFindQuery(e.target.value);
              setActiveMatchNumber(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleFindNext();
              }
              if (e.key === 'Escape') {
                setShowFind(false);
                textareaRef.current?.focus();
              }
            }}
            placeholder="Find in file..."
            autoFocus
            aria-label="Find text in file"
            className="h-8 flex-1 min-w-0 rounded-md border border-[var(--ide-border)] bg-[var(--ide-bg-primary)] px-2.5 text-xs text-[var(--ide-text-primary)]"
          />
          <span className="text-xs text-[var(--ide-text-muted)] tabular-nums whitespace-nowrap">
            {activeMatchNumber > 0 && findCount > 0
              ? `${activeMatchNumber} of ${findCount}`
              : `${findCount} ${findCount === 1 ? 'match' : 'matches'}`}
          </span>
          <button
            type="button"
            onClick={handleFindNext}
            className="h-8 rounded-md border border-[var(--ide-border)] bg-[var(--ide-bg-primary)] px-2.5 text-xs font-medium hover:bg-[var(--ide-surface-hover)] cursor-pointer whitespace-nowrap shrink-0"
          >
            Next
          </button>
          <button
            type="button"
            onClick={() => setShowFind(false)}
            aria-label="Close find bar"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--ide-text-muted)] hover:text-[var(--ide-text-primary)] cursor-pointer shrink-0"
          >
            <SvgIcon d={ICONS.close} size={14} />
          </button>
        </div>
      )}

      {/* Editor Body */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        {!settings.wordWrap && (
          <div
            ref={gutterRef}
            aria-hidden="true"
            style={{ fontSize: `${settings.fontSize}px`, lineHeight: '1.6' }}
            className="min-w-12 w-auto px-2 shrink-0 overflow-hidden border-r border-[var(--ide-border-subtle)] bg-[var(--ide-bg-primary)] pt-3 pb-8 text-right font-mono text-[var(--ide-text-muted)] select-none tabular-nums"
          >
            {useVirtualizedGutter && startLineIdx > 0 && (
              <div style={{ height: `${startLineIdx * lineHeightPx}px` }} />
            )}
            {lines.slice(startLineIdx, endLineIdx).map((_, offset) => {
              const lineNum = startLineIdx + offset + 1;
              return (
                <div
                  key={lineNum}
                  className={
                    cursorPos.line === lineNum
                      ? 'font-semibold text-[var(--ide-text-primary)]'
                      : undefined
                  }
                >
                  {lineNum}
                </div>
              );
            })}
            {useVirtualizedGutter && endLineIdx < lines.length && (
              <div style={{ height: `${(lines.length - endLineIdx) * lineHeightPx}px` }} />
            )}
          </div>
        )}

        <textarea
          ref={textareaRef}
          value={file.content}
          onChange={(e) => {
            commitChange(e.target.value, false);
            syncCursor();
          }}
          onClick={syncCursor}
          onKeyUp={syncCursor}
          onKeyDown={handleKeyDown}
          onScroll={handleScroll}
          spellCheck={false}
          wrap={settings.wordWrap ? 'soft' : 'off'}
          aria-label={`Code editor for ${file.name}`}
          style={{ fontSize: `${settings.fontSize}px`, lineHeight: '1.6' }}
          className={`borderless-focus code-editor-textarea flex-1 h-full w-full overflow-auto bg-transparent p-3 font-mono text-[var(--ide-text-primary)] ${
            settings.wordWrap ? 'whitespace-pre-wrap' : 'whitespace-pre'
          }`}
        />
      </div>

      {/* Status Bar */}
      <div className="relative flex items-center justify-between gap-3 border-t border-[var(--ide-border)] bg-[var(--ide-bg-primary)] px-3 py-1.5 text-[11px] text-[var(--ide-text-muted)] shrink-0">
        <div className="flex items-center gap-3 tabular-nums">
          <span className="font-medium text-[var(--ide-text-secondary)]">{file.language}</span>
          <span>
            Ln {cursorPos.line}, Col {cursorPos.col}
          </span>
          <span>Spaces: {settings.indentSize}</span>
          <button
            type="button"
            onClick={onToggleWrap}
            className="hover:text-[var(--ide-text-primary)] cursor-pointer whitespace-nowrap"
          >
            Wrap: {settings.wordWrap ? 'On' : 'Off'}
          </button>
        </div>

        <div className="relative" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            aria-expanded={showHistoryPopover}
            onClick={() => {
              setShowMenu(false);
              setShowHistoryPopover((v) => !v);
            }}
            className="flex items-center gap-1 hover:text-[var(--ide-text-primary)] cursor-pointer whitespace-nowrap tabular-nums"
          >
            <SvgIcon d={ICONS.history} size={12} />
            <span>History ({undoStack.length})</span>
          </button>

          {showHistoryPopover && (
            <div className="menu-animate absolute bottom-7 right-0 z-30 w-56 rounded-lg border border-[var(--ide-border)] bg-[var(--ide-bg-secondary)] p-2 shadow-xl">
              <p className="px-2 py-1 text-[11px] font-semibold text-[var(--ide-text-primary)]">
                Session Snapshots
              </p>
              <div className="max-h-40 overflow-y-auto space-y-1 mt-1">
                {undoStack.map((snap, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      const savedScroll = textareaRef.current?.scrollTop ?? 0;
                      lastCommittedRef.current = snap;
                      lastEditAtRef.current = 0;
                      setHistoryIndex(idx);
                      onChangeContent(file.name, snap);
                      setShowHistoryPopover(false);
                      restoreScrollAndCursor(savedScroll);
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs cursor-pointer ${
                      idx === historyIndex
                        ? 'bg-[var(--ide-surface-active)] text-[var(--ide-text-primary)] font-medium'
                        : 'text-[var(--ide-text-secondary)] hover:bg-[var(--ide-surface-hover)]'
                    }`}
                  >
                    <span>Snapshot #{idx + 1}</span>
                    <span className="tabular-nums text-[10px] text-[var(--ide-text-muted)]">
                      {snap.split('\n').length} lines
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
