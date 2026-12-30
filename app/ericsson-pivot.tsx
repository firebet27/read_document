'use client';

import { useState } from 'react';
import { FileText, Table2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { CatalogProduct } from './vendor-catalog';

export type PivotScope = { product: string; section: string };
type Metric = 'total' | 'ai_read' | 'packages' | 'unread';
type Group = CatalogProduct['sections'][number];

const count = new Intl.NumberFormat('vi-VN');
const metricLabels = { total: 'Trang đã lập chỉ mục', ai_read: 'Trang đã dùng với AI', unread: 'Trang AI chưa dùng', packages: 'Số gói tài liệu' };

function cellValue(groups: Group[], metric: Metric) {
  if (metric === 'packages') return new Set(groups.flatMap((group) => group.packages.map((pkg) => pkg.id))).size;
  if (metric === 'unread') return groups.reduce((sum, group) => sum + group.total - group.ai_read, 0);
  return groups.reduce((total, group) => total + (group[metric] ?? 0), 0);
}

export function EricssonPivot({ products, scope, onScope, onBrowse, onAnalyze }: {
  products: CatalogProduct[];
  scope: PivotScope;
  onScope: (scope: PivotScope) => void;
  onBrowse: (scope: PivotScope) => void;
  onAnalyze: (section: string, label: string, product: string) => void;
}) {
  const [metric, setMetric] = useState<Metric>('total');
  const [transpose, setTranspose] = useState(false);
  const groups = new Map<string, { label: string; entries: Group[] }>();
  for (const product of products) {
    for (const section of product.sections) {
      const group = groups.get(section.id);
      if (group) group.entries.push(section);
      else groups.set(section.id, { label: section.label, entries: [section] });
    }
  }
  const all = products.flatMap((product) => product.sections);
  const families = [...products].sort((a, b) => cellValue(b.sections, metric) - cellValue(a.sections, metric)).map((product) => ({
    id: product.product, label: product.product, entries: product.sections,
  }));
  const topics = [...groups].map(([id, group]) => ({ id, ...group }))
    .sort((a, b) => cellValue(b.entries, metric) - cellValue(a.entries, metric));
  const rows = transpose ? topics : families;
  const columns = transpose ? families : topics;
  const activeProduct = products.find((product) => product.product === scope.product);
  const activeGroup = activeProduct?.sections.find((section) => section.id === scope.section);
  const groupLabel = groups.get(scope.section)?.label;

  const filtered = (activeProduct?.sections ?? all).filter((item) => !scope.section || item.id === scope.section);
  const selectedTotal = cellValue(filtered, 'total');
  const selectedRead = cellValue(filtered, 'ai_read');

  function pivotCell(product: string, section: string, entries: Group[], label: string, total = false) {
    const value = cellValue(entries, metric);
    const active = scope.product === product && scope.section === section;
    return entries.length ? (
      <button type="button" className={total ? 'pivot-total' : 'pivot-value'} aria-pressed={active}
        aria-label={label + ', ' + count.format(value) + ' ' + metricLabels[metric].toLowerCase()}
        onClick={() => onScope({ product, section })}>
        {count.format(value)}
      </button>
    ) : <span aria-label="Chưa có tài liệu">–</span>;
  }

  return (
    <section className="dashboard-panel ericsson-pivot" aria-labelledby="ericsson-pivot-title">
      <div className="pivot-heading">
        <div className="dashboard-panel-heading"><Table2 aria-hidden /><h2 id="ericsson-pivot-title">Pivot tài liệu Ericsson</h2></div>
        <div className="pivot-controls">
          <label>Chỉ số<select value={metric} onChange={(event) => setMetric(event.target.value as Metric)}>
            {Object.entries(metricLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
          <label>Hàng<select value={transpose ? 'section' : 'product'} onChange={(event) => setTranspose(event.target.value === 'section')}>
            <option value="product">Dòng sản phẩm</option><option value="section">Nhóm tài liệu</option>
          </select></label>
        </div>
      </div>
      {all.length ? <>
        <div className="pivot-scope" aria-live="polite">
          <p><strong>{[scope.product, groupLabel].filter(Boolean).join(' · ') || 'Toàn Ericsson'}</strong>
            <small>{count.format(cellValue(filtered, 'packages'))} gói · {count.format(selectedTotal)} trang · AI đã dùng {count.format(selectedRead)} trang</small>
          </p>
          <div className="pivot-actions">
            {(scope.product || scope.section) && <Button type="button" size="sm" variant="ghost" onClick={() => onScope({ product: '', section: '' })}>Bỏ lọc</Button>}
            <Button type="button" size="sm" variant="outline" onClick={() => document.getElementById('library-overview-title')?.scrollIntoView({ block: 'start' })}>Xem tổng quan</Button>
          </div>
        </div>
        <div className="pivot-scroll" tabIndex={0} role="region" aria-label="Bảng pivot có thể cuộn ngang">
          <table className="pivot-table" aria-label="Pivot tài liệu Ericsson">
            <thead><tr>
              <th scope="col">{transpose ? 'Nhóm tài liệu' : 'Dòng sản phẩm'}</th>
              <th scope="col">Tổng</th>
              {columns.map((column) => <th scope="col" key={column.id}>{column.label}</th>)}
            </tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <th scope="row">{row.label}</th>
                  <td>{pivotCell(transpose ? '' : row.id, transpose ? row.id : '', row.entries, row.label, true)}</td>
                  {columns.map((column) => {
                    const product = transpose ? column : row;
                    const section = transpose ? row : column;
                    return <td key={column.id}>{pivotCell(product.id, section.id, product.entries.filter((entry) => entry.id === section.id), product.label + ' · ' + section.label)}</td>;
                  })}
                </tr>
              ))}
            </tbody>
            <tfoot><tr>
              <th scope="row">Toàn Ericsson</th><td>{pivotCell('', '', all, 'Toàn Ericsson', true)}</td>
              {columns.map((column) => <td key={column.id}>{pivotCell(transpose ? column.id : '', transpose ? '' : column.id, column.entries, column.label, true)}</td>)}
            </tr></tfoot>
          </table>
        </div>
        <div className="pivot-scope">
          <p><strong>{[scope.product, groupLabel].filter(Boolean).join(' · ') || 'Toàn Ericsson'}</strong>
            <small>Chọn ô để đặt phạm vi phân tích bên dưới.</small>
          </p>
          <div className="pivot-actions">
            {activeProduct && <Button type="button" size="sm" variant="outline" onClick={() => onBrowse({ product: activeProduct.product, section: activeGroup?.id ?? '' })}>Mở chỉ mục</Button>}
            <Button type="button" size="sm" onClick={() => onAnalyze(scope.section, groupLabel ?? '', scope.product)}><FileText /> Phân tích phạm vi này</Button>
          </div>
        </div>
      </> : <p className="dashboard-empty">Chưa có tài liệu Ericsson đã lập chỉ mục.</p>}
    </section>
  );
}
