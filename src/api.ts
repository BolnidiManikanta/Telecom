import type {
  AppMeta,
  ChangeLogRecord,
  DashboardData,
  ExtractedSystemItem,
  KpaCatalogRecord,
  LiveBenchmarkReport,
  ProcessDocumentResult,
  UnitTestSuiteReport,
} from './types';

async function handleJsonResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    if (!res.ok) {
      throw new Error(
        `Server returned a non-JSON ${res.status} response. The API or network gateway may be unavailable.`
      );
    }
    throw new Error('Server returned malformed JSON.');
  }
  if (!res.ok) {
    const msg =
      typeof (data as { error?: string }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed with status ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

export async function fetchMeta(): Promise<AppMeta> {
  const res = await fetch('/api/meta');
  return handleJsonResponse<AppMeta>(res);
}

export async function fetchDashboard(): Promise<DashboardData> {
  const res = await fetch('/api/dashboard');
  return handleJsonResponse<DashboardData>(res);
}

export async function uploadDocuments(
  files: File[],
  model: string
): Promise<{ results: ProcessDocumentResult[]; errors: Array<{ filename: string; error: string }> }> {
  const form = new FormData();
  files.forEach((f) => form.append('files', f));
  form.append('model', model);

  const res = await fetch('/api/documents/upload', {
    method: 'POST',
    body: form,
  });
  return handleJsonResponse(res);
}

export async function processSampleDocument(
  sampleId: string,
  model: string
): Promise<{ results: ProcessDocumentResult[]; errors: Array<{ filename: string; error: string }> }> {
  const res = await fetch('/api/documents/process-sample', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sampleId, model }),
  });
  return handleJsonResponse(res);
}

export async function deleteDocument(id: number): Promise<void> {
  const res = await fetch(`/api/documents/${id}`, { method: 'DELETE' });
  await handleJsonResponse(res);
}

export async function fetchExtractedSystems(filters?: {
  vendor?: string;
  layer?: string;
  kpaStatus?: string;
  reviewStatus?: string;
  search?: string;
  documentId?: number;
}): Promise<{ systems: ExtractedSystemItem[] }> {
  const qs = new URLSearchParams();
  if (filters?.vendor && filters.vendor !== 'ALL') qs.set('vendor', filters.vendor);
  if (filters?.layer && filters.layer !== 'ALL') qs.set('layer', filters.layer);
  if (filters?.kpaStatus && filters.kpaStatus !== 'ALL') qs.set('kpaStatus', filters.kpaStatus);
  if (filters?.reviewStatus && filters.reviewStatus !== 'ALL') qs.set('reviewStatus', filters.reviewStatus);
  if (filters?.search?.trim()) qs.set('search', filters.search.trim());
  if (filters?.documentId) qs.set('documentId', String(filters.documentId));

  const res = await fetch(`/api/extracted-systems?${qs.toString()}`);
  return handleJsonResponse(res);
}

export async function updateExtractedSystemApi(
  id: number,
  payload: Partial<{
    system_name: string;
    expanded_name: string | null;
    vendor: string;
    network_layer: string;
    adapter_category: string;
    system_description: string;
    version_detected: string | null;
    classification_explanation: string;
  }>
): Promise<{ system: ExtractedSystemItem }> {
  const res = await fetch(`/api/extracted-systems/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJsonResponse(res);
}

export async function approveExtractedSystemApi(
  id: number,
  notes?: string
): Promise<{ extractedSystem: ExtractedSystemItem; catalogRecord: KpaCatalogRecord | null }> {
  const res = await fetch(`/api/extracted-systems/${id}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ notes }),
  });
  return handleJsonResponse(res);
}

export async function rejectExtractedSystemApi(
  id: number,
  reason?: string
): Promise<{ system: ExtractedSystemItem }> {
  const res = await fetch(`/api/extracted-systems/${id}/reject`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return handleJsonResponse(res);
}

export async function revalidateExtractedSystemApi(
  id: number,
  options?: { useGemini?: boolean; model?: string }
): Promise<{
  system: ExtractedSystemItem;
  previousStatus: string;
  newStatus: string;
  verificationNotes: string;
}> {
  const res = await fetch(`/api/extracted-systems/${id}/revalidate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options || { useGemini: true }),
  });
  return handleJsonResponse(res);
}

export async function revalidateAllSystemsApi(options?: {
  useGemini?: boolean;
  model?: string;
}): Promise<{
  totalProcessed: number;
  verifiedCount: number;
  flaggedCount: number;
  statusChangedCount: number;
}> {
  const res = await fetch('/api/extracted-systems/revalidate-all', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options || { useGemini: false }),
  });
  return handleJsonResponse(res);
}

export async function fetchKpaCatalog(filters?: {
  vendor?: string;
  layer?: string;
  status?: string;
  search?: string;
  sort?: 'recent' | 'id';
}): Promise<{ catalog: KpaCatalogRecord[] }> {
  const qs = new URLSearchParams();
  if (filters?.vendor && filters.vendor !== 'ALL') qs.set('vendor', filters.vendor);
  if (filters?.layer && filters.layer !== 'ALL') qs.set('layer', filters.layer);
  if (filters?.status && filters.status !== 'ALL') qs.set('status', filters.status);
  if (filters?.search?.trim()) qs.set('search', filters.search.trim());
  if (filters?.sort) qs.set('sort', filters.sort);

  const res = await fetch(`/api/kpa-catalog?${qs.toString()}`);
  return handleJsonResponse(res);
}

export async function createKpaCatalogApi(payload: {
  system_name: string;
  aliases?: string[];
  vendor: string;
  network_layer: string;
  system_description: string;
  adapter_category: string;
  existing_status?: 'ACTIVE' | 'DEPRECATED' | 'PLANNED';
  version?: string;
}): Promise<{ record: KpaCatalogRecord }> {
  const res = await fetch('/api/kpa-catalog', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJsonResponse(res);
}

export async function updateKpaCatalogApi(
  id: number,
  payload: Partial<{
    system_name: string;
    aliases: string[];
    vendor: string;
    network_layer: string;
    system_description: string;
    adapter_category: string;
    existing_status: 'ACTIVE' | 'DEPRECATED' | 'PLANNED';
    version: string;
  }>
): Promise<{ record: KpaCatalogRecord }> {
  const res = await fetch(`/api/kpa-catalog/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJsonResponse(res);
}

export async function deleteKpaCatalogApi(id: number): Promise<void> {
  const res = await fetch(`/api/kpa-catalog/${id}`, { method: 'DELETE' });
  await handleJsonResponse(res);
}

export async function createTaxonomyEntryApi(payload: {
  type: 'vendor' | 'network_layer' | 'adapter_category';
  name: string;
  notes?: string;
  aliases?: string[];
  protocol_hint?: string;
}): Promise<void> {
  const res = await fetch('/api/taxonomy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  await handleJsonResponse(res);
}

export async function fetchChangeLogs(): Promise<{ logs: ChangeLogRecord[] }> {
  const res = await fetch('/api/change-logs');
  return handleJsonResponse(res);
}

export async function fetchReportSummary(): Promise<{
  counts: {
    all_extracted: number;
    new_systems: number;
    updated_systems: number;
    existing_systems: number;
    kpa_catalog: number;
    extraction_audit: number;
  };
}> {
  const res = await fetch('/api/reports/summary');
  return handleJsonResponse(res);
}

export function triggerReportDownload(reportType: string, format: 'xlsx' | 'csv'): void {
  const url = `/api/reports/download?type=${encodeURIComponent(reportType)}&format=${encodeURIComponent(format)}`;
  const a = document.createElement('a');
  a.href = url;
  a.download = '';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function runUnitTestsApi(): Promise<UnitTestSuiteReport> {
  const res = await fetch('/api/evaluation/unit-tests', { method: 'POST' });
  return handleJsonResponse(res);
}

export async function runLiveBenchmarkApi(model: string): Promise<LiveBenchmarkReport> {
  const res = await fetch('/api/evaluation/live-benchmark', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model }),
  });
  return handleJsonResponse(res);
}
