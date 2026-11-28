import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Loader2,
  Play,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { uploadDocuments } from '../api';
import type { AppMeta, DocumentRecord, ProcessDocumentResult } from '../types';

interface IngestModalProps {
  open: boolean;
  autoOpenFilePicker?: boolean;
  meta: AppMeta | null;
  selectedModel: string;
  recentDocuments: DocumentRecord[];
  onModelChange: (model: string) => void;
  onClose: () => void;
  onDeleteDocument: (docId: number) => Promise<void>;
  onExtractionComplete: (results: ProcessDocumentResult[], elapsedMs: number) => void;
}

const PIPELINE_STEPS = [
  'Format detection & text/table parsing (OCR if scanned)',
  'Pass 1: Hybrid Gemini contextual system extraction + telecom rules',
  'Pass 2: Independent Gemini verification, grounding & recall audit',
  'Canonical normalization & cross-chunk deduplication',
  'Adapter attribution & network layer / interface protocol classification',
  'Deterministic KPA matching & automatic KPA Catalog storage',
];

export function IngestModal({
  open,
  autoOpenFilePicker = false,
  meta,
  selectedModel,
  recentDocuments,
  onModelChange,
  onClose,
  onDeleteDocument,
  onExtractionComplete,
}: IngestModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [batchErrors, setBatchErrors] = useState<Array<{ filename: string; error: string }>>([]);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  useEffect(() => {
    if (open && autoOpenFilePicker) {
      const t = window.setTimeout(() => {
        inputRef.current?.click();
      }, 60);
      return () => window.clearTimeout(t);
    }
  }, [open, autoOpenFilePicker]);

  if (!open) return null;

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

  const handleProcessUpload = async () => {
    if (selectedFiles.length === 0) return;
    setProcessing(true);
    setErrorMsg(null);
    setBatchErrors([]);
    setActiveStepIdx(0);

    const startedAt = performance.now();
    const timer = window.setInterval(() => {
      setActiveStepIdx((prev) => (prev < PIPELINE_STEPS.length - 1 ? prev + 1 : prev));
    }, 1800);

    try {
      const res = await uploadDocuments(selectedFiles, selectedModel);
      const elapsedMs = Math.round(performance.now() - startedAt);
      setBatchErrors(res.errors);
      setSelectedFiles([]);
      if (res.results.length > 0) {
        onExtractionComplete(res.results, elapsedMs);
        if (res.errors.length === 0) {
          onClose();
        }
      } else if (res.errors.length > 0) {
        setErrorMsg(res.errors.map((e) => `${e.filename}: ${e.error}`).join(' | '));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Document processing failed.');
    } finally {
      window.clearInterval(timer);
      setActiveStepIdx(PIPELINE_STEPS.length - 1);
      setProcessing(false);
    }
  };

  const handleDelete = async (docId: number) => {
    setDeletingId(docId);
    try {
      await onDeleteDocument(docId);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-2xl bg-white border border-[#E2E0D8] rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 border-b border-[#ECEAE3] bg-[#FAF9F6] flex items-center justify-between gap-4">
          <div>
            <h2 className="text-[17px] font-semibold text-[#11181C]">
              Ingest &amp; Extract Telecom Documents
            </h2>
            <p className="text-xs text-[#6B7280] mt-0.5">
              Two-pass Gemini extraction, verification, and automatic KPI/KPA catalogue mapping.
            </p>
          </div>
          <button
            onClick={onClose}
            disabled={processing}
            className="p-1.5 text-[#6B7280] hover:text-[#11181C] rounded-lg hover:bg-[#ECEAE3] transition-colors disabled:opacity-40"
            aria-label="Close ingestion modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          {/* Model Selector Row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#EFECE6]">
            <span className="text-xs font-medium text-[#4B5563]">
              Supported: PDF (with OCR), XLSX, XLS, CSV, DOCX, TXT, LOG, CFG, JSON, XML, PNG, JPG · Max{' '}
              {meta?.maxFileSizeMb ?? 20} MB
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <label htmlFor="modal-model-select" className="text-xs font-medium text-[#4B5563]">
                Model
              </label>
              <select
                id="modal-model-select"
                value={selectedModel}
                onChange={(e) => onModelChange(e.target.value)}
                disabled={processing}
                className="text-xs font-medium bg-white border border-[#D8D6CE] rounded-lg px-2.5 py-1.5 text-[#11181C] focus:outline-none focus:border-[#12352C]"
              >
                {(meta?.supportedModels || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Drag & Drop Zone */}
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
            onClick={() => !processing && inputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !processing) inputRef.current?.click();
            }}
            className={`border border-dashed rounded-xl p-7 text-center cursor-pointer transition-colors ${
              dragActive
                ? 'border-[#12352C] bg-[#ECF5EC]'
                : 'border-[#CBC8BE] hover:border-[#12352C]/60 bg-[#FAF9F6]'
            }`}
          >
            <UploadCloud className="w-7 h-7 text-[#12352C] mx-auto mb-2" />
            <p className="text-sm font-semibold text-[#11181C]">
              Drop network HLDs, inventory spreadsheets, or NOC dumps here
            </p>
            <p className="text-xs text-[#6B7280] mt-1">
              Click to browse · up to 12 files simultaneously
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

          {/* Staged Files */}
          {selectedFiles.length > 0 && (
            <div className="divide-y divide-[#EFECE6] border border-[#E5E3DC] rounded-xl overflow-hidden">
              {selectedFiles.map((file, idx) => (
                <div
                  key={`${file.name}-${idx}`}
                  className="flex items-center justify-between px-4 py-2.5 text-[13px] bg-white"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {file.name.endsWith('.csv') || file.name.endsWith('.xlsx') ? (
                      <FileSpreadsheet className="w-4 h-4 text-[#12352C] shrink-0" />
                    ) : (
                      <FileText className="w-4 h-4 text-[#6B7280] shrink-0" />
                    )}
                    <span className="truncate font-medium text-[#11181C]">{file.name}</span>
                    <span className="text-xs font-mono text-[#6B7280] shrink-0 tabular-nums">
                      {(file.size / 1024).toFixed(1)} KB
                    </span>
                  </div>
                  <button
                    onClick={() => removeFile(idx)}
                    disabled={processing}
                    className="p-1 text-[#9CA3AF] hover:text-[#B91C1C]"
                    title="Remove file"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Live 6-Step Progress */}
          {processing && (
            <div className="bg-[#F3F9F3] border border-[#D4E6D4] rounded-xl p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#12352C]">
                <Loader2 className="w-4 h-4 animate-spin" />
                Running Two-Pass Extraction, Verification &amp; KPI Catalogue Sync...
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                {PIPELINE_STEPS.map((step, idx) => (
                  <div
                    key={step}
                    className={
                      idx < activeStepIdx
                        ? 'text-[#157A34] font-medium'
                        : idx === activeStepIdx
                        ? 'text-[#12352C] font-semibold'
                        : 'text-[#9CA3AF]'
                    }
                  >
                    <span className="font-mono mr-1.5">0{idx + 1}.</span>
                    {step}
                  </div>
                ))}
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="bg-[#FDF4F4] border border-[#EBC7C7] rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-[#991B1B]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">Ingestion Failed</div>
                <div className="mt-0.5 leading-relaxed">{errorMsg}</div>
              </div>
            </div>
          )}

          {batchErrors.length > 0 && (
            <div className="bg-[#FDFBF5] border border-[#E6D5A9] rounded-xl p-3.5 text-xs text-[#78350F] space-y-1">
              <div className="font-semibold">Partial Batch Warnings</div>
              {batchErrors.map((be, i) => (
                <div key={i}>
                  <span className="font-mono font-medium">{be.filename}:</span> {be.error}
                </div>
              ))}
            </div>
          )}

          {/* Previously Ingested Documents */}
          {recentDocuments.length > 0 && (
            <div className="pt-2 border-t border-[#EFECE6]">
              <div className="text-xs font-semibold text-[#11181C] mb-2">
                Ingested Documents ({recentDocuments.length})
              </div>
              <div className="divide-y divide-[#EFECE6] border border-[#E5E3DC] rounded-xl max-h-44 overflow-y-auto">
                {recentDocuments.map((doc) => (
                  <div
                    key={doc.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs bg-white"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#11181C] truncate flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#157A34] shrink-0" />
                        <span className="truncate">{doc.filename}</span>
                      </div>
                      <div className="text-[11px] text-[#6B7280] font-mono tabular-nums mt-0.5 pl-5">
                        {doc.systems_found} systems · {doc.model_used} · {doc.uploaded_at.slice(0, 16)}
                      </div>
                    </div>
                    <button
                      onClick={() => handleDelete(doc.id)}
                      disabled={deletingId === doc.id || processing}
                      title="Remove document and its extracted systems"
                      className="p-1.5 text-[#9CA3AF] hover:text-[#B91C1C] disabled:opacity-40 shrink-0"
                    >
                      {deletingId === doc.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-[#ECEAE3] bg-[#FAF9F6] flex items-center justify-between gap-3">
          <span className="text-xs font-mono text-[#6B7280] tabular-nums">
            {selectedFiles.length} file{selectedFiles.length === 1 ? '' : 's'} staged
          </span>
          <div className="flex items-center gap-2.5">
            <button
              onClick={onClose}
              disabled={processing}
              className="px-4 py-2 text-xs font-medium text-[#1F2937] bg-white hover:bg-[#F3F2EE] border border-[#D8D6CE] rounded-lg transition-colors disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              onClick={handleProcessUpload}
              disabled={selectedFiles.length === 0 || processing}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#12352C] hover:bg-[#1B4A3E] disabled:bg-[#C8C6BC] disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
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
        </div>
      </div>
    </div>
  );
}
