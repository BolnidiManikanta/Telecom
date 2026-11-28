import { useEffect, useState } from 'react';
import { Loader2, ShieldCheck, X } from 'lucide-react';
import {
  approveExtractedSystemApi,
  rejectExtractedSystemApi,
  revalidateExtractedSystemApi,
  updateExtractedSystemApi,
} from '../api';
import type { AppMeta, ChangedAttribute, ExtractedSystemItem } from '../types';

interface SystemInspectorDrawerProps {
  system: ExtractedSystemItem | null;
  meta: AppMeta | null;
  selectedModel: string;
  onClose: () => void;
  onUpdated: (updated: ExtractedSystemItem, toastMsg: string) => void;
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

export function SystemInspectorDrawer({
  system,
  meta,
  selectedModel,
  onClose,
  onUpdated,
}: SystemInspectorDrawerProps) {
  const [current, setCurrent] = useState<ExtractedSystemItem | null>(system);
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
  const [revalidating, setRevalidating] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);

  useEffect(() => {
    setCurrent(system);
    setDrawerError(null);
    if (system) {
      setEditForm({
        system_name: system.system_name,
        expanded_name: system.expanded_name || '',
        vendor: system.vendor,
        network_layer: system.network_layer,
        adapter_category: system.adapter_category,
        version_detected: system.version_detected || '',
        system_description: system.system_description,
        classification_explanation: system.classification_explanation,
      });
    }
  }, [system]);

  if (!current) return null;

  const handleSingleRevalidate = async () => {
    setRevalidating(true);
    setDrawerError(null);
    try {
      const res = await revalidateExtractedSystemApi(current.id, {
        useGemini: true,
        model: selectedModel,
      });
      setCurrent(res.system);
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
      onUpdated(
        res.system,
        `Revalidated "${res.system.system_name}" (${res.system.verification_status} · ${res.newStatus}).`
      );
    } catch (err) {
      setDrawerError(err instanceof Error ? err.message : 'Revalidation failed.');
    } finally {
      setRevalidating(false);
    }
  };

  const handleSaveEdit = async () => {
    setSaving(true);
    setDrawerError(null);
    try {
      const res = await updateExtractedSystemApi(current.id, {
        system_name: editForm.system_name,
        expanded_name: editForm.expanded_name || null,
        vendor: editForm.vendor,
        network_layer: editForm.network_layer,
        adapter_category: editForm.adapter_category,
        version_detected: editForm.version_detected || null,
        system_description: editForm.system_description,
        classification_explanation: editForm.classification_explanation,
      });
      setCurrent(res.system);
      onUpdated(
        res.system,
        `Saved edits to "${res.system.system_name}" and recalculated KPA match.`
      );
    } catch (err) {
      setDrawerError(err instanceof Error ? err.message : 'Failed to save changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async () => {
    setSaving(true);
    setDrawerError(null);
    try {
      const res = await approveExtractedSystemApi(current.id);
      setCurrent(res.extractedSystem);
      onUpdated(
        res.extractedSystem,
        res.catalogRecord
          ? `Approved "${current.system_name}" into KPI Catalogue (${res.catalogRecord.system_id}).`
          : `Validated "${current.system_name}".`
      );
    } catch (err) {
      setDrawerError(err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleReject = async () => {
    setSaving(true);
    setDrawerError(null);
    try {
      const res = await rejectExtractedSystemApi(current.id);
      setCurrent(res.system);
      onUpdated(res.system, `Marked "${current.system_name}" as rejected / false positive.`);
    } catch (err) {
      setDrawerError(err instanceof Error ? err.message : 'Rejection failed.');
    } finally {
      setSaving(false);
    }
  };

  const diffs = parseChanges(current.changed_attributes);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/35">
      <div className="w-full max-w-xl bg-white h-full overflow-y-auto border-l border-[#E2E0D8] flex flex-col shadow-xl">
        <div className="px-6 py-4 border-b border-[#E5E3DC] flex items-center justify-between sticky top-0 bg-[#FAF9F6] z-10">
          <div className="min-w-0 pr-3">
            <h2 className="text-lg font-semibold tracking-[-0.015em] text-[#11181C] truncate">
              {current.system_name}
            </h2>
            <div className="text-xs text-[#6B7280] font-mono mt-0.5 truncate">
              {current.document_name} · {current.source_location}
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-[#6B7280] hover:text-[#11181C] rounded-lg hover:bg-[#ECEAE3] transition-colors"
            aria-label="Close inspector"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 flex-1">
          {drawerError && (
            <div className="p-3 text-xs text-[#991B1B] bg-[#FDF4F4] border border-[#EBC7C7] rounded-lg">
              {drawerError}
            </div>
          )}

          {/* Verification & Revalidation Audit */}
          <div className="border border-[#D4E6D4] rounded-xl p-4 bg-[#F3F9F3] space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#11181C]">
                <span>Status:</span>
                <span
                  className={
                    (current.match_status ||
                      (current.verification_status === 'FLAGGED' ? 'Needs Review' : 'Existing Match')) ===
                    'Needs Review'
                      ? 'text-[#92400E]'
                      : 'text-[#157A34]'
                  }
                >
                  {current.match_status ||
                    (current.verification_status === 'FLAGGED'
                      ? 'Needs Review'
                      : current.kpa_status === 'NEW'
                      ? 'New System'
                      : 'Existing Match')}
                </span>
                <span
                  className={
                    (current.system_type ?? (current.kpa_status === 'NEW' || !current.matched_kpa_system_id ? 'NEW' : 'OLD')) ===
                    'NEW'
                      ? 'inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-[#E4F4E4] text-[#157A34] border border-[#C6E5C6]'
                      : 'inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-[#F1F1EE] text-[#4B5563] border border-[#DCDAD2]'
                  }
                >
                  {current.system_type ??
                    (current.kpa_status === 'NEW' || !current.matched_kpa_system_id ? 'NEW' : 'OLD')}
                </span>
              </div>
              <button
                onClick={handleSingleRevalidate}
                disabled={revalidating}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#12352C] hover:bg-[#1B4A3E] rounded-lg disabled:opacity-50 whitespace-nowrap transition-colors"
              >
                {revalidating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                Revalidate with Gemini
              </button>
            </div>
            <p className="text-xs text-[#374151] leading-relaxed">
              {current.verification_notes || 'No audit notes recorded yet.'}
            </p>
            {current.revalidated_at && (
              <div className="text-[11px] font-mono text-[#6B7280]">
                Last verified: {current.revalidated_at}
              </div>
            )}
          </div>

          {/* Verbatim Source Evidence */}
          <div className="border border-[#E5E3DC] rounded-xl p-4 bg-white">
            <div className="text-xs font-semibold text-[#11181C] mb-1.5">
              Verbatim Source Evidence
            </div>
            <p className="text-xs font-mono text-[#374151] leading-relaxed whitespace-pre-wrap bg-[#FAF9F6] p-3 rounded-lg border border-[#EFECE6]">
              {current.evidence_text || 'No verbatim quote captured.'}
            </p>
            <div className="mt-3 pt-2.5 border-t border-[#EFECE6] text-xs text-[#4B5563] space-y-1">
              <div>
                <span className="font-semibold text-[#11181C]">KPA Decision:</span>{' '}
                <span className="font-semibold">{current.kpa_status}</span>
                {current.matched_kpa_system_id ? ` (${current.matched_kpa_system_id})` : ''} —{' '}
                {current.decision_reason}
              </div>
              <div>
                <span className="font-semibold text-[#11181C]">Confidence:</span>{' '}
                <span className="font-mono tabular-nums">
                  {Math.round(current.confidence_score * 100)}% ({current.confidence_band})
                </span>{' '}
                · Match:{' '}
                <span className="font-mono tabular-nums">
                  {Math.round(current.match_confidence * 100)}%
                </span>
              </div>
              {current.classification_explanation && (
                <div className="pt-1 text-[#4B5563]">
                  <span className="font-semibold text-[#11181C]">Rationale:</span>{' '}
                  {current.classification_explanation}
                </div>
              )}
            </div>
          </div>

          {diffs.length > 0 && (
            <div className="border border-[#E6D5A9] bg-[#FDFBF5] rounded-xl p-4">
              <div className="text-xs font-semibold text-[#78350F] mb-2">
                Attribute Diff Against Master KPI Record ({current.matched_kpa_system_id})
              </div>
              <div className="space-y-1.5 text-xs">
                {diffs.map((c, idx) => (
                  <div key={idx} className="grid grid-cols-3 gap-2 font-mono">
                    <span className="text-[#4B5563]">{formatDiffField(c.field)}</span>
                    <span className="text-[#9CA3AF] line-through">{c.existing_value}</span>
                    <span className="text-[#92400E] font-semibold">{c.extracted_value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Manual Correction Form */}
          <div className="space-y-3.5 pt-2 border-t border-[#ECEAE3]">
            <div className="text-sm font-semibold text-[#11181C]">
              Manual Correction &amp; Override
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#4B5563] mb-1">System Name</label>
                <input
                  type="text"
                  value={editForm.system_name}
                  onChange={(e) => setEditForm({ ...editForm, system_name: e.target.value })}
                  className="w-full px-3 py-1.5 text-[13px] border border-[#D8D6CE] rounded-lg focus:outline-none focus:border-[#12352C]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#4B5563] mb-1">
                  Expanded Name
                </label>
                <input
                  type="text"
                  value={editForm.expanded_name}
                  onChange={(e) => setEditForm({ ...editForm, expanded_name: e.target.value })}
                  className="w-full px-3 py-1.5 text-[13px] border border-[#D8D6CE] rounded-lg focus:outline-none focus:border-[#12352C]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#4B5563] mb-1">Adapter</label>
                <input
                  list="drawer-vendor-datalist"
                  value={editForm.vendor}
                  onChange={(e) => setEditForm({ ...editForm, vendor: e.target.value })}
                  className="w-full px-3 py-1.5 text-[13px] border border-[#D8D6CE] rounded-lg focus:outline-none focus:border-[#12352C]"
                />
                <datalist id="drawer-vendor-datalist">
                  {(meta?.vendors || []).map((v) => (
                    <option key={v.id} value={v.name} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#4B5563] mb-1">
                  Network Layer
                </label>
                <select
                  value={editForm.network_layer}
                  onChange={(e) => setEditForm({ ...editForm, network_layer: e.target.value })}
                  className="w-full px-3 py-1.5 text-[13px] border border-[#D8D6CE] rounded-lg bg-white focus:outline-none focus:border-[#12352C]"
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
                <label className="block text-xs font-medium text-[#4B5563] mb-1">
                  Interface Protocol
                </label>
                <select
                  value={editForm.adapter_category}
                  onChange={(e) => setEditForm({ ...editForm, adapter_category: e.target.value })}
                  className="w-full px-3 py-1.5 text-[13px] border border-[#D8D6CE] rounded-lg bg-white focus:outline-none focus:border-[#12352C]"
                >
                  {(meta?.adapterCategories || []).map((a) => (
                    <option key={a.id} value={a.name}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#4B5563] mb-1">
                  Detected Version
                </label>
                <input
                  type="text"
                  value={editForm.version_detected}
                  onChange={(e) => setEditForm({ ...editForm, version_detected: e.target.value })}
                  placeholder="e.g., 24.2"
                  className="w-full px-3 py-1.5 text-[13px] border border-[#D8D6CE] rounded-lg font-mono focus:outline-none focus:border-[#12352C]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#4B5563] mb-1">
                System Description
              </label>
              <textarea
                rows={3}
                value={editForm.system_description}
                onChange={(e) => setEditForm({ ...editForm, system_description: e.target.value })}
                className="w-full px-3 py-1.5 text-[13px] border border-[#D8D6CE] rounded-lg focus:outline-none focus:border-[#12352C]"
              />
            </div>
          </div>
        </div>

        <div className="px-6 py-3.5 border-t border-[#E5E3DC] bg-[#FAF9F6] flex flex-wrap items-center justify-between gap-3 sticky bottom-0">
          <button
            onClick={handleReject}
            disabled={saving || current.review_status === 'REJECTED'}
            className="px-3.5 py-2 text-xs font-medium text-[#B91C1C] hover:bg-[#FDF4F4] border border-[#EBC7C7] rounded-lg disabled:opacity-40 whitespace-nowrap transition-colors"
          >
            Reject Record
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={handleSaveEdit}
              disabled={saving}
              className="px-3.5 py-2 text-xs font-medium text-[#11181C] bg-white hover:bg-[#F3F2EE] border border-[#D8D6CE] rounded-lg whitespace-nowrap transition-colors"
            >
              Save &amp; Re-Match
            </button>
            <button
              onClick={handleApprove}
              disabled={saving || current.review_status === 'APPROVED'}
              className="px-4 py-2 text-xs font-medium text-white bg-[#12352C] hover:bg-[#1B4A3E] rounded-lg disabled:bg-[#C8C6BC] whitespace-nowrap transition-colors"
            >
              {current.kpa_status === 'NEW'
                ? 'Approve & Add to KPA'
                : current.kpa_status === 'UPDATED'
                ? 'Approve & Update KPA'
                : 'Confirm Match'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
