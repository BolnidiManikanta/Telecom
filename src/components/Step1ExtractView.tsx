import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  Layers,
  PlusCircle,
  Search,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import type {
  DisplayMatchStatus,
  DocumentRecord,
  ExtractedSystemItem,
  SystemType,
} from '../types';
import { PaginationBar } from './PaginationBar';

interface Step1ExtractViewProps {
  systems: ExtractedSystemItem[];
  loading: boolean;
  documentCount: number;
  documents: DocumentRecord[];
  selectedDocumentId: number | 'ALL';
  onSelectDocument: (docId: number | 'ALL') => void;
  modelDisplayName: string;
  processingTimeLabel: string;
  onSelectSystem: (system: ExtractedSystemItem) => void;
  onOpenUpload: () => void;
}

const PAGE_SIZE = 10;

function getSystemType(sys: ExtractedSystemItem): SystemType {
  if (sys.system_type === 'OLD' || sys.system_type === 'NEW') {
    return sys.system_type;
  }
  return sys.kpa_status === 'NEW' || !sys.matched_kpa_system_id ? 'NEW' : 'OLD';
}

function getMatchStatus(sys: ExtractedSystemItem): DisplayMatchStatus {
  if (
    sys.match_status === 'Existing Match' ||
    sys.match_status === 'New System' ||
    sys.match_status === 'Needs Review'
  ) {
    return sys.match_status;
  }
  const layerUnresolved =
    !sys.network_layer ||
    sys.network_layer === 'Requires Review' ||
    sys.network_layer === 'Other / Unknown';
  const vendorUnknown = !sys.vendor || sys.vendor === 'Unknown';
  const flaggedPending = sys.verification_status === 'FLAGGED' && sys.review_status !== 'APPROVED';
  if (layerUnresolved || vendorUnknown || flaggedPending) return 'Needs Review';
  return getSystemType(sys) === 'OLD' ? 'Existing Match' : 'New System';
}

export function Step1ExtractView({
  systems,
  loading,
  documentCount,
  documents,
  selectedDocumentId,
  onSelectDocument,
  modelDisplayName,
  processingTimeLabel,
  onSelectSystem,
  onOpenUpload,
}: Step1ExtractViewProps) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const selectedDoc = useMemo(
    () =>
      selectedDocumentId === 'ALL'
        ? null
        : documents.find((d) => d.id === selectedDocumentId) || null,
    [documents, selectedDocumentId]
  );

  const uniqueSystems = useMemo(() => {
    const seen = new Map<string, ExtractedSystemItem>();
    for (const s of systems) {
      const normKey = s.matched_kpa_system_id
        ? `kpa:${s.matched_kpa_system_id}`
        : `name:${(s.normalized_system_name || s.system_name).toLowerCase().trim()}`;
      if (!seen.has(normKey)) {
        seen.set(normKey, s);
      }
    }
    return Array.from(seen.values());
  }, [systems]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return uniqueSystems;
    return uniqueSystems.filter((s) => {
      const sysType = getSystemType(s).toLowerCase();
      const status = getMatchStatus(s).toLowerCase();
      return (
        s.system_name.toLowerCase().includes(q) ||
        (s.expanded_name || '').toLowerCase().includes(q) ||
        (s.matched_kpa_system_id || '').toLowerCase().includes(q) ||
        s.vendor.toLowerCase().includes(q) ||
        s.document_name.toLowerCase().includes(q) ||
        sysType === q ||
        status.includes(q)
      );
    });
  }, [uniqueSystems, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const displayedDocCount = selectedDoc ? 1 : documentCount;

  return (
    <div className="space-y-5">
      {/* Extraction Summary Banner */}
      <section className="bg-[#ECF5EC] border border-[#D4E6D4] rounded-xl px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-9 h-9 rounded-full bg-[#DCEEDC] flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5 text-[#1E8E3E]" />
          </div>
          <div className="min-w-0">
            <h2 className="text-[16px] font-bold text-[#11181C] leading-snug">
              {uniqueSystems.length > 0 ? 'Extraction Completed' : 'Ready for Document Extraction'}
            </h2>
            <p className="text-[13px] text-[#374151] mt-0.5 truncate">
              {uniqueSystems.length > 0
                ? selectedDoc
                  ? `${uniqueSystems.length} unique system name${uniqueSystems.length === 1 ? '' : 's'} extracted from "${selectedDoc.filename}" using ${modelDisplayName}.`
                  : `${uniqueSystems.length} unique system name${uniqueSystems.length === 1 ? '' : 's'} extracted across ${documentCount} document${documentCount === 1 ? '' : 's'} using ${modelDisplayName}.`
                : `Upload telecom HLDs, spreadsheets, or NOC dumps to extract system names using ${modelDisplayName}.`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="bg-white border border-[#DCE5DC] rounded-xl px-4 py-2.5 flex items-center gap-3 min-w-[126px]">
            <FileText className="w-4 h-4 text-[#374151] shrink-0" />
            <div>
              <div className="text-sm font-bold text-[#11181C] leading-tight tabular-nums">
                {displayedDocCount}
              </div>
              <div className="text-[11px] text-[#6B7280]">
                {displayedDocCount === 1 ? 'Document' : 'Documents'}
              </div>
            </div>
          </div>

          <div className="bg-white border border-[#DCE5DC] rounded-xl px-4 py-2.5 flex items-center gap-3 min-w-[126px]">
            <Layers className="w-4 h-4 text-[#374151] shrink-0" />
            <div>
              <div className="text-sm font-bold text-[#11181C] leading-tight tabular-nums">
                {uniqueSystems.length}
              </div>
              <div className="text-[11px] text-[#6B7280]">Systems</div>
            </div>
          </div>

          <div className="bg-white border border-[#DCE5DC] rounded-xl px-4 py-2.5 flex items-center gap-3 min-w-[144px]">
            <Clock className="w-4 h-4 text-[#374151] shrink-0" />
            <div>
              <div className="text-sm font-bold text-[#11181C] leading-tight tabular-nums">
                {processingTimeLabel}
              </div>
              <div className="text-[11px] text-[#6B7280]">Processing Time</div>
            </div>
          </div>
        </div>
      </section>

      {/* Extracted System Names Table Card */}
      <section className="bg-white border border-[#E5E3DC] rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
        <div className="px-6 py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-[19px] font-bold tracking-[-0.015em] text-[#11181C]">
              Extracted System Names ({filtered.length})
            </h1>
            <p className="text-[13px] text-[#5A5F6B] mt-0.5">
              Unique systems matched against the Master KPI Catalogue. Click any row to inspect evidence or revalidate.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {documents.length > 0 && (
              <select
                aria-label="Filter by uploaded document"
                value={selectedDocumentId === 'ALL' ? 'ALL' : String(selectedDocumentId)}
                onChange={(e) => {
                  const val = e.target.value;
                  onSelectDocument(val === 'ALL' ? 'ALL' : Number(val));
                  setPage(1);
                }}
                className="max-w-[260px] truncate px-3 py-2 text-[13px] font-medium bg-white border border-[#DCDAD2] rounded-lg text-[#1F2937] focus:outline-none focus:border-[#12352C]"
              >
                <option value="ALL">All Documents ({documents.length})</option>
                {documents.map((doc) => (
                  <option key={doc.id} value={String(doc.id)}>
                    {doc.filename} ({doc.systems_found})
                  </option>
                ))}
              </select>
            )}

            <div className="relative w-full sm:w-64 shrink-0">
              <Search className="w-4 h-4 text-[#8E929D] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search system name or KPI ID..."
                className="w-full pl-9 pr-3 py-2 text-[13px] bg-white border border-[#DCDAD2] rounded-lg text-[#11181C] placeholder:text-[#8E929D] focus:outline-none focus:border-[#12352C]"
              />
            </div>
          </div>
        </div>

        {loading ? (
          <div className="px-6 pb-6 space-y-2.5">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="h-11 bg-[#F5F4F0] rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-14 text-center border-t border-[#ECEAE3]">
            <p className="text-sm font-semibold text-[#11181C]">
              {systems.length === 0
                ? 'No systems extracted yet'
                : 'No extracted system names match your search'}
            </p>
            <p className="text-xs text-[#6B7280] mt-1">
              {systems.length === 0
                ? 'Upload a telecom PDF, Excel sheet, CSV, DOCX, or text document to run extraction.'
                : 'Try clearing your search query to view all extracted systems.'}
            </p>
            {systems.length === 0 && (
              <button
                onClick={onOpenUpload}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#12352C] hover:bg-[#1B4A3E] rounded-lg transition-colors"
              >
                <UploadCloud className="w-4 h-4" />
                Upload Document
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto px-4">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#EDE8E0] text-[13px] font-semibold text-[#17191E]">
                    <th className="py-3 pl-5 pr-3 w-20 rounded-l-md">S.No</th>
                    <th className="py-3 px-4">Extracted System Name</th>
                    <th className="py-3 px-4 w-32 whitespace-nowrap">System Type</th>
                    <th className="py-3 px-4 w-36 whitespace-nowrap">KPI ID</th>
                    <th className="py-3 pl-4 pr-5 text-right w-44 rounded-r-md whitespace-nowrap">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE6] text-[14px]">
                  {pageRows.map((sys, idx) => {
                    const serialNumber = (safePage - 1) * PAGE_SIZE + idx + 1;
                    const isRejected = sys.review_status === 'REJECTED';
                    const systemType = getSystemType(sys);
                    const matchStatus = getMatchStatus(sys);

                    return (
                      <tr
                        key={sys.id}
                        onClick={() => onSelectSystem(sys)}
                        className={`cursor-pointer transition-colors ${
                          idx % 2 === 1 ? 'bg-[#F8F7F4]/80' : 'bg-white'
                        } hover:bg-[#F0F6F1] ${isRejected ? 'opacity-55' : ''}`}
                      >
                        <td className="py-3.5 pl-5 pr-3 font-medium text-[#1F2937] tabular-nums">
                          {serialNumber}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-medium text-[#11181C]">
                            {sys.system_name}
                            {sys.expanded_name &&
                            !sys.system_name
                              .toLowerCase()
                              .includes(sys.expanded_name.toLowerCase()) ? (
                              <span className="text-[#6B7280] font-normal text-[13px] ml-1.5">
                                ({sys.expanded_name})
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {systemType === 'NEW' ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-[#E4F4E4] text-[#157A34] border border-[#C6E5C6]">
                              NEW
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-[#F1F1EE] text-[#4B5563] border border-[#DCDAD2]">
                              OLD
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {sys.matched_kpa_system_id ? (
                            <span className="inline-block font-mono text-xs font-semibold text-[#174C2B] bg-[#E5F2E5] px-2.5 py-1 rounded-md">
                              {sys.matched_kpa_system_id}
                            </span>
                          ) : (
                            <span className="text-xs text-[#6B7280] font-mono">Unassigned</span>
                          )}
                        </td>
                        <td className="py-3.5 pl-4 pr-5 text-right whitespace-nowrap">
                          {isRejected ? (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#FDECEC] text-[#B91C1C]">
                              <XCircle className="w-3.5 h-3.5" />
                              Rejected
                            </span>
                          ) : matchStatus === 'Needs Review' ? (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#FEF3C7] text-[#92400E]">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Needs Review
                            </span>
                          ) : matchStatus === 'New System' ? (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#E4F4E4] text-[#157A34]">
                              <PlusCircle className="w-3.5 h-3.5" />
                              New System
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#EEF2F6] text-[#1F3A52]">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Existing Match
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <PaginationBar
              currentPage={safePage}
              totalItems={filtered.length}
              pageSize={PAGE_SIZE}
              itemLabel="system names"
              onPageChange={setPage}
            />
          </>
        )}
      </section>
    </div>
  );
}
