'use client';

import { FormEvent, type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpenText,
  Bot,
  ArrowRight,
  Check,
  ChevronRight,
  CircleCheck,
  Download,
  ExternalLink,
  FileSearch,
  FileText,
  FolderOpen,
  LibraryBig,
  LayoutDashboard,
  List,
  LoaderCircle,
  Menu,
  MessageSquareText,
  PanelRightClose,
  Plus,
  RefreshCw,
  Search,
  Send,
  Server,
  Settings2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { saveBlob } from '@/lib/file-download';
import { documentVendors, getDocumentVendor, vendorFilters, type SourceVendor, type VendorFilter } from '@/lib/document-vendors';
import { ReportDialog, type ReportTarget } from './report-dialog';
import type { PivotScope } from './ericsson-pivot';
import { LibraryDashboard, type DashboardDetails } from './library-dashboard';
import { EricssonConfiguration } from './ericsson-configuration';

export type PackageItem = {
  id: number;
  filename: string;
  title: string;
  product: string;
  version: string;
  size_bytes: number;
  entry_count: number;
  indexed_count: number;
  status: 'queued' | 'indexing' | 'ready' | 'error';
  error?: string;
  updated_at: string;
  modified_at: number;
  vendor: string;
  vendor_slug: string;
  source_path: string;
  first_entry?: string;
};

export type PageItem = {
  id: number;
  entry_name: string;
  title: string;
  docno: string;
  revision: string;
  snippet?: string;
};

type OpenPage = PageItem & { package_id: number };
type AiScope = 'page' | 'package' | 'library';
const countFormat = new Intl.NumberFormat('vi-VN');
const DOWNLOAD_BUFFER_LIMIT = 256 * 1024 * 1024;

type DownloadWindow = Window & {
  showSaveFilePicker?: (options: { suggestedName: string; startIn: 'downloads' }) => Promise<{
    createWritable: () => Promise<WritableStream<Uint8Array>>;
  }>;
};

function pageUrl(packageId: number, entryName: string) {
  return `${apiBase()}/api/packages/${packageId}/files/${encodeEntry(entryName)}`;
}

function entryFilename(entryName: string) {
  return entryName.split(/[\\/]/).pop() || 'tai-lieu.html';
}

type SearchResult = {
  page_id: number;
  package_id: number;
  entry_name: string;
  title: string;
  docno: string;
  revision: string;
  package_title: string;
  product: string;
  vendor: string;
  snippet: string;
};

export type SourceItem = {
  id: number;
  path: string;
  vendor: string;
  vendor_slug: string;
  package_count: number;
};

export type LibraryStatus = {
  packages: number;
  ready: number;
  indexing: number;
  queued: number;
  indexed_pages: number;
  total_pages: number;
};

type LocalCitation = {
  origin?: string;
  page_id: number;
  package_id: number;
  entry_name: string;
  title: string;
  docno: string;
  package_title: string;
  url?: undefined;
  vendor?: string;
  kind?: string;
  excerpt?: string;
};

type Citation = LocalCitation | { url: string; title: string; vendor: string; kind: string; excerpt: string };
type Comparison = {
  web?: { checked: number; failed: number; saved: { name: string; vendor: string; folder: string; url: string }[];
    vendors: string[]; reused: number; pending: number };
  rows?: { vendor: string; config: string; status: string; detail: string; refs: number[] }[];
  coverage?: { vendor: string; packages: number; local: number; public: number }[];
  note?: string;
};

type ChatMessage = Comparison & {
  role: 'user' | 'assistant';
  content: string;
  citations?: Citation[];
  mode?: string;
  usedFallback?: boolean;
};

type AiSettings = {
  provider: 'ollama' | 'openai' | 'gemini' | 'anthropic' | 'hhtech' | '9router' | 'openai_compatible';
  model: string;
  base_url: string;
  provider_name?: string;
  requires_api_key?: boolean;
  api_key_available?: boolean;
  api_key_stored?: boolean;
  credential_url?: string;
};


const AI_PRESETS: Record<AiSettings['provider'], Pick<AiSettings, 'model' | 'base_url' | 'provider_name' | 'requires_api_key' | 'credential_url'>> = {
  ollama: { model: 'qwen2.5:7b', base_url: 'http://127.0.0.1:11434', provider_name: 'Ollama local', requires_api_key: false, credential_url: 'https://ollama.com/download' },
  openai: { model: 'gpt-5-mini', base_url: 'https://api.openai.com/v1', provider_name: 'OpenAI', requires_api_key: true, credential_url: 'https://platform.openai.com/api-keys' },
  gemini: { model: 'gemini-2.5-flash', base_url: 'https://generativelanguage.googleapis.com/v1beta', provider_name: 'Google Gemini', requires_api_key: true, credential_url: 'https://aistudio.google.com/apikey' },
  anthropic: { model: 'claude-sonnet-4-5-20250929', base_url: 'https://api.anthropic.com/v1', provider_name: 'Anthropic Claude', requires_api_key: true, credential_url: 'https://console.anthropic.com/settings/keys' },
  hhtech: { model: 'gpt-5.6-sol', base_url: 'https://hhtechapi.net/v1', provider_name: 'HH Tech', requires_api_key: true, credential_url: 'https://hhtechapi.com/setup.html' },
  '9router': { model: 'gemini/gemini-3.5-flash-lite', base_url: 'http://127.0.0.1:20128/v1', provider_name: '9Router', requires_api_key: false, credential_url: 'http://127.0.0.1:20128/dashboard' },
  openai_compatible: { model: 'local-model', base_url: 'http://127.0.0.1:1234/v1', provider_name: 'OpenAI-compatible', requires_api_key: false, credential_url: '' },
};
const AUTO_ROUTE_LABEL = 'Tự động · 9Router → HH Tech';

const DEV_API = 'http://127.0.0.1:8765';
const LIBRARY_OFFLINE = 'Máy chủ thư viện chưa chạy. Mở “Start DocAtlas” để kết nối dữ liệu thật.';

function apiBase() {
  if (typeof window === 'undefined') return DEV_API;
  return window.location.port === '8765' ? '' : DEV_API;
}

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const headers = new Headers(options?.headers);
  if (options?.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${apiBase()}${path}`, {
    ...options,
    headers,
  });
  const data = await response.json() as { error?: string } | T;
  if (!response.ok) {
    const error = data as { error?: string };
    throw new Error(error.error || 'Không thể kết nối DocAtlas.');
  }
  return data as T;
}

function formatBytes(value: number) {
  if (!value) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index > 2 ? 1 : 0)} ${units[index]}`;
}

function encodeEntry(value: string) {
  return value.split('/').map(encodeURIComponent).join('/');
}

function cleanSnippet(value: string) {
  return value.replace(/<\/?mark>/gi, '').replace(/\s+/g, ' ').trim();
}

function HighlightText({ value }: { value: string }) {
  const parts = value.split(/(<mark>.*?<\/mark>)/gi);
  return (
    <>
      {parts.map((part, index) =>
        /^<mark>/i.test(part) ? (
          <mark key={`${part}-${index}`}>{part.replace(/<\/?mark>/gi, '')}</mark>
        ) : (
          <span key={`${part}-${index}`}>{part}</span>
        ),
      )}
    </>
  );
}

function libraryText(value: string) {
  return value.toLocaleLowerCase('vi').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, ' ').trim();
}

export default function Home() {
  const searchRef = useRef<HTMLInputElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [sources, setSources] = useState<SourceItem[]>([]);
  const [status, setStatus] = useState<LibraryStatus | null>(null);
  const [pages, setPages] = useState<PageItem[]>([]);
  const [selectedPackageId, setSelectedPackageId] = useState<number | null>(null);
  const [pageSelection, setSelectedPage] = useState<OpenPage | null>(null);
  const [recentPages, setRecentPages] = useState<OpenPage[]>([]);
  const [query, setQuery] = useState('');
  const [searchVendor, setSearchVendor] = useState<VendorFilter>('all');
  const [fullTextSearch, setFullTextSearch] = useState(false);
  const [anyTerm, setAnyTerm] = useState(false);
  const [searchPackageId, setSearchPackageId] = useState<number | null>(null);
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [mainTab, setMainTab] = useState('dashboard');
  const [dashboardVendor, setDashboardVendor] = useState<VendorFilter>('ericsson');
  const [pivotScope, setPivotScope] = useState<PivotScope>({ product: '', section: '' });
  const [dashboard, setDashboard] = useState<DashboardDetails | null>(null);
  const [dashboardError, setDashboardError] = useState(false);
  const [dashboardRefresh, setDashboardRefresh] = useState(0);
  const [libraryVendor, setLibraryVendor] = useState<VendorFilter>('all');
  const [libraryProduct, setLibraryProduct] = useState('');
  const [libraryQuery, setLibraryQuery] = useState('');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(true);
  const [aiScope, setAiScope] = useState<AiScope>('library');
  const [publicNotes, setPublicNotes] = useState(true);
  const [online, setOnline] = useState(true);
  useEffect(() => {
    try { setOnline(localStorage.getItem('docatlas.internet') !== 'off'); } catch { /* private mode */ }
  }, []);
  const [sourceDialog, setSourceDialog] = useState(false);
  const [settingsDialog, setSettingsDialog] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [sourceVendor, setSourceVendor] = useState<SourceVendor>('ericsson');
  const [sourcePath, setSourcePath] = useState<string>(getDocumentVendor('ericsson').path);
  const [busyAction, setBusyAction] = useState(false);
  const [notice, setNotice] = useState('');
  const downloadInProgress = useRef(false);
  const [downloadFilename, setDownloadFilename] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<PackageItem | null>(null);
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [asking, setAsking] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [testingAi, setTestingAi] = useState(false);
  const [loadingAiProfile, setLoadingAiProfile] = useState(false);
  const [connectionResult, setConnectionResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [settings, setSettings] = useState<AiSettings>({ provider: '9router', ...AI_PRESETS['9router'] });
  const [draftSettings, setDraftSettings] = useState(settings);
  const [draftPrimary, setDraftPrimary] = useState(settings.provider);
  const aiSettingsBusy = busyAction || testingAi || loadingAiProfile;

  useEffect(() => {
    const target = chatEndRef.current;
    if (messages.at(-1)?.rows?.length && !asking) target?.previousElementSibling?.scrollIntoView({ block: 'start' });
    else target?.scrollIntoView({ block: 'end' });
  }, [messages, asking]);

  useEffect(() => {
    if (!recentPages.length) return;
    try { localStorage.setItem('docatlas.recent-pages', JSON.stringify(recentPages)); } catch { /* Storage may be disabled. */ }
  }, [recentPages]);

  const selectedPackage = packages.find((item) => item.id === selectedPackageId) ?? null;
  const selectedPage = pageSelection?.package_id === selectedPackageId ? pageSelection : null;
  const libraryWords = libraryText(libraryQuery).split(' ');
  const visiblePackages = packages.filter((item) => (
    (libraryVendor === 'all' || item.vendor_slug === libraryVendor)
    && (!libraryProduct || item.product === libraryProduct)
    && libraryWords.every((word) => libraryText([item.vendor, item.title, item.filename, item.product].join(' ')).includes(word))
  ));
  const vendorGroups = useMemo(() => {
    return documentVendors.map(({ id: slug, name, reader, extension }) => {
      const vendorPackages = packages.filter((item) => item.vendor_slug === slug);
      const products = new Map<string, number>();
      vendorPackages.forEach((item) => products.set(item.product, (products.get(item.product) ?? 0) + 1));
      return {
        slug,
        name,
        format: reader + ' · ' + extension,
        packages: vendorPackages,
        products: [...products.entries()],
      };
    });
  }, [packages]);

  const libraryRequest = useRef(0);
  const refreshLibrary = useCallback(async () => {
    const request = ++libraryRequest.current;
    try {
      const { packages: packageData, sources: sourceData, status: statusData } =
        await api<{ packages: PackageItem[]; sources: SourceItem[]; status: LibraryStatus }>('/api/library');
      if (request !== libraryRequest.current) return;
      setPackages(packageData);
      setSources(sourceData);
      setStatus(statusData);
      setNotice((current) => current === LIBRARY_OFFLINE ? '' : current);
      setSelectedPackageId((current) => {
        if (current && packageData.some((item) => item.id === current)) return current;
        const firstReady = packageData.find((item) => item.status === 'ready');
        return firstReady?.id ?? packageData[0]?.id ?? null;
      });
    } catch {
      if (request === libraryRequest.current) setNotice(LIBRARY_OFFLINE);
    }
  }, []);

  useEffect(() => {
    void refreshLibrary();
    void api<AiSettings>('/api/settings').then(setSettings).catch(() => undefined);
  }, [refreshLibrary]);

  const libraryBusy = Boolean(status?.indexing || status?.queued);
  useEffect(() => {
    const refreshIfVisible = () => { if (!document.hidden) void refreshLibrary(); };
    const timer = window.setInterval(refreshIfVisible, libraryBusy ? 2500 : 10000);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [libraryBusy, refreshLibrary]);

  useEffect(() => {
    if (mainTab !== 'dashboard' || status?.ready === undefined) return;
    const controller = new AbortController();
    const refresh = async () => {
      if (document.hidden) return;
      try {
        const details = await api<DashboardDetails>('/api/dashboard', { signal: controller.signal });
        if (!controller.signal.aborted) {
          setDashboard(details);
          setDashboardError(false);
        }
      } catch {
        if (!controller.signal.aborted) setDashboardError(true);
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [mainTab, status?.ready, dashboardRefresh]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setMainTab('search');
        searchRef.current?.focus();
      }
      if (event.key === 'Escape') setLibraryOpen(false);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  useEffect(() => {
    if (window.matchMedia('(max-width: 1100px)').matches) setAiOpen(false);
    if (window.matchMedia('(max-width: 720px)').matches) setOutlineOpen(false);
    try {
      const recent: unknown = JSON.parse(localStorage.getItem('docatlas.recent-pages') || '[]');
      if (Array.isArray(recent)) setRecentPages(recent.filter((item) => item && Number.isInteger(item.id) && Number.isInteger(item.package_id) && typeof item.title === 'string' && typeof item.entry_name === 'string').slice(0, 5));
    } catch { /* Recent pages are an optional local convenience. */ }
  }, []);

  useEffect(() => {
    if (mainTab !== 'reader') return;
    if (!selectedPackageId) {
      setPages([]);
      setSelectedPage(null);
      return;
    }
    const controller = new AbortController();
    setPages([]);
    void api<PageItem[]>(`/api/packages/${selectedPackageId}/pages`, { signal: controller.signal })
      .then((items) => {
        if (controller.signal.aborted) return;
        setPages(items);
        setSelectedPage((current) => {
          if (current?.package_id === selectedPackageId) return current;
          return items[0] ? { ...items[0], package_id: selectedPackageId } : null;
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setPages([]);
          setSelectedPage((current) => current?.package_id === selectedPackageId ? current : null);
        }
      });
    return () => controller.abort();
  }, [mainTab, selectedPackageId, selectedPackage?.status]);

  useEffect(() => {
    const normalized = query.trim();
    setSearchError(false);
    if (normalized.length < 2) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    const params = new URLSearchParams({ q: normalized, limit: '50', mode: anyTerm ? 'any' : fullTextSearch ? 'full' : 'quick' });
    if (searchVendor !== 'all') params.set('vendor', searchVendor);
    if (searchPackageId !== null) params.set('package_id', String(searchPackageId));
    setSearching(true);
    setSearchResults([]);
    const timer = window.setTimeout(() => {
      void api<SearchResult[]>(`/api/search?${params}`, { signal: controller.signal })
        .then((results) => { if (!controller.signal.aborted) setSearchResults(results); })
        .catch(() => { if (!controller.signal.aborted) setSearchError(true); })
        .finally(() => { if (!controller.signal.aborted) setSearching(false); });
    }, 260);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query, searchVendor, searchPackageId, fullTextSearch, anyTerm]);

  const openPage = useCallback((packageId: number, page: PageItem | SearchResult) => {
    const selection = {
      package_id: packageId, id: 'id' in page ? page.id : page.page_id,
      entry_name: page.entry_name, title: page.title, docno: page.docno, revision: page.revision,
    };
    setSelectedPackageId(packageId);
    setSelectedPage(selection);
    setRecentPages((current) => [selection, ...current.filter((item) => item.id !== selection.id)].slice(0, 5));
    setMainTab('reader');
    setLibraryOpen(false);
    if (window.matchMedia('(max-width: 720px)').matches) setOutlineOpen(false);
  }, []);

  function showLibrary(vendor: VendorFilter = 'all', product = '') {
    setLibraryVendor(vendor);
    setLibraryProduct(product);
    setLibraryQuery('');
    setMainTab('documents');
    setLibraryOpen(false);
  }

  function focusSearch(packageId: number | null = null) {
    setSearchPackageId(packageId);
    if (packageId !== null) setSearchVendor('all');
    setMainTab('search');
    setLibraryOpen(false);
    searchRef.current?.focus();
  }

  function openAiPanel(scope?: AiScope) {
    if (scope) setAiScope(scope);
    setAiOpen(true);
    setLibraryOpen(false);
    window.requestAnimationFrame(() => promptRef.current?.focus());
  }

  async function downloadOriginal(event: MouseEvent<HTMLAnchorElement>, size = 0) {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const { href, download: filename } = event.currentTarget;
    const useFilePicker = size > DOWNLOAD_BUFFER_LIMIT;
    const browser = window as DownloadWindow;
    if (useFilePicker && !browser.showSaveFilePicker) return;
    event.preventDefault();
    if (downloadInProgress.current) return;
    downloadInProgress.current = true;
    setDownloadFilename(filename);
    setNotice('');
    try {
      // Call the picker before fetching to retain Chrome's click activation for large files.
      const handle = useFilePicker ? await browser.showSaveFilePicker?.({ suggestedName: filename, startIn: 'downloads' }) : undefined;
      const response = await fetch(href, { cache: 'no-store' });
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        throw new Error(error?.error || 'DocAtlas không đọc được tệp gốc.');
      }
      if (handle) {
        if (!response.body) throw new Error('Trình duyệt không nhận được nội dung tệp.');
        await response.body.pipeTo(await handle.createWritable());
        setNotice(`Đã lưu ${filename}.`);
      } else {
        saveBlob(await response.blob(), filename);
        setNotice(`Đã gửi ${filename} cho trình duyệt để lưu.`);
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setNotice(error instanceof Error ? `Không tải được ${filename}. ${error.message}` : `Không tải được ${filename}.`);
    } finally {
      downloadInProgress.current = false;
      setDownloadFilename('');
    }
  }

  useEffect(() => {
    const modelContext = (document as Document & {
      modelContext?: {
        registerTool: (tool: unknown, options?: { signal?: AbortSignal }) => void | Promise<void>;
      };
    }).modelContext;
    if (!modelContext?.registerTool) return;
    const lifecycle = new AbortController();
    try {
      void Promise.resolve(modelContext.registerTool({
        name: 'search_documents',
        title: 'Tìm trong thư viện DocAtlas',
        description: 'Tìm nội dung trong các tài liệu kỹ thuật đã lập chỉ mục.',
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string', minLength: 2 } },
          required: ['query'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, untrustedContentHint: true },
        async execute(input: unknown) {
          const value = input as { query?: string };
          if (!value.query || value.query.trim().length < 2) throw new Error('query phải có ít nhất 2 ký tự');
          const results = await api<SearchResult[]>(`/api/search?q=${encodeURIComponent(value.query)}&limit=10&mode=full`);
          return results.map((item) => ({
            packageId: item.package_id,
            pageId: item.page_id,
            title: item.title,
            documentNumber: item.docno,
            excerpt: cleanSnippet(item.snippet),
          }));
        },
      }, { signal: lifecycle.signal })).catch(() => undefined);
    } catch {
      // WebMCP is optional in browsers that do not support it yet.
    }
    return () => lifecycle.abort();
  }, []);

  async function addSource(event: FormEvent) {
    event.preventDefault();
    setBusyAction(true);
    setNotice('');
    try {
      const result = await api<{ found: number; queued: number }>('/api/sources', {
        method: 'POST',
        body: JSON.stringify({ path: sourcePath, vendor: sourceVendor }),
      });
      setNotice(`Đã tìm thấy ${result.found} gói ${getDocumentVendor(sourceVendor).extension}. Đã đưa ${result.queued} gói vào hàng đợi lập chỉ mục.`);
      setSourceDialog(false);
      await refreshLibrary();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Không thể thêm nguồn.');
    } finally {
      setBusyAction(false);
    }
  }

  async function rescanAll(vendor: VendorFilter = 'all') {
    const chosenSources = sources.filter((source) => vendor === 'all' || source.vendor_slug === vendor);
    if (!chosenSources.length) return;
    setBusyAction(true);
    try {
      let found = 0;
      let queued = 0;
      let removed = 0;
      const failed: string[] = [];
      for (const source of chosenSources) {
        try {
          const result = await api<{ found: number; queued: number; removed: number }>('/api/scan', {
            method: 'POST',
            body: JSON.stringify({ source_id: source.id, force: false }),
          });
          found += result.found;
          queued += result.queued;
          removed += result.removed;
        } catch (error) {
          failed.push(`${source.path}: ${error instanceof Error ? error.message : 'không quét được'}`);
        }
      }
      setNotice([
        `Đã quét ${found} gói từ ${chosenSources.length - failed.length} nguồn; ${queued} gói đang chờ lập chỉ mục.`,
        removed && `Đã bỏ ${removed} gói không còn tệp trên ổ đĩa.`,
        failed.length && `Chưa quét được ${failed.join('; ')}`,
      ].filter(Boolean).join(' '));
      await refreshLibrary();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Không thể quét thư viện.');
    } finally {
      setBusyAction(false);
    }
  }

  async function deletePackage() {
    if (!deleteTarget) return;
    setBusyAction(true);
    try {
      await api(`/api/packages/${deleteTarget.id}`, { method: 'DELETE' });
      setNotice('Đã bỏ gói khỏi danh mục. File gốc trên ổ đĩa vẫn được giữ nguyên.');
      setDeleteTarget(null);
      await refreshLibrary();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Không thể bỏ gói.');
    } finally {
      setBusyAction(false);
    }
  }

  async function saveAiSettings(event: FormEvent) {
    event.preventDefault();
    setBusyAction(true);
    setConnectionResult(null);
    try {
      const saved = await api<AiSettings>('/api/settings', {
        method: 'POST',
        body: JSON.stringify({ ...draftSettings, active_provider: draftPrimary, api_key: apiKey }),
      });
      setSettings(saved);
      setApiKey('');
      setSettingsDialog(false);
      setNotice('Đã lưu cấu hình AI.');
    } catch (error) {
      setConnectionResult({ ok: false, message: error instanceof Error ? error.message : 'Không thể lưu cấu hình AI.' });
    } finally {
      setBusyAction(false);
    }
  }

  async function testAiConnection() {
    setTestingAi(true);
    setConnectionResult(null);
    try {
      const result = await api<{ ok: boolean; message: string }>('/api/settings/test', {
        method: 'POST',
        body: JSON.stringify({ ...draftSettings, api_key: apiKey }),
      });
      setConnectionResult(result);
    } catch (error) {
      setConnectionResult({ ok: false, message: error instanceof Error ? error.message : 'Không thể kiểm tra kết nối AI.' });
    } finally {
      setTestingAi(false);
    }
  }

  async function clearAiCredential() {
    setBusyAction(true);
    try {
      const saved = await api<AiSettings>('/api/settings', {
        method: 'POST',
        body: JSON.stringify({ provider: draftSettings.provider, active_provider: settings.provider, clear_api_key: true }),
      });
      setSettings(saved);
      await changeAiProfile(draftSettings.provider);
    } catch (error) {
      setConnectionResult({ ok: false, message: error instanceof Error ? error.message : 'Không thể xóa API key đã lưu.' });
    } finally {
      setBusyAction(false);
    }
  }

  function openAiSettings() {
    setDraftSettings(settings);
    setDraftPrimary(settings.provider);
    setApiKey('');
    setConnectionResult(null);
    setSettingsDialog(true);
  }

  async function changeAiProfile(provider: AiSettings['provider']) {
    setLoadingAiProfile(true);
    setApiKey('');
    setConnectionResult(null);
    setDraftSettings({ provider, ...AI_PRESETS[provider] });
    try {
      setDraftSettings(await api<AiSettings>(`/api/settings?provider=${encodeURIComponent(provider)}`));
    } catch {
      setConnectionResult({ ok: false, message: 'Không thể tải cấu hình đã lưu.' });
    } finally {
      setLoadingAiProfile(false);
    }
  }

  function changeSourceVendor(vendor: SourceVendor) {
    setSourceVendor(vendor);
    setSourcePath(getDocumentVendor(vendor).path);
  }

  function openCitation(citation: Citation) {
    if (citation.url !== undefined) {
      window.open(citation.url, '_blank', 'noopener,noreferrer');
      return;
    }
    openPage(citation.package_id, { id: citation.page_id, entry_name: citation.entry_name, title: citation.title, docno: citation.docno, revision: '' });
    if (window.matchMedia('(max-width: 1100px)').matches) setAiOpen(false);
  }

  async function askAi(text: string, scope = activeScope) {
    const question = text.trim();
    if (!question || asking) return;
    setPrompt('');
    setMessages((current) => [...current, { role: 'user', content: question }]);
    setAsking(true);
    try {
      const response = await api<Comparison & { answer: string; citations: Citation[]; mode: string; used_fallback?: boolean }>('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          question,
          public_notes: publicNotes,
          internet: scope === 'library' && online,
          package_id: scope === 'library' ? null : selectedPackageId,
          page_id: scope === 'page' ? selectedPage?.id : null,
          history: messages.filter((item) => item.mode !== 'error').slice(-6).map(({ role, content }) => ({ role, content })),
        }),
      });
      if (response.web?.saved.length) void refreshLibrary();
      setDashboardRefresh((revision) => revision + 1);
      setMessages((current) => [...current, {
        role: 'assistant',
        content: response.answer,
        web: response.web,
        rows: response.rows,
        coverage: response.coverage,
        note: response.note,
        citations: response.citations,
        mode: response.mode,
        usedFallback: response.used_fallback,
      }]);
    } catch (error) {
      setMessages((current) => [...current, {
        role: 'assistant',
        content: error instanceof Error ? error.message : 'Không thể xử lý câu hỏi.',
        mode: 'error',
      }]);
    } finally {
      setAsking(false);
    }
  }

  const totalProgress = status?.total_pages
    ? Math.min(100, Math.round((status.indexed_pages / status.total_pages) * 100))
    : 0;
  const iframeSource = selectedPage ? pageUrl(selectedPage.package_id, selectedPage.entry_name) : '';
  const pdfPage = selectedPackage?.filename.toLowerCase().endsWith('.pdf') && selectedPage
    ? /^page-(\d+)\.html$/.exec(selectedPage.entry_name)?.[1]
    : undefined;
  const activeScope = aiScope === 'page' && !selectedPage
    ? (selectedPackage ? 'package' : 'library') : aiScope === 'package' && !selectedPackage ? 'library' : aiScope;
  const scopeTitle = activeScope === 'page' ? selectedPage?.title : activeScope === 'package' ? selectedPackage?.title : null;
  const scopedPackage = packages.find((item) => item.id === searchPackageId);
  const indexedRecent = recentPages.filter((item) => packages.some((pkg) => pkg.id === item.package_id));

  return (
    <main className={`app-shell ${aiOpen ? '' : 'ai-collapsed'}`}>
      <header className="topbar">
        <div className="brand-lockup">
          <Button className="mobile-menu" variant="ghost" size="icon" aria-label={libraryOpen ? 'Đóng thư viện' : 'Mở thư viện'} aria-expanded={libraryOpen} onClick={() => setLibraryOpen((open) => !open)}>
            <Menu />
          </Button>
          <div className="brand-mark" aria-hidden="true"><span /><span /><span /></div>
          <div>
            <div className="brand-name">DocAtlas</div>
            <div className="brand-subtitle">Thư viện kỹ thuật</div>
          </div>
        </div>

        <form className="global-search" role="search" onSubmit={(event) => {
          event.preventDefault();
          if (!searching && searchResults[0] && query.trim().length >= 2 && mainTab === 'search') {
            openPage(searchResults[0].package_id, searchResults[0]);
          } else setMainTab('search');
        }}>
          <Search aria-hidden="true" />
          <Input
            ref={searchRef}
            value={query}
            onChange={(event) => { setQuery(event.target.value); setMainTab('search'); }}
            placeholder="Tìm tài liệu hoặc nhập câu hỏi cho AI…"
            aria-label="Tìm trong thư viện"
          />
          {query.trim().length > 1 && <button className="query-ai" type="button" disabled={asking} onClick={() => { openAiPanel('library'); void askAi(query, 'library'); }} title="Hỏi AI trong toàn thư viện" aria-label="Hỏi AI bằng nội dung tìm kiếm"><Sparkles /> Hỏi AI</button>}
          {query ? (
            <button type="button" onClick={() => { setQuery(''); setAnyTerm(false); searchRef.current?.focus(); }} aria-label="Xóa tìm kiếm"><X /></button>
          ) : (
            <kbd>Ctrl K</kbd>
          )}
        </form>

        <div className="top-actions">
          <div className="index-state">
            {notice === LIBRARY_OFFLINE ? <AlertCircle /> : !status || libraryBusy ? <LoaderCircle className="spin" /> : <CircleCheck />}
            <span>
              <strong>{notice === LIBRARY_OFFLINE ? 'Mất kết nối' : !status ? 'Đang tải thư viện' : libraryBusy ? 'Đang lập chỉ mục' : status.ready < status.packages ? 'Có gói cần kiểm tra' : 'Thư viện sẵn sàng'}</strong>
              {status && <small>{countFormat.format(status.packages)} gói · {countFormat.format(status.indexed_pages)} trang</small>}
            </span>
          </div>
          <Button variant="ghost" size="icon" aria-label="Cài đặt AI" onClick={openAiSettings}>
            <Settings2 />
          </Button>
          <Button className="top-ai-toggle" variant={aiOpen ? 'secondary' : 'outline'} size="sm" aria-label={aiOpen ? 'Đóng bảng truy vấn AI' : 'Mở bảng truy vấn AI'} aria-expanded={aiOpen} onClick={() => { if (aiOpen) setAiOpen(false); else openAiPanel(); }}>
            <MessageSquareText /><span>Hỏi AI</span>
          </Button>
        </div>
      </header>

      <div className="workspace-grid">
        {libraryOpen && <button type="button" className="library-scrim" aria-label="Đóng menu thư viện" onClick={() => setLibraryOpen(false)} />}
        <aside className={`library-panel${libraryOpen ? ' drawer-open' : ''}`} aria-label="Thư viện">
          <div className="panel-heading">
            <span>Thư viện</span>
            <div className="panel-actions">
              <Button variant="ghost" size="icon" aria-label="Thêm nguồn" onClick={() => setSourceDialog(true)}><Plus /></Button>
              <Button className="drawer-close" variant="ghost" size="icon" aria-label="Đóng thư viện" onClick={() => setLibraryOpen(false)}><X /></Button>
            </div>
          </div>

          <ScrollArea className="library-scroll">
            <nav aria-label="Nguồn tài liệu">
              <button className={`nav-row${mainTab === 'documents' && libraryVendor === 'all' ? ' active' : ''}`} onClick={() => showLibrary()}>
                <LibraryBig /><span>Tất cả gói</span><small>{packages.length}</small>
              </button>
              <button className={`nav-row${mainTab === 'search' ? ' active' : ''}`} onClick={() => focusSearch()}>
                <Search /><span>Tra cứu tài liệu</span>
              </button>

              <p className="nav-label">Nguồn tài liệu</p>
              {vendorGroups.map((group) => (
                <div key={group.slug} className="vendor-block">
                  <button className={`nav-row vendor-row${mainTab === 'documents' && libraryVendor === group.slug && !libraryProduct ? ' active' : ''}`} onClick={() => showLibrary(group.slug as VendorFilter)}>
                    <span className={`vendor-glyph ${group.slug}`}>{group.name.charAt(0)}</span>
                    <span><strong>{group.name}</strong><small>{group.format}</small></span>
                    <Badge variant="secondary">{group.packages.length}</Badge>
                  </button>
                  {group.products.length > 0 && (
                    <div className="tree-block">
                      {group.products.map(([product, count]) => (
                        <button key={`${group.slug}-${product}`} className={`tree-row${mainTab === 'documents' && libraryVendor === group.slug && libraryProduct === product ? ' selected' : ''}`} onClick={() => showLibrary(group.slug as VendorFilter, product)}>
                          <FolderOpen /><span>{product}</span><small>{count}</small>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}

            </nav>
          </ScrollArea>

          {status && (status.indexing > 0 || status.queued > 0) && (
            <div className="index-progress-card">
              <div><span>Đang xử lý thư viện</span><strong>{totalProgress}%</strong></div>
              <Progress value={totalProgress} />
              <small>{status.ready} sẵn sàng · {status.queued + status.indexing} đang chờ</small>
            </div>
          )}

          <div className="storage-card">
            <Server />
            <div>
              <strong>Lưu trên máy</strong>
              <span>{sources.length ? `${sources.length} nguồn đã kết nối` : 'Chưa kết nối thư mục'}</span>
            </div>
            <Button variant="ghost" size="icon" aria-label="Quét lại tất cả nguồn" disabled={!sources.length || busyAction} onClick={() => void rescanAll()}>
              <RefreshCw className={busyAction ? 'spin' : ''} />
            </Button>
          </div>
        </aside>

        <Tabs value={mainTab} onValueChange={setMainTab} className="document-panel">
          <TabsList variant="line" className="doc-tabs">
            <TabsTrigger value="dashboard"><LayoutDashboard /> Dashboard</TabsTrigger>
            <TabsTrigger value="configuration"><Server /> Cấu hình</TabsTrigger>
            <TabsTrigger value="search"><Search /> Tra cứu</TabsTrigger>
            <TabsTrigger value="documents"><LibraryBig /> Thư viện</TabsTrigger>
            <TabsTrigger value="reader"><BookOpenText /> Đang đọc</TabsTrigger>
          </TabsList>

          {notice && (
            <div className="notice-bar"><AlertCircle /><span>{notice}</span><button onClick={() => setNotice('')} aria-label="Đóng thông báo"><X /></button></div>
          )}

          <TabsContent value="dashboard" className="dashboard-tab-content">
            <LibraryDashboard
              packages={packages}
              sources={sources}
              status={status}
              details={dashboard}
              detailsError={dashboardError}
              vendor={dashboardVendor}
              pivotScope={pivotScope} onPivotScope={setPivotScope}
              onVendorChange={setDashboardVendor}
              busy={busyAction}
              onScan={() => void rescanAll(dashboardVendor)}
              onAddSource={() => {
                if (dashboardVendor !== 'all') changeSourceVendor(dashboardVendor);
                setSourceDialog(true);
              }}
              onLibrary={(product) => showLibrary(dashboardVendor, product)}
              onPackage={(id) => { setSelectedPackageId(id); setMainTab('reader'); }}
              onPage={openPage}
              onConfiguration={() => setMainTab('configuration')}
              onReport={setReportTarget}
              analysisRevision={dashboardRefresh}
              request={api}
            />
          </TabsContent>

          <TabsContent value="configuration" className="dashboard-tab-content">
            <EricssonConfiguration endpoint={apiBase() + '/api/ericsson-config'} />
          </TabsContent>

          <TabsContent value="search" className="search-tab-content">
            <section className="search-results" aria-live="polite">
              <div className="result-heading">
                <div><h1>{query.trim().length >= 2 ? 'Kết quả tra cứu' : 'Tra cứu tài liệu'}</h1>
                  {query.trim().length >= 2 && <p>“{query.trim()}”</p>}</div>
                {query.trim().length >= 2 && !searchError && <span className="result-count">{searching ? 'Đang tìm…' : searchResults.length === 50 ? '50 kết quả đầu' : `${searchResults.length} kết quả`}</span>}
              </div>
              <div className="search-filters" role="group" aria-label="Phạm vi tra cứu">
                {vendorFilters.map(({ id, name }) => (
                  <button type="button" key={id} aria-pressed={searchPackageId === null && searchVendor === id} onClick={() => { setSearchPackageId(null); setSearchVendor(id); }}>{id === 'all' ? 'Toàn thư viện' : name}</button>
                ))}
                {scopedPackage && <button type="button" className="search-package-filter" onClick={() => setSearchPackageId(null)} aria-label={`Bỏ lọc gói ${scopedPackage.title}`}>{scopedPackage.title}<X aria-hidden /></button>}
                <button type="button" className="full-text-toggle" aria-pressed={anyTerm} title="Tìm trang có ít nhất một từ khóa trong toàn văn" onClick={() => setAnyTerm(!anyTerm)}>Khớp một từ bất kỳ</button>
                <button type="button" disabled={anyTerm} aria-pressed={fullTextSearch || anyTerm} title="Tìm cả nội dung khi có kết quả theo tiêu đề hoặc mã" onClick={() => setFullTextSearch(!fullTextSearch)}><FileText /> Toàn văn</button>
              </div>
              {query.trim().length >= 2 ? (
                <div className="result-list" aria-busy={searching}>
                  {anyTerm && <p className="search-hint">Đang tìm toàn văn với ít nhất một từ khóa. Kết quả có thể chỉ khớp một phần.</p>}
                  {searchResults.map((result) => (
                    <article key={`${result.package_id}-${result.page_id}`} className="result-card">
                      <button onClick={() => openPage(result.package_id, result)} className="result-open">
                        <span className="result-icon"><FileText /></span>
                        <span className="result-copy">
                          <strong>{result.title}</strong>
                          <small>{result.vendor} · {result.package_title}{result.docno ? ` · ${result.docno}` : ''}</small>
                          {result.snippet && <span className="result-snippet"><HighlightText value={result.snippet} /></span>}
                        </span>
                        <ChevronRight />
                      </button>
                      <div className="result-actions">
                        <a href={`${pageUrl(result.package_id, result.entry_name)}?download=1`} download={entryFilename(result.entry_name)} onClick={(event) => void downloadOriginal(event)} aria-label={`Tải trang ${result.title}`} aria-busy={downloadFilename === entryFilename(result.entry_name)}>
                          {downloadFilename === entryFilename(result.entry_name) ? <LoaderCircle className="spin" /> : <Download />} Tải trang
                        </a>
                        <button onClick={() => { openPage(result.package_id, result); setReportTarget({ page_id: result.page_id, title: result.title }); }}><FileText /> Báo cáo</button>
                        <button onClick={() => { openPage(result.package_id, result); openAiPanel('page'); }}><MessageSquareText /> Hỏi về trang</button>
                      </div>
                    </article>
                  ))}
                  {searching && <div className="empty-results" role="status"><LoaderCircle className="spin" /><strong>Đang tìm trong tài liệu…</strong></div>}
                  {!searching && (searchError || !searchResults.length) && (
                    <div className="empty-results"><Search /><strong>{searchError ? 'Không lấy được kết quả' : 'Chưa tìm thấy tài liệu'}</strong><span>{searchError ? 'Kiểm tra kết nối DocAtlas rồi thử lại.' : 'Thử tên ngắn hơn, mã tài liệu hoặc mở rộng phạm vi tra cứu.'}</span>
                      {!searchError && !anyTerm && /\s/.test(query.trim()) && <Button size="sm" variant="outline" className="mt-3" onClick={() => setAnyTerm(true)}>Tìm với một từ bất kỳ</Button>}
                    </div>
                  )}
                </div>
              ) : (
                <div className="search-start">
                  <p>{query.trim().length ? 'Nhập ít nhất 2 ký tự để tìm.' : 'Tìm theo tiêu đề, mã tài liệu hoặc từ khóa trong nội dung.'}</p>
                  <div className="search-start-actions">
                    <Button size="sm" onClick={() => searchRef.current?.focus()}><Search /> Nhập từ khóa</Button>
                    <Button size="sm" variant="outline" onClick={() => showLibrary()}><LibraryBig /> Duyệt thư viện</Button>
                  </div>
                  {!!indexedRecent.length && <section className="recent-pages" aria-label="Tài liệu mở gần đây">
                    <h2>Đã mở gần đây</h2>
                    {indexedRecent.map((page) => <button key={page.id} onClick={() => openPage(page.package_id, page)}><FileText /><span>{page.title}</span><ChevronRight /></button>)}
                  </section>}
                </div>
              )}
            </section>
          </TabsContent>
              <TabsContent value="reader" className="reader-tab-content">
                <div className="document-toolbar">
                  <div className="reader-identity">
                    <span>{selectedPackage ? `${selectedPackage.vendor} · ${selectedPackage.title}` : 'Thư viện'}{selectedPage?.docno ? ` · ${selectedPage.docno}` : ''}</span>
                    <h1 title={selectedPage?.title}>{selectedPage?.title ?? 'Chưa chọn tài liệu'}</h1>
                  </div>
                  <div className="document-tools">
                    <Button size="sm" className="open-report" aria-label="Tạo báo cáo" disabled={!selectedPage?.id} onClick={() => { if (selectedPage) setReportTarget({ page_id: selectedPage.id, title: selectedPage.title }); }}><FileText /><span>Tạo báo cáo</span></Button>
                    <Button variant="outline" size="sm" disabled={!selectedPage} onClick={() => openAiPanel('page')}><MessageSquareText /><span>Hỏi về trang</span></Button>
                    {pdfPage && selectedPackage ? (
                      <a className="download-button" href={`${apiBase()}/api/packages/${selectedPackage.id}/pdf#page=${pdfPage}`} target="_blank" rel="noopener noreferrer">
                        <ExternalLink /><span>Mở PDF gốc</span>
                      </a>
                    ) : iframeSource && selectedPage && (
                      <a className="download-button" href={`${iframeSource}?download=1`} download={entryFilename(selectedPage.entry_name)} onClick={(event) => void downloadOriginal(event)} aria-busy={downloadFilename === entryFilename(selectedPage.entry_name)}>
                        {downloadFilename === entryFilename(selectedPage.entry_name) ? <LoaderCircle className="spin" /> : <Download />}<span>Tải trang HTML</span>
                      </a>
                    )}
                    {selectedPackage && (
                      <a className="download-button" href={`${apiBase()}/api/packages/${selectedPackage.id}/download`} download={selectedPackage.filename} onClick={(event) => void downloadOriginal(event, selectedPackage.size_bytes)} aria-busy={downloadFilename === selectedPackage.filename}>
                        {downloadFilename === selectedPackage.filename ? <LoaderCircle className="spin" /> : <Download />}<span>Tải tệp gốc</span>
                      </a>
                    )}
                    <Button variant="outline" size="sm" aria-label={outlineOpen ? 'Ẩn danh sách trang' : 'Hiện danh sách trang'} aria-pressed={outlineOpen} onClick={() => setOutlineOpen((show) => !show)} disabled={!pages.length}><List /><span>Mục lục</span></Button>
                    {selectedPackage && <Button variant="outline" size="sm" onClick={() => focusSearch(selectedPackage.id)}><Search /><span>Tìm trong gói</span></Button>}
                  </div>
                </div>

                <div className={`reader-area${outlineOpen ? '' : ' outline-collapsed'}`}>
                  {outlineOpen && <aside className="outline-panel" aria-label="Danh sách trang trong gói">
                    <div className="outline-title">Trong gói ({selectedPackage && selectedPackage.indexed_count > pages.length && pages.length ? `${countFormat.format(pages.length)} trang dài nhất / ${countFormat.format(selectedPackage.indexed_count)}` : countFormat.format(pages.length)})</div>
                    <ScrollArea className="outline-scroll">
                      {pages.map((page) => (
                        <button key={page.id} className={selectedPage?.id === page.id ? 'active' : ''} onClick={() => { if (selectedPackageId) openPage(selectedPackageId, page); }} title={page.title}>
                          {page.title}
                        </button>
                      ))}
                    </ScrollArea>
                  </aside>}

                  <div className="reader-scroll">
                    {iframeSource ? (
                      <iframe
                        key={iframeSource}
                        title={selectedPage?.title || 'Tài liệu kỹ thuật'}
                        src={iframeSource}
                        className="document-frame"
                        sandbox={pdfPage ? 'allow-same-origin allow-downloads allow-popups allow-popups-to-escape-sandbox' : 'allow-same-origin allow-downloads'}
                      />
                    ) : (
                      <div className="reader-empty">
                        {selectedPackage?.status === 'indexing' || selectedPackage?.status === 'queued' ? <LoaderCircle className="spin" /> : <FileSearch />}
                        <h1>{selectedPackage ? 'Gói đang được chuẩn bị' : 'Chọn một gói tài liệu'}</h1>
                        <p>{selectedPackage ? 'Bạn có thể xem tiến độ xử lý gói trong thư viện.' : 'Chọn một tài liệu từ thư viện hoặc kết quả tra cứu.'}</p>
                        <Button variant="outline" onClick={() => showLibrary()}>Mở thư viện</Button>
                      </div>
                    )}
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="documents" className="documents-tab-content">
                <section className="documents-view">
                  <div className="documents-heading">
                    <div><h1>Thư viện tài liệu</h1><p>{countFormat.format(packages.length)} gói · {countFormat.format(status?.indexed_pages ?? 0)} trang đã lập chỉ mục</p></div>
                    <div>
                      <Button variant="outline" disabled={!sources.length || busyAction} onClick={() => void rescanAll()}><RefreshCw className={busyAction ? 'spin' : ''} /> Quét lại tất cả</Button>
                      <Button onClick={() => setSourceDialog(true)}><Plus /> Thêm nguồn</Button>
                    </div>
                  </div>

                  <div className="library-filters">
                    <div className="library-filter-input"><Search /><Input value={libraryQuery} onChange={(event) => setLibraryQuery(event.target.value)} placeholder="Lọc theo hãng, chủ đề, tên tệp…" aria-label="Lọc danh sách gói tài liệu" /></div>
                    <div className="search-filters" role="group" aria-label="Lọc theo nhà sản xuất">
                      {vendorFilters.map(({ id, name }) => (
                        <button type="button" key={id} aria-pressed={libraryVendor === id && !libraryProduct} onClick={() => { setLibraryVendor(id); setLibraryProduct(''); }}>{name}</button>
                      ))}
                      {libraryProduct && <button type="button" className="search-package-filter" onClick={() => setLibraryProduct('')} aria-label={`Bỏ lọc nhóm ${libraryProduct}`}>{libraryProduct}<X aria-hidden /></button>}
                    </div>
                    <span className="library-result-count">{visiblePackages.length} gói</span>
                  </div>

                  <div className="package-table-wrap">
                    <table className="package-table">
                      <thead><tr><th>Tên gói</th><th>Nhóm</th><th>Dung lượng</th><th>Trạng thái</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
                      <tbody>
                        {visiblePackages.map((item) => {
                          const progress = item.entry_count ? Math.min(100, Math.round((item.indexed_count / item.entry_count) * 100)) : 0;
                          return (
                            <tr key={item.id}>
                              <td><button className="package-name" onClick={() => { setSelectedPackageId(item.id); setMainTab('reader'); }}><FileText /><span><strong>{item.title}</strong><small>{item.filename}</small></span></button></td>
                              <td><span className="package-category"><strong>{item.vendor}</strong><small>{item.product}</small></span></td>
                              <td>{formatBytes(item.size_bytes)}</td>
                              <td><span className={`status-pill ${item.status}`}>{item.status === 'ready' ? <Check /> : item.status === 'error' ? <AlertCircle /> : <LoaderCircle className="spin" />}{item.status === 'ready' ? 'Sẵn sàng' : item.status === 'indexing' ? 'Đang đọc' : item.status === 'queued' ? 'Đang chờ' : 'Có lỗi'}</span>{item.status === 'indexing' && <div className="row-progress"><Progress value={progress} /><span>{progress}%</span></div>}</td>
                              <td><div className="package-actions">
                                <a href={`${apiBase()}/api/packages/${item.id}/download`} download={item.filename} onClick={(event) => void downloadOriginal(event, item.size_bytes)} aria-label={`Tải gói ${item.title}`} aria-busy={downloadFilename === item.filename} title="Tải gói gốc">
                                  {downloadFilename === item.filename ? <LoaderCircle className="spin" /> : <Download />}
                                </a>
                                <Button variant="ghost" size="icon" aria-label={`Bỏ ${item.title} khỏi danh mục`} onClick={() => setDeleteTarget(item)}><Trash2 /></Button>
                              </div></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {!visiblePackages.length && <div className="table-empty"><FolderOpen /><strong>{packages.length ? 'Không có gói khớp bộ lọc' : 'Chưa có gói tài liệu'}</strong><span>{libraryVendor === 'huawei' && !libraryQuery ? 'Thêm PDF vào nguồn Huawei rồi chờ quét.' : packages.length ? 'Thử đổi tên gói hoặc nhà sản xuất.' : 'Thêm thư mục nguồn để bắt đầu.'}</span></div>}
                  </div>
                </section>
              </TabsContent>
        </Tabs>

        {aiOpen && <button type="button" className="ai-scrim" onClick={() => setAiOpen(false)} aria-label="Đóng bảng truy vấn AI" />}
        {aiOpen && (
          <aside className="ai-panel" aria-label="Hỏi AI">
            <div className="ai-heading">
              <div><span className="ai-icon"><Bot /></span><div><strong>Truy vấn tài liệu</strong><small>Hỏi và mở nguồn trích dẫn ngay trong app</small></div></div>
              <Button variant="ghost" size="icon" aria-label="Đóng bảng AI" onClick={() => setAiOpen(false)}><PanelRightClose /></Button>
            </div>

            <button type="button" className="ai-route" onClick={openAiSettings} aria-label="Cấu hình tuyến AI">
              <span>{AI_PRESETS[settings.provider].provider_name}</span>
              {settings.provider === '9router' && <><ArrowRight aria-hidden /><span>HH Tech dự phòng</span></>}
              <Settings2 aria-hidden />
            </button>

            <div className="scope-card">
              <label htmlFor="ai-scope">Phạm vi truy vấn</label>
              <Select value={activeScope} onValueChange={(value) => { if (value) setAiScope(value as AiScope); }}>
                <SelectTrigger id="ai-scope"><SelectValue>{activeScope === 'page' ? 'Trang đang mở' : activeScope === 'package' ? 'Gói đang mở' : 'Toàn thư viện'}</SelectValue></SelectTrigger>
                <SelectContent>
                  <SelectItem value="page" disabled={!selectedPage}>Trang đang mở</SelectItem>
                  <SelectItem value="package" disabled={!selectedPackage}>Gói đang mở</SelectItem>
                  <SelectItem value="library">Toàn thư viện</SelectItem>
                </SelectContent>
              </Select>
              {scopeTitle && <p title={scopeTitle}>{scopeTitle}</p>}
              {activeScope === 'library' && <>
                <label className="public-notes" title="Nếu thiếu nguồn, tra trang chính hãng và Bing bằng từ khóa kỹ thuật rồi lưu tài liệu phù hợp vào F">
                  <input type="checkbox" checked={online} disabled={asking} onChange={(event) => {
                    setOnline(event.target.checked);
                    try { localStorage.setItem('docatlas.internet', event.target.checked ? 'on' : 'off'); } catch { /* private mode */ }
                  }} />Tìm và lưu tài liệu hãng khi kho F chưa đủ
                </label>
                <label className="public-notes"><input type="checkbox" checked={publicNotes} disabled={asking} onChange={(event) => setPublicNotes(event.target.checked)} />Dùng thêm ghi chú radio đã lưu</label>
              </>}
            </div>

            <ScrollArea className="chat-scroll">
              {messages.length === 0 ? (
                <>
                  <div className="ai-welcome"><h2>Bạn muốn tìm hiểu gì?</h2><p>Chọn một câu hỏi mẫu hoặc nhập yêu cầu của bạn.</p></div>
                  <div className="suggestions">
                    <button className="radio-example" type="button" onClick={() => { setAiScope('library'); setPrompt('ZTE và Huawei có radio dual-band LTE B40 (2300 MHz) + NR n78 (3300–3600 MHz) trên cùng thiết bị cho 8T8R và 32T32R không?'); promptRef.current?.focus(); }}>
                      <Sparkles aria-hidden /><span>So sánh radio ZTE và Huawei<small>B40 + n78 · 8T8R và 32T32R</small></span><ChevronRight aria-hidden />
                    </button>
                    {[
                      { label: 'Tóm tắt tài liệu', prompt: 'Tóm tắt tài liệu này trong 5 ý chính, kèm trích dẫn.' },
                      { label: 'Tra quy trình xử lý alarm', prompt: 'Liệt kê các bước xử lý alarm, điều kiện thực hiện và nguồn cho từng bước.' },
                    ].map(({ label, prompt: suggestion }) => (
                      <button key={label} type="button" onClick={() => { setPrompt(suggestion); promptRef.current?.focus(); }}><FileText aria-hidden />{label}<ChevronRight aria-hidden /></button>
                    ))}
                    <button type="button" disabled={!selectedPage?.id} onClick={() => { if (selectedPage) setReportTarget({ page_id: selectedPage.id, title: selectedPage.title }); }}><FileText aria-hidden /> Tạo báo cáo kỹ thuật <ChevronRight aria-hidden /></button>
                  </div>
                </>
              ) : (
                <div className="messages" role="log" aria-label="Hội thoại tài liệu">
                  {messages.map((message, index) => (
                    <div key={`${message.role}-${index}`} className={`message ${message.role}`}>
                      <span>{message.role === 'assistant' ? <Sparkles /> : 'Bạn'}</span>
                      {message.web && <details className="web-report">
                        <summary>{message.web.checked ? 'Internet · Đã đọc ' + message.web.checked + ' liên kết' : 'Chưa đọc được nguồn Internet'}
                          {message.web.saved.length > 0 ? ' · Lưu ' + message.web.saved.length + ' tệp mới' : message.web.reused ? ' · Đã có trong kho' : ' · Không lưu thêm'}
                        </summary>
                        <div>Tra nguồn chính hãng {message.web.vendors.join(', ')}. Đã có {message.web.reused} tài liệu trong kho. {message.web.pending > 0 && message.web.pending + ' tệp đang chờ lập chỉ mục.'} {message.web.failed > 0 && message.web.failed + ' lượt đọc hoặc lưu không thành công.'}</div>
                        {message.web.saved.map((file) => <a href={file.url} key={file.url} target="_blank" rel="noreferrer">{file.vendor} / {file.folder} / Internet / {file.name} ↗</a>)}
                      </details>}
                      {message.rows?.length ? (
                        <div className="equipment-results">
                          <strong>Đối chiếu cấu hình</strong>
                          {message.note && <p>{message.note}</p>}
                          {message.coverage?.map((item) => <small key={item.vendor}>{item.vendor} · {item.packages} gói · {item.local} mục khớp · {item.public} ghi chú</small>)}
                          {message.rows.map((row) => (
                            <article key={row.vendor + row.config}>
                              <header><strong>{row.vendor} · {row.config}</strong><span data-result={row.status}>{row.status}</span></header>
                              <p>{row.detail}</p>
                              {row.refs.map((n) => {
                                const source = message.citations?.[n - 1];
                                return source && <button type="button" key={n} title={source.title} onClick={() => openCitation(source)}>[{n}] {source.kind}{source.url && <ExternalLink />}</button>;
                              })}
                            </article>
                          ))}
                        </div>
                      ) : <p>{message.content}</p>}
                      {message.role === 'assistant' && message.mode && (
                        <small className="answer-route" data-fallback={message.usedFallback || undefined}>
                          {AI_PRESETS[message.mode as AiSettings['provider']]?.provider_name ?? (message.mode === 'error' ? 'Không gửi được' : 'Tra cứu tài liệu')}
                          {message.usedFallback && ' · Dự phòng'}
                        </small>
                      )}
                      {message.citations && message.citations.length > 0 && (
                        <div className="citations">
                          {message.rows && <strong>Nguồn đối chiếu</strong>}
                          {message.citations.map((citation, citationIndex) => (
                            <div className="source-row" key={citationIndex}>
                              <button type="button" title={citation.title} onClick={() => openCitation(citation)}>
                                <small>[{citationIndex + 1}]</small><span>{citation.kind && <b>{citation.vendor?.toUpperCase()} · {citation.kind}</b>}{citation.title}</span>{citation.url ? <ExternalLink /> : <ChevronRight />}
                              </button>
                              {citation.url === undefined && citation.origin && <a className="web-original" href={citation.origin} target="_blank" rel="noreferrer">Mở trang chính hãng ↗</a>}
                              {citation.excerpt && <details><summary>{citation.url ? 'Xem ghi chú nguồn' : 'Xem đoạn trích'}</summary><p>{citation.excerpt}</p></details>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                  {asking && <div className="message assistant loading-message" role="status"><span><Sparkles /></span><p><LoaderCircle className="spin" /> {online && activeScope === 'library' ? 'Đang tra kho F và tìm thêm nguồn hãng nếu cần…' : 'Đang tra cứu và phân tích…'}</p></div>}
                  <div ref={chatEndRef} />
                </div>
              )}
            </ScrollArea>

            <form className="prompt-box" onSubmit={(event) => { event.preventDefault(); void askAi(prompt); }}>
              <Textarea ref={promptRef} value={prompt} onChange={(event) => setPrompt(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder={activeScope === 'page' ? 'Hỏi về trang đang mở…' : activeScope === 'package' ? 'Hỏi về gói đang mở…' : 'Hỏi trong toàn thư viện…'} aria-label="Câu hỏi cho AI" />
              <div><span>Shift + Enter để xuống dòng</span>{messages.length > 0 && <Button variant="ghost" type="button" size="sm" disabled={asking} onClick={() => { setMessages([]); promptRef.current?.focus(); }}>Hỏi mới</Button>}<Button type="submit" size="sm" aria-label="Gửi câu hỏi" disabled={!prompt.trim() || asking}><Send /> Gửi</Button></div>
            </form>
            <p className="ai-disclaimer">AI có thể sai. Luôn kiểm tra phần trích dẫn.</p>
          </aside>
        )}
      </div>

      {reportTarget && (
        <ReportDialog
          target={reportTarget}
          providerLabel={settings.provider === '9router' ? '9Router hoặc HH Tech nếu cần dự phòng' : AI_PRESETS[settings.provider].provider_name ?? settings.provider}
          baseUrl={apiBase()} open onOpenChange={(open) => { if (!open) setReportTarget(null); }}
          onGenerated={() => setDashboardRefresh((value) => value + 1)}
        />
      )}

      <Dialog open={sourceDialog} onOpenChange={setSourceDialog}>
        <DialogContent className="source-dialog">
          <DialogHeader><DialogTitle>Thêm nguồn tài liệu</DialogTitle><DialogDescription>Chọn vendor và nhập đường dẫn thư mục trên máy. DocAtlas chỉ đọc file, không di chuyển hay sửa nội dung gốc.</DialogDescription></DialogHeader>
          <form onSubmit={addSource} className="dialog-form">
            <label><span>Vendor</span><Select value={sourceVendor} onValueChange={(value) => { if (value) changeSourceVendor(value as SourceVendor); }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{documentVendors.map(({ id, name, reader, extension }) => <SelectItem key={id} value={id}>{name} · {reader} · {extension}</SelectItem>)}</SelectContent></Select></label>
            <label><span>Thư mục chứa file {getDocumentVendor(sourceVendor).extension}</span><Input value={sourcePath} onChange={(event) => setSourcePath(event.target.value)} placeholder={getDocumentVendor(sourceVendor).path} /></label>
            <div className="dialog-hint"><FolderOpen /><span>DocAtlas tự nhận tất cả file đúng định dạng trong thư mục và tiếp tục lập chỉ mục ở nền.</span></div>
            <DialogFooter><Button type="button" variant="outline" onClick={() => setSourceDialog(false)}>Hủy</Button><Button type="submit" disabled={busyAction || !sourcePath.trim()}>{busyAction && <LoaderCircle className="spin" />} Kết nối & quét</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={settingsDialog} onOpenChange={(open) => { if (!aiSettingsBusy) setSettingsDialog(open); }}>
        <DialogContent className="settings-dialog">
          <DialogHeader><DialogTitle>Kết nối AI</DialogTitle><DialogDescription>Chọn tuyến trả lời và kiểm tra từng kết nối.</DialogDescription></DialogHeader>
          <form onSubmit={saveAiSettings} className="dialog-form">
            <label htmlFor="ai-provider">
              <span>Tuyến trả lời</span>
              <Select disabled={aiSettingsBusy} value={draftPrimary} onValueChange={(value) => {
                if (!value) return;
                const provider = value as AiSettings['provider'];
                setDraftPrimary(provider);
                void changeAiProfile(provider);
              }}>
                <SelectTrigger id="ai-provider"><SelectValue>{draftPrimary === '9router' ? AUTO_ROUTE_LABEL : AI_PRESETS[draftPrimary].provider_name}</SelectValue></SelectTrigger>
                <SelectContent>
                  <SelectItem value="9router">{AUTO_ROUTE_LABEL}</SelectItem>
                  {Object.entries(AI_PRESETS).map(([provider, preset]) => (
                    provider !== '9router' && <SelectItem key={provider} value={provider}>{preset.provider_name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            {draftPrimary === '9router' && (
              <div className="route-options" role="group" aria-label="Kết nối cần chỉnh">
                <button type="button" aria-pressed={draftSettings.provider === '9router'} disabled={aiSettingsBusy} onClick={() => void changeAiProfile('9router')}><strong>9Router</strong><small>Tuyến chính</small></button>
                <button type="button" aria-pressed={draftSettings.provider === 'hhtech'} disabled={aiSettingsBusy} onClick={() => void changeAiProfile('hhtech')}><strong>HH Tech</strong><small>Dự phòng</small></button>
              </div>
            )}
            <label><span>Model</span><Input required disabled={aiSettingsBusy} value={draftSettings.model} onChange={(event) => { setConnectionResult(null); setDraftSettings((current) => ({ ...current, model: event.target.value })); }} /></label>
            <label><span>Địa chỉ API</span><Input required disabled={aiSettingsBusy} type="url" value={draftSettings.base_url} onChange={(event) => { setConnectionResult(null); setDraftSettings((current) => ({ ...current, base_url: event.target.value })); }} /></label>
            {draftSettings.provider !== 'ollama' && (
              <label><span>API key {draftSettings.api_key_available ? '· đã có khóa' : ''}</span><Input disabled={aiSettingsBusy} type="password" value={apiKey} onChange={(event) => { setConnectionResult(null); setApiKey(event.target.value); }} placeholder={draftSettings.api_key_available ? 'Để trống để giữ khóa hiện tại' : 'Dán API key tại đây'} autoComplete="off" /></label>
            )}
            <div className="credential-status">
              {draftSettings.requires_api_key && !draftSettings.api_key_available && !apiKey && <span className="disconnected"><AlertCircle /> Chưa có API key</span>}
              {draftSettings.credential_url && draftSettings.provider !== 'ollama' && <a href={draftSettings.credential_url} target="_blank" rel="noreferrer">{draftSettings.provider === '9router' ? 'Mở 9Router' : 'Xem cách lấy API key'} <ExternalLink /></a>}
            </div>
            {draftPrimary === '9router' && <p className="provider-note">Khi 9Router gặp lỗi hoặc không trả lời, DocAtlas gửi các đoạn trích liên quan sang HH Tech.</p>}
            {connectionResult && <div className={`connection-result ${connectionResult.ok ? 'success' : 'failure'}`} role="status">{connectionResult.ok ? <CircleCheck /> : <AlertCircle />}<span>{connectionResult.message}</span></div>}
            <DialogFooter>
              {draftSettings.api_key_stored && <Button type="button" variant="ghost" onClick={() => void clearAiCredential()} disabled={aiSettingsBusy}>Xóa khóa đã lưu</Button>}
              <Button type="button" variant="outline" onClick={() => void testAiConnection()} disabled={aiSettingsBusy}>{testingAi && <LoaderCircle className="spin" />} Kiểm tra</Button>
              <Button type="submit" disabled={aiSettingsBusy}>{busyAction && <LoaderCircle className="spin" />} Lưu cấu hình</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Bỏ gói khỏi danh mục?</AlertDialogTitle><AlertDialogDescription>“{deleteTarget?.title}” sẽ bị xóa khỏi chỉ mục DocAtlas. File gốc trên ổ đĩa không bị xóa và sẽ xuất hiện lại khi quét nguồn.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Hủy</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => void deletePackage()} disabled={busyAction}>Bỏ khỏi danh mục</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
