import { useCallback, useEffect, useState } from 'react';
import {
  Download,
  Menu,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  deleteDocument,
  fetchDashboard,
  fetchMeta,
  triggerReportDownload,
} from './api';
import { DashboardView } from './components/DashboardView';
import { UploadView } from './components/UploadView';
import { ExtractedSystemsView } from './components/ExtractedSystemsView';
import { ClassificationView } from './components/ClassificationView';
import { KpaCatalogView } from './components/KpaCatalogView';
import { ReportsView } from './components/ReportsView';
import { EvaluationView } from './components/EvaluationView';
import type { AppMeta, DashboardData, NavSection } from './types';

const NAV_ITEMS: Array<{
  id: NavSection;
  index: string;
  label: string;
  breadcrumb: string;
}> = [
  { id: 'dashboard', index: '01', label: 'Overview', breadcrumb: 'Overview' },
  { id: 'upload', index: '02', label: 'Ingest & Extract', breadcrumb: 'Ingest & Extract' },
  { id: 'extracted', index: '03', label: 'Extracted Systems', breadcrumb: 'Extracted Systems' },
  { id: 'classification', index: '04', label: 'Verify & Classify', breadcrumb: 'Verify & Classify' },
  { id: 'catalog', index: '05', label: 'KPA Catalog', breadcrumb: 'Master KPA Catalog' },
  { id: 'reports', index: '06', label: 'Reports & Exports', breadcrumb: 'Reports & Exports' },
  { id: 'evaluation', index: '07', label: 'Accuracy & Audit', breadcrumb: 'Accuracy & Audit' },
];

export default function App() {
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [meta, setMeta] = useState<AppMeta | null>(null);
  const [selectedModel, setSelectedModel] = useState('gemini-4-hydrogen');
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 4500);
  }, []);

  const refreshAll = useCallback(async () => {
    setDashboardLoading(true);
    try {
      const [metaRes, dashRes] = await Promise.all([fetchMeta(), fetchDashboard()]);
      setMeta(metaRes);
      setDashboard(dashRes);
    } catch {
      // handled cleanly in subviews
    } finally {
      setDashboardLoading(false);
    }
  }, []);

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
      handleDataMutated('Removed document and associated extraction rows.');
    } catch {
      showToast('Failed to remove document.');
    }
  };

  const currentNavItem = NAV_ITEMS.find((n) => n.id === activeNav) || NAV_ITEMS[0];
  const pendingCount = dashboard?.kpis.pendingReviews ?? 0;

  return (
    <div className="min-h-screen bg-[#F3F2EE] text-[#17191E] flex">
      {/* Desktop Architectural Graphite Navigation Rail */}
      <aside className="hidden lg:flex lg:flex-col w-60 bg-[#17191E] text-[#E6E5DF] border-r border-[#272A33] shrink-0 sticky top-0 h-screen">
        <div className="h-14 px-5 border-b border-[#272A33] flex items-center">
          <button
            onClick={() => setActiveNav('dashboard')}
            className="text-[15px] font-semibold tracking-[-0.02em] text-white whitespace-nowrap"
          >
            KPA Telecom Ledger
          </button>
        </div>

        <nav className="flex-1 py-4 px-3 space-y-0.5 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveNav(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2 text-[13px] rounded-[3px] transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#262932] text-white font-medium'
                    : 'text-[#A0A4AE] hover:text-white hover:bg-[#1F222A]'
                }`}
              >
                <span className="flex items-center gap-3 truncate">
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? 'text-[#2DD4BF]' : 'text-[#626672]'
                    }`}
                  >
                    {item.index}
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'classification' && pendingCount > 0 && (
                  <span className="font-mono tabular-nums text-[11px] text-[#F59E0B] font-medium">
                    {pendingCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="px-5 py-4 border-t border-[#272A33] text-[11px] text-[#8E929D] space-y-1">
          <div className="text-[#C8CBD3] font-medium">Catalog Repository</div>
          <div className="font-mono tabular-nums">
            {dashboard?.kpis.masterCatalogSize ?? 0} KPA records · {meta?.vendors.length ?? 0} adapters
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-[#17191E] text-[#E6E5DF] border-r border-[#272A33] h-full flex flex-col">
            <div className="h-14 px-5 border-b border-[#272A33] flex items-center justify-between">
              <span className="text-[15px] font-semibold tracking-[-0.02em] text-white">
                KPA Telecom Ledger
              </span>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="p-1 text-[#A0A4AE] hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-0.5">
              {NAV_ITEMS.map((item) => {
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 text-[13px] rounded-[3px] ${
                      active
                        ? 'bg-[#262932] text-white font-medium'
                        : 'text-[#A0A4AE] hover:text-white hover:bg-[#1F222A]'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <span className="font-mono text-[11px] text-[#2DD4BF]">{item.index}</span>
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>
          <div
            className="flex-1 bg-black/50"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Workspace Canvas */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb Left + 1-2 Crisp Single-Line Actions Right */}
        <header className="h-14 bg-[#FAF9F6] border-b border-[#DCDBD4] px-5 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-[#4B505C] hover:text-[#17191E]"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-[13px] truncate">
              <span className="text-[#6B707B] whitespace-nowrap">KPA Ledger</span>
              <span className="text-[#C4C2B9]">/</span>
              <span className="font-semibold text-[#17191E] truncate">
                {currentNavItem.breadcrumb}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={() => triggerReportDownload('complete_workbook', 'xlsx')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#17191E] bg-white hover:bg-[#F3F2EE] border border-[#CECDC5] rounded-[3px] transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel
            </button>
            <button
              onClick={() => setActiveNav('upload')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#17191E] hover:bg-[#2B2F39] rounded-[3px] transition-colors whitespace-nowrap shrink-0"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              Ingest Documents
            </button>
          </div>
        </header>

        {/* Quiet Feedback Toast */}
        {toast && (
          <div className="fixed bottom-5 right-5 z-50 bg-[#17191E] text-[#FAF9F6] border border-[#2F333E] text-xs px-4 py-2.5 rounded-[3px] shadow-md max-w-md flex items-center justify-between gap-4">
            <span>{toast}</span>
            <button
              onClick={() => setToast(null)}
              className="text-[#9699A3] hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <main className="flex-1 p-5 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activeNav === 'dashboard' && (
            <DashboardView
              data={dashboard}
              loading={dashboardLoading}
              onNavigate={setActiveNav}
              onDeleteDocument={handleDeleteDocument}
            />
          )}

          {activeNav === 'upload' && (
            <UploadView
              meta={meta}
              selectedModel={selectedModel}
              onModelChange={setSelectedModel}
              onProcessingComplete={() =>
                handleDataMutated('Extraction verified — detected systems stored and synced in KPA Catalog.')
              }
              onNavigate={setActiveNav}
            />
          )}

          {activeNav === 'extracted' && (
            <ExtractedSystemsView
              meta={meta}
              selectedModel={selectedModel}
              refreshSignal={refreshSignal}
              onDataMutated={handleDataMutated}
              onNavigate={setActiveNav}
            />
          )}

          {activeNav === 'classification' && (
            <ClassificationView
              selectedModel={selectedModel}
              refreshSignal={refreshSignal}
              onDataMutated={handleDataMutated}
              onNavigate={setActiveNav}
            />
          )}

          {activeNav === 'catalog' && (
            <KpaCatalogView
              meta={meta}
              refreshSignal={refreshSignal}
              onDataMutated={handleDataMutated}
            />
          )}

          {activeNav === 'reports' && <ReportsView refreshSignal={refreshSignal} />}

          {activeNav === 'evaluation' && <EvaluationView selectedModel={selectedModel} />}
        </main>
      </div>
    </div>
  );
}
