import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  BookOpen,
  CheckCircle2,
  Download,
  FolderOpen,
  HardDrive,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  LibraryBookListItem,
  LibrarySortBy,
  StorageEstimateInfo,
} from '../utils/bookPersistence';

interface LibraryStudioProps {
  books: LibraryBookListItem[];
  activeBookId: string | null;
  storageInfo: StorageEstimateInfo;
  storageWarning: string | null;
  noticeMessage: string | null;
  errorMessage: string | null;
  onDismissNotice: () => void;
  onOpenBook: (bookId: string) => void;
  onOpenBookTab: (bookId: string, tab: 'summary' | 'quiz' | 'chat') => void;
  onDeleteBook: (bookId: string) => void;
  onExportBook: (bookId: string) => void;
  onImportBookFile: (file: File) => void;
  onStartNewBook: () => void;
}

function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Fecha no disponible';
    return d.toLocaleDateString('es-ES', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return 'Fecha no disponible';
  }
}

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return 'No disponible';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatCompactTokens(n: number): string {
  if (!n || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export const LibraryStudio: React.FC<LibraryStudioProps> = ({
  books,
  activeBookId,
  storageInfo,
  storageWarning,
  noticeMessage,
  errorMessage,
  onDismissNotice,
  onOpenBook,
  onOpenBookTab,
  onDeleteBook,
  onExportBook,
  onImportBookFile,
  onStartNewBook,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<LibrarySortBy>('lastOpenedAt');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const visibleBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? books.filter((b) =>
          `${b.title} ${b.authorOrSource} ${b.fileName}`.toLowerCase().includes(q)
        )
      : books;

    return [...filtered].sort((a, b) => {
      const tA = new Date(sortBy === 'createdAt' ? a.createdAt : a.lastOpenedAt).getTime() || 0;
      const tB = new Date(sortBy === 'createdAt' ? b.createdAt : b.lastOpenedAt).getTime() || 0;
      return tB - tA;
    });
  }, [books, searchQuery, sortBy]);

  const totalLibraryRealTokens = useMemo(
    () => books.reduce((sum, b) => sum + (b.stage3Summary?.realTokens || 0), 0),
    [books]
  );

  const totalLibraryEstimatedTokens = useMemo(
    () => books.reduce((sum, b) => sum + (b.stage3Summary?.estimatedTokens || 0), 0),
    [books]
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportBookFile(file);
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <input
        ref={importInputRef}
        type="file"
        accept="application/json,.json"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Library Header & Primary Actions */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-7 space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white font-display">
              Mi Biblioteca
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
              Administra tus libros analizados, retoma tu lectura sin consumir nuevos tokens y
              exporta respaldos portables para llevar tu estudio a otro equipo.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="px-3.5 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
              <span>Importar respaldo (.json)</span>
            </button>

            <button
              type="button"
              onClick={onStartNewBook}
              className="px-4 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 text-orange-300" />
              <span>Agregar nuevo libro</span>
            </button>
          </div>
        </div>

        {/* Clean Unboxed Summary Strip */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-slate-600 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {books.length} {books.length === 1 ? 'libro guardado' : 'libros guardados'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              Tokens registrados (Etapa 3): {formatCompactTokens(totalLibraryRealTokens)} reales
              {totalLibraryEstimatedTokens > 0
                ? ` / ${formatCompactTokens(totalLibraryEstimatedTokens)} estimados`
                : ''}
            </span>
            {storageInfo.usageBytes !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <HardDrive className="w-3.5 h-3.5 text-slate-400" />
                  Espacio usado: {formatBytes(storageInfo.usageBytes)}
                  {storageInfo.quotaBytes ? ` de ${formatBytes(storageInfo.quotaBytes)}` : ''}
                </span>
              </>
            )}
          </div>

          <span className="text-slate-500 dark:text-slate-400">
            Guardado localmente en este navegador (sin sincronización automática en la nube)
          </span>
        </div>

        {/* Search & Sort Controls */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por título, autor o nombre de archivo..."
              aria-label="Buscar libros en Mi Biblioteca"
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/40 focus:border-blue-600"
            />
          </div>

          <div
            role="group"
            aria-label="Ordenar biblioteca"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl shrink-0"
          >
            <span className="pl-2 pr-1 text-xs text-slate-500 dark:text-slate-400 hidden sm:inline-flex items-center gap-1">
              <ArrowUpDown className="w-3.5 h-3.5" />
              Orden:
            </span>
            <button
              type="button"
              onClick={() => setSortBy('lastOpenedAt')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                sortBy === 'lastOpenedAt'
                  ? 'bg-white dark:bg-slate-900 text-blue-800 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Última lectura
            </button>
            <button
              type="button"
              onClick={() => setSortBy('createdAt')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                sortBy === 'createdAt'
                  ? 'bg-white dark:bg-slate-900 text-blue-800 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Fecha de incorporación
            </button>
          </div>
        </div>
      </section>

      {/* Storage Quota Warning */}
      {storageWarning && (
        <div
          role="alert"
          className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-2xl p-4 flex items-start gap-3 text-sm text-amber-950 dark:text-amber-100"
        >
          <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">Espacio de almacenamiento limitado</p>
            <p className="text-xs leading-relaxed text-amber-900/90 dark:text-amber-200/90">
              {storageWarning}
            </p>
          </div>
        </div>
      )}

      {/* Feedback Notice / Error */}
      {noticeMessage && (
        <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/70 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm text-blue-900 dark:text-blue-100">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
            <span>{noticeMessage}</span>
          </div>
          <button
            type="button"
            onClick={onDismissNotice}
            className="text-xs font-semibold text-blue-700 dark:text-blue-300 hover:underline cursor-pointer shrink-0"
          >
            Cerrar
          </button>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-2xl px-4 py-3 flex items-center gap-2.5 text-xs sm:text-sm text-rose-900 dark:text-rose-100"
        >
          <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Book List or Empty State */}
      {books.length === 0 ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 sm:p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 mx-auto flex items-center justify-center">
            <BookOpen className="w-6 h-6" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Tu biblioteca aún está vacía
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Sube tu primer libro en PDF o texto para guardarlo automáticamente aquí, o importa un
              respaldo `.json` previamente exportado desde LecturaViva.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onStartNewBook}
              className="px-4 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors cursor-pointer"
            >
              Cargar primer libro
            </button>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors cursor-pointer"
            >
              Importar respaldo (.json)
            </button>
          </div>
        </section>
      ) : visibleBooks.length === 0 ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            No hay coincidencias para "{searchQuery}"
          </p>
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
          >
            Mostrar todos los libros ({books.length})
          </button>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {visibleBooks.map((book) => {
            const isActive = book.id === activeBookId;
            const isConfirmingDelete = pendingDeleteId === book.id;
            const statusLabel =
              book.analysisStatus === 'complete'
                ? 'Análisis completo'
                : book.analysisStatus === 'partial'
                  ? 'Análisis parcial'
                  : 'Pendiente';

            return (
              <article
                key={book.id}
                className={`bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border transition-colors ${
                  isActive
                    ? 'border-blue-600 dark:border-blue-500 ring-1 ring-blue-600/20'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  {/* Left: Book identity, status, progress, per-book metrics */}
                  <div className="space-y-2.5 min-w-0 flex-1">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                        <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white font-display leading-snug">
                          {book.title}
                        </h2>
                        {isActive && (
                          <span className="text-xs font-semibold text-orange-600 dark:text-orange-400">
                            · En lectura actual
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {book.authorOrSource}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate max-w-[260px]" title={book.fileName}>
                          {book.fileName}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{book.pageCount} págs.</span>
                      </div>
                    </div>

                    {/* Clean unboxed status & dates line */}
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                      <span
                        className={`font-semibold ${
                          book.analysisStatus === 'complete'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : book.analysisStatus === 'partial'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {statusLabel} ({book.completedChapters}/{book.totalChapters} cap.)
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Incorporado: {formatShortDate(book.createdAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>Última lectura: {formatShortDate(book.lastOpenedAt)}</span>
                    </div>

                    {/* Reading progress bar */}
                    <div className="max-w-md space-y-1 pt-0.5">
                      <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                        <span>Progreso de lectura</span>
                        <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                          {book.exploredChaptersCount}/{book.totalChapters} cap. ({book.readingProgressPercent}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-blue-700 dark:bg-blue-500 rounded-full transition-all"
                          style={{ width: `${book.readingProgressPercent}%` }}
                        />
                      </div>
                    </div>

                    {/* Per-book learning & token accounting */}
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400 pt-0.5 tabular-nums">
                      <span>
                        Evaluaciones guardadas: {book.stage3Summary.evaluationsCount}
                        {book.stage3Summary.overallComprehensionPercent !== null
                          ? ` (${book.stage3Summary.overallComprehensionPercent}% dominio)`
                          : ''}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Mensajes de diálogo: {book.chatMessagesCount}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Tokens del libro: {formatCompactTokens(book.stage3Summary.realTokens)} reales
                        {' / '}
                        {formatCompactTokens(book.stage3Summary.estimatedTokens)} est.
                        {book.stage3Summary.cacheHits > 0
                          ? ` (${book.stage3Summary.cacheHits} reutilizaciones en caché)`
                          : ''}
                      </span>
                    </div>
                  </div>

                  {/* Right: Action buttons */}
                  <div className="flex flex-wrap lg:flex-col items-stretch sm:items-center lg:items-end gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenBook(book.id)}
                      className="px-4 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-orange-300" />
                      <span>{isActive ? 'Continuar leyendo' : 'Abrir libro'}</span>
                    </button>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenBookTab(book.id, 'quiz')}
                        className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Evaluaciones
                      </button>

                      <button
                        type="button"
                        onClick={() => onExportBook(book.id)}
                        className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                        <span>Exportar</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setPendingDeleteId(isConfirmingDelete ? null : book.id)
                        }
                        className="px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Eliminar</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Inline deletion confirmation (no browser window.confirm) */}
                {isConfirmingDelete && (
                  <div className="mt-4 pt-4 border-t border-rose-200 dark:border-rose-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-xs text-rose-900 dark:text-rose-200">
                      ¿Eliminar definitivamente <strong>{book.title}</strong>, sus análisis,
                      diálogos y evaluaciones de este navegador? Los demás libros no se verán
                      afectados.
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPendingDeleteId(null)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPendingDeleteId(null);
                          onDeleteBook(book.id);
                        }}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
                      >
                        Confirmar eliminación
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
