'use client';

import { useEffect, useState, type SubmitEvent } from 'react';
import { BookOpenText, ChevronLeft, ChevronRight, FileText, ListTree, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getDocumentVendor, type VendorFilter } from '@/lib/document-vendors';
import type { PageItem } from './page';
import type { ReportTarget } from './report-dialog';

export type CatalogProduct = {
  vendor: string;
  product: string;
  total: number;
  sections: {
    id: string;
    label: string;
    total: number;
    ai_read: number;
    readable: number;
    last_ai_read: string | null;
    packages: { id: number; title: string; version: string | null; total: number; ai_read: number }[];
  }[];
};

type CatalogPage = PageItem & { package_id: number; package_title: string; version: string | null; excerpt: string };
type CatalogResult = { total: number; items: CatalogPage[] };
type CatalogRequest = <T>(path: string, options?: RequestInit) => Promise<T>;

const count = new Intl.NumberFormat('vi-VN');
const pageSize = 16;
const productKey = (product: CatalogProduct) => JSON.stringify([product.vendor, product.product]);

export function VendorCatalog({ vendor, products, loading, failed, request, onPage, onReport, initialProduct, initialSection }: {
  vendor: VendorFilter;
  products: CatalogProduct[];
  loading: boolean;
  failed: boolean;
  request: CatalogRequest;
  onPage: (id: number, page: PageItem) => void;
  onReport: (target: ReportTarget) => void;
  initialProduct?: string;
  initialSection?: string;
}) {
  const visible = products.filter((item) => vendor === 'all' || item.vendor === vendor);
  const [selectedProduct, setSelectedProduct] = useState(initialProduct ? JSON.stringify([vendor, initialProduct]) : '');
  const product = visible.find((item) => productKey(item) === selectedProduct) ?? visible[0];
  return (
    <section className="dashboard-panel vendor-catalog" aria-labelledby="vendor-catalog-title">
      <div className="dashboard-panel-heading"><ListTree aria-hidden /><h2 id="vendor-catalog-title">Chỉ mục tài liệu</h2></div>
      {product ? (
        <>
          <label className="catalog-field">
            <span>Dòng sản phẩm</span>
            <select value={productKey(product)} onChange={(event) => setSelectedProduct(event.target.value)}>
              {visible.map((item) => (
                <option key={productKey(item)} value={productKey(item)}>
                  {vendor === 'all' && getDocumentVendor(item.vendor).name + ' · '}{item.product} · {count.format(item.total)} trang
                </option>
              ))}
            </select>
          </label>
          <ProductCatalog key={productKey(product)} product={product} initialSection={product.product === initialProduct ? initialSection : undefined} request={request} onPage={onPage} onReport={onReport} />
        </>
      ) : <p className="dashboard-empty" role="status">{failed ? 'Chưa tải được chỉ mục. DocAtlas sẽ thử lại.' : loading ? 'Đang tải chỉ mục…' : 'Chưa có tài liệu đã lập chỉ mục cho vendor này.'}</p>}
    </section>
  );
}

function ProductCatalog({ product, initialSection, request, onPage, onReport }: {
  product: CatalogProduct;
  initialSection?: string;
  request: CatalogRequest;
  onPage: (id: number, page: PageItem) => void;
  onReport: (target: ReportTarget) => void;
}) {
  const [selectedSection, setSelectedSection] = useState(initialSection ?? '');
  const section = product.sections.find((item) => item.id === selectedSection) ?? product.sections[0];
  return (
    <>
      <div className="catalog-sections" role="group" aria-label="Mục tài liệu">
        {product.sections.map((item) => (
          <button type="button" key={item.id} aria-pressed={item.id === section.id} onClick={() => setSelectedSection(item.id)}>
            <span>{item.label}</span><small>{count.format(item.total)}</small>
          </button>
        ))}
      </div>
      <SectionCatalog key={section.id} product={product} section={section} request={request} onPage={onPage} onReport={onReport} />
    </>
  );
}

function SectionCatalog({ product, section, request, onPage, onReport }: {
  product: CatalogProduct;
  section: CatalogProduct['sections'][number];
  request: CatalogRequest;
  onPage: (id: number, page: PageItem) => void;
  onReport: (target: ReportTarget) => void;
}) {
  const { vendor, product: name } = product;
  const [selectedPackage, setSelectedPackage] = useState('');
  const release = section.packages.find((item) => String(item.id) === selectedPackage);
  const packageId = release?.id;
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState<CatalogResult | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const totalInScope = release?.total ?? section.total;

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ vendor, product: name, section: section.id, q: query, offset: String(offset) });
    if (packageId !== undefined) params.set('package_id', String(packageId));
    setBusy(true);
    setError('');
    request<CatalogResult>('/api/catalog/pages?' + params, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        if (offset && offset >= data.total) setOffset(0);
        setResult(data);
      })
      .catch((problem) => { if (!controller.signal.aborted) setError(problem instanceof Error ? problem.message : 'Chưa tải được tài liệu.'); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [request, vendor, name, section.id, totalInScope, packageId, query, offset]);

  function search(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setQuery(input.trim());
    setOffset(0);
  }

  return (
    <div className="catalog-section">
      <div className="catalog-heading">
        <h3>{section.label}</h3>
        <Button size="sm" disabled={Boolean(query) && (busy || Boolean(error) || !result?.total)} onClick={() => onReport({
          title: [getDocumentVendor(vendor).name, name, section.label, release?.title, query && 'Từ khóa “' + query + '”'].filter(Boolean).join(' · '),
          catalog: { vendor, product: name, section: section.id, package_id: packageId, query },
        })}><FileText /> Tạo báo cáo AI</Button>
      </div>
      <div className="catalog-controls">
        <label className="catalog-field">
          <span>Bản phát hành hoặc gói</span>
          <select value={release ? String(release.id) : ''} onChange={(event) => { setSelectedPackage(event.target.value); setOffset(0); }}>
            <option value="">Tất cả gói trong mục · {count.format(section.total)} trang</option>
            {section.packages.map((item) => <option key={item.id} value={item.id}>{item.title} · {count.format(item.total)} trang</option>)}
          </select>
        </label>
        <form className="catalog-search" onSubmit={search}>
          <label className="catalog-field">
            <span>Tìm trong mục</span>
            <input type="search" value={input} maxLength={300} placeholder="Tên tính năng, mã tài liệu…" onChange={(event) => setInput(event.target.value)} />
          </label>
          <Button aria-label="Tìm trong mục" size="icon" variant="outline" type="submit"><Search /></Button>
        </form>
      </div>
      {busy ? <p className="dashboard-empty" role="status">Đang tải trang tài liệu…</p>
        : error ? <p className="dashboard-error" role="alert">{error}</p>
        : result && (result.items.length ? (
          <>
            <ul className="catalog-pages">
              {result.items.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => onPage(item.package_id, item)}>
                    <BookOpenText aria-hidden />
                    <span><strong>{item.title}</strong><small>{[item.package_title, item.docno, item.revision && 'Bản ' + item.revision].filter(Boolean).join(' · ')}</small>
                      {item.excerpt && <span className="catalog-excerpt">{item.excerpt}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <nav className="catalog-pagination" aria-label="Phân trang chỉ mục">
              <span role="status">{count.format(offset + 1)}–{count.format(offset + result.items.length)} / {count.format(result.total)} trang</span>
              <Button aria-label="Trang trước" size="icon" variant="outline" disabled={!offset} onClick={() => setOffset(offset - pageSize)}><ChevronLeft /></Button>
              <Button aria-label="Trang tiếp theo" size="icon" variant="outline" disabled={offset + pageSize >= result.total} onClick={() => setOffset(offset + pageSize)}><ChevronRight /></Button>
            </nav>
          </>
        ) : <p className="dashboard-empty" role="status">Chưa có trang khớp trong phạm vi này.</p>)}
    </div>
  );
}
