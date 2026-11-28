import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  UploadCloud,
} from 'lucide-react';
import { revalidateAllSystemsApi } from '../api';
import type { AppMeta, ExtractedSystemItem } from '../types';
import { PaginationBar } from './PaginationBar';

interface Step3LayerAdapterViewProps {
  systems: ExtractedSystemItem[];
  loading: boolean;
  meta: AppMeta | null;
  selectedModel: string;
  onSelectSystem: (system: ExtractedSystemItem) => void;
  onDataMutated: (toastMsg: string) => void;
  onOpenUpload: () => void;
}

const PAGE_SIZE = 10;

export function Step3LayerAdapterView({
  systems,
  loading,
  meta,
  selectedModel,
  onSelectSystem,
  onDataMutated,
  onOpenUpload,
}: Step3LayerAdapterViewProps) {
  const [search, setSearch] = useState('');
  const [vendorFilter, setVendorFilter] = useState('ALL');
  const [layerFilter, setLayerFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'VERIFIED' | 'FLAGGED' | 'NEW' | 'UPDATED' | 'EXISTING'>('ALL');
  const [showTools, setShowTools] = useState(false);
  const [batchRevalidating, setBatchRevalidating] = useState(false);
  const [page, setPage] = useState(1);

  const activeSystems = useMemo(
    () => systems.filter((s) => s.review_status !== 'REJECTED'),
    [systems]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeSystems.filter((s) => {
      if (vendorFilter !== 'ALL' && s.vendor !== vendorFilter) return false;
      if (layerFilter !== 'ALL' && s.network_layer !== layerFilter) return false;
      if (statusFilter === 'VERIFIED' && s.verification_status !== 'VERIFIED') return false;
      if (statusFilter === 'FLAGGED' && s.verification_status === 'VERIFIED') return false;
      if (
        (statusFilter === 'NEW' || statusFilter === 'UPDATED' || statusFilter === 'EXISTING') &&
        s.kpa_status !== statusFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        s.system_name.toLowerCase().includes(q) ||
        (s.matched_kpa_system_id || '').toLowerCase().includes(q) ||
        s.network_layer.toLowerCase().includes(q) ||
        s.vendor.toLowerCase().includes(q)
      );
    });
  }, [activeSystems, search, vendorFilter, layerFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleBatchRevalidate = async (useGemini: boolean) => {
    setBatchRevalidating(true);
    try {
      const summary = await revalidateAllSystemsApi({ useGemini, model: selectedModel });
      onDataMutated(
        `Revalidated ${summary.totalProcessed} system(s): ${summary.verifiedCount} Verified, ${summary.flaggedCount} Flagged (${summary.statusChangedCount} KPA status updates).`
      );
    } catch (err) {
      onDataMutated(err instanceof Error ? err.message : 'Batch revalidation failed.');
    } finally {
      setBatchRevalidating(false);
    }
  };

  return (
    <section className="bg-white border border-[#E5E3DC] rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
      {/* Header Row */}
      <div className="px-6 py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-[19px] font-bold tracking-[-0.015em] text-[#11181C]">
            Extracted Systems ({filtered.length})
          </h1>
          <p className="text-[13px] text-[#5A5F6B] mt-0.5">
            System names with KPI Catalogue, Network Layer and Adapter. Click any row to edit, approve, or revalidate.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-[#8E929D] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search system name..."
              className="w-full pl-9 pr-3 py-2 text-[13px] bg-white border border-[#DCDAD2] rounded-lg text-[#11181C] placeholder:text-[#8E929D] focus:outline-none focus:border-[#12352C]"
            />
          </div>

          <button
            onClick={() => setShowTools((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              showTools || vendorFilter !== 'ALL' || layerFilter !== 'ALL' || statusFilter !== 'ALL'
                ? 'bg-[#12352C] text-white border-[#12352C]'
                : 'bg-white text-[#374151] border-[#DCDAD2] hover:bg-[#F5F4F0]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Filter &amp; Revalidate
          </button>
        </div>
      </div>

      {/* Collapsible Filter & Revalidation Bar */}
      {showTools && (
        <div className="mx-6 mb-4 p-3 bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={layerFilter}
              onChange={(e) => {
                setLayerFilter(e.target.value);
                setPage(1);
              }}
              className="text-xs font-medium border border-[#DCDAD2] rounded-lg px-2.5 py-1.5 bg-white text-[#1F2937]"
            >
              <option value="ALL">All Network Layers</option>
              {(meta?.networkLayers || []).map((l) => (
                <option key={l.id} value={l.name}>
                  {l.name}
                </option>
              ))}
            </select>

            <select
              value={vendorFilter}
              onChange={(e) => {
                setVendorFilter(e.target.value);
                setPage(1);
              }}
              className="text-xs font-medium border border-[#DCDAD2] rounded-lg px-2.5 py-1.5 bg-white text-[#1F2937]"
            >
              <option value="ALL">All Adapters</option>
              {(meta?.vendors || []).map((v) => (
                <option key={v.id} value={v.name}>
                  {v.name}
                </option>
              ))}
            </select>

            <div className="flex items-center border border-[#DCDAD2] rounded-lg overflow-hidden">
              {(['ALL', 'VERIFIED', 'FLAGGED', 'NEW', 'UPDATED', 'EXISTING'] as const).map((st) => (
                <button
                  key={st}
                  onClick={() => {
                    setStatusFilter(st);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1.5 text-xs font-medium border-r last:border-r-0 border-[#DCDAD2] transition-colors whitespace-nowrap ${
                    statusFilter === st
                      ? 'bg-[#12352C] text-white'
                      : 'bg-white text-[#5A5F6B] hover:text-[#11181C]'
                  }`}
                >
                  {st === 'ALL' ? 'All' : st.charAt(0) + st.slice(1).toLowerCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => handleBatchRevalidate(false)}
              disabled={batchRevalidating || activeSystems.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1F2937] bg-white hover:bg-[#F3F2EE] border border-[#DCDAD2] rounded-lg disabled:opacity-50 whitespace-nowrap"
            >
              {batchRevalidating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              Re-Match KPA
            </button>
            <button
              onClick={() => handleBatchRevalidate(true)}
              disabled={batchRevalidating || activeSystems.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#12352C] hover:bg-[#1B4A3E] rounded-lg disabled:opacity-50 whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Deep Revalidate (Gemini)
            </button>
          </div>
        </div>
      )}

      {/* Main Table */}
      {loading ? (
        <div className="px-6 pb-6 space-y-2.5">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-11 bg-[#F5F4F0] rounded-lg animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="px-6 py-14 text-center border-t border-[#ECEAE3]">
          <p className="text-sm font-semibold text-[#11181C]">
            {activeSystems.length === 0
              ? 'No classified systems yet'
              : 'No systems match your current search or filters'}
          </p>
          <p className="text-xs text-[#6B7280] mt-1">
            {activeSystems.length === 0
              ? 'Upload and extract a document to see KPI Catalogue IDs, Network Layers, and Adapters here.'
              : 'Reset filters or clear the search input to view all extracted systems.'}
          </p>
          {activeSystems.length === 0 && (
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
                  <th className="py-3 px-4">System Name</th>
                  <th className="py-3 px-4 whitespace-nowrap">KPI Catalogue</th>
                  <th className="py-3 px-4 whitespace-nowrap">Network Layer</th>
                  <th className="py-3 px-4 whitespace-nowrap">Adapter</th>
                  <th className="py-3 pl-4 pr-5 text-right whitespace-nowrap rounded-r-md">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE6] text-[14px]">
                {pageRows.map((sys, idx) => {
                  const serialNumber = (safePage - 1) * PAGE_SIZE + idx + 1;
                  const isVerified = sys.verification_status === 'VERIFIED';
                  return (
                    <tr
                      key={sys.id}
                      onClick={() => onSelectSystem(sys)}
                      className={`cursor-pointer transition-colors ${
                        idx % 2 === 1 ? 'bg-[#F8F7F4]/80' : 'bg-white'
                      } hover:bg-[#F0F6F1]`}
                    >
                      <td className="py-3.5 pl-5 pr-3 font-medium text-[#1F2937] tabular-nums">
                        {serialNumber}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-[#11181C]">
                        {sys.system_name}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {sys.matched_kpa_system_id ? (
                          <span className="inline-block font-mono text-xs font-semibold text-[#174C2B] bg-[#E5F2E5] px-2.5 py-1 rounded-md">
                            {sys.matched_kpa_system_id}
                          </span>
                        ) : (
                          <span className="inline-block font-mono text-xs font-medium text-[#92400E] bg-[#FEF3C7] px-2.5 py-1 rounded-md">
                            {sys.kpa_status}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-[#2D313A] whitespace-nowrap">
                        <span
                          className={
                            sys.network_layer === 'Requires Review'
                              ? 'text-[#B45309] font-medium'
                              : ''
                          }
                        >
                          {sys.network_layer}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-medium text-[#11181C] whitespace-nowrap">
                        <span className={sys.vendor === 'Unknown' ? 'text-[#B45309]' : ''}>
                          {sys.vendor}
                        </span>
                      </td>
                      <td className="py-3.5 pl-4 pr-5 text-right whitespace-nowrap">
                        {isVerified ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#E4F4E4] text-[#157A34]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Verified
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#FEF3C7] text-[#B45309]">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Flagged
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
            itemLabel="systems"
            onPageChange={setPage}
          />
        </>
      )}
    </section>
  );
}
