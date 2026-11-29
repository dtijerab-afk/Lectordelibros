import {
  DocumentAnalysis,
  ExtractedPage,
  PdfOutlineItem,
  QuizQuestion,
  RealWorldAdaptationItem,
} from '../data/enamoratePreset';
import {
  computeBookFingerprint,
  deleteStage3Cache,
  loadStage3Cache,
  loadStage3Summary,
  saveStage3Cache,
  Stage3BookCache,
  Stage3BookSummary,
} from './stage3Storage';

export interface PersistedOpenEval {
  isCorrect: boolean;
  score: number;
  feedback: string;
  missingConcepts: string[];
}

export interface PersistedChatMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: string[];
  groundingStatus?: string;
  timestamp: string;
}

export interface PersistedBookSession {
  version: 1;
  savedAt: string;
  fileName: string;
  pageCount: number;
  pages: ExtractedPage[];
  outline: PdfOutlineItem[];
  documentText: string;
  analysis: DocumentAnalysis;
  questions: QuizQuestion[];
  selectedOptions: Record<string, number>;
  openAnswersDraft: Record<string, string>;
  openEvaluations: Record<string, PersistedOpenEval>;
  exploredChapters: Record<number, boolean>;
  customChapterAdaptations: Record<number, RealWorldAdaptationItem>;
  chatMessages: PersistedChatMsg[];
  activeChapterIdx: number;
}

export type BookAnalysisStatus = 'complete' | 'partial' | 'pending';

export interface LibraryBookRecord extends Omit<PersistedBookSession, 'version'> {
  version: 2;
  id: string;
  contentFingerprint: string;
  stage3Fingerprint: string;
  title: string;
  authorOrSource: string;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string;
  migratedFromLegacy?: boolean;
}

export interface LibraryBookListItem {
  id: string;
  contentFingerprint: string;
  stage3Fingerprint: string;
  title: string;
  authorOrSource: string;
  fileName: string;
  pageCount: number;
  totalChapters: number;
  completedChapters: number;
  exploredChaptersCount: number;
  readingProgressPercent: number;
  analysisStatus: BookAnalysisStatus;
  chatMessagesCount: number;
  quizQuestionsCount: number;
  adaptationsCount: number;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string;
  migratedFromLegacy?: boolean;
  stage3Summary: Stage3BookSummary;
}

export type LibrarySortBy = 'lastOpenedAt' | 'createdAt';

export interface SaveBookInput {
  id?: string;
  fileName: string;
  pageCount: number;
  pages: ExtractedPage[];
  outline: PdfOutlineItem[];
  documentText: string;
  analysis: DocumentAnalysis;
  questions: QuizQuestion[];
  selectedOptions: Record<string, number>;
  openAnswersDraft: Record<string, string>;
  openEvaluations: Record<string, PersistedOpenEval>;
  exploredChapters: Record<number, boolean>;
  customChapterAdaptations: Record<number, RealWorldAdaptationItem>;
  chatMessages: PersistedChatMsg[];
  activeChapterIdx: number;
  createdAt?: string;
  lastOpenedAt?: string;
  migratedFromLegacy?: boolean;
}

export interface SaveBookResult {
  ok: boolean;
  book: LibraryBookRecord | null;
  isNew: boolean;
  quotaExceeded: boolean;
  warning?: string;
}

export interface OpenBookResult {
  book: LibraryBookRecord;
  stage3Cache: Stage3BookCache;
}

export interface MigrationReport {
  checked: boolean;
  migrated: boolean;
  migratedBookId: string | null;
  legacyRecordPreserved: boolean;
  reason: string;
}

export interface LecturaVivaBookBackupV1 {
  format: 'lecturaviva-book-backup';
  schemaVersion: 1;
  exportedAt: string;
  checksum: string;
  book: LibraryBookRecord;
  stage3Cache: Stage3BookCache | null;
}

export interface ImportBookResult {
  ok: boolean;
  book?: LibraryBookRecord;
  stage3Restored?: boolean;
  wasDuplicateUpdate?: boolean;
  quotaExceeded?: boolean;
  error?: string;
}

export interface StorageEstimateInfo {
  usageBytes: number | null;
  quotaBytes: number | null;
  percentUsed: number | null;
}

const DB_NAME = 'LecturaVivaDB';
const DB_VERSION = 2;
const LEGACY_STORE_NAME = 'sessions';
const BOOKS_STORE_NAME = 'books';
const META_STORE_NAME = 'meta';
const ACTIVE_KEY = 'active-book-v1';
const LS_FALLBACK_KEY = 'lecturaviva_active_session_v1';
const LS_ACTIVE_ID_KEY = 'lecturaviva_active_book_id_v2';
const LS_BOOKS_FALLBACK_KEY = 'lecturaviva_books_fallback_v2';
const META_ACTIVE_BOOK_KEY = 'active-book-id';
const META_MIGRATION_KEY = 'migration-v2';

interface MetaRecord {
  key: string;
  value: unknown;
  updatedAt: string;
}

function fnv1aHex(input: string, seed = 2166136261): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function computeIntegrityChecksum(payload: {
  book: LibraryBookRecord;
  stage3Cache: Stage3BookCache | null;
}): string {
  const serialized = JSON.stringify(payload);
  const h1 = fnv1aHex(serialized, 2166136261);
  const h2 = fnv1aHex(`${serialized.length}:${serialized}`, 2166136261 ^ 0x9e3779b9);
  return `lv1-${h1}${h2}`;
}

/**
 * Deterministic fingerprint of raw document text so uploading the exact same
 * book again matches the existing saved book and avoids duplicate entries or
 * unnecessary Gemini re-processing.
 */
export function computeDocumentFingerprint(documentText: string, fileName = ''): string {
  const normalized = (documentText || '').replace(/\s+/g, ' ').trim();
  const len = normalized.length;
  if (len === 0) {
    return `doc-${fnv1aHex(fileName.trim().toLowerCase())}`;
  }
  const head = normalized.slice(0, 2400);
  const midStart = Math.max(0, Math.floor(len / 2) - 1200);
  const mid = normalized.slice(midStart, midStart + 2400);
  const tail = normalized.slice(Math.max(0, len - 2400));
  const signature = `${len}|${head}|${mid}|${tail}`;
  const h1 = fnv1aHex(signature, 2166136261);
  const h2 = fnv1aHex(`${len}:${tail}:${head}`, 0x811c9dc5 ^ len);
  return `doc-${h1}${h2}`;
}

export function generateBookId(contentFingerprint: string): string {
  const suffix = fnv1aHex(`${contentFingerprint}:${Date.now()}:${Math.random()}`);
  return `lv-${contentFingerprint.replace(/^doc-/, '').slice(0, 10)}-${suffix.slice(0, 6)}`;
}

export function isQuotaExceededError(err: unknown): boolean {
  if (!err) return false;
  if (typeof DOMException !== 'undefined' && err instanceof DOMException) {
    return (
      err.name === 'QuotaExceededError' ||
      err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      err.code === 22 ||
      err.code === 1014
    );
  }
  const name = typeof (err as { name?: string }).name === 'string' ? (err as { name?: string }).name : '';
  const msg = err instanceof Error ? err.message : String(err);
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    /quota|storage full|exceeded/i.test(msg)
  );
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      // Preserve legacy store for reversible migration
      if (!db.objectStoreNames.contains(LEGACY_STORE_NAME)) {
        db.createObjectStore(LEGACY_STORE_NAME);
      }
      if (!db.objectStoreNames.contains(BOOKS_STORE_NAME)) {
        const booksStore = db.createObjectStore(BOOKS_STORE_NAME, { keyPath: 'id' });
        if (typeof booksStore.createIndex === 'function') {
          booksStore.createIndex('contentFingerprint', 'contentFingerprint', { unique: false });
          booksStore.createIndex('lastOpenedAt', 'lastOpenedAt', { unique: false });
          booksStore.createIndex('createdAt', 'createdAt', { unique: false });
        }
      }
      if (!db.objectStoreNames.contains(META_STORE_NAME)) {
        db.createObjectStore(META_STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

function readLocalFallbackBooks(): Record<string, LibraryBookRecord> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(LS_BOOKS_FALLBACK_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, LibraryBookRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalFallbackBooks(map: Record<string, LibraryBookRecord>): {
  ok: boolean;
  quotaExceeded: boolean;
} {
  try {
    if (typeof localStorage === 'undefined') return { ok: false, quotaExceeded: false };
    const serialized = JSON.stringify(map);
    if (serialized.length > 4_200_000) {
      return { ok: false, quotaExceeded: true };
    }
    localStorage.setItem(LS_BOOKS_FALLBACK_KEY, serialized);
    return { ok: true, quotaExceeded: false };
  } catch (err) {
    return { ok: false, quotaExceeded: isQuotaExceededError(err) };
  }
}

async function getMetaValue<T>(key: string): Promise<T | null> {
  try {
    const db = await openDb();
    const record = await new Promise<MetaRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(META_STORE_NAME, 'readonly');
      const req = tx.objectStore(META_STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result as MetaRecord | undefined);
      req.onerror = () => reject(req.error || new Error('Meta read failed'));
    });
    db.close();
    return record ? (record.value as T) : null;
  } catch {
    return null;
  }
}

async function setMetaValue(key: string, value: unknown): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(META_STORE_NAME, 'readwrite');
      const payload: MetaRecord = {
        key,
        value,
        updatedAt: new Date().toISOString(),
      };
      tx.objectStore(META_STORE_NAME).put(payload);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Meta write failed'));
    });
    db.close();
  } catch {
    // Graceful fallback handled by caller
  }
}

async function readAllBookRecordsRaw(): Promise<LibraryBookRecord[]> {
  try {
    const db = await openDb();
    const records = await new Promise<LibraryBookRecord[]>((resolve, reject) => {
      const tx = db.transaction(BOOKS_STORE_NAME, 'readonly');
      const store = tx.objectStore(BOOKS_STORE_NAME);
      if (typeof store.getAll === 'function') {
        const req = store.getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as LibraryBookRecord[]) : []);
        req.onerror = () => reject(req.error || new Error('Books getAll failed'));
      } else {
        const items: LibraryBookRecord[] = [];
        const req = store.openCursor();
        req.onsuccess = () => {
          const cursor = req.result;
          if (cursor) {
            items.push(cursor.value as LibraryBookRecord);
            cursor.continue();
          } else {
            resolve(items);
          }
        };
        req.onerror = () => reject(req.error || new Error('Books cursor failed'));
      }
    });
    db.close();
    return records.filter((r) => r && r.id && r.analysis);
  } catch {
    return Object.values(readLocalFallbackBooks()).filter((r) => r && r.id && r.analysis);
  }
}

async function readBookRecordByIdRaw(bookId: string): Promise<LibraryBookRecord | null> {
  if (!bookId) return null;
  try {
    const db = await openDb();
    const record = await new Promise<LibraryBookRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(BOOKS_STORE_NAME, 'readonly');
      const req = tx.objectStore(BOOKS_STORE_NAME).get(bookId);
      req.onsuccess = () => resolve(req.result as LibraryBookRecord | undefined);
      req.onerror = () => reject(req.error || new Error('Book read failed'));
    });
    db.close();
    if (record && record.id && record.analysis) {
      return record;
    }
  } catch {
    // Fallback below
  }
  const fallback = readLocalFallbackBooks()[bookId];
  return fallback && fallback.analysis ? fallback : null;
}

async function writeBookRecordRaw(record: LibraryBookRecord): Promise<{
  ok: boolean;
  quotaExceeded: boolean;
}> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(BOOKS_STORE_NAME, 'readwrite');
      tx.objectStore(BOOKS_STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB book write failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB book write aborted'));
    });
    db.close();
    return { ok: true, quotaExceeded: false };
  } catch (err) {
    if (isQuotaExceededError(err)) {
      return { ok: false, quotaExceeded: true };
    }
    const map = readLocalFallbackBooks();
    map[record.id] = record;
    return writeLocalFallbackBooks(map);
  }
}

async function readLegacySessionRaw(): Promise<PersistedBookSession | null> {
  try {
    const db = await openDb();
    if (db.objectStoreNames.contains(LEGACY_STORE_NAME)) {
      const record = await new Promise<PersistedBookSession | undefined>((resolve, reject) => {
        const tx = db.transaction(LEGACY_STORE_NAME, 'readonly');
        const req = tx.objectStore(LEGACY_STORE_NAME).get(ACTIVE_KEY);
        req.onsuccess = () => resolve(req.result as PersistedBookSession | undefined);
        req.onerror = () => reject(req.error || new Error('Legacy IndexedDB read failed'));
      });
      db.close();
      if (record && record.version === 1 && record.analysis && record.documentText) {
        return record;
      }
    } else {
      db.close();
    }
  } catch {
    // Try localStorage fallback
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(LS_FALLBACK_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PersistedBookSession;
        if (parsed && parsed.version === 1 && parsed.analysis && parsed.documentText) {
          return parsed;
        }
      }
    }
  } catch {
    // Ignore corrupt legacy localStorage
  }

  return null;
}

function buildLibraryRecordFromInput(
  input: SaveBookInput,
  existing: LibraryBookRecord | null
): LibraryBookRecord {
  const now = new Date().toISOString();
  const contentFingerprint = computeDocumentFingerprint(input.documentText, input.fileName);
  const stage3Fingerprint = computeBookFingerprint(input.analysis);
  const id = input.id || existing?.id || generateBookId(contentFingerprint);
  const title = (input.analysis?.title || input.fileName || 'Libro sin título').trim();
  const authorOrSource = (input.analysis?.authorOrSource || 'Autor del libro').trim();

  return {
    version: 2,
    id,
    contentFingerprint,
    stage3Fingerprint,
    title,
    authorOrSource,
    fileName: input.fileName || title,
    pageCount: input.pageCount || input.pages?.length || 0,
    pages: Array.isArray(input.pages) ? input.pages : [],
    outline: Array.isArray(input.outline) ? input.outline : [],
    documentText: input.documentText,
    analysis: input.analysis,
    questions: Array.isArray(input.questions) ? input.questions : [],
    selectedOptions: input.selectedOptions || {},
    openAnswersDraft: input.openAnswersDraft || {},
    openEvaluations: input.openEvaluations || {},
    exploredChapters: input.exploredChapters || { 0: true },
    customChapterAdaptations: input.customChapterAdaptations || {},
    chatMessages: Array.isArray(input.chatMessages) ? input.chatMessages : [],
    activeChapterIdx: typeof input.activeChapterIdx === 'number' ? input.activeChapterIdx : 0,
    createdAt: existing?.createdAt || input.createdAt || now,
    updatedAt: now,
    savedAt: now,
    lastOpenedAt: input.lastOpenedAt || existing?.lastOpenedAt || now,
    migratedFromLegacy: input.migratedFromLegacy ?? existing?.migratedFromLegacy,
  };
}

function computeBookAnalysisStatus(analysis: DocumentAnalysis): {
  totalChapters: number;
  completedChapters: number;
  status: BookAnalysisStatus;
} {
  const chapters = Array.isArray(analysis?.chapters) ? analysis.chapters : [];
  const totalChapters = chapters.length;
  if (totalChapters === 0) {
    return { totalChapters: 0, completedChapters: 0, status: 'pending' };
  }
  const completedChapters = chapters.filter(
    (c) => c.status === 'completed' || (!c.status && Boolean(c.analisisDetallado || c.idea))
  ).length;
  if (completedChapters >= totalChapters) {
    return { totalChapters, completedChapters, status: 'complete' };
  }
  if (completedChapters > 0) {
    return { totalChapters, completedChapters, status: 'partial' };
  }
  return { totalChapters, completedChapters, status: 'pending' };
}

export async function getActiveBookId(): Promise<string | null> {
  const fromMeta = await getMetaValue<string | null>(META_ACTIVE_BOOK_KEY);
  if (typeof fromMeta === 'string' && fromMeta.trim().length > 0) {
    return fromMeta;
  }
  if (fromMeta === null) {
    try {
      if (typeof localStorage !== 'undefined') {
        const lsVal = localStorage.getItem(LS_ACTIVE_ID_KEY);
        return lsVal && lsVal.trim().length > 0 ? lsVal : null;
      }
    } catch {
      // Ignore
    }
  }
  return null;
}

export async function setActiveBookId(bookId: string | null): Promise<void> {
  await setMetaValue(META_ACTIVE_BOOK_KEY, bookId);
  try {
    if (typeof localStorage !== 'undefined') {
      if (bookId) {
        localStorage.setItem(LS_ACTIVE_ID_KEY, bookId);
      } else {
        localStorage.removeItem(LS_ACTIVE_ID_KEY);
      }
    }
  } catch {
    // Ignore
  }
}

/**
 * Safe, idempotent, reversible migration from legacy single-book record
 * (`sessions['active-book-v1']` or `localStorage['lecturaviva_active_session_v1']`)
 * into the multi-book `books` store. Never deletes or overwrites `active-book-v1`.
 */
export async function migrateLegacyActiveBookIfNeeded(): Promise<MigrationReport> {
  try {
    const existingMigration = await getMetaValue<{
      migratedBookId: string;
      migratedAt: string;
    }>(META_MIGRATION_KEY);

    const currentBooks = await readAllBookRecordsRaw();

    if (existingMigration?.migratedBookId && currentBooks.length > 0) {
      return {
        checked: true,
        migrated: false,
        migratedBookId: existingMigration.migratedBookId,
        legacyRecordPreserved: true,
        reason: 'La migración multi-libro ya se había ejecutado previamente.',
      };
    }

    const legacy = await readLegacySessionRaw();
    if (!legacy) {
      return {
        checked: true,
        migrated: false,
        migratedBookId: null,
        legacyRecordPreserved: true,
        reason: 'No se encontró registro previo active-book-v1 pendiente de migrar.',
      };
    }

    const contentFp = computeDocumentFingerprint(legacy.documentText, legacy.fileName);
    const alreadyExists = currentBooks.find((b) => b.contentFingerprint === contentFp);

    if (alreadyExists) {
      await setMetaValue(META_MIGRATION_KEY, {
        migratedFromLegacyKey: ACTIVE_KEY,
        migratedBookId: alreadyExists.id,
        migratedAt: new Date().toISOString(),
        legacyRecordPreserved: true,
      });
      const currentActive = await getActiveBookId();
      if (!currentActive) {
        await setActiveBookId(alreadyExists.id);
      }
      return {
        checked: true,
        migrated: false,
        migratedBookId: alreadyExists.id,
        legacyRecordPreserved: true,
        reason: 'El libro previo ya existía en Mi Biblioteca; se vinculó sin duplicarlo.',
      };
    }

    const saved = await saveBook(
      {
        fileName: legacy.fileName,
        pageCount: legacy.pageCount,
        pages: legacy.pages,
        outline: legacy.outline,
        documentText: legacy.documentText,
        analysis: legacy.analysis,
        questions: legacy.questions,
        selectedOptions: legacy.selectedOptions,
        openAnswersDraft: legacy.openAnswersDraft,
        openEvaluations: legacy.openEvaluations,
        exploredChapters: legacy.exploredChapters,
        customChapterAdaptations: legacy.customChapterAdaptations,
        chatMessages: legacy.chatMessages,
        activeChapterIdx: legacy.activeChapterIdx,
        createdAt: legacy.savedAt,
        lastOpenedAt: legacy.savedAt,
        migratedFromLegacy: true,
      },
      { setActive: true }
    );

    if (!saved.ok || !saved.book) {
      return {
        checked: true,
        migrated: false,
        migratedBookId: null,
        legacyRecordPreserved: true,
        reason: saved.warning || 'No se pudo completar la migración del libro previo.',
      };
    }

    await setMetaValue(META_MIGRATION_KEY, {
      migratedFromLegacyKey: ACTIVE_KEY,
      migratedBookId: saved.book.id,
      migratedAt: new Date().toISOString(),
      legacyRecordPreserved: true,
    });

    return {
      checked: true,
      migrated: true,
      migratedBookId: saved.book.id,
      legacyRecordPreserved: true,
      reason: `Libro activo migrado con seguridad a Mi Biblioteca (${saved.book.title}). El registro original active-book-v1 se conserva intacto.`,
    };
  } catch {
    return {
      checked: true,
      migrated: false,
      migratedBookId: null,
      legacyRecordPreserved: true,
      reason: 'Error controlado al verificar migración previa; se conservan los datos originales.',
    };
  }
}

export async function findBookByContentFingerprint(
  documentText: string,
  fileName = ''
): Promise<LibraryBookRecord | null> {
  const fp = computeDocumentFingerprint(documentText, fileName);
  const all = await readAllBookRecordsRaw();
  return all.find((b) => b.contentFingerprint === fp) || null;
}

/**
 * Saves or updates a book in the multi-book library, deduplicating by ID or
 * contentFingerprint so the same book analysis is never stored twice.
 */
export async function saveBook(
  input: SaveBookInput,
  options?: { setActive?: boolean }
): Promise<SaveBookResult> {
  const all = await readAllBookRecordsRaw();
  const contentFp = computeDocumentFingerprint(input.documentText, input.fileName);

  let existing: LibraryBookRecord | null = null;
  if (input.id) {
    existing = all.find((b) => b.id === input.id) || null;
  }
  if (!existing) {
    existing = all.find((b) => b.contentFingerprint === contentFp) || null;
  }

  const record = buildLibraryRecordFromInput(input, existing);
  const writeRes = await writeBookRecordRaw(record);

  if (!writeRes.ok) {
    return {
      ok: false,
      book: null,
      isNew: !existing,
      quotaExceeded: writeRes.quotaExceeded,
      warning: writeRes.quotaExceeded
        ? 'Cuota de almacenamiento local del navegador insuficiente. Exporta respaldos JSON y elimina libros que ya no necesites para liberar espacio.'
        : 'No fue posible guardar el libro en el almacenamiento local del navegador.',
    };
  }

  if (options?.setActive) {
    await setActiveBookId(record.id);
  }

  return {
    ok: true,
    book: record,
    isNew: !existing,
    quotaExceeded: false,
  };
}

/**
 * Lists all books stored in Mi Biblioteca enriched with reading progress,
 * analysis status, and per-book Stage 3 evaluation & token summaries.
 * Makes zero Gemini calls.
 */
export async function listBooks(options?: {
  query?: string;
  sortBy?: LibrarySortBy;
}): Promise<LibraryBookListItem[]> {
  const all = await readAllBookRecordsRaw();
  const normalizedQuery = (options?.query || '').trim().toLowerCase();
  const sortBy: LibrarySortBy = options?.sortBy || 'lastOpenedAt';

  const filtered = normalizedQuery
    ? all.filter((book) => {
        const haystack = `${book.title} ${book.authorOrSource} ${book.fileName}`.toLowerCase();
        return haystack.includes(normalizedQuery);
      })
    : all;

  const items: LibraryBookListItem[] = await Promise.all(
    filtered.map(async (book) => {
      const statusInfo = computeBookAnalysisStatus(book.analysis);
      const exploredCount = Object.values(book.exploredChapters || {}).filter(Boolean).length;
      const clampedExplored = Math.min(exploredCount, statusInfo.totalChapters || exploredCount);
      const readingProgressPercent =
        statusInfo.totalChapters > 0
          ? Math.min(100, Math.round((clampedExplored / statusInfo.totalChapters) * 100))
          : 0;
      const stage3Fp = book.stage3Fingerprint || computeBookFingerprint(book.analysis);
      const stage3Summary = await loadStage3Summary(stage3Fp, book.title);

      return {
        id: book.id,
        contentFingerprint: book.contentFingerprint,
        stage3Fingerprint: stage3Fp,
        title: book.title || book.analysis?.title || book.fileName,
        authorOrSource: book.authorOrSource || book.analysis?.authorOrSource || 'Autor del libro',
        fileName: book.fileName,
        pageCount: book.pageCount || book.pages?.length || 0,
        totalChapters: statusInfo.totalChapters,
        completedChapters: statusInfo.completedChapters,
        exploredChaptersCount: clampedExplored,
        readingProgressPercent,
        analysisStatus: statusInfo.status,
        chatMessagesCount: Array.isArray(book.chatMessages) ? book.chatMessages.length : 0,
        quizQuestionsCount: Array.isArray(book.questions) ? book.questions.length : 0,
        adaptationsCount: Object.keys(book.customChapterAdaptations || {}).length,
        createdAt: book.createdAt,
        updatedAt: book.updatedAt,
        lastOpenedAt: book.lastOpenedAt || book.updatedAt,
        migratedFromLegacy: book.migratedFromLegacy,
        stage3Summary,
      };
    })
  );

  items.sort((a, b) => {
    const tA = new Date(sortBy === 'createdAt' ? a.createdAt : a.lastOpenedAt).getTime() || 0;
    const tB = new Date(sortBy === 'createdAt' ? b.createdAt : b.lastOpenedAt).getTime() || 0;
    return tB - tA;
  });

  return items;
}

/**
 * Opens a saved book by ID, refreshes its lastOpenedAt timestamp, sets it as active,
 * and hydrates its associated Stage 3 cache. Makes zero Gemini calls.
 */
export async function openBook(bookId: string): Promise<OpenBookResult | null> {
  const existing = await readBookRecordByIdRaw(bookId);
  if (!existing) return null;

  const now = new Date().toISOString();
  const stage3Fp = existing.stage3Fingerprint || computeBookFingerprint(existing.analysis);
  const refreshed: LibraryBookRecord = {
    ...existing,
    stage3Fingerprint: stage3Fp,
    lastOpenedAt: now,
  };

  await writeBookRecordRaw(refreshed);
  await setActiveBookId(refreshed.id);

  const stage3Cache = await loadStage3Cache(stage3Fp, refreshed.title);
  return {
    book: refreshed,
    stage3Cache,
  };
}

/**
 * Partially updates a saved book record without losing untouched fields or
 * altering its original creation timestamp.
 */
export async function updateBook(
  bookId: string,
  patch: Partial<Omit<LibraryBookRecord, 'id' | 'version' | 'createdAt'>>
): Promise<SaveBookResult> {
  const existing = await readBookRecordByIdRaw(bookId);
  if (!existing) {
    return {
      ok: false,
      book: null,
      isNew: false,
      quotaExceeded: false,
      warning: 'No se encontró el libro solicitado para actualizar.',
    };
  }

  const now = new Date().toISOString();
  const nextAnalysis = patch.analysis || existing.analysis;
  const nextDocumentText =
    typeof patch.documentText === 'string' ? patch.documentText : existing.documentText;
  const nextFileName = typeof patch.fileName === 'string' ? patch.fileName : existing.fileName;

  const updated: LibraryBookRecord = {
    ...existing,
    ...patch,
    id: existing.id,
    version: 2,
    createdAt: existing.createdAt,
    contentFingerprint: computeDocumentFingerprint(nextDocumentText, nextFileName),
    stage3Fingerprint: computeBookFingerprint(nextAnalysis),
    title: (patch.title || nextAnalysis?.title || nextFileName || existing.title).trim(),
    authorOrSource: (
      patch.authorOrSource ||
      nextAnalysis?.authorOrSource ||
      existing.authorOrSource
    ).trim(),
    updatedAt: now,
    savedAt: now,
  };

  const writeRes = await writeBookRecordRaw(updated);
  if (!writeRes.ok) {
    return {
      ok: false,
      book: null,
      isNew: false,
      quotaExceeded: writeRes.quotaExceeded,
      warning: writeRes.quotaExceeded
        ? 'Cuota de almacenamiento local insuficiente para guardar los cambios de este libro.'
        : 'No fue posible actualizar el libro en el almacenamiento local.',
    };
  }

  return {
    ok: true,
    book: updated,
    isNew: false,
    quotaExceeded: false,
  };
}

/**
 * Deletes a single book by ID without affecting any other book in Mi Biblioteca.
 */
export async function deleteBook(
  bookId: string,
  options?: { deleteStage3?: boolean }
): Promise<boolean> {
  if (!bookId) return false;
  const existing = await readBookRecordByIdRaw(bookId);

  let deleted = false;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(BOOKS_STORE_NAME, 'readwrite');
      tx.objectStore(BOOKS_STORE_NAME).delete(bookId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB book delete failed'));
    });
    db.close();
    deleted = true;
  } catch {
    // Fallback below
  }

  try {
    const map = readLocalFallbackBooks();
    if (bookId in map) {
      delete map[bookId];
      writeLocalFallbackBooks(map);
      deleted = true;
    }
  } catch {
    // Ignore
  }

  const activeId = await getActiveBookId();
  if (activeId === bookId) {
    await setActiveBookId(null);
  }

  if (options?.deleteStage3 !== false && existing) {
    const stage3Fp = existing.stage3Fingerprint || computeBookFingerprint(existing.analysis);
    if (stage3Fp) {
      // Only remove Stage 3 cache if no other saved book shares the same fingerprint
      const remaining = await readAllBookRecordsRaw();
      const sharedByOther = remaining.some(
        (b) => (b.stage3Fingerprint || computeBookFingerprint(b.analysis)) === stage3Fp
      );
      if (!sharedByOther) {
        await deleteStage3Cache(stage3Fp);
      }
    }
  }

  return deleted;
}

/**
 * Exports a book and its associated Stage 3 cache as a validated JSON backup envelope.
 */
export async function exportBook(bookId: string): Promise<{
  backup: LecturaVivaBookBackupV1;
  json: string;
  suggestedFileName: string;
} | null> {
  const book = await readBookRecordByIdRaw(bookId);
  if (!book) return null;

  const stage3Fp = book.stage3Fingerprint || computeBookFingerprint(book.analysis);
  const stage3Cache = await loadStage3Cache(stage3Fp, book.title);
  const payload = { book, stage3Cache };
  const checksum = computeIntegrityChecksum(payload);

  const backup: LecturaVivaBookBackupV1 = {
    format: 'lecturaviva-book-backup',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    checksum,
    book,
    stage3Cache,
  };

  const safeSlug = (book.title || book.fileName || 'libro')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

  return {
    backup,
    json: JSON.stringify(backup, null, 2),
    suggestedFileName: `lecturaviva-respaldo-${safeSlug || 'libro'}.json`,
  };
}

/**
 * Validates integrity (format, schema, required fields, checksum) and imports a
 * portable JSON book backup into Mi Biblioteca + Stage 3 cache without duplicating.
 */
export async function importBook(rawInput: string | LecturaVivaBookBackupV1): Promise<ImportBookResult> {
  let parsed: unknown;
  if (typeof rawInput === 'string') {
    try {
      parsed = JSON.parse(rawInput);
    } catch {
      return {
        ok: false,
        error: 'El archivo seleccionado no es un JSON válido.',
      };
    }
  } else {
    parsed = rawInput;
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      ok: false,
      error: 'El respaldo no tiene una estructura válida de LecturaViva.',
    };
  }

  const envelope = parsed as Partial<LecturaVivaBookBackupV1>;
  if (envelope.format !== 'lecturaviva-book-backup' || envelope.schemaVersion !== 1) {
    return {
      ok: false,
      error: 'Formato de respaldo no reconocido. Usa un archivo .json exportado desde LecturaViva.',
    };
  }

  const book = envelope.book;
  if (
    !book ||
    typeof book !== 'object' ||
    typeof book.documentText !== 'string' ||
    book.documentText.trim().length < 20 ||
    !book.analysis ||
    typeof book.analysis !== 'object' ||
    !Array.isArray(book.analysis.chapters)
  ) {
    return {
      ok: false,
      error: 'El respaldo está incompleto: faltan el texto del libro o su análisis estructurado.',
    };
  }

  const expectedChecksum = computeIntegrityChecksum({
    book,
    stage3Cache: envelope.stage3Cache ?? null,
  });

  if (typeof envelope.checksum !== 'string' || envelope.checksum !== expectedChecksum) {
    return {
      ok: false,
      error:
        'La verificación de integridad del respaldo falló (checksum no coincide). El archivo puede estar dañado o alterado.',
    };
  }

  const existingByFp = await findBookByContentFingerprint(book.documentText, book.fileName);

  const saveRes = await saveBook(
    {
      id: existingByFp?.id || book.id,
      fileName: book.fileName || book.title || 'Libro importado',
      pageCount: book.pageCount || book.pages?.length || 0,
      pages: Array.isArray(book.pages) ? book.pages : [],
      outline: Array.isArray(book.outline) ? book.outline : [],
      documentText: book.documentText,
      analysis: book.analysis,
      questions: Array.isArray(book.questions) ? book.questions : [],
      selectedOptions: book.selectedOptions || {},
      openAnswersDraft: book.openAnswersDraft || {},
      openEvaluations: book.openEvaluations || {},
      exploredChapters: book.exploredChapters || { 0: true },
      customChapterAdaptations: book.customChapterAdaptations || {},
      chatMessages: Array.isArray(book.chatMessages) ? book.chatMessages : [],
      activeChapterIdx: typeof book.activeChapterIdx === 'number' ? book.activeChapterIdx : 0,
      createdAt: existingByFp?.createdAt || book.createdAt,
      lastOpenedAt: new Date().toISOString(),
    },
    { setActive: false }
  );

  if (!saveRes.ok || !saveRes.book) {
    return {
      ok: false,
      quotaExceeded: saveRes.quotaExceeded,
      error: saveRes.warning || 'No se pudo importar el libro en Mi Biblioteca.',
    };
  }

  let stage3Restored = false;
  if (envelope.stage3Cache && envelope.stage3Cache.version === 1) {
    const normalizedStage3: Stage3BookCache = {
      ...envelope.stage3Cache,
      bookFingerprint: saveRes.book.stage3Fingerprint,
      bookTitle: saveRes.book.title,
    };
    stage3Restored = await saveStage3Cache(normalizedStage3);
  }

  return {
    ok: true,
    book: saveRes.book,
    stage3Restored,
    wasDuplicateUpdate: Boolean(existingByFp),
  };
}

export async function getStorageEstimateInfo(): Promise<StorageEstimateInfo> {
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.estimate === 'function'
    ) {
      const est = await navigator.storage.estimate();
      const usageBytes = typeof est.usage === 'number' ? est.usage : null;
      const quotaBytes = typeof est.quota === 'number' ? est.quota : null;
      const percentUsed =
        usageBytes !== null && quotaBytes && quotaBytes > 0
          ? Math.min(100, Math.round((usageBytes / quotaBytes) * 100))
          : null;
      return { usageBytes, quotaBytes, percentUsed };
    }
  } catch {
    // Ignore unsupported environments
  }
  return { usageBytes: null, quotaBytes: null, percentUsed: null };
}

// ============================================================================
// Backward-compatible wrappers (preserve legacy API contracts cleanly)
// ============================================================================

export async function saveBookSession(session: PersistedBookSession): Promise<boolean> {
  const activeId = await getActiveBookId();
  const res = await saveBook(
    {
      id: activeId || undefined,
      fileName: session.fileName,
      pageCount: session.pageCount,
      pages: session.pages,
      outline: session.outline,
      documentText: session.documentText,
      analysis: session.analysis,
      questions: session.questions,
      selectedOptions: session.selectedOptions,
      openAnswersDraft: session.openAnswersDraft,
      openEvaluations: session.openEvaluations,
      exploredChapters: session.exploredChapters,
      customChapterAdaptations: session.customChapterAdaptations,
      chatMessages: session.chatMessages,
      activeChapterIdx: session.activeChapterIdx,
    },
    { setActive: true }
  );
  return res.ok;
}

export async function loadBookSession(): Promise<PersistedBookSession | null> {
  await migrateLegacyActiveBookIfNeeded();
  const activeId = await getActiveBookId();
  if (activeId) {
    const rec = await readBookRecordByIdRaw(activeId);
    if (rec) {
      return {
        version: 1,
        savedAt: rec.savedAt,
        fileName: rec.fileName,
        pageCount: rec.pageCount,
        pages: rec.pages,
        outline: rec.outline,
        documentText: rec.documentText,
        analysis: rec.analysis,
        questions: rec.questions,
        selectedOptions: rec.selectedOptions,
        openAnswersDraft: rec.openAnswersDraft,
        openEvaluations: rec.openEvaluations,
        exploredChapters: rec.exploredChapters,
        customChapterAdaptations: rec.customChapterAdaptations,
        chatMessages: rec.chatMessages,
        activeChapterIdx: rec.activeChapterIdx,
      };
    }
  }
  return readLegacySessionRaw();
}

export async function clearBookSession(): Promise<void> {
  // Closing the active reading session detaches activeBookId without deleting
  // saved books from Mi Biblioteca.
  await setActiveBookId(null);
}
