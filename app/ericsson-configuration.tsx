'use client';

import { useEffect, useState } from 'react';
import { ExternalLink, RefreshCw, Server } from 'lucide-react';
import { Button } from '@/components/ui/button';

const sections = [
  { id: 'toan-canh', name: 'Toàn cảnh' },
  { id: 'pivot', name: 'Pivot & biểu đồ' },
  { id: 'license', name: 'License' },
  { id: 'canh-bao', name: 'Cảnh báo' },
  { id: 'hardware', name: 'Hardware' },
  { id: 'doi-soat', name: 'Đối soát' },
] as const;

const count = new Intl.NumberFormat('vi-VN');

type Overview = {
  url?: string;
  date?: string;
  figures?: [string, number, string][];
  provinces?: { name: string; region: string; sites: number; cells: number; license: number; unlock: number }[];
};

type ExportStatus = {
  overview?: Overview;
  state: 'ready' | 'online-only' | 'unreadable' | 'missing';
  generated_at: string | null;
  datasets: { label: string; rows: number }[];
};

export function EricssonConfiguration({ endpoint }: { endpoint: string }) {
  const [region, setRegion] = useState('all');
  const [sort, setSort] = useState<'sites' | 'cells' | 'license' | 'unlock'>('sites');
  const [fresh, setFresh] = useState<ExportStatus | null>(null);
  const [check, setCheck] = useState(0);
  const [failed, setFailed] = useState(false);
  const { figures = [], provinces = [], url: originalPage, date } = fresh?.overview ?? {};
  const shown = provinces.filter((row) => region === 'all' || row.region === region)
    .sort((a, b) => b[sort] - a[sort]);

  useEffect(() => {
    const request = new AbortController();
    const load = async () => {
      try {
        const response = await fetch(endpoint, { signal: request.signal, cache: 'no-store' });
        if (!response.ok) throw new Error();
        const result: ExportStatus = await response.json();
        if (!request.signal.aborted) {
          setFresh(result);
          setFailed(false);
        }
      } catch {
        if (!request.signal.aborted) setFailed(true);
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 60000);
    return () => { request.abort(); window.clearInterval(timer); };
  }, [endpoint, check]);

  return (
    <section className="atlas-dashboard ericsson-config" aria-labelledby="config-title">
      <header className="dashboard-heading">
        <div>
          <h1 id="config-title">Cấu hình Ericsson</h1>
          <p>License, phần cứng và cell{date ? ' theo bản xuất ngày ' + date : ' từ dữ liệu trên máy'}.</p>
        </div>
        {originalPage && <a className="config-original" href={originalPage + '#toan-canh'} target="_blank" rel="noopener noreferrer">
          Mở trang quản trị gốc <ExternalLink aria-hidden />
        </a>}
      </header>

      {figures.length > 0 && <dl className="dashboard-metrics config-kpis">
        {figures.map(([label, value, note]) => (
          <div key={label}><dt>{label}</dt><dd>{count.format(value)}</dd>{note && <small>{note}</small>}</div>
        ))}
      </dl>}

      {provinces.length > 0 && <section className="dashboard-panel" aria-labelledby="province-title">
        <div className="config-section-heading">
          <div>
            <h2 id="province-title">{provinces.length} tỉnh triển khai</h2>
            <p>Phạm vi bảng không tính trạm smallcell (SMC).</p>
          </div>
          <div className="config-filters">
            <label>Miền
              <select value={region} onChange={(event) => setRegion(event.target.value)}>
                <option value="all">Tất cả</option><option>Bắc</option><option>Trung</option><option>Nam</option>
              </select>
            </label>
            <label>Sắp theo
              <select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}>
                <option value="sites">Số trạm</option><option value="cells">Số cell</option>
                <option value="license">Tỷ lệ lỗi license</option><option value="unlock">Emergency Unlock</option>
              </select>
            </label>
          </div>
        </div>
        <div className="config-table-wrap" tabIndex={0} aria-label="Số liệu cấu hình theo tỉnh">
          <table className="config-table">
            <thead><tr><th scope="col">Tỉnh</th><th scope="col">Miền</th><th scope="col">Trạm</th><th scope="col">Cell</th><th scope="col">Trạm lỗi license</th><th scope="col">EU đang bật</th></tr></thead>
            <tbody>{shown.map((row) => (
              <tr key={row.name}>
                <th scope="row">{row.name}</th><td>{row.region}</td><td>{count.format(row.sites)}</td><td>{count.format(row.cells)}</td>
                <td><span className={row.license >= 20 ? 'config-severe' : row.license >= 10 ? 'config-watch' : ''}>{count.format(row.license)}%</span></td><td>{count.format(row.unlock)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>}

      {originalPage && <section className="dashboard-panel config-detail">
        <h2>Tra cứu chi tiết trên trang gốc</h2>
        <div className="config-links">
          {sections.map((section) => (
            <a key={section.id} href={originalPage + '#' + section.id} target="_blank" rel="noopener noreferrer">{section.name}<ExternalLink aria-hidden /></a>
          ))}
        </div>
      </section>}

      <section className="dashboard-panel config-detail">
        <div className="config-section-heading">
          <div className="dashboard-panel-heading"><Server aria-hidden /><h2>Dữ liệu xuất trên máy</h2></div>
          <Button variant="outline" size="sm" onClick={() => { setFresh(null); setFailed(false); setCheck((value) => value + 1); }}><RefreshCw /> Kiểm tra lại</Button>
        </div>
        <p className="dashboard-note" role="status">
          {failed ? 'Không kết nối được máy chủ DocAtlas.' :
            !fresh ? 'Đang kiểm tra bản export local…' :
            fresh.state === 'online-only' ? 'Manifest đang ở chế độ chỉ trực tuyến trên OneDrive.' :
            fresh.state === 'missing' ? 'Chưa tìm thấy manifest trên máy.' :
            fresh.state === 'unreadable' ? 'Chưa đọc được manifest.' :
            fresh.generated_at ? 'Manifest xử lý lúc ' + new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(fresh.generated_at)) + '.' :
            'Đã đọc được manifest.'}
        </p>
        {fresh?.state === 'ready' && <p className="dashboard-note">Số dòng bên dưới lấy từ manifest. </p>}
        {fresh && fresh.datasets.length > 0 && (
          <dl className="dashboard-product-list">
            {fresh.datasets.map(({ label, rows }) => <div key={label}><dt>{label}</dt><dd>{count.format(rows)}</dd></div>)}
          </dl>
        )}
      </section>
    </section>
  );
}
