import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { ArrowRight, Trash2, UploadCloud } from 'lucide-react';
import type { DashboardData, NavSection } from '../types';

interface DashboardViewProps {
  data: DashboardData | null;
  loading: boolean;
  onNavigate: (section: NavSection) => void;
  onDeleteDocument: (docId: number) => void;
}

export function DashboardView({
  data,
  loading,
  onNavigate,
  onDeleteDocument,
}: DashboardViewProps) {
  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="h-24 bg-white border border-[#DCDBD4] rounded-[3px] animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-80 bg-white border border-[#DCDBD4] rounded-[3px] animate-pulse" />
          <div className="lg:col-span-5 h-80 bg-white border border-[#DCDBD4] rounded-[3px] animate-pulse" />
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-[#DCDBD4] rounded-[3px] p-8 text-center">
        <p className="text-sm text-[#5A5F6B]">Unable to load catalog metrics.</p>
      </div>
    );
  }

  const { kpis } = data;

  const ledgerMetrics = [
    { label: 'Documents', value: kpis.totalDocuments, note: `${kpis.extractionSuccessRate}% pass`, tone: 'text-[#17191E]' },
    { label: 'Detected', value: kpis.totalSystemsDetected, note: 'Active records', tone: 'text-[#17191E]' },
    { label: 'Existing', value: kpis.existingSystems, note: 'Catalog match', tone: 'text-[#15803D]' },
    { label: 'New', value: kpis.newSystems, note: 'Uncataloged', tone: 'text-[#0F766E]' },
    { label: 'Updated', value: kpis.updatedSystems, note: 'Attr. changed', tone: 'text-[#B45309]' },
    { label: 'Adapters', value: kpis.totalVendors, note: 'Identified', tone: 'text-[#17191E]' },
    { label: 'KPA Catalog', value: kpis.masterCatalogSize, note: 'Stored records', tone: 'text-[#17191E]' },
    {
      label: 'Pending Review',
      value: kpis.pendingReviews,
      note: kpis.pendingReviews > 0 ? 'Needs sign-off' : 'Clear',
      tone: kpis.pendingReviews > 0 ? 'text-[#B45309]' : 'text-[#15803D]',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-[#DCDBD4]">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-[#17191E]">
            Network Inventory &amp; KPA Alignment
          </h1>
          <p className="text-sm text-[#5A5F6B] mt-1">
            Verified telecom system discovery, adapter attribution, network layer mapping, and automatic KPA Catalog synchronization.
          </p>
        </div>
        {kpis.totalDocuments === 0 && (
          <button
            onClick={() => onNavigate('upload')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0F766E] hover:bg-[#115E59] rounded-[3px] transition-colors whitespace-nowrap shrink-0"
          >
            <UploadCloud className="w-4 h-4" />
            Ingest First Document
          </button>
        )}
      </div>

      {/* Unified Architectural KPI Ledger Strip (No floating stat-box clutter) */}
      <div className="bg-white border border-[#DCDBD4] rounded-[3px] grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 divide-y sm:divide-y-0 divide-x divide-[#E6E4DD]">
        {ledgerMetrics.map((m) => (
          <div key={m.label} className="px-4 py-3.5">
            <div className="text-[11px] font-medium text-[#6B707B] truncate">{m.label}</div>
            <div className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${m.tone}`}>
              {m.value}
            </div>
            <div className="text-[11px] text-[#7D828D] mt-0.5 truncate">{m.note}</div>
          </div>
        ))}
      </div>

      {/* Review Queue Notice Bar */}
      {kpis.pendingReviews > 0 && (
        <div className="bg-[#FDFBF5] border border-[#E6D5A9] rounded-[3px] px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-[13px] text-[#3F3621]">
            <span className="font-mono tabular-nums font-semibold text-[#92400E]">
              {kpis.pendingReviews}
            </span>{' '}
            record{kpis.pendingReviews === 1 ? '' : 's'} awaiting verification or approval before updating the master KPA Catalog.
          </div>
          <button
            onClick={() => onNavigate('classification')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#92400E] hover:text-[#78350F] whitespace-nowrap shrink-0"
          >
            Inspect Review Queue
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Primary Data Split: Layer Chart + Vendor Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-[#DCDBD4] rounded-[3px] p-5">
          <div className="flex items-baseline justify-between gap-4 pb-3.5 mb-4 border-b border-[#ECEAE3]">
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[#17191E]">
                Network Layer Distribution
              </h2>
              <p className="text-xs text-[#6B707B] mt-0.5">
                {data.distributionSource === 'extracted'
                  ? 'Active systems extracted from uploaded telecom documents'
                  : 'Master KPA Catalog baseline distribution'}
              </p>
            </div>
            <button
              onClick={() => onNavigate(data.distributionSource === 'extracted' ? 'classification' : 'catalog')}
              className="text-xs font-medium text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
            >
              Open Matrix
            </button>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data.networkLayerDistribution}
                layout="vertical"
                margin={{ top: 2, right: 20, left: 10, bottom: 2 }}
              >
                <CartesianGrid strokeDasharray="2 3" stroke="#E8E6DF" horizontal={false} />
                <XAxis
                  type="number"
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#6B707B', fontFamily: 'IBM Plex Mono' }}
                  axisLine={{ stroke: '#D5D3CA' }}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="layer"
                  width={132}
                  tick={{ fontSize: 12, fill: '#2D313A' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: '#F5F4F0' }}
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #DCDBD4',
                    borderRadius: '3px',
                    fontSize: '12px',
                    boxShadow: 'none',
                  }}
                />
                <Bar dataKey="count" name="Systems" fill="#0F766E" radius={[0, 2, 2, 0]} barSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-5 bg-white border border-[#DCDBD4] rounded-[3px] p-5 flex flex-col">
          <div className="flex items-baseline justify-between gap-4 pb-3.5 mb-3 border-b border-[#ECEAE3]">
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[#17191E]">
                Adapter Attribution Ledger
              </h2>
              <p className="text-xs text-[#6B707B] mt-0.5">
                {data.distributionSource === 'extracted'
                  ? 'Extracted inventory grouped by adapter'
                  : 'Baseline KPA coverage by adapter'}
              </p>
            </div>
            <button
              onClick={() => onNavigate('extracted')}
              className="text-xs font-medium text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
            >
              All Systems
            </button>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-[#DCDBD4] text-[11px] font-medium text-[#6B707B]">
                  <th className="py-2 pr-3">Adapter</th>
                  <th className="py-2 px-2 text-right">Total</th>
                  <th className="py-2 px-2 text-right">Existing</th>
                  <th className="py-2 px-2 text-right">New</th>
                  <th className="py-2 pl-2 text-right">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE6]">
                {data.vendorBreakdown.slice(0, 9).map((v) => (
                  <tr key={v.vendor} className="hover:bg-[#F9F8F5] transition-colors">
                    <td className="py-2 pr-3 font-medium text-[#17191E]">{v.vendor}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums font-medium text-[#17191E]">
                      {v.total}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-[#15803D]">
                      {v.existing}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-[#0F766E]">
                      {v.newCount}
                    </td>
                    <td className="py-2 pl-2 text-right font-mono tabular-nums text-[#B45309]">
                      {v.updated}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Bottom Row: Document Ledger & Audit Trail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-[#DCDBD4] rounded-[3px] p-5">
          <div className="flex items-baseline justify-between pb-3.5 mb-3 border-b border-[#ECEAE3]">
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[#17191E]">
              Ingested Document Register
            </h2>
            <button
              onClick={() => onNavigate('upload')}
              className="text-xs font-medium text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
            >
              Ingest New
            </button>
          </div>

          {data.recentDocuments.length === 0 ? (
            <div className="py-10 text-center border border-dashed border-[#D5D3CA] rounded-[3px] bg-[#FAF9F6]">
              <p className="text-sm font-medium text-[#17191E]">No documents ingested yet</p>
              <p className="text-xs text-[#6B707B] mt-1 max-w-md mx-auto">
                Upload PDF, Excel, CSV, Word, or config dumps — or run a built-in multi-adapter sample under Ingest &amp; Extract.
              </p>
              <button
                onClick={() => onNavigate('upload')}
                className="mt-4 px-4 py-2 text-xs font-medium text-white bg-[#17191E] hover:bg-[#2B2F39] rounded-[3px] transition-colors"
              >
                Open Document Ingestion
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-[#DCDBD4] text-[11px] font-medium text-[#6B707B]">
                    <th className="py-2 pr-3">Filename</th>
                    <th className="py-2 px-2">Format</th>
                    <th className="py-2 px-2 text-right">Systems</th>
                    <th className="py-2 px-2">Status</th>
                    <th className="py-2 pl-2 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE6]">
                  {data.recentDocuments.map((doc) => (
                    <tr key={doc.id} className="hover:bg-[#F9F8F5] transition-colors">
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-[#17191E] truncate max-w-[260px]" title={doc.filename}>
                          {doc.filename}
                        </div>
                        <div className="text-[11px] text-[#6B707B] font-mono">
                          {doc.model_used} · {(doc.file_size / 1024).toFixed(1)} KB
                          {doc.ocr_used ? ' · OCR' : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 font-mono text-xs text-[#5A5F6B]">{doc.file_type}</td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums font-medium text-[#17191E]">
                        {doc.systems_found}
                      </td>
                      <td className="py-2.5 px-2 text-xs font-medium">
                        <span
                          className={
                            doc.status === 'COMPLETED'
                              ? 'text-[#15803D]'
                              : doc.status === 'FAILED'
                              ? 'text-[#B91C1C]'
                              : 'text-[#B45309]'
                          }
                        >
                          {doc.status}
                        </span>
                      </td>
                      <td className="py-2.5 pl-2 text-right">
                        <button
                          onClick={() => onDeleteDocument(doc.id)}
                          title="Delete document and its extracted records"
                          className="p-1.5 text-[#8E929D] hover:text-[#B91C1C] transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="lg:col-span-5 bg-white border border-[#DCDBD4] rounded-[3px] p-5">
          <div className="flex items-baseline justify-between pb-3.5 mb-3 border-b border-[#ECEAE3]">
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[#17191E]">
              Extraction &amp; Verification Log
            </h2>
            <span className="text-[11px] text-[#6B707B] font-mono tabular-nums">
              {data.recentLogs.length} events
            </span>
          </div>

          {data.recentLogs.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#6B707B]">
              Two-pass extraction, verification timings, and audit logs will record here upon ingestion.
            </div>
          ) : (
            <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
              {data.recentLogs.slice(0, 12).map((log) => (
                <div key={log.id} className="border-b border-[#EFECE6] pb-2.5 last:border-b-0 last:pb-0">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-medium text-[#17191E] truncate">
                      {log.step_name} · <span className="text-[#6B707B] font-normal">{log.document_name}</span>
                    </span>
                    <span
                      className={`font-mono tabular-nums shrink-0 text-[11px] ${
                        log.status === 'ERROR'
                          ? 'text-[#B91C1C]'
                          : log.status === 'WARNING'
                          ? 'text-[#B45309]'
                          : log.status === 'SUCCESS'
                          ? 'text-[#15803D]'
                          : 'text-[#6B707B]'
                      }`}
                    >
                      {log.duration_ms > 0 ? `${log.duration_ms}ms` : log.status}
                    </span>
                  </div>
                  <p className="text-xs text-[#5A5F6B] mt-0.5 leading-relaxed">{log.message}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
