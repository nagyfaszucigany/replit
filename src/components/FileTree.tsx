import { useCallback, useEffect, useRef, useState } from 'react';
import { useDismissOnOutsideClick } from '../lib/useOutsideClick';
import { FileTypeGlyph } from './FileIcons';
import { ICONS, SvgIcon } from './Icons';
import type { WorkspaceFile } from '../types/workspace';

interface FileTreeProps {
  files: Record<string, WorkspaceFile>;
  activeFileName: string;
  onSelectFile: (fileName: string) => void;
  onCreateFile: (fileName: string) => { ok: boolean; error?: string };
  onDuplicateFile: (fileName: string) => void;
  onDeleteFile: (fileName: string) => void;
  onBack?: () => void;
  searchQuery?: string;
  onSearchQueryChange?: (q: string) => void;
  compact?: boolean;
  revealNonce?: number;
}

export function FileTree({
  files,
  activeFileName,
  onSelectFile,
  onCreateFile,
  onDuplicateFile,
  onDeleteFile,
  onBack,
  searchQuery: externalQuery,
  onSearchQueryChange,
  compact = false,
  revealNonce = 0,
}: FileTreeProps) {
  const [internalQuery, setInternalQuery] = useState('');
  const [showNewFileInput, setShowNewFileInput] = useState(false);
  const [newFileName, setNewFileName] = useState('');
  const [createError, setCreateError] = useState('');
  const [openMenu, setOpenMenu] = useState<{
    fileName: string;
    top: number;
    left: number;
  } | null>(null);
  const [packagerExpanded, setPackagerExpanded] = useState(true);
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const query = externalQuery ?? internalQuery;
  const setQuery = (val: string) => {
    if (onSearchQueryChange) onSearchQueryChange(val);
    else setInternalQuery(val);
  };

  const dismissMenu = useCallback(() => setOpenMenu(null), []);
  useDismissOnOutsideClick(Boolean(openMenu), dismissMenu);

  const allFiles = Object.values(files).sort((a, b) => a.name.localeCompare(b.name));
  const filtered = query.trim()
    ? allFiles.filter(
        (f) =>
          f.name.toLowerCase().includes(query.trim().toLowerCase()) ||
          f.content.toLowerCase().includes(query.trim().toLowerCase()),
      )
    : allFiles;

  const rootFiles = filtered.filter((f) => f.category === 'root');
  const packagerFiles = filtered.filter((f) => f.category === 'packager');

  useEffect(() => {
    if (!revealNonce || !activeFileName) return;
    if (packagerFiles.some((f) => f.name === activeFileName)) {
      setPackagerExpanded(true);
    }
    const raf = requestAnimationFrame(() => {
      rowRefs.current[activeFileName]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(raf);
  }, [revealNonce, activeFileName, packagerFiles]);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onCreateFile(newFileName);
    if (!res.ok) {
      setCreateError(res.error ?? 'Could not create file.');
      return;
    }
    setNewFileName('');
    setCreateError('');
    setShowNewFileInput(false);
  };

  const renderFileRow = (file: WorkspaceFile) => {
    const isActive = activeFileName === file.name;
    const isMenuOpen = openMenu?.fileName === file.name;
    const rowPadding = compact ? 'h-9 px-2.5' : 'h-11 px-3';

    return (
      <div
        key={file.name}
        ref={(el) => {
          rowRefs.current[file.name] = el;
        }}
        className={`group relative flex items-center justify-between rounded-lg transition-colors ${rowPadding} ${
          isActive
            ? 'bg-[var(--ide-surface-active)] text-[var(--ide-text-primary)]'
            : 'hover:bg-[var(--ide-surface-hover)] text-[var(--ide-text-secondary)]'
        }`}
      >
        <button
          type="button"
          onClick={() => onSelectFile(file.name)}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left h-full cursor-pointer"
        >
          <span className="shrink-0 flex items-center justify-center w-5 h-5">
            <FileTypeGlyph fileName={file.name} size={compact ? 16 : 18} />
          </span>
          <span className="truncate text-[13px] font-medium">{file.name}</span>
        </button>

        <div className="relative flex items-center shrink-0">
          <button
            type="button"
            aria-label={`File options for ${file.name}`}
            aria-expanded={isMenuOpen}
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              const menuHeight = 88;
              const openUpward = rect.bottom + menuHeight > window.innerHeight - 12;
              setOpenMenu((prev) =>
                prev?.fileName === file.name
                  ? null
                  : {
                      fileName: file.name,
                      top: openUpward ? Math.max(8, rect.top - menuHeight - 4) : rect.bottom + 4,
                      left: Math.max(8, rect.right - 160),
                    },
              );
            }}
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--ide-text-muted)] hover:text-[var(--ide-text-primary)] hover:bg-[var(--ide-surface-hover)] cursor-pointer"
          >
            <SvgIcon d={ICONS.moreVert} size={15} />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full w-full flex-col bg-[var(--ide-bg-primary)] text-[var(--ide-text-primary)] select-none">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--ide-border)] px-3 py-2.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back from Files"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--ide-border)] bg-[var(--ide-bg-secondary)] text-[var(--ide-text-primary)] hover:bg-[var(--ide-surface-hover)] cursor-pointer shrink-0"
            >
              <SvgIcon d={ICONS.chevronLeft} size={18} />
            </button>
          )}
          <SvgIcon d={ICONS.folder} size={17} className="text-[var(--ide-text-muted)] shrink-0" />
          <span className="truncate text-sm font-semibold">Files</span>
          <span className="text-xs text-[var(--ide-text-muted)] tabular-nums">
            ({Object.keys(files).length})
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowNewFileInput((v) => !v);
            setCreateError('');
          }}
          aria-label="Create new file"
          className="flex h-8 items-center gap-1.5 rounded-lg border border-[var(--ide-border)] bg-[var(--ide-bg-secondary)] px-2.5 text-xs font-medium text-[var(--ide-text-primary)] hover:bg-[var(--ide-surface-hover)] cursor-pointer whitespace-nowrap shrink-0"
        >
          <SvgIcon d={ICONS.plus} size={14} />
          New file
        </button>
      </div>

      {/* Inline New File Input */}
      {showNewFileInput && (
        <form
          onSubmit={handleCreateSubmit}
          className="border-b border-[var(--ide-border)] bg-[var(--ide-bg-secondary)] px-3 py-2.5 space-y-2 shrink-0"
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newFileName}
              onChange={(e) => {
                setNewFileName(e.target.value);
                setCreateError('');
              }}
              placeholder="e.g. app.ts or utils.py"
              autoFocus
              aria-label="New file name"
              className="h-9 flex-1 min-w-0 rounded-lg border border-[var(--ide-border)] bg-[var(--ide-bg-primary)] px-2.5 text-xs text-[var(--ide-text-primary)] placeholder:text-[var(--ide-text-muted)]"
            />
            <button
              type="submit"
              className="h-9 rounded-lg bg-[var(--ide-accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--ide-accent-hover)] cursor-pointer whitespace-nowrap shrink-0"
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => {
                setShowNewFileInput(false);
                setCreateError('');
              }}
              className="h-9 rounded-lg border border-[var(--ide-border)] px-2.5 text-xs text-[var(--ide-text-secondary)] hover:bg-[var(--ide-surface-hover)] cursor-pointer whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
          </div>
          {createError && <p className="text-xs text-red-500">{createError}</p>}
        </form>
      )}

      {/* Search */}
      <div className="px-3 py-2 shrink-0">
        <div className="flex items-center gap-2 rounded-lg border border-[var(--ide-border)] focus-within:border-[var(--ide-accent)] bg-[var(--ide-bg-secondary)] px-2.5 h-9 transition-colors">
          <SvgIcon d={ICONS.search} size={14} className="text-[var(--ide-text-muted)] shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter files or code..."
            aria-label="Filter files"
            className="borderless-focus w-full bg-transparent text-xs text-[var(--ide-text-primary)] placeholder:text-[var(--ide-text-muted)]"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear file filter"
              onClick={() => setQuery('')}
              className="text-[var(--ide-text-muted)] hover:text-[var(--ide-text-primary)] cursor-pointer"
            >
              <SvgIcon d={ICONS.close} size={14} />
            </button>
          )}
        </div>
      </div>

      {/* File list */}
      <div
        onScroll={() => setOpenMenu(null)}
        className="flex-1 overflow-y-auto px-2 pb-4 space-y-0.5"
      >
        {rootFiles.map(renderFileRow)}

        {packagerFiles.length > 0 && (
          <div className="pt-2 mt-2 border-t border-[var(--ide-border-subtle)]">
            <button
              type="button"
              onClick={() => setPackagerExpanded((v) => !v)}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-[var(--ide-text-muted)] hover:text-[var(--ide-text-primary)] hover:bg-[var(--ide-surface-hover)] cursor-pointer"
            >
              <SvgIcon
                d={packagerExpanded ? ICONS.chevronDown : ICONS.chevronRight}
                size={14}
              />
              <span>Packager files</span>
              <span className="tabular-nums">({packagerFiles.length})</span>
            </button>
            {packagerExpanded && (
              <div className="mt-0.5 space-y-0.5">{packagerFiles.map(renderFileRow)}</div>
            )}
          </div>
        )}

        {filtered.length === 0 && (
          <div className="py-10 px-4 text-center text-xs text-[var(--ide-text-muted)]">
            {allFiles.length === 0 && !query.trim()
              ? 'No files in this workspace yet. Click New file to create one.'
              : `No workspace files match \u201c${query}\u201d.`}
          </div>
        )}
      </div>

      {openMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ top: openMenu.top, left: openMenu.left }}
          className="menu-animate fixed z-50 w-40 rounded-lg border border-[var(--ide-border)] bg-[var(--ide-bg-secondary)] p-1 shadow-xl"
        >
          <button
            type="button"
            onClick={() => {
              const target = openMenu.fileName;
              setOpenMenu(null);
              onDuplicateFile(target);
            }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs text-[var(--ide-text-primary)] hover:bg-[var(--ide-surface-hover)] cursor-pointer whitespace-nowrap"
          >
            <SvgIcon d={ICONS.duplicate} size={14} className="text-[var(--ide-text-muted)]" />
            Duplicate
          </button>
          <button
            type="button"
            onClick={() => {
              const target = openMenu.fileName;
              setOpenMenu(null);
              onDeleteFile(target);
            }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs text-red-500 hover:bg-red-500/10 cursor-pointer whitespace-nowrap"
          >
            <SvgIcon d={ICONS.trash} size={14} />
            Delete file
          </button>
        </div>
      )}
    </div>
  );
}
