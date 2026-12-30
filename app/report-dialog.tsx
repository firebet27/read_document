'use client';

import { useState, type SubmitEvent } from 'react';
import { Download, ExternalLink, FileText, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { saveBlob } from '@/lib/file-download';

export type Report = {
  title: string;
  document_label: string;
  mode: string;
  used_fallback: boolean;
  sections: { heading: string; items: { text: string; sources: number[]; evidence?: { source: number; quote: string }[] }[] }[];
  sources: { label: string; href: string }[];
  input_sources?: {
    label: string; href: string; vendor: string; group: string; package: string;
    version: string; title: string; excerpt: string; citation: number | null;
  }[];
};

type ReportFormat = 'docx' | 'pdf';

export type ReportTarget =
  | { title: string; page_id: number }
  | { title: string; overview: { vendor: string; section?: string; product?: string } }
  | { title: string; catalog: { vendor: string; product: string; section: string; package_id?: number; query: string } };

export function ReportDialog({ target, baseUrl, providerLabel, open, onOpenChange, onGenerated }: {
  target: ReportTarget;
  baseUrl: string;
  providerLabel: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onGenerated?: () => void;
}) {
  const [focus, setFocus] = useState('');
  const [report, setReport] = useState<Report | null>(null);
  const [generating, setGenerating] = useState(false);
  const [exporting, setExporting] = useState<ReportFormat | null>(null);
  const [error, setError] = useState('');

  async function generate(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (generating || exporting) return;
    setGenerating(true);
    setError('');
    try {
      const { title: _title, ...scope } = target;
      const response = await fetch(`${baseUrl}/api/ai/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...scope, focus }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Không thể tạo báo cáo.');
      setReport(result);
      onGenerated?.();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Không thể tạo báo cáo.');
    } finally {
      setGenerating(false);
    }
  }

  async function download(format: ReportFormat) {
    if (!report || exporting || generating) return;
    setExporting(format);
    setError('');
    try {
      const response = await fetch(`${baseUrl}/api/ai/report/${format}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(report),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || 'Không thể xuất báo cáo.');
      }
      const filename = report.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').trim().slice(0, 100) || 'Bao-cao-DocAtlas';
      saveBlob(await response.blob(), `${filename}.${format}`);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Không thể xuất báo cáo.');
    } finally {
      setExporting(null);
    }
  }

  const provider = report?.mode === '9router' ? '9Router' : report?.mode === 'hhtech' ? 'HH Tech' : report?.mode;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="report-dialog">
        <DialogHeader>
          <DialogTitle>{'overview' in target ? 'Phân tích sơ bộ' : 'Tạo báo cáo kỹ thuật'}</DialogTitle>
          <DialogDescription>{target.title}</DialogDescription>
        </DialogHeader>
        <form onSubmit={generate} className="report-form">
          <label htmlFor="report-focus">Nội dung cần phân tích <span>(tùy chọn)</span></label>
          <Textarea id="report-focus" value={focus} maxLength={1200} rows={2} disabled={generating} onChange={(event) => setFocus(event.target.value)} placeholder="Ví dụ: Quy trình cập nhật, bước xác minh và cách hoàn tác" />
          <p className="report-route">DocAtlas gửi các đoạn trích trong phạm vi đã chọn tới {providerLabel} để soạn báo cáo.</p>
          <Button type="submit" disabled={generating || Boolean(exporting)}>
            {generating ? <LoaderCircle className="spin" /> : <FileText />}
            {generating ? 'Đang phân tích tài liệu…' : report ? 'Tạo lại báo cáo' : 'Tạo báo cáo'}
          </Button>
        </form>
        {error && <div className="report-error" role="alert">{error}</div>}
        {report && (
          <>
            <div className="report-downloads">
              <span>{provider}{report.used_fallback && ' · Dự phòng'}</span>
              <div>
                <Button type="button" size="sm" variant="outline" onClick={() => void download('docx')} disabled={generating || Boolean(exporting)}>{exporting === 'docx' ? <LoaderCircle className="spin" /> : <Download />} Word</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => void download('pdf')} disabled={generating || Boolean(exporting)}>{exporting === 'pdf' ? <LoaderCircle className="spin" /> : <Download />} PDF</Button>
              </div>
            </div>
            <article className="report-preview" aria-label="Báo cáo đã tạo">
              <h2>{report.title}</h2>
              <p className="report-document">{report.document_label}</p>
              {report.sections.map((section, sectionIndex) => (
                <section key={sectionIndex}>
                  <h3>{section.heading}</h3>
                  {section.items.map((item, itemIndex) => (
                    <div key={itemIndex}>
                      <p>{item.text}{item.sources.map((source) => (
                        <a key={source} className="report-citation" href={`${baseUrl}${report.sources[source - 1].href}`} target="_blank" rel="noreferrer" title={report.sources[source - 1].label} aria-label={`Nguồn ${source} · ${report.sources[source - 1].label}`}>[{source}]</a>
                      ))}</p>
                      {!!item.evidence?.length && (
                        <details className="report-evidence">
                          <summary>Đối chiếu đoạn gốc</summary>
                          {item.evidence.map(({ source, quote }, index) => (
                            <blockquote key={index}>
                              <a href={`${baseUrl}${report.sources[source - 1].href}`} target="_blank" rel="noreferrer">[{source}]</a> {quote}
                            </blockquote>
                          ))}
                        </details>
                      )}
                    </div>
                  ))}
                </section>
              ))}
              <section className="report-sources">
                <h3>Tài liệu trích dẫn</h3>
                <ol>{report.sources.map((source, index) => (
                  <li key={index}><a href={`${baseUrl}${source.href}`} target="_blank" rel="noreferrer">{source.label} <ExternalLink aria-hidden /></a></li>
                ))}</ol>
              </section>
            </article>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
