'use client';

import { useState } from 'react';
import { AlertCircle, BookOpenText, Database, FolderOpen, Plus, RefreshCw, Server } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getDocumentVendor, vendorFilters, type VendorFilter } from '@/lib/document-vendors';
import type { LibraryStatus, PackageItem, PageItem, SourceItem } from './page';
import { HuaweiSupport, HuaweiTopics } from './huawei-support';
import { VendorCatalog, type CatalogProduct } from './vendor-catalog';
import type { ReportTarget } from './report-dialog';
import { LibraryOverview, type DashboardCoverage, type DashboardSample } from './library-overview';
import { EricssonPivot, type PivotScope } from './ericsson-pivot';

const dashboardTabs = [...vendorFilters.filter((item) => item.id !== 'all'), { id: 'all', name: 'Tổng hợp' }] as const;

export type DashboardDetails = {
  catalog: CatalogProduct[];
  coverage: DashboardCoverage;
  sample_pages: DashboardSample[];
  highlights: {
    vendor_slug: string;
    topic: string;
    summary: string;
    package_id: number;
    package_title: string;
    release: string;
    introduced: string;
    page: PageItem;
  }[];
  import_issues: { name: string; message: string }[];
  scan_interval: number;
  onedrive?: { finished: string; added: number; existing: number; excluded: number; errors: number; waiting: number; last_added: string | null } | null;
};

type Props = {
  packages: PackageItem[];
  sources: SourceItem[];
  status: LibraryStatus | null;
  details: DashboardDetails | null;
  detailsError: boolean;
  vendor: VendorFilter;
  pivotScope: PivotScope;
  onPivotScope: (value: PivotScope) => void;
  onVendorChange: (vendor: VendorFilter) => void;
  busy: boolean;
  onScan: () => void;
  onAddSource: () => void;
  onLibrary: (product?: string) => void;
  onPackage: (id: number) => void;
  onPage: (id: number, page: PageItem) => void;
  onConfiguration: () => void;
  onReport: (target: ReportTarget) => void;
  request: <T>(path: string, options?: RequestInit) => Promise<T>;
  analysisRevision: number;
};

const count = new Intl.NumberFormat('vi-VN');
const date = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });
const labels = { ready: 'Sẵn sàng', indexing: 'Đang đọc', queued: 'Đang chờ', error: 'Có lỗi' } as const;

export function LibraryDashboard({
  packages, sources, status, details, detailsError, busy, vendor, onVendorChange, pivotScope, onPivotScope,
  onScan, onAddSource, onLibrary, onPackage, onPage, onConfiguration, request, onReport, analysisRevision,
}: Props) {
  const [catalogSelection, setCatalogSelection] = useState({ product: '', section: '', revision: 0 });
  const ericssonProducts = details?.catalog.filter((item) => item.vendor === 'ericsson') ?? [];
  const scope = ericssonProducts.some((item) => (!pivotScope.product || item.product === pivotScope.product)
    && (!pivotScope.section || item.sections.some((group) => group.id === pivotScope.section))) ? pivotScope : { product: '', section: '' };
  const aiPages = Object.entries(details?.coverage ?? {}).reduce((sum, [slug, counts]) =>
    sum + (vendor === 'all' || vendor === slug ? counts.ai_read : 0), 0);
  const visiblePackages = packages.filter((item) => vendor === 'all' || item.vendor_slug === vendor);
  const visibleSources = sources.filter((item) => vendor === 'all' || item.vendor_slug === vendor);
  const errored = visiblePackages.filter((item) => item.status === 'error');
  const pending = visiblePackages.filter((item) => item.status === 'indexing' || item.status === 'queued');
  const recent = [...visiblePackages].sort((a, b) => b.modified_at - a.modified_at || b.id - a.id).slice(0, 6);
  const products = [...new Set(visiblePackages.map((item) => item.product))];
  const ready = visiblePackages.filter((item) => item.status === 'ready').length;
  const indexed = visiblePackages.reduce((total, item) => total + item.indexed_count, 0);
  const importIssues = vendor === 'all' || vendor === 'ericsson' ? details?.import_issues ?? [] : [];
  const highlights = details?.highlights.filter((item) => vendor === 'all' || item.vendor_slug === vendor) ?? [];
  function openAnalysis(section: string, label: string, product: string) {
    onReport({
      title: ['Phân tích tài liệu', vendor === 'all' ? 'Toàn thư viện' : getDocumentVendor(vendor).name, product, label].filter(Boolean).join(' · '),
      overview: { vendor, section, product },
    });
  }

  return (
    <section className="atlas-dashboard" aria-labelledby="dashboard-title">
      <header className="dashboard-heading">
        <div>
          <h1 id="dashboard-title">{vendor === 'all' ? 'Dashboard thư viện' : 'Dashboard ' + getDocumentVendor(vendor).name}</h1>
          {vendor !== 'all' && <p>{getDocumentVendor(vendor).reader} · {getDocumentVendor(vendor).extension}</p>}
        </div>
        <div className="dashboard-actions">
          <Button variant="outline" disabled={!visibleSources.length || busy} onClick={onScan}><RefreshCw className={busy ? 'spin' : ''} /> {vendor === 'all' ? 'Quét lại tất cả' : 'Quét lại nguồn'}</Button>
          <Button onClick={onAddSource}><Plus /> Thêm nguồn</Button>
        </div>
      </header>

      <div className="dashboard-vendor-tabs" role="tablist" aria-label="Kho tài liệu" onKeyDown={(event) => {
        const index = dashboardTabs.findIndex(({ id }) => id === vendor);
        const destination = { ArrowLeft: (index + dashboardTabs.length - 1) % dashboardTabs.length,
          ArrowRight: (index + 1) % dashboardTabs.length, Home: 0, End: dashboardTabs.length - 1 }[event.key];
        if (destination === undefined) return;
        event.preventDefault();
        onVendorChange(dashboardTabs[destination].id);
        event.currentTarget.querySelectorAll('button')[destination]?.focus();
      }}>
        {dashboardTabs.map(({ id, name }) => (
          <button type="button" role="tab" id={'dashboard-vendor-' + id} key={id} aria-selected={id === vendor}
            aria-controls="dashboard-vendor-panel" tabIndex={id === vendor ? 0 : -1}
            onClick={() => onVendorChange(id)}>{name}</button>
        ))}
      </div>

      <div role="tabpanel" id="dashboard-vendor-panel" aria-labelledby={'dashboard-vendor-' + vendor}>
      <dl className="dashboard-metrics">
        <div><dt>Gói sẵn sàng</dt><dd>{status ? count.format(ready) + ' / ' + count.format(visiblePackages.length) : '—'}</dd></div>
        <div><dt>{vendor === 'mentor' ? 'Trang và chủ đề' : 'Trang trong chỉ mục'}</dt><dd>{status ? count.format(indexed) : '—'}</dd></div>
        <div><dt>Trang đã dùng với AI</dt><dd>{details ? count.format(aiPages) : '—'}</dd></div>
        <div><dt>Chờ hoặc đang đọc</dt><dd>{status ? count.format(pending.length) : '—'}</dd></div>
      </dl>

      {details?.onedrive && vendor === 'all' && (
        <section className="dashboard-panel mb-4" aria-label="Đồng bộ OneDrive">
          <div className="dashboard-panel-heading"><RefreshCw aria-hidden /><h2>OneDrive → Thư viện trên ổ F</h2></div>
          <p className="dashboard-note">Lần quét gần nhất {new Date(details.onedrive.finished).toLocaleString('vi-VN')} · Thêm {details.onedrive.added} · Đã có {details.onedrive.existing} · Bỏ qua {details.onedrive.excluded} · Đang chờ {details.onedrive.waiting} · Lỗi {details.onedrive.errors}</p>
          {details.onedrive.last_added && <p className="dashboard-note">Lần thêm tài liệu gần nhất {new Date(details.onedrive.last_added).toLocaleString('vi-VN')}</p>}
          <p className="dashboard-note">Đồng bộ một chiều. Các tệp có cùng nội dung chỉ được lưu một lần. Xóa trên OneDrive vẫn giữ bản trên ổ F.</p>
        </section>
      )}

      {vendor !== 'all' && vendor !== 'ericsson' && products.length > 0 && (
        <nav className="subject-links" aria-label="Duyệt theo chủ đề">
          {products.map((product) => <button type="button" key={product} onClick={() => onLibrary(product)}>
            <FolderOpen aria-hidden />{product}<span>{visiblePackages.filter((item) => item.product === product).length}</span>
          </button>)}
        </nav>
      )}

      {vendor === 'ericsson' && details && <EricssonPivot
        products={ericssonProducts} scope={scope} onScope={onPivotScope} onAnalyze={openAnalysis}
        onBrowse={(scope) => {
          setCatalogSelection((current) => ({ ...scope, revision: current.revision + 1 }));
          document.getElementById('vendor-catalog-title')?.scrollIntoView({ block: 'start' });
        }}
      />}

      {details && <LibraryOverview
        vendor={vendor} packages={packages} catalog={details.catalog} coverage={details.coverage ?? {}}
        samples={details.sample_pages ?? []} onVendor={onVendorChange} onPage={onPage}
        request={request} analysisRevision={analysisRevision}
        scope={vendor === 'ericsson' ? scope : undefined}
        onSection={vendor === 'ericsson' ? (section) => onPivotScope({ ...scope, section }) : undefined}
        onAnalyze={openAnalysis}
      />}

      {(vendor === 'all' || vendor === 'ericsson') && (
        <section className="dashboard-panel dashboard-config-callout">
          <div>
            <div className="dashboard-panel-heading"><Server aria-hidden /><h2>Quản trị cấu hình Ericsson</h2></div>
            <p>Trạm, cell, license và phần cứng theo dữ liệu trên máy.</p>
          </div>
          <Button type="button" variant="outline" onClick={onConfiguration}>Xem cấu hình</Button>
        </section>
      )}

      {vendor === 'huawei' && <HuaweiSupport />}
      <div className="dashboard-grid">
        <section className="dashboard-panel">
          <div className="dashboard-panel-heading"><Database aria-hidden /><h2>Nguồn tài liệu</h2></div>
          <ul className="dashboard-sources">
            {visibleSources.map((source) => (
              <li key={source.id}>
                <FolderOpen aria-hidden />
                <div><strong>{source.vendor}</strong><code>{source.path}</code></div>
                <span>{count.format(source.package_count)} gói</span>
              </li>
            ))}
          </ul>
          {!visibleSources.length && <p className="dashboard-empty">{status ? 'Chưa có nguồn tài liệu.' : 'Đang tải nguồn tài liệu…'}</p>}
          {vendor === 'ericsson' && products.length > 0 && (
            <dl className="dashboard-product-list">
              {products.map((product) => <div key={product}><dt><button type="button" onClick={() => onLibrary(product)}>{product}</button></dt><dd>{visiblePackages.filter((item) => item.product === product).length} gói</dd></div>)}
            </dl>
          )}
          {details && (vendor === 'all' || vendor === 'ericsson') && <p className="dashboard-note">Đặt tệp <code>.elxl</code> ở thư mục gốc <code>F:\Alex</code>. App kiểm tra mỗi {details.scan_interval} giây và xếp tệp khi dung lượng, thời điểm sửa đã ổn định.</p>}
        </section>

        <section className="dashboard-panel">
          <div className="dashboard-panel-heading"><BookOpenText aria-hidden /><h2>Tệp sửa đổi gần đây</h2></div>
          {recent.length ? (
            <ul className="dashboard-recent">
              {recent.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => onPackage(item.id)} title={item.filename}>
                    <strong>{item.title}</strong>
                    <small>{item.vendor} · {item.product}{item.modified_at > 0 && ' · ' + date.format(item.modified_at * 1000)}</small>
                  </button>
                  <span className={item.status === 'error' ? 'dashboard-error' : 'dashboard-status'}>{labels[item.status]}</span>
                </li>
              ))}
            </ul>
          ) : <p className="dashboard-empty">{status ? 'Chưa có gói tài liệu.' : 'Đang tải danh sách…'}</p>}
          <Button variant="outline" size="sm" onClick={() => onLibrary()}>Mở thư viện</Button>
        </section>
      </div>

      <VendorCatalog
        key={vendor + ':' + catalogSelection.revision} vendor={vendor} products={details?.catalog ?? []} loading={!details} failed={detailsError}
        initialProduct={vendor === 'ericsson' ? catalogSelection.product : undefined}
        initialSection={vendor === 'ericsson' ? catalogSelection.section : undefined}
        request={request} onPage={onPage} onReport={onReport}
      />

      {(errored.length > 0 || importIssues.length > 0 || pending.length > 0) && (
        <section className="dashboard-panel dashboard-queue">
          <div className="dashboard-panel-heading"><AlertCircle aria-hidden /><h2>Tiến độ và tệp cần kiểm tra</h2></div>
          <ul>
            {pending.map((item) => (
              <li key={item.id}><strong>{item.title}</strong><span>{labels[item.status]}{item.entry_count > 0 && ' · ' + count.format(item.indexed_count) + '/' + count.format(item.entry_count) + ' mục'}</span></li>
            ))}
            {errored.map((item) => <li key={item.id}><strong>{item.title}</strong><span className="dashboard-error">{item.error || labels.error}</span></li>)}
            {importIssues.map((issue) => <li key={issue.name}><strong>{issue.name}</strong><span className="dashboard-error">{issue.message}</span></li>)}
          </ul>
        </section>
      )}

      {vendor === 'huawei' ? <HuaweiTopics /> : !['ranplan', 'cellplanning', 'nokia', 'telecom'].includes(vendor) && <section className="dashboard-technology">
        <h2>{vendor === 'mentor' ? 'Đào tạo và quản trị Mentor' : 'Công nghệ và chủ đề nổi bật'}</h2>
        <p>{vendor === 'mentor' ? 'Mở hướng dẫn gốc để xem quy trình quản trị và phân tích.' : 'Mở nguồn để xem chi tiết và phiên bản tài liệu.'}</p>
        {highlights.length ? (
          <div className="dashboard-tech-grid">
            {highlights.map((item) => (
              <article className="dashboard-panel dashboard-topic" key={item.page.id}>
                <span className="dashboard-topic-label">{vendor === 'all' && getDocumentVendor(item.vendor_slug).name + ' · '}{item.topic}</span>
                <h3>{item.page.title}</h3>
                <p>{item.summary}</p>
                <small>{item.release ? 'Thư viện ' + item.release : item.package_title}{item.introduced && ' · Giới thiệu ' + item.introduced}</small>
                <Button size="sm" variant="outline" onClick={() => onPage(item.package_id, item.page)}>
                  <BookOpenText /> Đọc nguồn
                </Button>
              </article>
            ))}
          </div>
        ) : (
          <p className="dashboard-empty" role="status">
            {detailsError ? 'Chưa tải được các tài liệu nổi bật. DocAtlas sẽ thử lại.' : details ? 'Chưa có chủ đề nổi bật đã lập chỉ mục trong phạm vi này.' : 'Đang đối chiếu tài liệu trong thư viện…'}
          </p>
        )}
      </section>}
      </div>
    </section>
  );
}
