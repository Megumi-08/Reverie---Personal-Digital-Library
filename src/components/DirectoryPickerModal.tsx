import React, { useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  FolderPlus,
  HardDrive,
  FileUp,
  Check,
  RefreshCw,
  Library as LibraryIcon,
  CheckCircle2,
  ChevronDown,
  Layers,
  ArrowRight,
  FolderCheck,
  Info,
} from 'lucide-react';
import { UserSettings, Book, Library } from '../types';
import { ModalShell } from './ModalShell';

interface DirectoryPickerModalProps {
  settings: UserSettings;
  libraries?: Library[];
  books?: Book[];
  onClose: () => void;
  onSaveSettings: (settings: UserSettings) => void;
  onImportBookFiles: (
    files: File[],
    options?: { libraryId?: string },
    onProgress?: (progressPercent: number, currentFileName: string, step: string) => void
  ) => Promise<{ count: number; lastBook?: Book }>;
  onNavigateToLibrary?: (libraryId?: string) => void;
}

type SubView = 'directories' | 'destination' | 'importing' | 'completed';

export const DirectoryPickerModal: React.FC<DirectoryPickerModalProps> = ({
  settings,
  libraries = [],
  books = [],
  onClose,
  onSaveSettings,
  onImportBookFiles,
  onNavigateToLibrary,
}) => {
  const [directories, setDirectories] = useState(settings.allowedDirectories);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderPath, setNewFolderPath] = useState('');

  // Flow State
  const [subView, setSubView] = useState<SubView>('directories');
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [selectedDestinationSpaceId, setSelectedDestinationSpaceId] = useState<string>('lib-main');
  const [isSpaceDropdownOpen, setIsSpaceDropdownOpen] = useState(false);

  // Live Import Progress
  const [importPercent, setImportPercent] = useState<number>(0);
  const [importStatusText, setImportStatusText] = useState<string>('Scanning & indexing books...');
  const [completedCount, setCompletedCount] = useState<number>(0);
  const [pickerFeedback, setPickerFeedback] = useState<string | null>(null);
  const filePickerRef = useRef<HTMLInputElement>(null);
  const folderPickerRef = useRef<HTMLInputElement>(null);
  const supportsDirectoryPicker =
    typeof document !== 'undefined' &&
    'webkitdirectory' in document.createElement('input') &&
    !/Android|iPhone|iPad|iPod/i.test(typeof navigator !== 'undefined' ? navigator.userAgent : '');

  const toggleDirectory = (id: string) => {
    const updated = directories.map((dir) =>
      dir.id === id ? { ...dir, active: !dir.active } : dir
    );
    setDirectories(updated);
  };

  const handleAddCustomFolder = () => {
    if (!newFolderName.trim()) return;
    const path = newFolderPath.trim() || `/Internal Storage/${newFolderName.trim()}`;
    const newDir = {
      id: `dir-${Date.now()}`,
      name: newFolderName.trim(),
      path,
      bookCount: 0,
      active: true,
      addedAt: new Date().toISOString(),
    };
    setDirectories([...directories, newDir]);
    setNewFolderName('');
    setNewFolderPath('');
  };

  // Process selected files from folder or file input
  const handleSelectedFiles = (fileList: FileList | File[]) => {
    if (!fileList || fileList.length === 0) return;

    const validFiles: File[] = [];
    const filesArray = Array.from(fileList);
    for (const file of filesArray) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.pdf') || lower.endsWith('.epub')) {
        validFiles.push(file);
      }
    }

    if (validFiles.length > 0) {
      setPendingFiles(validFiles);
      setPickerFeedback(null);
      // Default to Main Library unconditionally
      setSelectedDestinationSpaceId('lib-main');
      // Transition immediately to the destination space selection window
      setSubView('destination');
    } else {
      setPickerFeedback('No .pdf or .epub files found in selected selection.');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (fileList) {
      handleSelectedFiles(fileList);
      e.target.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleSelectedFiles(e.dataTransfer.files);
    }
  };

  const handleConfirmImport = async () => {
    if (pendingFiles.length === 0) return;

    setSubView('importing');
    setImportPercent(10);
    setImportStatusText(`Preparing ${pendingFiles.length} documents...`);

    try {
      const res = await onImportBookFiles(
        pendingFiles,
        { libraryId: selectedDestinationSpaceId },
        (pct, fileName, stepMsg) => {
          setImportPercent(pct);
          setImportStatusText(`${stepMsg} — ${fileName}`);
        }
      );

      setImportPercent(100);
      setCompletedCount(res.count);
      setSubView('completed');
    } catch (err) {
      console.error('Directory picker import error:', err);
      setSubView('directories');
      setPickerFeedback('An unexpected issue occurred while importing. Please try again.');
    }
  };

  const handleSave = () => {
    onSaveSettings({
      ...settings,
      allowedDirectories: directories,
    });
    onClose();
  };

  const selectedSpaceName =
    selectedDestinationSpaceId === 'lib-main'
      ? 'Main Library'
      : libraries.find((l) => l.id === selectedDestinationSpaceId)?.name || 'Main Library';

  return (
    <ModalShell
      onClose={onClose}
      disableEscape={subView === 'importing'}
      ariaLabelledBy="directory-picker-modal-title"
      backdropClassName="select-none"
      panelClassName="apple-glass-frosted rounded-3xl w-full max-w-xl overflow-hidden shadow-2xl flex flex-col max-h-[92svh] text-[#2c241d] dark:text-[#f4efe8] border border-white/60 dark:border-white/15 my-auto"
    >
      {/* Header */}
      <div className="flex items-center justify-between p-4 sm:p-5 border-b border-white/60 dark:border-white/10 bg-white/30 dark:bg-black/30 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-2xl surface-inset text-[#b45309] dark:text-amber-400 flex items-center justify-center shadow-xs">
            {subView === 'destination' ? (
              <LibraryIcon className="w-4.5 h-4.5" />
            ) : subView === 'completed' ? (
              <CheckCircle2 className="w-4.5 h-4.5 text-emerald-700 dark:text-emerald-400" />
            ) : (
              <HardDrive className="w-4 h-4" />
            )}
          </div>
          <div>
            <h3 id="directory-picker-modal-title" className="font-display font-bold text-base sm:text-lg text-[#2c241d] dark:text-[#f4efe8] leading-tight">
              {subView === 'destination'
                ? 'Select Destination Space'
                : subView === 'importing'
                ? 'Scanning & Indexing Folder'
                : subView === 'completed'
                ? 'Folder Imported'
                : 'Allowed Book Directories'}
            </h3>
              <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] font-medium">
                {subView === 'destination'
                  ? `Choose where to place these ${pendingFiles.length} document(s)`
                  : subView === 'importing'
                  ? 'Extracting covers, author metadata & page counts'
                  : subView === 'completed'
                  ? `Added to ${selectedSpaceName}`
                  : 'Manage device folders permitted for REVERIE local scanning.'}
              </p>
            </div>
          </div>
          {subView !== 'importing' && (
            <button
              onClick={onClose}
              aria-label="Close modal"
              className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 flex items-center justify-center rounded-full glass-pill text-[#6b5d4d] hover:text-[#2c241d] dark:text-[#b3a99b] dark:hover:text-[#f4efe8] transition-colors cursor-pointer"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1 custom-scrollbar">
          {/* VIEW 1: Folder Selection & Permitted Directories */}
          {subView === 'directories' && (
            <div className="space-y-5 animate-in fade-in duration-200">
              {/* Drag & Drop or Direct File Picker */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDrop}
                className="border-2 border-dashed border-amber-500/35 dark:border-amber-400/25 hover:border-[#b45309] rounded-2xl p-5 sm:p-6 text-center apple-glass-frosted transition-all space-y-3 cursor-pointer relative"
              >
                <div className="w-12 h-12 rounded-2xl surface-inset text-[#b45309] dark:text-amber-400 flex items-center justify-center mx-auto shadow-xs">
                  <FileUp className="w-6 h-6" />
                </div>
                <div>
                  <p className="font-display font-bold text-sm text-[#2c241d] dark:text-[#f4efe8]">
                    Scan & Import Books Directly
                  </p>
                  <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] mt-0.5 font-medium">
                    Drag & drop PDF / EPUB files here, or browse individual files or folders
                  </p>
                </div>

                {/* Visually hidden reliable inputs for desktop & mobile browsers */}
                <input
                  ref={filePickerRef}
                  type="file"
                  multiple
                  accept=".pdf,.epub,application/pdf,application/epub+zip,application/octet-stream"
                  aria-label="Select PDF or EPUB book files"
                  onChange={handleFileChange}
                  className="sr-only"
                />
                <input
                  ref={folderPickerRef}
                  type="file"
                  // @ts-ignore
                  webkitdirectory=""
                  directory=""
                  multiple
                  accept=".pdf,.epub,application/pdf,application/epub+zip,application/octet-stream"
                  aria-label="Select entire folder of books"
                  onChange={handleFileChange}
                  className="sr-only"
                />

                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  {/* Select Individual or Multiple Files */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      filePickerRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl glass-pill text-[#2c241d] dark:text-[#f4efe8] text-xs font-bold cursor-pointer transition-all shadow-xs hover:bg-white/60 dark:hover:bg-white/10 active:scale-95 whitespace-nowrap"
                  >
                    <FileUp className="w-3.5 h-3.5 shrink-0" />
                    <span>Select Book Files</span>
                  </button>

                  {/* Select Folder Directory (auto-falls back to multi-select on mobile browsers) */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (supportsDirectoryPicker) {
                        folderPickerRef.current?.click();
                      } else {
                        setPickerFeedback(
                          'Mobile browsers restrict direct folder picking — select one or multiple PDF/EPUB files in your file manager instead.'
                        );
                        filePickerRef.current?.click();
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl glass-button-primary text-xs font-bold cursor-pointer transition-all shadow-md active:scale-95 whitespace-nowrap"
                  >
                    <FolderPlus className="w-3.5 h-3.5 shrink-0" />
                    <span>{supportsDirectoryPicker ? 'Select Entire Folder' : 'Pick Multiple Books'}</span>
                  </button>
                </div>

                {pickerFeedback && (
                  <div className="text-xs font-bold text-amber-900 dark:text-amber-300 bg-amber-500/15 border border-amber-500/30 p-2.5 rounded-2xl mt-2">
                    {pickerFeedback}
                  </div>
                )}
              </div>

              {/* Permitted Directories List */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] uppercase tracking-wider">
                  Permitted Storage Folders
                </h4>
                <div className="space-y-2">
                  {directories.map((dir) => (
                    <label
                      key={dir.id}
                      className={`p-3.5 rounded-2xl flex items-center justify-between cursor-pointer transition-all ${
                        dir.active
                          ? 'apple-glass-frosted border-amber-500/40 ring-1 ring-amber-500/30'
                          : 'surface-inset opacity-85'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={dir.active}
                          aria-label={`Permit scanning for ${dir.name}`}
                          onChange={() => toggleDirectory(dir.id)}
                          className="w-4 h-4 accent-[#b45309] rounded cursor-pointer"
                        />
                        <div>
                          <p className="font-display font-bold text-xs text-[#2c241d] dark:text-[#f4efe8]">
                            {dir.name}
                          </p>
                          <p className="text-[11px] font-mono text-[#6b5d4d] dark:text-[#b3a99b]">{dir.path}</p>
                        </div>
                      </div>
                      <span className="text-[11px] font-bold px-2.5 py-1 rounded-full surface-inset text-[#6b5d4d] dark:text-[#c4bbb0] tabular-nums">
                        {dir.bookCount} books
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Add Folder Manual Form */}
              <div className="p-4 rounded-2xl surface-inset space-y-3">
                <h4 className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] flex items-center gap-1.5">
                  <FolderPlus className="w-4 h-4 text-[#b45309] dark:text-amber-400" />
                  Add Permitted Directory Path
                </h4>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    aria-label="Custom folder name"
                    placeholder="Folder Name (e.g. My EPUBs)"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    className="flex-1 apple-glass-input text-base sm:text-sm text-[#2c241d] dark:text-[#f4efe8] rounded-xl px-3 py-2 outline-none font-medium"
                  />
                  <input
                    type="text"
                    aria-label="Custom folder path"
                    placeholder="Path (e.g. /Documents/My EPUBs)"
                    value={newFolderPath}
                    onChange={(e) => setNewFolderPath(e.target.value)}
                    className="flex-1 apple-glass-input text-base sm:text-sm text-[#2c241d] dark:text-[#f4efe8] rounded-xl px-3 py-2 outline-none font-medium"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomFolder}
                    className="min-h-11 sm:min-h-9 px-4 py-2 glass-button-primary text-white text-xs font-bold rounded-xl shrink-0 shadow-sm cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* VIEW 2: Destination Space Selection Step */}
          {subView === 'destination' && (
            <div className="space-y-5 animate-in fade-in zoom-in-95 duration-200">
              {/* Batch Summary Pill */}
              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-[#92400e] dark:text-amber-400 flex items-center justify-center shrink-0">
                  <FolderCheck className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8]">
                    {pendingFiles.length} document(s) discovered in folder
                  </p>
                  <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] truncate">
                    {pendingFiles.slice(0, 3).map((f) => f.name).join(', ')}
                    {pendingFiles.length > 3 ? ` and ${pendingFiles.length - 3} more` : ''}
                  </p>
                </div>
              </div>

              {/* Space Selection Dropdown Card */}
              <div className="p-4 sm:p-5 rounded-2xl apple-glass border border-white/60 dark:border-white/10 space-y-3 relative">
                <label className="text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <LibraryIcon className="w-4 h-4 text-[#b45309] dark:text-amber-400" />
                    <span>Assign Documents to Space / Shelf:</span>
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-[#6b5d4d] dark:text-[#b3a99b]">
                    {libraries.length} space(s) available
                  </span>
                </label>

                {/* Dropdown Button */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setIsSpaceDropdownOpen(!isSpaceDropdownOpen)}
                    className="w-full p-3.5 rounded-2xl apple-glass-frosted border border-amber-500/30 flex items-center justify-between text-xs font-bold text-[#2c241d] dark:text-[#f4efe8] shadow-sm hover:border-amber-500/50 transition-all cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 truncate">
                      <div className="w-7 h-7 rounded-xl bg-gradient-to-tr from-amber-600 to-amber-400 text-white flex items-center justify-center shrink-0 shadow-xs">
                        <LibraryIcon className="w-3.5 h-3.5" />
                      </div>
                      <div className="text-left truncate">
                        <p className="truncate font-display font-bold text-sm leading-tight">
                          {selectedSpaceName}
                        </p>
                        <p className="text-[11px] font-medium text-[#6b5d4d] dark:text-[#b3a99b] truncate">
                          {selectedDestinationSpaceId === 'lib-main'
                            ? 'Default reading collection (recommended)'
                            : libraries.find((l) => l.id === selectedDestinationSpaceId)?.description || 'Curated space'}
                        </p>
                      </div>
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 text-[#b45309] dark:text-amber-400 transition-transform duration-200 shrink-0 ml-2 ${
                        isSpaceDropdownOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {/* Dropdown Options */}
                  <AnimatePresence>
                    {isSpaceDropdownOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: -6, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -6, scale: 0.98 }}
                        transition={{ duration: 0.15 }}
                        className="absolute left-0 right-0 mt-2 z-30 apple-glass-frosted rounded-2xl border border-white/60 dark:border-white/15 shadow-2xl p-1.5 space-y-1 max-h-56 overflow-y-auto custom-scrollbar"
                      >
                        {/* Option 1: Main Library (Default) */}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDestinationSpaceId('lib-main');
                            setIsSpaceDropdownOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs transition-all cursor-pointer ${
                            selectedDestinationSpaceId === 'lib-main'
                              ? 'bg-amber-500/20 text-amber-950 dark:text-amber-100 font-bold border border-amber-500/30'
                              : 'text-[#2c241d] dark:text-[#f4efe8] hover:bg-black/5 dark:hover:bg-white/10 font-medium'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 truncate">
                            <div className="w-6 h-6 rounded-lg bg-amber-500/15 text-[#92400e] dark:text-amber-400 flex items-center justify-center shrink-0">
                              <Layers className="w-3.5 h-3.5" />
                            </div>
                            <div className="text-left truncate">
                              <p className="font-display font-bold leading-tight">Main Library (Default)</p>
                              <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b]">
                                General shelf — easily organize into spaces anytime
                              </p>
                            </div>
                          </div>
                          {selectedDestinationSpaceId === 'lib-main' && (
                            <Check className="w-4 h-4 text-[#b45309] dark:text-amber-400 shrink-0 ml-2" />
                          )}
                        </button>

                        {/* Individual Spaces */}
                        {libraries
                          .filter((lib) => lib.id !== 'lib-main')
                          .map((lib) => {
                            const isSelected = selectedDestinationSpaceId === lib.id;
                            return (
                              <button
                                key={lib.id}
                                type="button"
                                onClick={() => {
                                  setSelectedDestinationSpaceId(lib.id);
                                  setIsSpaceDropdownOpen(false);
                                }}
                                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs transition-all cursor-pointer ${
                                  isSelected
                                    ? 'bg-amber-500/20 text-amber-950 dark:text-amber-100 font-bold border border-amber-500/30'
                                    : 'text-[#2c241d] dark:text-[#f4efe8] hover:bg-black/5 dark:hover:bg-white/10 font-medium'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 truncate">
                                  <div className="w-6 h-6 rounded-lg bg-gradient-to-tr from-amber-600 to-amber-400 text-white flex items-center justify-center shrink-0 shadow-xs">
                                    <LibraryIcon className="w-3.5 h-3.5" />
                                  </div>
                                  <div className="text-left truncate">
                                    <p className="font-display font-bold leading-tight">{lib.name}</p>
                                    <p className="text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] truncate">
                                      {lib.description || 'Curated space'}
                                    </p>
                                  </div>
                                </div>
                                {isSelected && (
                                  <Check className="w-4 h-4 text-[#b45309] dark:text-amber-400 shrink-0 ml-2" />
                                )}
                              </button>
                            );
                          })}

                        {libraries.filter((lib) => lib.id !== 'lib-main').length === 0 && (
                          <div className="px-3 py-2.5 text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] italic border-t border-black/5 dark:border-white/10">
                            No custom spaces created yet. All books will be placed in Main Library by default.
                          </div>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <div className="p-3 rounded-xl bg-black/5 dark:bg-white/5 text-[11px] text-[#6b5d4d] dark:text-[#b3a99b] leading-relaxed flex items-start gap-2">
                  <Info className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    <strong>Tip:</strong> If you select <strong>Main Library</strong>, the books will reside on your general shelf. You can move any book into custom spaces with one tap from its options menu.
                  </span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setPendingFiles([]);
                    setSubView('directories');
                  }}
                  className="px-4 py-2.5 rounded-2xl glass-pill text-xs font-bold text-[#6b5d4d] dark:text-[#c4bbb0] hover:bg-white/60 dark:hover:bg-white/10 transition-all cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={handleConfirmImport}
                  className="px-6 py-2.5 rounded-2xl glass-button-primary text-white text-xs font-bold transition-all shadow-md flex items-center gap-2 cursor-pointer active:scale-95"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Confirm & Import to {selectedSpaceName}</span>
                </button>
              </div>
            </div>
          )}

          {/* VIEW 3: Live Indexing & Importing Progress */}
          {subView === 'importing' && (
            <div className="py-8 flex flex-col items-center justify-center text-center space-y-4 animate-in fade-in">
              <div className="w-12 h-12 border-3 border-amber-500 border-t-transparent rounded-full motion-safe:animate-spin" />
              <div className="w-full max-w-md px-3 flex flex-col items-center text-center space-y-2 min-w-0">
                <h3 className="font-display font-bold text-base sm:text-lg text-[#2c241d] dark:text-[#f4efe8] tracking-tight">
                  Importing to {selectedSpaceName}...
                </h3>
                <div className="w-full bg-amber-500/15 dark:bg-amber-400/15 border border-amber-500/30 rounded-2xl px-4 py-3 shadow-sm min-h-[70px] flex flex-col justify-center">
                  <p className="text-xs sm:text-sm font-bold text-amber-950 dark:text-amber-100 text-center break-words leading-relaxed select-text">
                    {importStatusText || 'Scanning and indexing book files...'}
                  </p>
                  <p className="text-[11px] font-medium text-amber-900/90 dark:text-amber-300/90 text-center mt-1">
                    Extracting high-resolution embedded covers & metadata
                  </p>
                </div>
              </div>

              {/* Progress Bar */}
              <div className="w-full max-w-sm space-y-1.5 pt-2">
                <div className="flex justify-between text-[11px] font-bold text-[#92400e] dark:text-amber-300">
                  <span>Indexing Document Pages</span>
                  <span>{importPercent}%</span>
                </div>
                <div className="w-full h-2.5 bg-black/10 dark:bg-white/10 rounded-full overflow-hidden">
                  <motion.div
                    className="h-full bg-gradient-to-r from-amber-600 to-amber-400 rounded-full"
                    animate={{ width: `${importPercent}%` }}
                    transition={{ duration: 0.25 }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* VIEW 4: Completed State */}
          {subView === 'completed' && (
            <div className="py-4 space-y-5 animate-in fade-in zoom-in-95">
              <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-emerald-800 dark:text-emerald-300">
                    Successfully Indexed {completedCount} Document(s)!
                  </p>
                  <p className="text-xs text-emerald-800/90 dark:text-emerald-300/90">
                    Your books are stored in IndexedDB and ready to read in <strong>{selectedSpaceName}</strong>.
                  </p>
                </div>
              </div>

              {/* Completion Action Buttons */}
              <div className="pt-2 flex flex-col sm:flex-row gap-3">
                {onNavigateToLibrary && (
                  <button
                    type="button"
                    onClick={() => {
                      onNavigateToLibrary(selectedDestinationSpaceId);
                      onClose();
                    }}
                    className="flex-1 py-3 px-4 glass-button-primary rounded-2xl text-xs font-bold transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer active:scale-95 text-white"
                  >
                    <LibraryIcon className="w-4 h-4" />
                    <span>View in {selectedSpaceName}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="py-3 px-5 glass-pill rounded-2xl text-xs font-bold transition-all text-[#6b5d4d] dark:text-[#c4bbb0] hover:text-[#2c241d] dark:hover:text-[#f4efe8] cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer (only on initial directories step) */}
        {subView === 'directories' && (
          <div className="p-4 border-t border-white/60 dark:border-white/10 bg-white/30 dark:bg-black/30 flex items-center justify-end gap-3 shrink-0">
            <button
              onClick={onClose}
              className="px-4 py-2.5 rounded-2xl glass-pill text-xs font-bold text-[#6b5d4d] dark:text-[#c4bbb0] hover:bg-white/60 dark:hover:bg-white/10 transition-all cursor-pointer"
            >
              Close
            </button>
            <button
              onClick={handleSave}
              className="px-5 py-2.5 rounded-2xl glass-button-primary text-white text-xs font-bold transition-all shadow-md flex items-center gap-1.5 active:scale-95 cursor-pointer"
            >
              <Check className="w-4 h-4" /> Apply Permissions
            </button>
          </div>
        )}
    </ModalShell>
  );
};
