import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import {
  approveExtractedSystemApi,
  fetchExtractedSystems,
  rejectExtractedSystemApi,
  revalidateExtractedSystemApi,
} from '../api';
import type { ChangedAttribute, ExtractedSystemItem, NavSection } from '../types';

interface ClassificationViewProps {
  selectedModel: string;
  refreshSignal: number;
  onDataMutated: (toastMsg: string) => void;
  onNavigate: (section: NavSection) => void;
}

function parseDiffs(raw: string): ChangedAttribute[] {
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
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

export function ClassificationView({
  selectedModel,
  refreshSignal,
  onDataMutated,
  onNavigate,
}: ClassificationViewProps) {
  const [systems, setSystems] = useState<ExtractedSystemItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'ALL' | 'PENDING' | 'FLAGGED' | 'NEW' | 'UPDATED' | 'EXISTING'>('ALL');
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const filters =
        mode === 'PENDING'
          ? { reviewStatus: 'PENDING' }
          : mode === 'ALL' || mode === 'FLAGGED'
          ? {}
          : { kpaStatus: mode };
      const res = await fetchExtractedSystems(filters);
      let rows = res.systems.filter((s) => s.review_status !== 'REJECTED');
      if (mode === 'FLAGGED') {
        rows = rows.filter((s) => s.verification_status !== 'VERIFIED');
      }
      setSystems(rows);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [refreshSignal, mode]);

  const handleApprove = async (sys: ExtractedSystemItem) => {
    setBusyId(sys.id);
    try {
      const res = await approveExtractedSystemApi(sys.id);
      await load();
      onDataMutated(
        res.catalogRecord
          ? `Promoted "${sys.system_name}" to KPA Catalog (${res.catalogRecord.system_id}).`
          : `Validated "${sys.system_name}".`
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleRevalidate = async (sys: ExtractedSystemItem) => {
    setBusyId(sys.id);
    try {
      const res = await revalidateExtractedSystemApi(sys.id, {
        useGemini: true,
        model: selectedModel,
      });
      await load();
      onDataMutated(
        `Revalidated "${sys.system_name}": ${res.system.verification_status} (${res.newStatus}).`
      );
    } catch (err) {
      onDataMutated(err instanceof Error ? err.message : 'Revalidation failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (sys: ExtractedSystemItem) => {
    setBusyId(sys.id);
    try {
      await rejectExtractedSystemApi(sys.id);
      await load();
      onDataMutated(`Excluded "${sys.system_name}" from catalog updates.`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-[#DCDBD4]">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-[#17191E]">
            Verification Matrix &amp; KPA Governance
          </h1>
          <p className="text-sm text-[#5A5F6B] mt-1">
            Audit adapter attributions, network layer classifications, interface protocols, Pass-2 verification notes, and KPA attribute diffs.
          </p>
        </div>

        <div className="flex items-center border border-[#CECDC5] rounded-[3px] overflow-hidden shrink-0">
          {(
            [
              { id: 'ALL', label: 'All' },
              { id: 'PENDING', label: 'Pending' },
              { id: 'FLAGGED', label: 'Flagged' },
              { id: 'NEW', label: 'New' },
              { id: 'UPDATED', label: 'Updated' },
              { id: 'EXISTING', label: 'Existing' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setMode(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium border-r last:border-r-0 border-[#CECDC5] transition-colors whitespace-nowrap ${
                mode === tab.id
                  ? 'bg-[#17191E] text-white'
                  : 'bg-white text-[#5A5F6B] hover:text-[#17191E]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-[#DCDBD4] rounded-[3px] overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-14 bg-[#F3F2EE] rounded-[2px] animate-pulse" />
            ))}
          </div>
        ) : systems.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-medium text-[#17191E]">
              {mode === 'PENDING' || mode === 'FLAGGED'
                ? 'Queue clear — no records require attention in this filter'
                : 'No classified records available yet'}
            </p>
            <p className="text-xs text-[#6B707B] mt-1">
              Ingest telecom documents under Ingest &amp; Extract to generate verified KPA classifications.
            </p>
            {mode === 'ALL' && (
              <button
                onClick={() => onNavigate('upload')}
                className="mt-4 px-4 py-2 text-xs font-medium text-white bg-[#17191E] hover:bg-[#2B2F39] rounded-[3px]"
              >
                Ingest Documents
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-[#DCDBD4] bg-[#FAF9F6] text-[11px] font-medium text-[#6B707B]">
                  <th className="py-2.5 px-4">System Name</th>
                  <th className="py-2.5 px-3">KPA Catalog</th>
                  <th className="py-2.5 px-3">Adapter &amp; Layer</th>
                  <th className="py-2.5 px-3">Interface Protocol</th>
                  <th className="py-2.5 px-3">Verification</th>
                  <th className="py-2.5 px-3">Rationale &amp; Attribute Diff</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE6]">
                {systems.map((sys) => {
                  const diffs = parseDiffs(sys.changed_attributes);
                  return (
                    <tr key={sys.id} className="hover:bg-[#F9F8F5] transition-colors">
                      <td className="py-3 px-4 align-top">
                        <div className="font-medium text-[#17191E]">{sys.system_name}</div>
                        <div className="text-[11px] font-mono text-[#6B707B] mt-0.5">
                          {sys.matched_kpa_system_id ? sys.matched_kpa_system_id : 'Unmatched'}
                          {sys.version_detected ? ` · v${sys.version_detected}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3 align-top text-xs whitespace-nowrap">
                        <div
                          className={`font-semibold ${
                            sys.kpa_status === 'EXISTING'
                              ? 'text-[#15803D]'
                              : sys.kpa_status === 'NEW'
                              ? 'text-[#0F766E]'
                              : 'text-[#B45309]'
                          }`}
                        >
                          {sys.kpa_status}
                        </div>
                        {sys.match_confidence > 0 && (
                          <div className="font-mono tabular-nums text-[11px] text-[#6B707B] mt-0.5">
                            {Math.round(sys.match_confidence * 100)}% match
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        <div className="text-[#17191E] font-medium">{sys.vendor}</div>
                        <div
                          className={`text-xs mt-0.5 ${
                            sys.network_layer === 'Requires Review'
                              ? 'text-[#B45309] font-medium'
                              : 'text-[#5A5F6B]'
                          }`}
                        >
                          {sys.network_layer}
                        </div>
                      </td>
                      <td className="py-3 px-3 align-top text-xs text-[#4B505C]">
                        {sys.adapter_category}
                      </td>
                      <td className="py-3 px-3 align-top text-xs whitespace-nowrap">
                        <div
                          className={`font-semibold ${
                            sys.verification_status === 'VERIFIED'
                              ? 'text-[#15803D]'
                              : 'text-[#B45309]'
                          }`}
                        >
                          {sys.verification_status === 'VERIFIED' ? 'Verified' : 'Flagged'}
                        </div>
                        <div className="font-mono tabular-nums text-[11px] text-[#6B707B] mt-0.5">
                          {Math.round(sys.confidence_score * 100)}% ({sys.confidence_band})
                        </div>
                      </td>
                      <td className="py-3 px-3 align-top text-xs text-[#4B505C] max-w-md space-y-1.5">
                        <p className="leading-relaxed">{sys.classification_explanation}</p>
                        {sys.verification_notes && (
                          <p className="text-[#6B707B] text-[11px]">
                            Audit: {sys.verification_notes}
                          </p>
                        )}
                        {diffs.length > 0 && (
                          <div className="pt-1 border-t border-[#EFECE6] font-mono text-[11px] space-y-0.5">
                            {diffs.map((d, i) => (
                              <div key={i} className="text-[#92400E]">
                                {formatDiffField(d.field)}:{' '}
                                <span className="line-through text-[#8E929D]">{d.existing_value}</span>{' '}
                                -&gt; <span className="font-semibold">{d.extracted_value}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => handleRevalidate(sys)}
                            disabled={busyId === sys.id}
                            title="Revalidate evidence with Gemini"
                            className="p-1.5 text-[#5A5F6B] hover:text-[#0F766E] border border-[#DCDBD4] rounded-[3px] bg-white disabled:opacity-50"
                          >
                            {busyId === sys.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <ShieldCheck className="w-3.5 h-3.5" />
                            )}
                          </button>
                          {sys.review_status === 'APPROVED' ? (
                            <span className="text-xs font-semibold text-[#15803D] px-2">
                              Approved
                            </span>
                          ) : (
                            <>
                              <button
                                onClick={() => handleApprove(sys)}
                                disabled={busyId === sys.id}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#17191E] hover:bg-[#2B2F39] rounded-[3px] disabled:opacity-50"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {sys.kpa_status === 'NEW'
                                  ? 'Add'
                                  : sys.kpa_status === 'UPDATED'
                                  ? 'Update'
                                  : 'Approve'}
                              </button>
                              <button
                                onClick={() => handleReject(sys)}
                                disabled={busyId === sys.id}
                                title="Reject record"
                                className="p-1.5 text-[#8E929D] hover:text-[#B91C1C]"
                              >
                                <XCircle className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
