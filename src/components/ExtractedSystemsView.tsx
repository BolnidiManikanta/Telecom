import { useEffect, useState } from 'react';
import {
  Check,
  Edit3,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  approveExtractedSystemApi,
  fetchExtractedSystems,
  rejectExtractedSystemApi,
  revalidateAllSystemsApi,
  revalidateExtractedSystemApi,
  updateExtractedSystemApi,
} from '../api';
import type {
  AppMeta,
  ChangedAttribute,
  ExtractedSystemItem,
  NavSection,
} from '../types';

interface ExtractedSystemsViewProps {
  meta: AppMeta | null;
  selectedModel: string;
  refreshSignal: number;
  onDataMutated: (toastMsg: string) => void;
  onNavigate: (section: NavSection) => void;
}

function parseChanges(raw: string): ChangedAttribute[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatDiffField(field: string): string {
  if (field === 'vendor') return 'Adapter';
  if (field === 'adapter_category') return 'Interface Protocol';
  if (field === 'network_layer') return 'Network Layer';
  if (field === 'version') return 'Version';
  return field;
}

export function ExtractedSystemsView({
  meta,
  selectedModel,
  refreshSignal,
  onDataMutated,
  onNavigate,
}: ExtractedSystemsViewProps) {
  const [systems, setSystems] = useState<ExtractedSystemItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [vendorFilter, setVendorFilter] = useState('ALL');
  const [layerFilter, setLayerFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const [batchRevalidating, setBatchRevalidating] = useState(false);

  const [selected, setSelected] = useState<ExtractedSystemItem | null>(null);
  const [editForm, setEditForm] = useState({
    system_name: '',
    expanded_name: '',
    vendor: '',
    network_layer: '',
    adapter_category: '',
    version_detected: '',
    system_description: '',
    classification_explanation: '',
  });
  const [saving, setSaving] = useState(false);
  const [revalidatingSingle, setRevalidatingSingle] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);

  const loadSystems = async () => {
    setLoading(true);
    try {
      const res = await fetchExtractedSystems({
        search,
        vendor: vendorFilter,
        layer: layerFilter,
        kpaStatus: statusFilter,
      });
      setSystems(res.systems);
    } catch {
      // handled cleanly by empty state
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSystems();
  }, [refreshSignal, vendorFilter, layerFilter, statusFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      loadSystems();
    }, 220);
    return () => window.clearTimeout(t);
  }, [search]);

  const openDrawer = (item: ExtractedSystemItem) => {
    setSelected(item);
    setDrawerError(null);
    setEditForm({
      system_name: item.system_name,
      expanded_name: item.expanded_name || '',
      vendor: item.vendor,
      network_layer: item.network_layer,
      adapter_category: item.adapter_category,
      version_detected: item.version_detected || '',
      system_description: item.system_description,
      classification_explanation: item.classification_explanation,
    });
  };

  const handleBatchRevalidate = async (useGemini: boolean) => {
    setBatchRevalidating(true);
    try {
      const summary = await revalidateAllSystemsApi({ useGemini, model: selectedModel });
      await loadSystems();
      onDataMutated(
        `Revalidated ${summary.totalProcessed} system(s): ${summary.verifiedCount} Verified, ${summary.flaggedCount} Flagged (${summary.statusChangedCount} KPA status updates).`
      );
    } catch (err) {
      onDataMutated(err instanceof Error ? err.message : 'Batch revalidation failed.');
    } finally {
      setBatchRevalidating(false);
    }
  };

  const handleSingleRevalidate = async () => {
    if (!selected) return;
    setRevalidatingSingle(true);
    setDrawerError(null);
    try {
      const res = await revalidateExtractedSystemApi(selected.id, {
        useGemini: true,
        model: selectedModel,
      });
      setSelected(res.system);
      setEditForm({
        system_name: res.system.system_name,
        expanded_name: res.system.expanded_name || '',
        vendor: res.system.vendor,
        network_layer: res.system.network_layer,
        adapter_category: res.system.adapter_category,
        version_detected: res.system.version_detected || '',
        system_description: res.system.system_description,
        classification_explanation: res.system.classification_explanation,
      });
      await loadSystems();
      onDataMutated(
        `Revalidated "${res.system.system_name}" (${res.system.verification_status} · ${res.newStatus}).`
      );
    } catch (err) {
      setDrawerError(err instanceof Error ? err.message : 'Revalidation failed.');
    } finally {
      setRevalidatingSingle(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!selected) return;
    setSaving(true);
    setDrawerError(null);
    try {
      const res = await updateExtractedSystemApi(selected.id, {
        system_name: editForm.system_name,
        expanded_name: editForm.expanded_name || null,
        vendor: editForm.vendor,
        network_layer: editForm.network_layer,
        adapter_category: editForm.adapter_category,
        version_detected: editForm.version_detected || null,
        system_description: editForm.system_description,
        classification_explanation: editForm.classification_explanation,
      });
      setSelected(res.system);
      await loadSystems();
      onDataMutated(`Saved edits to "${res.system.system_name}" and recalculated KPA match.`);
    } catch (err) {
      setDrawerError(err instanceof Error ? err.message : 'Failed to save changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async (item: ExtractedSystemItem) => {
    setSaving(true);
    setDrawerError(null);
    try {
      const res = await approveExtractedSystemApi(item.id);
      if (selected?.id === item.id) {
        setSelected(res.extractedSystem);
      }
      await loadSystems();
      onDataMutated(
        res.catalogRecord
          ? `Approved "${item.system_name}" into KPA Catalog (${res.catalogRecord.system_id}).`
          : `Validated "${item.system_name}".`
      );
    } catch (err) {
      setDrawerError(err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleReject = async (item: ExtractedSystemItem) => {
    setSaving(true);
    setDrawerError(null);
    try {
      const res = await rejectExtractedSystemApi(item.id);
      if (selected?.id === item.id) {
        setSelected(res.system);
      }
      await loadSystems();
      onDataMutated(`Marked "${item.system_name}" as rejected / false positive.`);
    } catch (err) {
      setDrawerError(err instanceof Error ? err.message : 'Rejection failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-[#DCDBD4]">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-[#17191E]">
            Extracted Telecom Systems
          </h1>
          <p className="text-sm text-[#5A5F6B] mt-1">
            Inspect verbatim evidence, run Gemini or KPA-rule revalidation, and edit records with immediate diff recalculation.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => handleBatchRevalidate(false)}
            disabled={batchRevalidating || systems.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#17191E] bg-white hover:bg-[#F3F2EE] border border-[#CECDC5] rounded-[3px] disabled:opacity-50 whitespace-nowrap"
          >
            {batchRevalidating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            Re-Match Against KPA
          </button>
          <button
            onClick={() => handleBatchRevalidate(true)}
            disabled={batchRevalidating || systems.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#0F766E] hover:bg-[#115E59] rounded-[3px] disabled:opacity-50 whitespace-nowrap"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Deep Revalidate (Gemini)
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-[#DCDBD4] rounded-[3px] p-3 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#8E929D] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by system name, adapter, layer, or source document..."
            className="w-full pl-9 pr-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px] focus:outline-none focus:border-[#0F766E]"
          />
        </div>

        <select
          value={vendorFilter}
          onChange={(e) => setVendorFilter(e.target.value)}
          className="text-xs font-medium border border-[#CECDC5] rounded-[3px] px-2.5 py-2 bg-white text-[#2D313A]"
        >
          <option value="ALL">All Adapters</option>
          {(meta?.vendors || []).map((v) => (
            <option key={v.id} value={v.name}>
              {v.name}
            </option>
          ))}
        </select>

        <select
          value={layerFilter}
          onChange={(e) => setLayerFilter(e.target.value)}
          className="text-xs font-medium border border-[#CECDC5] rounded-[3px] px-2.5 py-2 bg-white text-[#2D313A]"
        >
          <option value="ALL">All Network Layers</option>
          {(meta?.networkLayers || []).map((l) => (
            <option key={l.id} value={l.name}>
              {l.name}
            </option>
          ))}
        </select>

        <div className="flex items-center border border-[#CECDC5] rounded-[3px] overflow-hidden">
          {(['ALL', 'EXISTING', 'NEW', 'UPDATED'] as const).map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1.5 text-xs font-medium border-r last:border-r-0 border-[#CECDC5] transition-colors whitespace-nowrap ${
                statusFilter === st
                  ? 'bg-[#17191E] text-white'
                  : 'bg-white text-[#5A5F6B] hover:text-[#17191E]'
              }`}
            >
              {st === 'ALL' ? 'All' : st}
            </button>
          ))}
        </div>
      </div>

      {/* Main High-Density Ledger Table */}
      <div className="bg-white border border-[#DCDBD4] rounded-[3px] overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-10 bg-[#F3F2EE] rounded-[2px] animate-pulse" />
            ))}
          </div>
        ) : systems.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-medium text-[#17191E]">No extracted systems match the current filters</p>
            <p className="text-xs text-[#6B707B] mt-1">
              Ingest telecom documents or run a reference sample document to populate extracted systems.
            </p>
            <button
              onClick={() => onNavigate('upload')}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#17191E] hover:bg-[#2B2F39] rounded-[3px]"
            >
              <UploadCloud className="w-4 h-4" />
              Ingest Documents
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-[#DCDBD4] bg-[#FAF9F6] text-[11px] font-medium text-[#6B707B]">
                  <th className="py-2.5 px-4">System Name</th>
                  <th className="py-2.5 px-3">Adapter</th>
                  <th className="py-2.5 px-3">Network Layer</th>
                  <th className="py-2.5 px-3">Source &amp; Location</th>
                  <th className="py-2.5 px-3">KPA Catalog</th>
                  <th className="py-2.5 px-3">Verification</th>
                  <th className="py-2.5 px-3 text-right">Confidence</th>
                  <th className="py-2.5 px-4 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE6]">
                {systems.map((sys) => (
                  <tr
                    key={sys.id}
                    className={`hover:bg-[#F9F8F5] transition-colors ${
                      sys.review_status === 'REJECTED' ? 'opacity-45' : ''
                    }`}
                  >
                    <td className="py-2.5 px-4 align-top">
                      <button
                        onClick={() => openDrawer(sys)}
                        className="text-left font-medium text-[#17191E] hover:text-[#0F766E] transition-colors"
                      >
                        {sys.system_name}
                      </button>
                      <div className="text-[11px] text-[#6B707B] mt-0.5">
                        {sys.expanded_name ? sys.expanded_name : sys.normalized_system_name}
                        {sys.version_detected ? ` · v${sys.version_detected}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 align-top text-[#2D313A] whitespace-nowrap">
                      <span className={sys.vendor === 'Unknown' ? 'text-[#B45309] font-medium' : ''}>
                        {sys.vendor}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 align-top text-[#2D313A] whitespace-nowrap">
                      <span
                        className={
                          sys.network_layer === 'Requires Review' ? 'text-[#B45309] font-medium' : ''
                        }
                      >
                        {sys.network_layer}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 align-top text-xs">
                      <div className="text-[#2D313A] truncate max-w-[180px]" title={sys.document_name}>
                        {sys.document_name}
                      </div>
                      <div className="font-mono text-[11px] text-[#6B707B] mt-0.5 truncate max-w-[180px]">
                        {sys.source_location}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 align-top text-xs whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`font-semibold ${
                            sys.kpa_status === 'EXISTING'
                              ? 'text-[#15803D]'
                              : sys.kpa_status === 'NEW'
                              ? 'text-[#0F766E]'
                              : 'text-[#B45309]'
                          }`}
                        >
                          {sys.kpa_status}
                        </span>
                        {sys.matched_kpa_system_id && (
                          <span className="font-mono text-[#4B505C]">{sys.matched_kpa_system_id}</span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#6B707B] mt-0.5">
                        {sys.review_status === 'APPROVED'
                          ? 'Approved'
                          : sys.review_status === 'REJECTED'
                          ? 'Rejected'
                          : sys.review_status === 'PENDING'
                          ? 'Pending review'
                          : 'Stored & synced'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 align-top text-xs whitespace-nowrap">
                      <div
                        className={`font-medium ${
                          sys.verification_status === 'VERIFIED'
                            ? 'text-[#15803D]'
                            : sys.verification_status === 'FLAGGED'
                            ? 'text-[#B45309]'
                            : 'text-[#6B707B]'
                        }`}
                      >
                        {sys.verification_status === 'VERIFIED'
                          ? 'Verified'
                          : sys.verification_status === 'FLAGGED'
                          ? 'Flagged'
                          : 'Unverified'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 align-top text-right font-mono tabular-nums text-xs whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          sys.confidence_band === 'High'
                            ? 'text-[#15803D]'
                            : sys.confidence_band === 'Medium'
                            ? 'text-[#B45309]'
                            : 'text-[#B91C1C]'
                        }`}
                      >
                        {Math.round(sys.confidence_score * 100)}%
                      </span>
                      <div className="text-[11px] text-[#6B707B] font-sans">{sys.confidence_band}</div>
                    </td>
                    <td className="py-2.5 px-4 align-top text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => openDrawer(sys)}
                          title="Inspect evidence, revalidate, or edit"
                          className="p-1.5 text-[#6B707B] hover:text-[#17191E]"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        {sys.review_status !== 'APPROVED' && sys.review_status !== 'REJECTED' && (
                          <button
                            onClick={() => handleApprove(sys)}
                            title="Approve and promote to KPA Catalog"
                            className="p-1.5 text-[#6B707B] hover:text-[#15803D]"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Right-Hand Inspection & Revalidation Sheet */}
      {selected && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40">
          <div className="w-full max-w-xl bg-white h-full overflow-y-auto border-l border-[#DCDBD4] flex flex-col">
            <div className="px-6 py-4 border-b border-[#DCDBD4] flex items-center justify-between sticky top-0 bg-[#FAF9F6] z-10">
              <div>
                <h2 className="text-lg font-semibold tracking-[-0.015em] text-[#17191E]">
                  {selected.system_name}
                </h2>
                <div className="text-xs text-[#6B707B] font-mono mt-0.5">
                  {selected.document_name} · {selected.source_location}
                </div>
              </div>
              <button
                onClick={() => setSelected(null)}
                className="p-1.5 text-[#6B707B] hover:text-[#17191E]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 flex-1">
              {drawerError && (
                <div className="p-3 text-xs text-[#991B1B] bg-[#FDF4F4] border border-[#EBC7C7] rounded-[3px]">
                  {drawerError}
                </div>
              )}

              {/* Verification & Revalidation Audit Block */}
              <div className="border border-[#DCDBD4] rounded-[3px] p-4 bg-[#FAF9F6] space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-xs font-semibold text-[#17191E]">
                    Verification Status:{' '}
                    <span
                      className={
                        selected.verification_status === 'VERIFIED'
                          ? 'text-[#15803D]'
                          : 'text-[#B45309]'
                      }
                    >
                      {selected.verification_status}
                    </span>
                  </div>
                  <button
                    onClick={handleSingleRevalidate}
                    disabled={revalidatingSingle}
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-white bg-[#0F766E] hover:bg-[#115E59] rounded-[3px] disabled:opacity-50 whitespace-nowrap"
                  >
                    {revalidatingSingle ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    )}
                    Revalidate with Gemini
                  </button>
                </div>
                <p className="text-xs text-[#4B505C] leading-relaxed">
                  {selected.verification_notes || 'No audit notes recorded yet.'}
                </p>
                {selected.revalidated_at && (
                  <div className="text-[11px] font-mono text-[#7D828D]">
                    Last verified: {selected.revalidated_at}
                  </div>
                )}
              </div>

              {/* Verbatim Source Evidence */}
              <div className="border border-[#DCDBD4] rounded-[3px] p-4 bg-white">
                <div className="text-xs font-semibold text-[#17191E] mb-1.5">
                  Verbatim Source Evidence
                </div>
                <p className="text-xs font-mono text-[#3F4450] leading-relaxed whitespace-pre-wrap">
                  {selected.evidence_text || 'No verbatim quote captured.'}
                </p>
                <div className="mt-3 pt-2.5 border-t border-[#ECEAE3] text-xs text-[#5A5F6B] space-y-1">
                  <div>
                    <span className="font-semibold text-[#17191E]">KPA Decision:</span>{' '}
                    <span className="font-semibold">{selected.kpa_status}</span> — {selected.decision_reason}
                  </div>
                  <div>
                    <span className="font-semibold text-[#17191E]">Confidence:</span>{' '}
                    <span className="font-mono tabular-nums">
                      {Math.round(selected.confidence_score * 100)}% ({selected.confidence_band})
                    </span>{' '}
                    · Match:{' '}
                    <span className="font-mono tabular-nums">
                      {Math.round(selected.match_confidence * 100)}%
                    </span>
                  </div>
                </div>
              </div>

              {parseChanges(selected.changed_attributes).length > 0 && (
                <div className="border border-[#E6D5A9] bg-[#FDFBF5] rounded-[3px] p-4">
                  <div className="text-xs font-semibold text-[#78350F] mb-2">
                    Attribute Diff Against Master KPA Record ({selected.matched_kpa_system_id})
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {parseChanges(selected.changed_attributes).map((c, idx) => (
                      <div key={idx} className="grid grid-cols-3 gap-2 font-mono">
                        <span className="text-[#5A5F6B]">{formatDiffField(c.field)}</span>
                        <span className="text-[#8E929D] line-through">{c.existing_value}</span>
                        <span className="text-[#92400E] font-semibold">{c.extracted_value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Manual Correction Form */}
              <div className="space-y-3.5 pt-2 border-t border-[#ECEAE3]">
                <div className="text-sm font-semibold text-[#17191E]">
                  Manual Correction &amp; Override
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#5A5F6B] mb-1">
                      System Name
                    </label>
                    <input
                      type="text"
                      value={editForm.system_name}
                      onChange={(e) => setEditForm({ ...editForm, system_name: e.target.value })}
                      className="w-full px-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5A5F6B] mb-1">
                      Expanded Name
                    </label>
                    <input
                      type="text"
                      value={editForm.expanded_name}
                      onChange={(e) => setEditForm({ ...editForm, expanded_name: e.target.value })}
                      className="w-full px-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#5A5F6B] mb-1">
                      Adapter
                    </label>
                    <input
                      list="vendor-datalist"
                      value={editForm.vendor}
                      onChange={(e) => setEditForm({ ...editForm, vendor: e.target.value })}
                      className="w-full px-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px]"
                    />
                    <datalist id="vendor-datalist">
                      {(meta?.vendors || []).map((v) => (
                        <option key={v.id} value={v.name} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5A5F6B] mb-1">
                      Network Layer
                    </label>
                    <select
                      value={editForm.network_layer}
                      onChange={(e) => setEditForm({ ...editForm, network_layer: e.target.value })}
                      className="w-full px-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px] bg-white"
                    >
                      {(meta?.networkLayers || []).map((l) => (
                        <option key={l.id} value={l.name}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#5A5F6B] mb-1">
                      Interface Protocol
                    </label>
                    <select
                      value={editForm.adapter_category}
                      onChange={(e) =>
                        setEditForm({ ...editForm, adapter_category: e.target.value })
                      }
                      className="w-full px-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px] bg-white"
                    >
                      {(meta?.adapterCategories || []).map((a) => (
                        <option key={a.id} value={a.name}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5A5F6B] mb-1">
                      Detected Version
                    </label>
                    <input
                      type="text"
                      value={editForm.version_detected}
                      onChange={(e) =>
                        setEditForm({ ...editForm, version_detected: e.target.value })
                      }
                      placeholder="e.g., 24.2"
                      className="w-full px-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px] font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5A5F6B] mb-1">
                    System Description
                  </label>
                  <textarea
                    rows={3}
                    value={editForm.system_description}
                    onChange={(e) =>
                      setEditForm({ ...editForm, system_description: e.target.value })
                    }
                    className="w-full px-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px]"
                  />
                </div>
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-[#DCDBD4] bg-[#FAF9F6] flex flex-wrap items-center justify-between gap-3 sticky bottom-0">
              <button
                onClick={() => handleReject(selected)}
                disabled={saving || selected.review_status === 'REJECTED'}
                className="px-3 py-1.5 text-xs font-medium text-[#B91C1C] hover:bg-[#FDF4F4] border border-[#EBC7C7] rounded-[3px] disabled:opacity-40 whitespace-nowrap"
              >
                Reject Record
              </button>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleSaveEdit}
                  disabled={saving}
                  className="px-3.5 py-1.5 text-xs font-medium text-[#17191E] bg-white hover:bg-[#F3F2EE] border border-[#CECDC5] rounded-[3px] whitespace-nowrap"
                >
                  Save &amp; Re-Match
                </button>
                <button
                  onClick={() => handleApprove(selected)}
                  disabled={saving || selected.review_status === 'APPROVED'}
                  className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#17191E] hover:bg-[#2B2F39] rounded-[3px] disabled:bg-[#C8C6BC] whitespace-nowrap"
                >
                  {selected.kpa_status === 'NEW'
                    ? 'Approve & Add to KPA'
                    : selected.kpa_status === 'UPDATED'
                    ? 'Approve & Update KPA'
                    : 'Confirm Match'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
