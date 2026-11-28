export type KpaStatus = 'EXISTING' | 'NEW' | 'UPDATED';
export type SystemType = 'OLD' | 'NEW';
export type DisplayMatchStatus = 'Existing Match' | 'New System' | 'Needs Review';
export type ConfidenceBand = 'High' | 'Medium' | 'Low';
export type ReviewStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'AUTO_VALIDATED';
export type VerificationStatus = 'VERIFIED' | 'FLAGGED' | 'UNVERIFIED';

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

export interface KpaCatalogRecord {
  id: number;
  system_id: string;
  system_name: string;
  normalized_system_name: string;
  aliases: string; // JSON string array
  vendor: string;
  network_layer: string;
  system_description: string;
  adapter_category: string;
  existing_status: 'ACTIVE' | 'DEPRECATED' | 'PLANNED';
  version: string;
  last_updated: string;
}

export interface ChangedAttribute {
  field: string;
  existing_value: string;
  extracted_value: string;
}

export interface ExtractedSystemRecord {
  id: number;
  document_id: number;
  document_name?: string;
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
  system_type?: SystemType;
  match_status?: DisplayMatchStatus;
  matched_kpa_id: number | null;
  matched_kpa_system_id: string | null;
  match_confidence: number;
  changed_attributes: string; // JSON string of ChangedAttribute[]
  classification_explanation: string;
  decision_reason: string;
  review_status: ReviewStatus;
  verification_status: VerificationStatus;
  verification_notes: string;
  revalidated_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface VendorRecord {
  id: number;
  name: string;
  aliases: string; // JSON string array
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

export interface ProcessingHistoryRecord {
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
  entity_type: 'KPA_CATALOG' | 'EXTRACTED_SYSTEM' | 'TAXONOMY';
  entity_id: string;
  action: 'CREATE' | 'UPDATE' | 'APPROVE_NEW' | 'APPROVE_UPDATE' | 'REJECT' | 'DELETE';
  before_json: string | null;
  after_json: string | null;
  actor: string;
  reason: string;
  created_at: string;
}

export interface ReviewQueueRecord {
  id: number;
  extracted_system_id: number;
  reason: string;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  status: 'OPEN' | 'RESOLVED' | 'DISMISSED';
  resolution_notes: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface ExtractedChunk {
  location: string;
  text: string;
}

export interface ParsedDocument {
  filename: string;
  fileType: string;
  fileSize: number;
  pageOrSheetCount: number;
  ocrUsed: boolean;
  chunks: ExtractedChunk[];
  rawCharCount: number;
  warnings: string[];
}

export interface LlmExtractedCandidate {
  system_name: string;
  expanded_name: string | null;
  vendor: string;
  network_layer: string;
  adapter_category: string;
  system_description: string;
  version_detected: string | null;
  source_location: string;
  evidence_text: string;
  llm_confidence: number;
  classification_explanation: string;
  verification_status?: VerificationStatus;
  verification_notes?: string;
}

export interface KpaMatchResult {
  kpaStatus: KpaStatus;
  matchedRecord: KpaCatalogRecord | null;
  matchConfidence: number;
  changedAttributes: ChangedAttribute[];
  decisionReason: string;
}
