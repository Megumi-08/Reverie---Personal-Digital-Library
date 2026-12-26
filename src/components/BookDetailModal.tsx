import React, { useState } from 'react';
import {
  X,
  Upload,
  RefreshCw,
  Folder,
  Edit3,
  Image as ImageIcon,
  Check,
  BookOpen,
  AlertTriangle,
  Trash2,
  NotebookPen,
  Copy,
  CheckCheck,
  ArrowRight,
  ExternalLink,
  Info,
} from 'lucide-react';
import { Book, Library, BookNote } from '../types';
import { generateCoverSvg } from '../db/storage';
import { ModalShell } from './ModalShell';
import { safeCopyToClipboard } from '../utils/safeBrowser';
import { formatMiddleTruncate } from '../utils/formatFileName';

interface BookDetailModalProps {
  book: Book;
  libraries: Library[];
  notes?: BookNote[];
  onClose: () => void;
  onSaveBook: (updatedBook: Book) => void;
  onOpenBook: (book: Book, targetPage?: number) => void;
  onRemoveBook?: (book: Book) => void;
  onDeleteNote?: (noteId: string) => void;
  onShowToast?: (type: 'success' | 'error' | 'info' | 'warning', title: string, message?: string) => void;
  mode?: 'details' | 'notes' | 'cover' | 'rename' | 'move';
}

export const BookDetailModal: React.FC<BookDetailModalProps> = ({
  book,
  libraries,
  notes = [],
  onClose,
  onSaveBook,
  onOpenBook,
  onRemoveBook,
  onDeleteNote,
  onShowToast,
  mode = 'details',
}) => {
  const [activeTab, setActiveTab] = useState<'details' | 'notes' | 'cover' | 'rename' | 'move'>(mode);
  const [title, setTitle] = useState(book.displayTitle);
  const [author, setAuthor] = useState(book.author);
  const [selectedLibraryId, setSelectedLibraryId] = useState(book.libraryId);
  const [customCoverUrl, setCustomCoverUrl] = useState(book.coverUrl || '');
  const [isUploading, setIsUploading] = useState(false);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [copiedNoteId, setCopiedNoteId] = useState<string | null>(null);

  const handleCopyNote = async (id: string, text: string) => {
    const ok = await safeCopyToClipboard(text);
    if (ok) {
      setCopiedNoteId(id);
      onShowToast?.('success', 'Note Copied', 'Quick note copied to your clipboard.');
      setTimeout(() => setCopiedNoteId(null), 2000);
    } else {
      onShowToast?.('error', 'Copy Failed', 'Clipboard access was blocked by your browser.');
    }
  };

  // Handle Cover File Upload with strict MIME and size bounds
  const handleCoverUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setCoverError(null);
    const allowedImageTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowedImageTypes.includes(file.type)) {
      setCoverError('Unsupported image format. Please select a JPG, PNG, WEBP, or GIF file.');
      e.target.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setCoverError('Image exceeds the 10 MB limit. Please select a smaller cover image.');
      e.target.value = '';
      return;
    }

    setIsUploading(true);
    const reader = new FileReader();
    reader.onload = (event) => {
      if (event.target?.result) {
        setCustomCoverUrl(event.target.result as string);
      } else {
        setCoverError('Could not load the selected image.');
      }
      setIsUploading(false);
    };
    reader.onerror = () => {
      setCoverError('Failed to read image file from device.');
      setIsUploading(false);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Generate SVG cover preset
  const handleGeneratePresetCover = (themeType: 'classic' | 'navy' | 'gold' | 'dark') => {
    let gradient: [string, string] = ['#2d1b36', '#140c19'];
    let icon = 'book';

    if (themeType === 'navy') {
      gradient = ['#1e3a8a', '#0f172a'];
      icon = 'compass';
    } else if (themeType === 'gold') {
      gradient = ['#b45309', '#78350f'];
      icon = 'sparkles';
    } else if (themeType === 'dark') {
      gradient = ['#111827', '#030712'];
      icon = 'moon';
    }

    const newCover = generateCoverSvg(title, author, gradient, icon);
    setCustomCoverUrl(newCover);
  };

  const handleSave = () => {
    const updated: Book = {
      ...book,
      displayTitle: title.trim() || book.originalFileName,
      author: author.trim(),
      libraryId: selectedLibraryId,
      coverUrl: customCoverUrl,
    };
    onSaveBook(updated);
    onClose();
  };

  return (
    <ModalShell
      onClose={onClose}
      ariaLabelledBy="book-detail-modal-title"
      panelClassName="apple-glass-frosted rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[90svh] text-[#2c241d] dark:text-[#f4efe8] my-auto"
    >
      {/* Modal Header */}
      <div className="flex items-center justify-between p-5 border-b border-white/60 dark:border-white/10 bg-white/30 dark:bg-black/30">
        <h3 id="book-detail-modal-title" className="font-display font-bold text-lg text-[#2c241d] dark:text-[#f4efe8] truncate max-w-[80%]">
          Manage "{book.displayTitle}"
        </h3>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 flex items-center justify-center rounded-full glass-pill text-[#6b5d4d] hover:text-[#2c241d] dark:text-[#b3a99b] dark:hover:text-[#f4efe8] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="flex border-b border-white/60 dark:border-white/10 bg-white/20 dark:bg-black/20 text-xs font-bold text-[#6b5d4d] dark:text-[#b3a99b] p-1.5 gap-1">
          {(['details', 'notes', 'cover', 'rename', 'move'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`flex-1 min-h-10 sm:min-h-8 py-2 px-1 rounded-xl flex items-center justify-center text-center capitalize whitespace-nowrap transition-all ${
                activeTab === tab
                  ? 'glass-button-primary text-white shadow-xs'
                  : 'hover:bg-white/40 dark:hover:bg-white/5'
              }`}
            >
              {tab === 'details'
                ? 'Details'
                : tab === 'notes'
                ? `Notes${notes.length > 0 ? ` (${notes.length})` : ''}`
                : tab === 'cover'
                ? 'Cover'
                : tab === 'rename'
                ? 'Rename'
                : 'Shelf'}
            </button>
          ))}
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {activeTab === 'details' && (
            <div className="space-y-4">
              <div className="flex gap-4 items-center">
                <div className="w-24 h-36 rounded-2xl overflow-hidden shrink-0 border border-white/60 dark:border-white/10 shadow-md bg-stone-200 dark:bg-stone-800">
                  {customCoverUrl ? (
                    <img src={customCoverUrl} alt={title} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <BookOpen className="w-7 h-7 text-[#6b5d4d] dark:text-[#b3a99b]" />
                    </div>
                  )}
                </div>
                <div className="space-y-1 text-xs text-[#6b5d4d] dark:text-[#c4bbb0] flex-1">
                  <h4 className="font-display font-bold text-base text-[#2c241d] dark:text-[#f4efe8] leading-tight">{title}</h4>
                  <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] font-serif italic pb-1">{author || 'Unknown Author'}</p>
                  <p><span className="font-bold text-[#2c241d] dark:text-[#f4efe8]">Format:</span> {book.format.toUpperCase()}</p>
                  <p className="truncate" title={book.originalFileName}><span className="font-bold text-[#2c241d] dark:text-[#f4efe8]">File:</span> <span className="font-mono">{formatMiddleTruncate(book.originalFileName, 36)}</span></p>
                  <p className="truncate"><span className="font-bold text-[#2c241d] dark:text-[#f4efe8]">Path:</span> {book.sourceUri}</p>
                  <p><span className="font-bold text-[#2c241d] dark:text-[#f4efe8]">Size:</span> {book.fileSize || 'Local file'}</p>

                  {!book.isAvailable && (
                    <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/30 text-red-700 dark:text-red-300 text-xs flex items-center gap-2 mt-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-red-500" />
                      <span>File unavailable on device folder. Reconnect folder in Settings.</span>
                    </div>
                  )}
                </div>
              </div>

              {book.description && (
                <div className="p-3.5 rounded-2xl surface-inset text-xs text-[#6b5d4d] dark:text-[#c4bbb0] leading-relaxed font-medium">
                  <p className="font-bold text-[#2c241d] dark:text-[#f4efe8] mb-1">Synopsis / Summary:</p>
                  {book.description}
                </div>
              )}

              {/* Quick Notes Section in Details */}
              <div className="p-3.5 rounded-2xl surface-inset space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-bold text-xs text-[#2c241d] dark:text-[#f4efe8]">
                    <NotebookPen className="w-4 h-4 text-[#b45309] dark:text-amber-400" />
                    <span>Quick Notes ({notes.length})</span>
                  </div>
                  {notes.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('notes')}
                      className="text-[11px] font-bold text-[#b45309] dark:text-amber-400 hover:underline flex items-center gap-1"
                    >
                      <span>View All Notes</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {notes.length > 0 ? (
                  <div className="space-y-1.5">
                    {notes.slice(0, 2).map((note) => (
                      <button
                        key={note.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenBook(book, note.pageNumber);
                        }}
                        className="w-full text-left p-2 rounded-xl bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 transition-colors cursor-pointer flex items-start gap-2 text-xs"
                        title="Click to jump to this page"
                      >
                        <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-[#92400e] dark:text-amber-300 text-[11px] font-bold shrink-0 border border-amber-500/30 tabular-nums">
                          P.{note.pageNumber}
                        </span>
                        <p className="editorial-quote line-clamp-1 italic text-[#6b5d4d] dark:text-[#c4bbb0] flex-1 min-w-0">
                          &ldquo;{note.content}&rdquo;
                        </p>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] italic">
                    No quick notes recorded yet. While reading in the Reading Room, tap the Notes icon to save reflections and text snippets for specific pages.
                  </p>
                )}
              </div>

              <button
                onClick={() => {
                  onClose();
                  onOpenBook(book);
                }}
                className="w-full py-3 rounded-2xl glass-button-primary text-white text-sm font-bold transition-all shadow-md flex items-center justify-center gap-2 active:scale-95"
              >
                <BookOpen className="w-4 h-4" /> Open in Reading Room
              </button>
            </div>
          )}

          {/* Dedicated Interactive Quick Notes Tab */}
          {activeTab === 'notes' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-1 border-b border-white/40 dark:border-white/10">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-[#92400e] dark:text-amber-400 flex items-center justify-center">
                    <NotebookPen className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">
                      Quick Notes ({notes.length})
                    </h4>
                    <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b]">
                      Saved thoughts and quotes tied to specific pages
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => {
                    onClose();
                    onOpenBook(book);
                  }}
                  className="px-3 py-1.5 rounded-xl glass-button-primary text-white text-[11px] font-bold flex items-center gap-1 active:scale-95 shadow-xs"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Open Book</span>
                </button>
              </div>

              {notes.length === 0 ? (
                <div className="py-10 text-center flex flex-col items-center justify-center space-y-3">
                  <div className="w-14 h-14 rounded-2xl surface-inset flex items-center justify-center text-[#b45309] dark:text-amber-400 shadow-xs">
                    <NotebookPen className="w-7 h-7 opacity-85" />
                  </div>
                  <div className="space-y-1 max-w-xs">
                    <p className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">
                      No Quick Notes Yet
                    </p>
                    <p className="text-xs text-[#6b5d4d] dark:text-[#b3a99b] leading-relaxed">
                      While reading this book in the Reading Room, tap the <strong>Notes</strong> icon in the top toolbar to record reflections and favorite snippets on any page.
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      onClose();
                      onOpenBook(book);
                    }}
                    className="mt-2 px-4 py-2 rounded-xl glass-button-primary text-white text-xs font-bold active:scale-95 shadow-sm"
                  >
                    Open Book to Take Notes
                  </button>
                </div>
              ) : (
                <div className="space-y-3 max-h-[50svh] overflow-y-auto custom-scrollbar pr-1">
                  {notes.map((note) => (
                    <div
                      key={note.id}
                      className="p-3.5 rounded-2xl apple-glass-frosted border border-amber-500/25 space-y-2 shadow-xs group"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-lg bg-amber-500/20 text-[#92400e] dark:text-amber-300 text-xs font-bold border border-amber-500/30">
                            Page {note.pageNumber}
                          </span>
                          {note.chapterTitle && (
                            <span className="text-[11px] font-serif italic text-[#6b5d4d] dark:text-[#b3a99b] truncate max-w-[150px]">
                              {note.chapterTitle}
                            </span>
                          )}
                        </div>

                        <span className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b]">
                          {new Date(note.createdAt).toLocaleDateString(undefined, {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          })}
                        </span>
                      </div>

                      <p className="text-xs sm:text-sm text-[#2c241d] dark:text-[#f4efe8] leading-relaxed font-sans whitespace-pre-wrap p-2.5 rounded-xl bg-black/5 dark:bg-white/5 border border-black/5 dark:border-white/5">
                        {note.content}
                      </p>

                      <div className="flex items-center justify-between pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenBook(book, note.pageNumber);
                          }}
                          className="text-[11px] font-bold text-[#b45309] dark:text-amber-400 hover:underline flex items-center gap-1 active:scale-95"
                          title="Jump directly to this page in Reading Room"
                        >
                          <BookOpen className="w-3 h-3" />
                          <span>Jump to Page {note.pageNumber}</span>
                        </button>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCopyNote(note.id, note.content)}
                            aria-label="Copy snippet"
                            className="min-h-10 min-w-10 sm:min-h-8 sm:min-w-8 flex items-center justify-center rounded-lg glass-pill text-[#6b5d4d] hover:text-[#2c241d] dark:text-[#b3a99b] dark:hover:text-white transition-colors"
                            title="Copy snippet"
                          >
                            {copiedNoteId === note.id ? (
                              <CheckCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>

                          {onDeleteNote && (
                            <button
                              type="button"
                              onClick={() => onDeleteNote(note.id)}
                              aria-label="Delete note"
                              className="min-h-10 min-w-10 sm:min-h-8 sm:min-w-8 flex items-center justify-center rounded-lg glass-pill text-red-500/70 hover:text-red-600 hover:bg-red-500/10 transition-colors"
                              title="Delete Note"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'cover' && (
            <div className="space-y-5">
              <div className="flex justify-center">
                <div className="w-32 h-48 rounded-2xl overflow-hidden border-2 border-amber-500/40 shadow-xl">
                  {customCoverUrl ? (
                    <img src={customCoverUrl} alt="Preview" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full bg-stone-200 dark:bg-stone-800 flex items-center justify-center">No Cover</div>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                <label htmlFor="book-detail-cover-upload" className="block text-xs font-bold uppercase tracking-wider text-[#2c241d] dark:text-[#f4efe8]">
                  Upload Image File from Device:
                </label>
                <label
                  htmlFor="book-detail-cover-upload"
                  className="flex items-center justify-center gap-2 p-3 border-2 border-dashed border-amber-500/30 hover:border-amber-500 rounded-2xl glass-pill cursor-pointer text-xs font-bold text-[#6b5d4d] dark:text-[#c4bbb0] hover:text-[#b45309] dark:hover:text-amber-400 transition-all"
                >
                  <Upload className="w-4 h-4" />
                  <span>{isUploading ? 'Uploading...' : 'Choose Image (JPG, PNG, WEBP)'}</span>
                  <input
                    id="book-detail-cover-upload"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    aria-label="Upload custom book cover image"
                    onChange={handleCoverUpload}
                    className="hidden"
                  />
                </label>
                {coverError && (
                  <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/30 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-red-500" />
                    <span>{coverError}</span>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-[#2c241d] dark:text-[#f4efe8]">
                  Or Choose Beautiful Preset Styles:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleGeneratePresetCover('classic')}
                    className="p-2.5 rounded-xl border border-white/10 bg-[#2d1b36] text-white text-xs font-bold hover:opacity-90 transition-all shadow-xs"
                  >
                    Purple Velvet
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGeneratePresetCover('navy')}
                    className="p-2.5 rounded-xl border border-white/10 bg-[#1e3a8a] text-white text-xs font-bold hover:opacity-90 transition-all shadow-xs"
                  >
                    Deep Navy
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGeneratePresetCover('gold')}
                    className="p-2.5 rounded-xl border border-white/10 bg-[#b45309] text-white text-xs font-bold hover:opacity-90 transition-all shadow-xs"
                  >
                    Vintage Amber
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGeneratePresetCover('dark')}
                    className="p-2.5 rounded-xl border border-white/10 bg-[#111827] text-white text-xs font-bold hover:opacity-90 transition-all shadow-xs"
                  >
                    Midnight Noir
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'rename' && (
            <div className="space-y-4">
              <div>
                <label htmlFor="book-detail-title" className="block text-xs font-bold uppercase tracking-wider text-[#2c241d] dark:text-[#f4efe8] mb-1.5">
                  Custom Display Title:
                </label>
                <input
                  id="book-detail-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full apple-glass-input text-[#2c241d] dark:text-[#f4efe8] text-base sm:text-sm rounded-2xl px-4 py-3 outline-none font-bold"
                  placeholder="e.g. The Metamorphosis"
                />
              </div>

              <div>
                <label htmlFor="book-detail-author" className="block text-xs font-bold uppercase tracking-wider text-[#2c241d] dark:text-[#f4efe8] mb-1.5">
                  Author Name:
                </label>
                <input
                  id="book-detail-author"
                  type="text"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  className="w-full apple-glass-input text-[#2c241d] dark:text-[#f4efe8] text-base sm:text-sm rounded-2xl px-4 py-3 outline-none font-medium"
                  placeholder="e.g. Franz Kafka"
                />
              </div>

              <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-500/25 text-[11px] text-amber-900 dark:text-amber-300 leading-relaxed font-medium flex items-start gap-2">
                <Info className="w-4 h-4 text-[#b45309] dark:text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Renaming affects only application display metadata. Your original file <code className="bg-white/40 dark:bg-black/40 px-1 rounded font-mono">{book.originalFileName}</code> remains completely untouched on your device.
                </span>
              </div>
            </div>
          )}

          {activeTab === 'move' && (
            <div className="space-y-3">
              <label className="block text-xs font-bold uppercase tracking-wider text-[#2c241d] dark:text-[#f4efe8]">
                Assign to Library Space:
              </label>
              <div className="space-y-2">
                {libraries.map((lib) => (
                  <button
                    key={lib.id}
                    type="button"
                    onClick={() => setSelectedLibraryId(lib.id)}
                    className={`w-full p-3.5 rounded-2xl text-left flex items-center justify-between text-xs transition-all ${
                      selectedLibraryId === lib.id
                        ? 'apple-glass-frosted border-amber-500/40 ring-1 ring-amber-500/30 font-bold text-[#b45309] dark:text-amber-400'
                        : 'glass-pill text-[#6b5d4d] dark:text-[#c4bbb0] opacity-90 hover:opacity-100'
                    }`}
                  >
                    <div>
                      <p className="font-display text-sm text-[#2c241d] dark:text-[#f4efe8]">{lib.name}</p>
                      <p className="text-[11px] font-medium text-[#6b5d4d] dark:text-[#b3a99b]">{lib.description || 'Library Space'}</p>
                    </div>
                    {selectedLibraryId === lib.id && <Check className="w-4 h-4 text-[#b45309] dark:text-amber-400" />}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-white/60 dark:border-white/10 bg-white/30 dark:bg-black/30 flex items-center justify-between gap-3">
          {onRemoveBook ? (
            <button
              onClick={() => {
                onClose();
                onRemoveBook(book);
              }}
              className="px-3.5 py-2 rounded-2xl border border-red-500/30 hover:bg-red-500/20 text-red-600 dark:text-red-400 text-xs font-bold transition-all flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" /> Remove Book
            </button>
          ) : <div />}

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2.5 rounded-2xl glass-pill text-xs font-bold text-[#6b5d4d] dark:text-[#c4bbb0] hover:bg-white/60 dark:hover:bg-white/10 transition-all"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              className="px-5 py-2.5 rounded-2xl glass-button-primary text-white text-xs font-bold transition-all shadow-md flex items-center gap-1.5 active:scale-95"
            >
              <Check className="w-4 h-4" /> Save Changes
            </button>
          </div>
        </div>
    </ModalShell>
  );
};
