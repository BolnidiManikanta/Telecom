import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronRight,
  Download,
  Layers,
  Upload,
  X,
} from 'lucide-react';
import {
  deleteDocument,
  fetchDashboard,
  fetchDocuments,
  fetchExtractedSystems,
  fetchMeta,
  triggerReportDownload,
} from './api';
import { Step1ExtractView } from './components/Step1ExtractView';
import { Step2CatalogView } from './components/Step2CatalogView';
import { Step3LayerAdapterView } from './components/Step3LayerAdapterView';
import { IngestModal } from './components/IngestModal';
import { SystemInspectorDrawer } from './components/SystemInspectorDrawer';
import { ReportsView } from './components/ReportsView';
import { EvaluationView } from './components/EvaluationView';
import type {
  AppMeta,
  DashboardData,
  DocumentRecord,
  ExtractedSystemItem,
  ProcessDocumentResult,
} from './types';

type WorkflowStep = 1 | 2 | 3;

const WORKFLOW_STEPS: Array<{ step: WorkflowStep; label: string }> = [
  { step: 1, label: 'Extract System Names' },
  { step: 2, label: 'KPI Catalogue' },
  { step: 3, label: 'Network Layer & Adapter' },
];

function TelecomTowerMark() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 text-[#2D6A5B]"
      aria-hidden="true"
    >
      <circle cx="14" cy="9.5" r="1.6" fill="currentColor" />
      <path
        d="M10.4 6.4C8.9 7.8 8.9 11.2 10.4 12.6M17.6 6.4C19.1 7.8 19.1 11.2 17.6 12.6"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M7.8 4.2C5.2 6.8 5.2 12.2 7.8 14.8M20.2 4.2C22.8 6.8 22.8 12.2 20.2 14.8"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        opacity="0.7"
      />
      <path
        d="M14 11.5L9.5 25M14 11.5L18.5 25M11.2 19.8H16.8M10.2 23H17.8M12.2 16.5H15.8"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function App() {
  const [activeStep, setActiveStep] = useState<WorkflowStep>(1);

  const [meta, setMeta] = useState<AppMeta | null>(null);
  const [selectedModel, setSelectedModel] = useState('gemini-4-hydrogen');
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [selectedDocumentId, setSelectedDocumentId] = useState<number | 'ALL'>('ALL');
  const [extractedSystems, setExtractedSystems] = useState<ExtractedSystemItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [lastElapsedMs, setLastElapsedMs] = useState<number | null>(null);

  // Modals & Drawers
  const [ingestModalOpen, setIngestModalOpen] = useState(false);
  const [autoPickFiles, setAutoPickFiles] = useState(false);
  const [inspectedSystem, setInspectedSystem] = useState<ExtractedSystemItem | null>(null);
  const [utilityModal, setUtilityModal] = useState<'reports' | 'evaluation' | null>(null);

  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 4500);
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const [metaRes, dashRes, docsRes, sysRes] = await Promise.all([
        fetchMeta(),
        fetchDashboard(),
        fetchDocuments(),
        fetchExtractedSystems(
          selectedDocumentId === 'ALL' ? undefined : { documentId: selectedDocumentId }
        ),
      ]);
      setMeta(metaRes);
      setDashboard(dashRes);
      setDocuments(docsRes.documents);
      setExtractedSystems(sysRes.systems);
    } catch {
      // handled cleanly by empty states
    } finally {
      setLoading(false);
    }
  }, [selectedDocumentId]);

  useEffect(() => {
    fetchMeta()
      .then((m) => {
        setMeta(m);
        if (m.defaultModel) setSelectedModel(m.defaultModel);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll, refreshSignal]);

  const handleDataMutated = useCallback(
    (msg?: string) => {
      setRefreshSignal((s) => s + 1);
      if (msg) showToast(msg);
    },
    [showToast]
  );

  const handleDeleteDocument = async (docId: number) => {
    try {
      await deleteDocument(docId);
      if (selectedDocumentId === docId) {
        setSelectedDocumentId('ALL');
      }
      handleDataMutated('Removed document and associated extracted systems.');
    } catch {
      showToast('Failed to remove document.');
    }
  };

  const handleExtractionComplete = (results: ProcessDocumentResult[], elapsedMs: number) => {
    setLastElapsedMs(elapsedMs);
    const totalFound = results.reduce((sum, r) => sum + r.summary.totalDetected, 0);
    const stored = results.reduce(
      (sum, r) => sum + (r.summary.catalogStored ?? 0) + (r.summary.catalogUpdated ?? 0),
      0
    );
    if (results.length === 1 && results[0]?.document?.id) {
      setSelectedDocumentId(results[0].document.id);
    } else if (results.length > 1) {
      setSelectedDocumentId('ALL');
    }
    setActiveStep(1);
    handleDataMutated(
      `Extracted ${totalFound} system${totalFound === 1 ? '' : 's'} from ${results.length} document${results.length === 1 ? '' : 's'}${stored > 0 ? ` (${stored} synced to KPI Catalogue)` : ''}.`
    );
  };

  const openIngest = (triggerFilePicker: boolean) => {
    setAutoPickFiles(triggerFilePicker);
    setIngestModalOpen(true);
  };

  // Compute human-readable processing time from last run or recent pipeline logs
  const processingTimeLabel = useMemo(() => {
    if (lastElapsedMs && lastElapsedMs > 0) {
      return `${(lastElapsedMs / 1000).toFixed(1)}s`;
    }
    const recentDocs = dashboard?.recentDocuments || [];
    const recentLogs = dashboard?.recentLogs || [];
    if (recentDocs.length > 0 && recentLogs.length > 0) {
      const latestDocId = recentDocs[0].id;
      const totalMs = recentLogs
        .filter((l) => l.document_id === latestDocId && l.duration_ms > 0)
        .reduce((acc, l) => acc + l.duration_ms, 0);
      if (totalMs > 0) {
        return `${(totalMs / 1000).toFixed(1)}s`;
      }
    }
    return '—';
  }, [lastElapsedMs, dashboard]);

  const modelDisplayName = useMemo(() => {
    const latestModel = dashboard?.recentDocuments?.[0]?.model_used || selectedModel;
    if (latestModel === 'gemini-4-hydrogen') return 'Gemini 4';
    if (latestModel === 'gemini-3.1-flash-lite') return 'Gemini 3.1 Flash Lite';
    return latestModel;
  }, [dashboard, selectedModel]);

  return (
    <div className="min-h-screen bg-[#F8F7F4] text-[#17191E] flex flex-col">
      {/* Top Application Header Bar */}
      <header className="bg-white border-b border-[#E5E3DC] sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <button
            onClick={() => setActiveStep(1)}
            className="flex items-center gap-2.5 text-left min-w-0 shrink-0"
          >
            <TelecomTowerMark />
            <span className="font-display text-[18px] sm:text-[20px] font-bold tracking-[-0.02em] text-[#11181C] whitespace-nowrap">
              Telecom KPA Catalog Intelligence
            </span>
          </button>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={() => openIngest(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-[13px] font-medium text-[#11181C] bg-white hover:bg-[#F5F4F0] border border-[#D8D6CE] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-4 h-4 text-[#374151]" />
              <span className="hidden sm:inline">Upload Document</span>
            </button>

            <button
              onClick={() => triggerReportDownload('complete_workbook', 'xlsx')}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-[13px] font-medium text-[#11181C] bg-white hover:bg-[#F5F4F0] border border-[#D8D6CE] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4 text-[#374151]" />
              <span className="hidden md:inline">Export Excel</span>
            </button>

            <button
              onClick={() => openIngest(false)}
              className="inline-flex items-center gap-2 px-4 py-2 text-[13px] font-medium text-white bg-[#12352C] hover:bg-[#1B4A3E] rounded-lg transition-colors whitespace-nowrap shrink-0 shadow-xs"
            >
              <Layers className="w-4 h-4" />
              Ingest Documents
            </button>
          </div>
        </div>
      </header>

      {/* Main Centered Dashboard Workspace */}
      <main className="flex-1 w-full max-w-[1400px] mx-auto px-4 sm:px-8 pt-6 pb-10 space-y-6">
        {/* Centered 3-Step Workflow Navigation */}
        <nav
          aria-label="Extraction workflow steps"
          className="flex flex-wrap items-center justify-center gap-2 sm:gap-3"
        >
          {WORKFLOW_STEPS.map((item, idx) => {
            const isActive = activeStep === item.step;
            return (
              <div key={item.step} className="flex items-center gap-2 sm:gap-3">
                <button
                  onClick={() => setActiveStep(item.step)}
                  className={`inline-flex items-center gap-2.5 px-4 sm:px-5 py-2.5 rounded-xl text-[13.5px] font-semibold transition-all whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-[#12352C] text-white shadow-sm'
                      : 'bg-white text-[#1F2937] border border-[#E2E0D8] hover:border-[#C2BFB4] hover:bg-[#FAF9F6]'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center tabular-nums ${
                      isActive
                        ? 'bg-white text-[#12352C]'
                        : 'bg-[#5F6B7A] text-white'
                    }`}
                  >
                    {item.step}
                  </span>
                  <span>{item.label}</span>
                </button>

                {idx < WORKFLOW_STEPS.length - 1 && (
                  <ChevronRight
                    className="w-4 h-4 text-[#1F2937] shrink-0 hidden sm:block"
                    aria-hidden="true"
                  />
                )}
              </div>
            );
          })}
        </nav>

        {/* Active Workflow Step View */}
        {activeStep === 1 && (
          <Step1ExtractView
            systems={extractedSystems}
            loading={loading}
            documentCount={dashboard?.kpis.totalDocuments ?? 0}
            documents={documents}
            selectedDocumentId={selectedDocumentId}
            onSelectDocument={setSelectedDocumentId}
            modelDisplayName={modelDisplayName}
            processingTimeLabel={processingTimeLabel}
            onSelectSystem={(sys) => setInspectedSystem(sys)}
            onOpenUpload={() => openIngest(true)}
          />
        )}

        {activeStep === 2 && (
          <Step2CatalogView
            meta={meta}
            refreshSignal={refreshSignal}
            onDataMutated={handleDataMutated}
          />
        )}

        {activeStep === 3 && (
          <Step3LayerAdapterView
            systems={extractedSystems}
            loading={loading}
            meta={meta}
            selectedModel={selectedModel}
            documents={documents}
            selectedDocumentId={selectedDocumentId}
            onSelectDocument={setSelectedDocumentId}
            onSelectSystem={(sys) => setInspectedSystem(sys)}
            onDataMutated={handleDataMutated}
            onOpenUpload={() => openIngest(true)}
          />
        )}
      </main>

      {/* Subtle Footer Utility Links (Preserving Reports, Document History, and Benchmarks without clutter) */}
      <footer className="border-t border-[#E8E6DF] bg-[#F8F7F4] py-4 px-5 sm:px-8">
        <div className="max-w-[1400px] mx-auto flex flex-wrap items-center justify-between gap-3 text-xs text-[#6B7280]">
          <div className="tabular-nums">
            Master KPI Catalogue: <span className="font-medium text-[#374151]">{dashboard?.kpis.masterCatalogSize ?? 0}</span> records
            {' · '}
            Registered Adapters: <span className="font-medium text-[#374151]">{meta?.vendors.length ?? 0}</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button
              onClick={() => openIngest(false)}
              className="hover:text-[#12352C] font-medium transition-colors"
            >
              Ingested Documents ({dashboard?.kpis.totalDocuments ?? 0})
            </button>
            <button
              onClick={() => setUtilityModal('reports')}
              className="hover:text-[#12352C] font-medium transition-colors"
            >
              All Reports &amp; CSV Exports
            </button>
            <button
              onClick={() => setUtilityModal('evaluation')}
              className="hover:text-[#12352C] font-medium transition-colors"
            >
              Accuracy &amp; Benchmarks
            </button>
          </div>
        </div>
      </footer>

      {/* Document Upload & Ingestion Modal */}
      <IngestModal
        open={ingestModalOpen}
        autoOpenFilePicker={autoPickFiles}
        meta={meta}
        selectedModel={selectedModel}
        recentDocuments={dashboard?.recentDocuments || []}
        onModelChange={setSelectedModel}
        onClose={() => {
          setIngestModalOpen(false);
          setAutoPickFiles(false);
        }}
        onDeleteDocument={handleDeleteDocument}
        onExtractionComplete={handleExtractionComplete}
      />

      {/* System Evidence, Manual Edit & Gemini Revalidation Drawer */}
      <SystemInspectorDrawer
        system={inspectedSystem}
        meta={meta}
        selectedModel={selectedModel}
        onClose={() => setInspectedSystem(null)}
        onUpdated={(updated, msg) => {
          setInspectedSystem(updated);
          handleDataMutated(msg);
        }}
      />

      {/* Secondary Modals for All Reports & Benchmarks */}
      {utilityModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-5xl bg-[#F8F7F4] border border-[#E2E0D8] rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[88vh]">
            <div className="px-6 py-3.5 bg-white border-b border-[#E5E3DC] flex items-center justify-between">
              <span className="text-sm font-semibold text-[#11181C]">
                {utilityModal === 'reports'
                  ? 'All Structured Reports & Exports'
                  : 'Accuracy Verification & Benchmarks'}
              </span>
              <button
                onClick={() => setUtilityModal(null)}
                className="p-1.5 text-[#6B7280] hover:text-[#11181C] rounded-lg hover:bg-[#F3F2EE]"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto">
              {utilityModal === 'reports' ? (
                <ReportsView refreshSignal={refreshSignal} />
              ) : (
                <EvaluationView selectedModel={selectedModel} />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Quiet Toast Feedback */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#12352C] text-white border border-[#1E4F42] text-xs px-4 py-3 rounded-xl shadow-lg max-w-md flex items-center justify-between gap-4">
          <span>{toast}</span>
          <button
            onClick={() => setToast(null)}
            className="text-white/70 hover:text-white shrink-0"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
