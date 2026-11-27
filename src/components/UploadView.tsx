import { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Loader2,
  Play,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { processSampleDocument, uploadDocuments } from '../api';
import type { AppMeta, NavSection, ProcessDocumentResult } from '../types';

interface UploadViewProps {
  meta: AppMeta | null;
  selectedModel: string;
  onModelChange: (model: string) => void;
  onProcessingComplete: () => void;
  onNavigate: (section: NavSection) => void;
}

const PIPELINE_STEPS = [
  'Format detection & text/table parsing (OCR if scanned)',
  'Pass 1: Hybrid Gemini contextual system extraction + telecom rules',
  'Pass 2: Independent Gemini verification, grounding & recall audit',
  'Canonical normalization & cross-chunk deduplication',
  'Adapter attribution & network layer / interface protocol classification',
  'Deterministic KPA matching & automatic KPA Catalog storage',
];

export function UploadView({
  meta,
  selectedModel,
  onModelChange,
  onProcessingComplete,
  onNavigate,
}: UploadViewProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [batchErrors, setBatchErrors] = useState<Array<{ filename: string; error: string }>>([]);
  const [results, setResults] = useState<ProcessDocumentResult[]>([]);

  const handleFilesAdded = (fileList: FileList | null) => {
    if (!fileList) return;
    const incoming = Array.from(fileList);
    setSelectedFiles((prev) => {
      const existingKeys = new Set(prev.map((f) => `${f.name}-${f.size}`));
      const unique = incoming.filter((f) => !existingKeys.has(`${f.name}-${f.size}`));
      return [...prev, ...unique].slice(0, 12);
    });
    setErrorMsg(null);
  };

  const removeFile = (index: number) => {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const startStepProgress = () => {
    setActiveStepIdx(0);
    return window.setInterval(() => {
      setActiveStepIdx((prev) => (prev < PIPELINE_STEPS.length - 1 ? prev + 1 : prev));
    }, 1800);
  };

  const handleProcessUpload = async () => {
    if (selectedFiles.length === 0) return;
    setProcessing(true);
    setErrorMsg(null);
    setBatchErrors([]);
    const timer = startStepProgress();

    try {
      const res = await uploadDocuments(selectedFiles, selectedModel);
      setResults(res.results);
      setBatchErrors(res.errors);
      setSelectedFiles([]);
      onProcessingComplete();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Document processing failed.');
    } finally {
      window.clearInterval(timer);
      setActiveStepIdx(PIPELINE_STEPS.length - 1);
      setProcessing(false);
    }
  };

  const handleRunSample = async (sampleId: string) => {
    setProcessing(true);
    setErrorMsg(null);
    setBatchErrors([]);
    const timer = startStepProgress();

    try {
      const res = await processSampleDocument(sampleId, selectedModel);
      setResults(res.results);
      setBatchErrors(res.errors);
      onProcessingComplete();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to process sample document.');
    } finally {
      window.clearInterval(timer);
      setActiveStepIdx(PIPELINE_STEPS.length - 1);
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-[#DCDBD4]">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-[#17191E]">
            Document Ingestion &amp; Two-Pass Verified Extraction
          </h1>
          <p className="text-sm text-[#5A5F6B] mt-1">
            Every uploaded file undergoes Pass-1 contextual extraction and Pass-2 grounding verification, then automatically stores and syncs detected systems into the Master KPA Catalog.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <label htmlFor="model-select" className="text-xs font-medium text-[#5A5F6B] whitespace-nowrap">
            Extraction Model
          </label>
          <select
            id="model-select"
            value={selectedModel}
            onChange={(e) => onModelChange(e.target.value)}
            disabled={processing}
            className="text-xs font-medium bg-white border border-[#CECDC5] rounded-[3px] px-3 py-2 text-[#17191E] focus:outline-none focus:border-[#0F766E]"
          >
            {(meta?.supportedModels || []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Split Ingestion Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-[#DCDBD4] rounded-[3px] p-5 flex flex-col justify-between">
          <div>
            <div className="pb-3 mb-4 border-b border-[#ECEAE3]">
              <h2 className="text-[15px] font-semibold text-[#17191E]">Upload Source Documents</h2>
              <p className="text-xs text-[#6B707B] mt-0.5">
                PDF (with automatic scanned-page OCR), XLSX, XLS, CSV, DOCX, TXT, LOG, CFG, JSON, XML, PNG, JPG · Max {meta?.maxFileSizeMb ?? 20} MB
              </p>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                handleFilesAdded(e.dataTransfer.files);
              }}
              onClick={() => inputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
              }}
              className={`border border-dashed rounded-[3px] p-8 text-center cursor-pointer transition-colors ${
                dragActive
                  ? 'border-[#0F766E] bg-[#F0FAF8]'
                  : 'border-[#C8C6BC] hover:border-[#8E8C83] bg-[#FAF9F6]'
              }`}
            >
              <UploadCloud className="w-7 h-7 text-[#5A5F6B] mx-auto mb-2.5" />
              <p className="text-sm font-medium text-[#17191E]">
                Drop network HLDs, inventory spreadsheets, or NOC dumps here
              </p>
              <p className="text-xs text-[#6B707B] mt-1">
                Click to select up to 12 files simultaneously
              </p>
              <input
                ref={inputRef}
                type="file"
                multiple
                accept=".pdf,.xlsx,.xls,.csv,.docx,.txt,.md,.log,.cfg,.conf,.json,.xml,.png,.jpg,.jpeg"
                onChange={(e) => handleFilesAdded(e.target.files)}
                className="hidden"
              />
            </div>

            {selectedFiles.length > 0 && (
              <div className="mt-4 divide-y divide-[#ECEAE3] border border-[#DCDBD4] rounded-[3px]">
                {selectedFiles.map((file, idx) => (
                  <div
                    key={`${file.name}-${idx}`}
                    className="flex items-center justify-between px-3.5 py-2 text-[13px]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {file.name.endsWith('.csv') || file.name.endsWith('.xlsx') ? (
                        <FileSpreadsheet className="w-4 h-4 text-[#0F766E] shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 text-[#6B707B] shrink-0" />
                      )}
                      <span className="truncate font-medium text-[#17191E]">{file.name}</span>
                      <span className="text-xs font-mono text-[#6B707B] shrink-0">
                        {(file.size / 1024).toFixed(1)} KB
                      </span>
                    </div>
                    <button
                      onClick={() => removeFile(idx)}
                      disabled={processing}
                      className="p-1 text-[#8E929D] hover:text-[#B91C1C]"
                      title="Remove file"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-5 pt-4 border-t border-[#ECEAE3] flex items-center justify-between gap-3">
            <span className="text-xs font-mono text-[#6B707B] tabular-nums">
              {selectedFiles.length} file{selectedFiles.length === 1 ? '' : 's'} staged
            </span>
            <button
              onClick={handleProcessUpload}
              disabled={selectedFiles.length === 0 || processing}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0F766E] hover:bg-[#115E59] disabled:bg-[#C8C6BC] disabled:cursor-not-allowed rounded-[3px] transition-colors whitespace-nowrap shrink-0"
            >
              {processing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Extracting &amp; Verifying...
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  Extract &amp; Verify Files
                </>
              )}
            </button>
          </div>
        </section>

        {/* Reference Sample Specs */}
        <section className="lg:col-span-5 bg-white border border-[#DCDBD4] rounded-[3px] p-5">
          <div className="pb-3 mb-3 border-b border-[#ECEAE3]">
            <h2 className="text-[15px] font-semibold text-[#17191E]">
              Reference Telecom Test Documents
            </h2>
            <p className="text-xs text-[#6B707B] mt-0.5">
              Execute the live 2-pass Gemini extraction &amp; KPA matching workflow on realistic specifications.
            </p>
          </div>

          <div className="divide-y divide-[#ECEAE3]">
            {(meta?.sampleDocuments || []).map((sample) => (
              <div key={sample.id} className="py-3.5 first:pt-1 last:pb-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-[#17191E]">{sample.title}</div>
                    <div className="text-[11px] font-mono text-[#6B707B] mt-0.5 truncate">
                      {sample.filename}
                    </div>
                  </div>
                  <button
                    onClick={() => handleRunSample(sample.id)}
                    disabled={processing}
                    className="px-3 py-1.5 text-xs font-medium text-[#17191E] hover:text-white hover:bg-[#17191E] border border-[#CECDC5] hover:border-[#17191E] rounded-[3px] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    Run Live
                  </button>
                </div>
                <p className="text-xs text-[#5A5F6B] mt-1.5 leading-relaxed">{sample.summary}</p>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Live Two-Pass Progress Ledger */}
      {processing && (
        <div className="bg-white border border-[#0F766E]/40 rounded-[3px] p-5">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-[#17191E] mb-3">
            <Loader2 className="w-4 h-4 text-[#0F766E] animate-spin" />
            Running Two-Pass Extraction, Verification &amp; KPA Alignment
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2 text-xs">
            {PIPELINE_STEPS.map((step, idx) => (
              <div
                key={step}
                className={`py-1.5 border-b border-[#EFECE6] ${
                  idx < activeStepIdx
                    ? 'text-[#15803D] font-medium'
                    : idx === activeStepIdx
                    ? 'text-[#0F766E] font-semibold'
                    : 'text-[#9A9EA8]'
                }`}
              >
                <span className="font-mono mr-2">0{idx + 1}.</span>
                {step}
              </div>
            ))}
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="bg-[#FDF4F4] border border-[#EBC7C7] rounded-[3px] p-4 flex items-start gap-3 text-sm text-[#991B1B]">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">Ingestion Failed</div>
            <div className="mt-0.5 text-xs leading-relaxed">{errorMsg}</div>
          </div>
        </div>
      )}

      {batchErrors.length > 0 && (
        <div className="bg-[#FDFBF5] border border-[#E6D5A9] rounded-[3px] p-4 text-xs text-[#78350F] space-y-1">
          <div className="font-semibold text-sm">Partial Batch Warnings</div>
          {batchErrors.map((be, i) => (
            <div key={i}>
              <span className="font-mono font-medium">{be.filename}:</span> {be.error}
            </div>
          ))}
        </div>
      )}

      {/* Immediate Results Sheet */}
      {results.map((res) => (
        <section key={res.document.id} className="bg-white border border-[#DCDBD4] rounded-[3px] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DCDBD4] flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                <h3 className="text-[15px] font-semibold text-[#17191E]">{res.document.filename}</h3>
              </div>
              <div className="text-xs text-[#5A5F6B] mt-1 font-mono tabular-nums">
                {res.summary.totalDetected} systems ·{' '}
                <span className="text-[#15803D] font-medium">{res.summary.existing} Existing</span> ·{' '}
                <span className="text-[#0F766E] font-medium">{res.summary.newSystems} New</span> ·{' '}
                <span className="text-[#B45309] font-medium">{res.summary.updated} Updated</span>
                {typeof res.summary.verified === 'number' && (
                  <>
                    {' '}· <span className="text-[#15803D]">{res.summary.verified} Verified</span>
                    {res.summary.flagged ? ` · ${res.summary.flagged} Flagged` : ''}
                  </>
                )}
                {(res.summary.catalogStored || res.summary.catalogUpdated) ? (
                  <>
                    {' '}·{' '}
                    <span className="text-[#0F766E] font-semibold">
                      {(res.summary.catalogStored ?? 0) + (res.summary.catalogUpdated ?? 0)} saved to KPA Catalog
                    </span>
                  </>
                ) : null}
              </div>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                onClick={() => onNavigate('extracted')}
                className="px-3 py-1.5 text-xs font-medium text-[#17191E] bg-white hover:bg-[#F3F2EE] border border-[#CECDC5] rounded-[3px] whitespace-nowrap"
              >
                Inspect &amp; Revalidate
              </button>
              <button
                onClick={() => onNavigate('catalog')}
                className="px-3 py-1.5 text-xs font-medium text-white bg-[#0F766E] hover:bg-[#115E59] rounded-[3px] whitespace-nowrap"
              >
                View in KPA Catalog
              </button>
            </div>
          </div>

          {/* Step Log Strip */}
          <div className="px-5 py-3 bg-[#FAF9F6] border-b border-[#ECEAE3] space-y-1">
            {res.logs.map((l, i) => (
              <div key={i} className="flex items-baseline justify-between gap-4 text-xs">
                <div className="text-[#4B505C]">
                  <span className="font-semibold text-[#17191E]">{l.step}:</span> {l.message}
                </div>
                <span className="font-mono tabular-nums text-[#6B707B] shrink-0">
                  {l.duration_ms > 0 ? `${l.duration_ms}ms` : l.status}
                </span>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-[#DCDBD4] text-[11px] font-medium text-[#6B707B] bg-white">
                  <th className="py-2.5 px-4">System Name</th>
                  <th className="py-2.5 px-3">Adapter</th>
                  <th className="py-2.5 px-3">Network Layer</th>
                  <th className="py-2.5 px-3">KPA Catalog Record</th>
                  <th className="py-2.5 px-3">Audit</th>
                  <th className="py-2.5 px-3">Source Location</th>
                  <th className="py-2.5 px-4 text-right">Confidence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE6]">
                {res.extractedSystems.map((sys) => (
                  <tr key={sys.id} className="hover:bg-[#F9F8F5]">
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-[#17191E]">{sys.system_name}</div>
                      {sys.expanded_name && (
                        <div className="text-[11px] text-[#6B707B]">{sys.expanded_name}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-[#2D313A]">{sys.vendor}</td>
                    <td className="py-2.5 px-3 text-[#2D313A]">{sys.network_layer}</td>
                    <td className="py-2.5 px-3 text-xs whitespace-nowrap">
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
                          <span className="font-mono text-[#17191E] font-medium">
                            {sys.matched_kpa_system_id}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#6B707B] mt-0.5">
                        {sys.kpa_status === 'NEW'
                          ? 'Stored in KPA Catalog'
                          : sys.kpa_status === 'UPDATED'
                          ? 'Synced to KPA Catalog'
                          : 'Baseline Matched'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-xs font-medium whitespace-nowrap">
                      <span
                        className={
                          sys.verification_status === 'VERIFIED'
                            ? 'text-[#15803D]'
                            : 'text-[#B45309]'
                        }
                      >
                        {sys.verification_status === 'VERIFIED' ? 'Verified' : 'Flagged'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-xs font-mono text-[#5A5F6B]">
                      {sys.source_location}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                      <span
                        className={
                          sys.confidence_band === 'High'
                            ? 'text-[#15803D] font-semibold'
                            : sys.confidence_band === 'Medium'
                            ? 'text-[#B45309] font-semibold'
                            : 'text-[#B91C1C] font-semibold'
                        }
                      >
                        {Math.round(sys.confidence_score * 100)}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
