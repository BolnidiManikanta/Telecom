import { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { fetchReportSummary, triggerReportDownload } from '../api';

interface ReportsViewProps {
  refreshSignal: number;
}

export function ReportsView({ refreshSignal }: ReportsViewProps) {
  const [counts, setCounts] = useState({
    all_extracted: 0,
    new_systems: 0,
    updated_systems: 0,
    existing_systems: 0,
    kpa_catalog: 0,
    extraction_audit: 0,
  });

  useEffect(() => {
    fetchReportSummary()
      .then((res) => setCounts(res.counts))
      .catch(() => {});
  }, [refreshSignal]);

  const reportItems = [
    {
      id: 'complete_workbook',
      title: 'Complete Multi-Sheet Excel Workbook',
      description:
        'Executive Summary, All Extracted Systems (with verification status & audit notes), New, Updated, Existing, Adapter Breakdown, Network Layer Breakdown, Master KPA Catalog, and Audit Trail.',
      countLabel: `${counts.all_extracted} extracted · ${counts.kpa_catalog} master`,
      xlsxOnly: true,
    },
    {
      id: 'all_extracted',
      title: 'All Extracted Systems Ledger',
      description:
        'Complete table of validated systems with source coordinates, verbatim evidence, verification status, confidence score, adapter, interface protocol, and KPA status.',
      countLabel: `${counts.all_extracted} records`,
      xlsxOnly: false,
    },
    {
      id: 'new_systems',
      title: 'New Systems Report',
      description:
        'Newly discovered telecom systems stored into the Master KPA Catalog from uploaded documents.',
      countLabel: `${counts.new_systems} new`,
      xlsxOnly: false,
    },
    {
      id: 'updated_systems',
      title: 'Updated Systems Diff Report',
      description:
        'Cataloged systems where version, adapter, network layer, or interface protocol changed relative to baseline.',
      countLabel: `${counts.updated_systems} updated`,
      xlsxOnly: false,
    },
    {
      id: 'existing_systems',
      title: 'Existing Systems Baseline Report',
      description:
        'Systems confirmed against existing master KPA Catalog baselines with matching attributes.',
      countLabel: `${counts.existing_systems} existing`,
      xlsxOnly: false,
    },
    {
      id: 'adapter_summary',
      title: 'Adapter-Wise Breakdown',
      description:
        'Aggregated counts by adapter (Nokia, Cisco, Ericsson, Huawei, ZTE, Juniper, etc.) with status totals, average confidence, and interface protocols.',
      countLabel: `${counts.all_extracted} systems aggregated`,
      xlsxOnly: false,
    },
    {
      id: 'network_layer_summary',
      title: 'Network-Layer-Wise Breakdown',
      description:
        'Distribution across Access, Transport, Core, IP, Control Plane, Management, Security, Application, Service, and Data layers.',
      countLabel: `${counts.all_extracted} systems aggregated`,
      xlsxOnly: false,
    },
    {
      id: 'extraction_audit',
      title: 'Extraction, Verification & Catalog Audit Trail',
      description:
        'Processing pipeline timings, Pass-2 verification actions, automatic KPA catalog storage, manual edits, and approvals.',
      countLabel: `${counts.extraction_audit} audit events`,
      xlsxOnly: false,
    },
    {
      id: 'kpa_catalog',
      title: 'Master KPA Catalog Snapshot',
      description:
        'Current authoritative KPA Catalog export including system IDs, normalized names, adapters, layers, interface protocols, and versions.',
      countLabel: `${counts.kpa_catalog} master records`,
      xlsxOnly: false,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[#DCDBD4]">
        <h1 className="text-2xl font-semibold tracking-[-0.025em] text-[#17191E]">
          Structured Reports &amp; Exports
        </h1>
        <p className="text-sm text-[#5A5F6B] mt-1">
          Download formatted multi-sheet Excel workbooks (.xlsx) and UTF-8 CSV reports generated directly from SQLite.
        </p>
      </div>

      <div className="bg-white border border-[#DCDBD4] rounded-[3px] divide-y divide-[#E6E4DD]">
        {reportItems.map((rep) => (
          <div
            key={rep.id}
            className="px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-[#F9F8F5] transition-colors"
          >
            <div className="space-y-1 max-w-2xl">
              <div className="flex items-baseline gap-3 flex-wrap">
                <h2 className="text-[14px] font-semibold text-[#17191E]">{rep.title}</h2>
                <span className="text-[11px] font-mono tabular-nums text-[#6B707B]">
                  {rep.countLabel}
                </span>
              </div>
              <p className="text-xs text-[#5A5F6B] leading-relaxed">{rep.description}</p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => triggerReportDownload(rep.id, 'xlsx')}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#17191E] hover:bg-[#2B2F39] rounded-[3px] transition-colors whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Excel (.xlsx)
              </button>
              {!rep.xlsxOnly && (
                <button
                  onClick={() => triggerReportDownload(rep.id, 'csv')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#17191E] bg-white hover:bg-[#F3F2EE] border border-[#CECDC5] rounded-[3px] transition-colors whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  CSV
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="text-xs text-[#6B707B] flex items-center gap-2">
        <Download className="w-3.5 h-3.5" />
        CSV exports include UTF-8 BOM encoding and formula-character neutralization for safe opening in Excel.
      </div>
    </div>
  );
}
