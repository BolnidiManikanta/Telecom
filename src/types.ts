export type KpaStatus = 'EXISTING' | 'NEW' | 'UPDATED';
export type SystemType = 'OLD' | 'NEW';
export type DisplayMatchStatus = 'Existing Match' | 'New System' | 'Needs Review';
export type ConfidenceBand = 'High' | 'Medium' | 'Low';
export type ReviewStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'AUTO_VALIDATED';
export type VerificationStatus = 'VERIFIED' | 'FLAGGED' | 'UNVERIFIED';

export interface ModelOption {
  id: string;
  label: string;
  description: string;
}

export interface VendorRecord {
  id: number;
  name: string;
  aliases: string;
  notes: string;
  created_at: string;
}

export interface NetworkLayerRecord {
  id: number;
  name: string;
  description: string;
  created_at: string;
}

export interface AdapterCategoryRecord {
  id: number;
  name: string;
  protocol_hint: string;
  description: string;
  created_at: string;
}

export interface SampleDocumentInfo {
  id: string;
  filename: string;
  fileType: string;
  title: string;
  summary: string;
}

export interface AppMeta {
  defaultModel: string;
  supportedModels: ModelOption[];
  allowedExtensions: string[];
  maxFileSizeMb: number;
  vendors: VendorRecord[];
  networkLayers: NetworkLayerRecord[];
  adapterCategories: AdapterCategoryRecord[];
  sampleDocuments: SampleDocumentInfo[];
}

export interface DocumentRecord {
  id: number;
  filename: string;
  file_type: string;
  file_size: number;
  status: 'PROCESSING' | 'COMPLETED' | 'FAILED';
  page_or_sheet_count: number;
  chunk_count: number;
  systems_found: number;
  ocr_used: number;
  model_used: string;
  error_message: string | null;
  uploaded_at: string;
  processed_at: string | null;
}

export interface ChangedAttribute {
  field: string;
  existing_value: string;
  extracted_value: string;
}

export interface ExtractedSystemItem {
  id: number;
  document_id: number;
  document_name: string;
  system_name: string;
  normalized_system_name: string;
  expanded_name: string | null;
  vendor: string;
  network_layer: string;
  adapter_category: string;
  system_description: string;
  version_detected: string | null;
  source_location: string;
  evidence_text: string;
  extraction_method: string;
  confidence_score: number;
  confidence_band: ConfidenceBand;
  kpa_status: KpaStatus;
  matched_kpa_id: number | null;
  matched_kpa_system_id: string | null;
  match_confidence: number;
  changed_attributes: string;
  classification_explanation: string;
  decision_reason: string;
  review_status: ReviewStatus;
  verification_status: VerificationStatus;
  verification_notes: string;
  revalidated_at: string | null;
  created_at: string;
  updated_at: string;
  kpa_existing_name?: string | null;
  kpa_existing_vendor?: string | null;
  kpa_existing_layer?: string | null;
  kpa_existing_adapter?: string | null;
  kpa_existing_version?: string | null;
  kpa_existing_description?: string | null;
  review_reason?: string | null;
  review_priority?: 'HIGH' | 'MEDIUM' | 'LOW' | null;
  system_type?: SystemType;
  match_status?: DisplayMatchStatus;
}

export interface KpaCatalogRecord {
  id: number;
  system_id: string;
  system_name: string;
  normalized_system_name: string;
  aliases: string;
  vendor: string;
  network_layer: string;
  system_description: string;
  adapter_category: string;
  existing_status: 'ACTIVE' | 'DEPRECATED' | 'PLANNED';
  version: string;
  last_updated: string;
}

export interface ProcessingLogRecord {
  id: number;
  document_id: number;
  document_name?: string;
  step_name: string;
  status: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
  message: string;
  duration_ms: number;
  created_at: string;
}

export interface ChangeLogRecord {
  id: number;
  entity_type: string;
  entity_id: string;
  action: string;
  before_json: string | null;
  after_json: string | null;
  actor: string;
  reason: string;
  created_at: string;
}

export interface DashboardData {
  kpis: {
    totalDocuments: number;
    totalSystemsDetected: number;
    existingSystems: number;
    newSystems: number;
    updatedSystems: number;
    totalVendors: number;
    masterCatalogSize: number;
    extractionSuccessRate: number;
    pendingReviews: number;
  };
  networkLayerDistribution: Array<{ layer: string; count: number }>;
  distributionSource: 'extracted' | 'catalog_baseline';
  vendorBreakdown: Array<{
    vendor: string;
    total: number;
    existing: number;
    newCount: number;
    updated: number;
  }>;
  confidenceBreakdown: { High: number; Medium: number; Low: number };
  recentDocuments: DocumentRecord[];
  recentLogs: ProcessingLogRecord[];
}

export interface ProcessDocumentResult {
  document: DocumentRecord;
  extractedSystems: ExtractedSystemItem[];
  logs: Array<{ step: string; status: string; message: string; duration_ms: number }>;
  summary: {
    totalDetected: number;
    existing: number;
    newSystems: number;
    updated: number;
    verified?: number;
    flagged?: number;
    pendingReviews: number;
    catalogStored?: number;
    catalogUpdated?: number;
  };
}

export interface UnitTestSuiteReport {
  total: number;
  passed: number;
  failed: number;
  passRate: number;
  executedAt: string;
  results: Array<{
    suite: string;
    name: string;
    passed: boolean;
    details: string;
  }>;
}

export interface LiveBenchmarkReport {
  modelUsed: string;
  executedAt: string;
  durationMs: number;
  groundTruthCount: number;
  predictedCount: number;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  precision: number;
  recall: number;
  f1Score: number;
  exactSystemMatchAccuracy: number;
  vendorAccuracy: number;
  networkLayerAccuracy: number;
  kpaMatchingAccuracy: number;
  comparisons: Array<{
    expectedName: string;
    predictedName: string | null;
    matched: boolean;
    expectedVendor: string;
    predictedVendor: string | null;
    vendorCorrect: boolean;
    expectedLayer: string;
    predictedLayer: string | null;
    layerCorrect: boolean;
    expectedKpa: string;
    predictedKpa: string | null;
    kpaCorrect: boolean;
  }>;
  unexpectedExtractions: string[];
}

export type NavSection =
  | 'dashboard'
  | 'upload'
  | 'extracted'
  | 'classification'
  | 'catalog'
  | 'reports'
  | 'evaluation';
