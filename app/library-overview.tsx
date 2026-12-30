'use client';

import { BookOpenText, ChartBar, FileText } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { documentVendors, getDocumentVendor, type VendorFilter } from '@/lib/document-vendors';
import type { CatalogProduct } from './vendor-catalog';
import type { PackageItem, PageItem } from './page';
import type { Report } from './report-dialog';
import type { PivotScope } from './ericsson-pivot';

type Coverage = { pages: number; readable: number; ai_read: number; last_ai_read: string | null };
export type DashboardCoverage = Record<string, Coverage>;
export type DashboardAnalysis = { analyzed_at: string; report: Report };
export type DashboardSample = {
  vendor: string;
  package_id: number;
  page: PageItem;
  label: string;
  topic: string;
};

const count = new Intl.NumberFormat('vi-VN');
const percent = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 1 });
const date = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });
const empty: Coverage = { pages: 0, readable: 0, ai_read: 0, last_ai_read: null };

export function LibraryOverview({ vendor, packages, catalog, coverage, samples, analysisRevision, request, onVendor, onPage, onAnalyze, scope, onSection }: {
  vendor: VendorFilter;
  packages: PackageItem[];
  catalog: CatalogProduct[];
  coverage: DashboardCoverage;
  samples: DashboardSample[];
  analysisRevision: number;
  request: <T>(path: string, options?: RequestInit) => Promise<T>;
  onVendor: (vendor: VendorFilter) => void;
  onPage: (id: number, page: PageItem) => void;
  onAnalyze: (section: string, label: string, product: string) => void;
  scope?: PivotScope;
  onSection?: (section: string) => void;
}) {
  const [selection, setSelection] = useState({ vendor, section: '' });
  const [savedAnalysis, setSavedAnalysis] = useState<{ key: string; value: DashboardAnalysis | null; failed: boolean }>();
  const visible = documentVendors.filter((item) => vendor === 'all' || item.id === vendor);
  const activeProduct = scope?.product ?? '';
  const families = catalog.filter((item) => (vendor === 'all' || item.vendor === vendor) && (!activeProduct || item.product === activeProduct));
  const options = new Map<string, string>();
  for (const family of families) {
    for (const section of family.sections) options.set(section.id, section.label);
  }
  const requested = scope?.section ?? (vendor === selection.vendor ? selection.section : '');
  const activeSection = options.has(requested) ? requested : '';
  const filterLabel = [activeProduct, options.get(activeSection)].filter(Boolean).join(' · ');
  const groups = families.map((family) => ({
    ...family, sections: family.sections.filter((section) => !activeSection || section.id === activeSection),
  })).filter((family) => family.sections.length);
  const sections = new Map<string, { label: string; total: number }>();
  for (const product of groups) {
    for (const section of product.sections) {
      const existing = sections.get(section.id);
      sections.set(section.id, { label: section.label, total: (existing?.total ?? 0) + section.total });
    }
  }
  const categories = [...sections.entries()].sort((a, b) => b[1].total - a[1].total);
  const rows = visible.map((item) => {
    if (!filterLabel) return {
      ...item, ...(coverage[item.id] ?? empty),
      packages: packages.filter((pkg) => pkg.vendor_slug === item.id && pkg.status === 'ready').length,
    };
    const matches = groups.filter((group) => group.vendor === item.id).flatMap((group) => group.sections);
    const counts = { ...empty };
    for (const section of matches) {
      counts.pages += section.total;
      counts.readable += section.readable ?? section.total;
      counts.ai_read += section.ai_read;
      if ((section.last_ai_read ?? '') > (counts.last_ai_read ?? '')) counts.last_ai_read = section.last_ai_read;
    }
    return { ...item, ...counts, packages: new Set(matches.flatMap((section) => section.packages.map((pkg) => pkg.id))).size };
  }).filter((row) => !filterLabel || row.pages).sort((a, b) => b.readable - a.readable);
  const total = rows.reduce((sum, item) => sum + item.readable, 0);
  const reviewed = rows.reduce((sum, item) => sum + item.ai_read, 0);
  const lastRead = rows.map((item) => item.last_ai_read ?? '').sort().pop();
  const analysisKey = JSON.stringify([vendor, activeSection, activeProduct, analysisRevision]);
  const loaded = savedAnalysis?.key === analysisKey ? savedAnalysis : undefined;
  const analysis = loaded?.value;
  const analysisError = loaded?.failed;
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ vendor, section: activeSection, product: activeProduct });
    request<DashboardAnalysis | null>('/api/dashboard/analysis?' + params, { signal: controller.signal })
      .then((value) => { if (!controller.signal.aborted) setSavedAnalysis({ key: analysisKey, value, failed: false }); })
      .catch(() => { if (!controller.signal.aborted) setSavedAnalysis({ key: analysisKey, value: null, failed: true }); });
    return () => controller.abort();
  }, [vendor, activeSection, activeProduct, request, analysisKey]);
  const largest = categories[0]?.[1].total ?? 0;
  const bars = activeSection ? groups.map((group) => ({
    label: (vendor === 'all' ? getDocumentVendor(group.vendor).name + ' · ' : '') + group.product,
    total: group.sections[0].total,
  })).sort((a, b) => b.total - a.total) : categories.map(([, item]) => item);
  const picks = filterLabel ? [] : vendor === 'all'
    ? rows.flatMap((row) => samples.find((sample) => sample.vendor === row.id) ?? [])
    : samples.filter((sample) => sample.vendor === vendor).slice(0, 4);
  const emptyVendors = rows.filter((item) => item.readable === 0);
  const dominant = rows.filter((item) => item.readable > 0).slice(0, 2);
  const dominantShare = total ? dominant.reduce((sum, item) => sum + item.readable, 0) / total : 0;
  const unknown = sections.get('reference')?.total ?? 0;
  const classifiedPages = categories.reduce((sum, [, item]) => sum + item.total, 0);

  return (
    <section className="library-overview" aria-labelledby="library-overview-title">
      <header className="overview-heading">
        <div>
          <div className="dashboard-panel-heading"><ChartBar aria-hidden /><h2 id="library-overview-title">Tổng quan dữ liệu</h2></div>
          {filterLabel && <p className="overview-active-scope">{filterLabel}</p>}
          <p>Mỗi trang được tính một lần, kể cả khi AI đã dùng nhiều lần.</p>
        </div>
        <div className="overview-analysis-controls">
          <label>Nhóm tài liệu
            <select value={activeSection} onChange={(event) => onSection ? onSection(event.target.value) : setSelection({ vendor, section: event.target.value })}>
              <option value="">Tất cả nhóm</option>
              {[...options].map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <Button type="button" onClick={() => onAnalyze(activeSection, sections.get(activeSection)?.label ?? '', activeProduct)} disabled={!total}><FileText /> Phân tích bằng AI</Button>
        </div>
      </header>

      <div className="overview-metrics" aria-label="Độ phủ dữ liệu">
        <div><span>Trang có văn bản</span><strong>{count.format(total)}</strong></div>
        <div><span>Trang đã dùng với AI</span><strong>{count.format(reviewed)}</strong><small>{total ? percent.format(reviewed / total) : '0%'} số trang có văn bản</small></div>
        <div><span>Dòng sản phẩm</span><strong>{count.format(groups.length)}</strong><small>{count.format(categories.length)} nhóm nội dung</small></div>
      </div>

      {reviewed > 0 && <ReadHistory key={analysisKey} vendor={vendor} product={activeProduct} section={activeSection}
        total={reviewed} lastRead={lastRead} request={request} onPage={onPage} />}

      <div className="overview-grid">
        <section className="dashboard-panel" aria-labelledby="overview-vendors-title">
          <div className="dashboard-panel-heading"><h3 id="overview-vendors-title">{filterLabel ? 'Độ phủ trong phạm vi đã chọn' : vendor === 'all' ? 'Độ phủ theo kho' : 'Độ phủ của kho'}</h3></div>
          <div className="overview-table-scroll">
            <table className="overview-table">
              <thead><tr><th scope="col">Kho</th><th scope="col">Gói</th><th scope="col">Có văn bản</th><th scope="col">Đã dùng với AI</th></tr></thead>
              <tbody>
                {rows.map((item) => (
                  <tr key={item.id}>
                    <th scope="row">{vendor === 'all' ? <button type="button" onClick={() => onVendor(item.id)}>{item.name}</button> : item.name}</th>
                    <td>{count.format(item.packages)}</td>
                    <td>{count.format(item.readable)}{item.pages > item.readable && <small>{count.format(item.pages - item.readable)} trang chưa có chữ</small>}</td>
                    <td>{count.format(item.ai_read)}{item.last_ai_read && <small>{date.format(new Date(item.last_ai_read))}</small>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="dashboard-panel" aria-labelledby="overview-categories-title">
          <div className="dashboard-panel-heading"><h3 id="overview-categories-title">{activeSection ? 'Số trang theo dòng sản phẩm' : 'Nhóm nội dung lớn nhất'}</h3></div>
          {largest ? (
            <ul className="overview-bars">
              {bars.slice(0, 5).map((item) => (
                <li key={item.label}>
                  <div><span>{item.label}</span><strong>{count.format(item.total)}</strong></div>
                  <div className="overview-bar-track" aria-hidden><span style={{ width: (item.total / bars[0].total * 100) + '%' }} /></div>
                </li>
              ))}
            </ul>
          ) : <p className="dashboard-empty">Chưa có nhóm nội dung trong kho.</p>}
        </section>
      </div>

      <section className="dashboard-panel overview-findings" aria-labelledby="overview-findings-title">
        <div className="dashboard-panel-heading"><h3 id="overview-findings-title">Nhận định từ chỉ mục</h3></div>
        <ul>
          {dominant.length > 1 && <li><strong>{dominant.map((item) => item.name).join(' và ')}</strong> chiếm {percent.format(dominantShare)} số trang có văn bản.</li>}
          {activeSection && bars.length > 0 && <li><strong>{bars[0].label}</strong> có {count.format(bars[0].total)} trang thuộc nhóm {options.get(activeSection)}.</li>}
          {total > reviewed && <li>{count.format(total - reviewed)} trang có văn bản chưa được ghi nhận trong lượt AI thành công.</li>}
          {!activeSection && largest > 0 && <li><strong>{categories[0][1].label}</strong> có nhiều trang nhất trong phạm vi này, với {count.format(largest)} trang.</li>}
          {unknown > 0 && <li>{count.format(unknown)} trang ({percent.format(unknown / classifiedPages)}) thuộc nhóm tham chiếu chung.</li>}
          {emptyVendors.length > 0 && <li>{emptyVendors.map((item) => item.name).join(', ')} chưa có văn bản để AI truy xuất.</li>}
        </ul>
      </section>

      <section className="dashboard-panel overview-analysis" aria-labelledby="overview-analysis-title">
        <div className="dashboard-panel-heading"><h3 id="overview-analysis-title">Phát hiện chính</h3></div>
        {filterLabel && <p className="overview-active-scope">{filterLabel}</p>}
        {analysisError ? <p className="dashboard-empty" role="alert">Chưa tải được phân tích đã lưu.</p> :
          analysis === undefined ? <p className="dashboard-empty" role="status">Đang tải phân tích đã lưu…</p> :
          analysis === null ? <p className="dashboard-empty">Chưa có phân tích trong phạm vi này.</p> : (
          <>
          <p className="dashboard-empty">{analysis.report.document_label} · {date.format(new Date(analysis.analyzed_at))}</p>
          {analysis.report.sections.map((group, index) => (
            <section key={index} className="analysis-findings">
              <h4>{group.heading}</h4>
              <ul>
                {group.items.map((item, index) => (
                  <li key={index}>
                    {item.text}{item.sources.map((number) => {
                      const source = analysis.report.sources[number - 1];
                      return <a key={number} href={source.href} target="_blank" rel="noreferrer" title={source.label}>[{number}]</a>;
                    })}
                    {!!item.evidence?.length && <details className="report-evidence">
                      <summary>Đối chiếu đoạn gốc</summary>
                      {item.evidence.map(({ source, quote }, index) => (
                        <blockquote key={index}><a href={analysis.report.sources[source - 1].href} target="_blank" rel="noreferrer">[{source}]</a> {quote}</blockquote>
                      ))}
                    </details>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {analysis.report.input_sources ? (
            <details className="overview-input-sources" open>
              <summary>Nguồn đã đưa vào AI ({analysis.report.input_sources.length})</summary>
              <ol>
                {analysis.report.input_sources.map((source) => (
                  <li key={source.href}>
                    <a href={source.href} target="_blank" rel="noreferrer">{source.title}</a>
                    <small>{getDocumentVendor(source.vendor).name} · {source.group} · {source.package}{source.version && ' · ' + source.version}</small>
                    <small>{source.citation ? 'Có trích dẫn [' + source.citation + ']' : 'Đã đọc, chưa được trích dẫn'}</small>
                    <details className="report-evidence"><summary>Đoạn văn AI đã nhận</summary><blockquote>{source.excerpt}</blockquote></details>
                  </li>
                ))}
              </ol>
            </details>
          ) : <p className="dashboard-empty">Lượt phân tích cũ lưu các nguồn được trích dẫn. Chạy phân tích mới để xem toàn bộ nguồn đầu vào.</p>}
          </>
        )}
      </section>

      {picks.length > 0 && (
        <section className="overview-samples" aria-labelledby="overview-samples-title">
          <h3 id="overview-samples-title">Tài liệu tiêu biểu để tra cứu</h3>
          <ul>
            {picks.map((sample) => (
              <li key={sample.page.id}>
                <button type="button" onClick={() => onPage(sample.package_id, sample.page)}>
                  <BookOpenText aria-hidden />
                  <span><small>{getDocumentVendor(sample.vendor).name}</small><strong>{sample.topic}</strong><span>{sample.label}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}

type ReadPage = PageItem & {
  package_id: number; package_title: string; product: string; vendor: string; last_read_at: string;
};

function ReadHistory({ vendor, product, section, total, lastRead, request, onPage }: {
  vendor: VendorFilter; product: string; section: string; total: number; lastRead?: string;
  request: <T>(path: string, options?: RequestInit) => Promise<T>;
  onPage: (id: number, page: PageItem) => void;
}) {
  const [open, setOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  const [pages, setPages] = useState<ReadPage[] | null>(null);
  const [error, setError] = useState(false);
  const start = Math.min(offset, Math.floor((total - 1) / 10) * 10);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ vendor, product, section, offset: String(start) });
    setPages(null);
    setError(false);
    request<ReadPage[]>('/api/dashboard/reads?' + params, { signal: controller.signal })
      .then((items) => { if (!controller.signal.aborted) setPages(items); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [vendor, product, section, request, open, start, total, lastRead]);
  return (
    <details className="dashboard-panel read-history" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Xem {count.format(total)} trang AI đã dùng</summary>
      <p className="dashboard-note">Xếp theo lần dùng gần nhất trong trò chuyện hoặc báo cáo. AI có thể chỉ nhận một đoạn của trang.</p>
      {error ? <p role="alert">Chưa tải được lịch sử. Đóng và mở lại để thử lại.</p> :
        !pages ? <p role="status">Đang tải lịch sử…</p> : <>
          <ul>{pages.map((page) => (
            <li key={page.id}><button type="button" onClick={() => onPage(page.package_id, page)}>
              <strong>{page.title}</strong>
              <small>{page.vendor} · {page.product} · {page.package_title} · {date.format(new Date(page.last_read_at))}</small>
            </button></li>
          ))}</ul>
          {total > 10 && <div className="read-paging">
            <Button size="sm" variant="outline" disabled={!start} onClick={() => setOffset(start - 10)}>Trước</Button>
            <span>{start + 1}–{start + pages.length} / {count.format(total)}</span>
            <Button size="sm" variant="outline" disabled={start + 10 >= total} onClick={() => setOffset(start + 10)}>Sau</Button>
          </div>}
        </>}
    </details>
  );
}
