import ExcelJS from 'exceljs';
import type Database from 'better-sqlite3';
import type {
  ChangeLogRecord,
  DocumentRecord,
  ExtractedSystemRecord,
  KpaCatalogRecord,
  ProcessingHistoryRecord,
} from '../types.ts';

export type ReportType =
  | 'complete_workbook'
  | 'all_extracted'
  | 'new_systems'
  | 'updated_systems'
  | 'existing_systems'
  | 'adapter_summary'
  | 'vendor_summary'
  | 'network_layer_summary'
  | 'extraction_audit'
  | 'kpa_catalog';

export type ReportFormat = 'xlsx' | 'csv';

function sanitizeCsvCell(val: unknown): string {
  const str = val == null ? '' : String(val);
  // Prevent CSV formula injection in spreadsheet clients
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function toCsv(headers: string[], rows: Array<Array<unknown>>): Buffer {
  const lines = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map((r) => r.map(sanitizeCsvCell).join(',')),
  ];
  return Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf-8');
}

function styleWorksheet(ws: ExcelJS.Worksheet): void {
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F172A' },
  };
  headerRow.alignment = { vertical: 'middle', horizontal: 'left' };
  headerRow.height = 24;

  ws.columns.forEach((col) => {
    let maxLen = 14;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      const len = String(cell.value ?? '').length;
      if (len > maxLen) maxLen = len;
    });
    col.width = Math.min(54, maxLen + 4);
  });
}

function formatChangedAttributes(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as Array<{
      field: string;
      existing_value: string;
      extracted_value: string;
    }>;
    if (!Array.isArray(parsed) || parsed.length === 0) return 'None';
    const labelMap: Record<string, string> = {
      vendor: 'Adapter',
      adapter_category: 'Interface Protocol',
      network_layer: 'Network Layer',
      version: 'Version',
    };
    return parsed
      .map((c) => `${labelMap[c.field] || c.field}: ${c.existing_value} -> ${c.extracted_value}`)
      .join('; ');
  } catch {
    return 'None';
  }
}

function getAllExtracted(db: Database.Database, kpaStatus?: string): ExtractedSystemRecord[] {
  if (kpaStatus) {
    return db
      .prepare(`
        SELECT es.*, d.filename as document_name
        FROM extracted_systems es
        JOIN documents d ON d.id = es.document_id
        WHERE es.kpa_status = ? AND es.review_status != 'REJECTED'
        ORDER BY es.created_at DESC, es.system_name ASC
      `)
      .all(kpaStatus) as ExtractedSystemRecord[];
  }
  return db
    .prepare(`
      SELECT es.*, d.filename as document_name
      FROM extracted_systems es
      JOIN documents d ON d.id = es.document_id
      WHERE es.review_status != 'REJECTED'
      ORDER BY es.created_at DESC, es.system_name ASC
    `)
    .all() as ExtractedSystemRecord[];
}

const EXTRACTED_HEADERS = [
  'System Name',
  'Normalized Name',
  'Expanded Name',
  'Adapter',
  'Network Layer',
  'Interface Protocol',
  'Version Detected',
  'KPA Status',
  'Matched KPA ID',
  'Match Confidence',
  'Changed Attributes',
  'Confidence Score',
  'Confidence Band',
  'Verification Status',
  'Verification Notes',
  'Revalidated At',
  'Review Status',
  'Source Document',
  'Source Location',
  'Description',
  'Classification Explanation',
  'KPA Decision Reason',
  'Evidence Excerpt',
  'Extraction Method',
  'Extracted At',
];

function extractedToRow(r: ExtractedSystemRecord): Array<unknown> {
  return [
    r.system_name,
    r.normalized_system_name,
    r.expanded_name || '',
    r.vendor,
    r.network_layer,
    r.adapter_category,
    r.version_detected || '',
    r.kpa_status,
    r.matched_kpa_system_id || '',
    `${Math.round((r.match_confidence || 0) * 100)}%`,
    formatChangedAttributes(r.changed_attributes),
    Number((r.confidence_score || 0).toFixed(2)),
    r.confidence_band,
    r.verification_status || 'UNVERIFIED',
    r.verification_notes || '',
    r.revalidated_at || '',
    r.review_status,
    r.document_name || `Doc #${r.document_id}`,
    r.source_location,
    r.system_description,
    r.classification_explanation,
    r.decision_reason,
    r.evidence_text,
    r.extraction_method,
    r.created_at,
  ];
}

export async function generateReportFile(
  db: Database.Database,
  reportType: ReportType,
  format: ReportFormat
): Promise<{ buffer: Buffer; filename: string; contentType: string }> {
  const stamp = new Date().toISOString().slice(0, 10);

  if (reportType === 'complete_workbook') {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Telecom KPA Catalog Intelligence';
    wb.created = new Date();

    const allSystems = getAllExtracted(db);
    const newSystems = allSystems.filter((s) => s.kpa_status === 'NEW');
    const updatedSystems = allSystems.filter((s) => s.kpa_status === 'UPDATED');
    const existingSystems = allSystems.filter((s) => s.kpa_status === 'EXISTING');
    const docs = db.prepare(`SELECT * FROM documents ORDER BY uploaded_at DESC`).all() as DocumentRecord[];
    const catalog = db.prepare(`SELECT * FROM kpa_catalog ORDER BY system_id ASC`).all() as KpaCatalogRecord[];

    // Sheet 1: Executive Summary
    const summaryWs = wb.addWorksheet('Executive Summary');
    summaryWs.addRow(['Metric', 'Value']);
    summaryWs.addRow(['Report Generated At', new Date().toISOString()]);
    summaryWs.addRow(['Total Documents Processed', docs.length]);
    summaryWs.addRow(['Total Active Extracted Systems', allSystems.length]);
    summaryWs.addRow(['Existing Systems (Matched)', existingSystems.length]);
    summaryWs.addRow(['New Systems (Not in Catalog)', newSystems.length]);
    summaryWs.addRow(['Updated Systems (Attributes Changed)', updatedSystems.length]);
    summaryWs.addRow(['Master KPA Catalog Size', catalog.length]);
    styleWorksheet(summaryWs);

    // Sheet 2-5: Extracted sets
    const addExtractedSheet = (name: string, items: ExtractedSystemRecord[]) => {
      const ws = wb.addWorksheet(name);
      ws.addRow(EXTRACTED_HEADERS);
      items.forEach((item) => ws.addRow(extractedToRow(item)));
      styleWorksheet(ws);
    };
    addExtractedSheet('All Extracted Systems', allSystems);
    addExtractedSheet('New Systems', newSystems);
    addExtractedSheet('Updated Systems', updatedSystems);
    addExtractedSheet('Existing Systems', existingSystems);

    // Sheet 6: Adapter Breakdown
    const vendorWs = wb.addWorksheet('Adapter Breakdown');
    const vendorRows = buildVendorSummary(allSystems);
    vendorWs.addRow(['Adapter', 'Total Systems', 'Existing', 'New', 'Updated', 'Avg Confidence', 'Interface Protocols']);
    vendorRows.forEach((r) => vendorWs.addRow(r));
    styleWorksheet(vendorWs);

    // Sheet 7: Network Layer Breakdown
    const layerWs = wb.addWorksheet('Network Layer Breakdown');
    const layerRows = buildLayerSummary(allSystems);
    layerWs.addRow(['Network Layer', 'Total Systems', 'Existing', 'New', 'Updated', 'Adapters Represented']);
    layerRows.forEach((r) => layerWs.addRow(r));
    styleWorksheet(layerWs);

    // Sheet 8: Master KPA Catalog
    const catWs = wb.addWorksheet('KPA Master Catalog');
    catWs.addRow([
      'System ID',
      'System Name',
      'Normalized Name',
      'Adapter',
      'Network Layer',
      'Interface Protocol',
      'Status',
      'Version',
      'Description',
      'Last Updated',
    ]);
    catalog.forEach((c) =>
      catWs.addRow([
        c.system_id,
        c.system_name,
        c.normalized_system_name,
        c.vendor,
        c.network_layer,
        c.adapter_category,
        c.existing_status,
        c.version,
        c.system_description,
        c.last_updated,
      ])
    );
    styleWorksheet(catWs);

    // Sheet 9: Extraction Audit Log
    const auditWs = wb.addWorksheet('Extraction Audit');
    const history = db
      .prepare(`
        SELECT ph.*, d.filename as document_name
        FROM processing_history ph
        JOIN documents d ON d.id = ph.document_id
        ORDER BY ph.created_at DESC
        LIMIT 500
      `)
      .all() as ProcessingHistoryRecord[];
    auditWs.addRow(['Timestamp', 'Document', 'Workflow Step', 'Status', 'Duration (ms)', 'Details']);
    history.forEach((h) =>
      auditWs.addRow([h.created_at, h.document_name || h.document_id, h.step_name, h.status, h.duration_ms, h.message])
    );
    styleWorksheet(auditWs);

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    return {
      buffer: buf,
      filename: `telecom_kpa_complete_report_${stamp}.xlsx`,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  let sheetTitle = 'Report';
  let headers: string[] = [];
  let rows: Array<Array<unknown>> = [];
  let baseFileName = `telecom_${reportType}_${stamp}`;

  if (reportType === 'all_extracted') {
    sheetTitle = 'All Extracted Systems';
    headers = EXTRACTED_HEADERS;
    rows = getAllExtracted(db).map(extractedToRow);
  } else if (reportType === 'new_systems') {
    sheetTitle = 'New Systems';
    headers = EXTRACTED_HEADERS;
    rows = getAllExtracted(db, 'NEW').map(extractedToRow);
  } else if (reportType === 'updated_systems') {
    sheetTitle = 'Updated Systems';
    headers = EXTRACTED_HEADERS;
    rows = getAllExtracted(db, 'UPDATED').map(extractedToRow);
  } else if (reportType === 'existing_systems') {
    sheetTitle = 'Existing Systems';
    headers = EXTRACTED_HEADERS;
    rows = getAllExtracted(db, 'EXISTING').map(extractedToRow);
  } else if (reportType === 'adapter_summary' || reportType === 'vendor_summary') {
    sheetTitle = 'Adapter-Wise Report';
    headers = ['Adapter', 'Total Systems', 'Existing', 'New', 'Updated', 'Avg Confidence', 'Interface Protocols'];
    rows = buildVendorSummary(getAllExtracted(db));
    baseFileName = `telecom_adapter_summary_${stamp}`;
  } else if (reportType === 'network_layer_summary') {
    sheetTitle = 'Network-Layer-Wise Report';
    headers = ['Network Layer', 'Total Systems', 'Existing', 'New', 'Updated', 'Adapters Represented'];
    rows = buildLayerSummary(getAllExtracted(db));
  } else if (reportType === 'extraction_audit') {
    sheetTitle = 'Extraction Audit Report';
    headers = ['Timestamp', 'Record Type', 'Entity / Document', 'Step / Action', 'Status', 'Details'];
    const history = db
      .prepare(`
        SELECT ph.*, d.filename as document_name
        FROM processing_history ph
        JOIN documents d ON d.id = ph.document_id
        ORDER BY ph.created_at DESC
        LIMIT 500
      `)
      .all() as ProcessingHistoryRecord[];
    const changes = db
      .prepare(`SELECT * FROM change_logs ORDER BY created_at DESC LIMIT 300`)
      .all() as ChangeLogRecord[];

    rows = [
      ...history.map((h) => [
        h.created_at,
        'PIPELINE',
        h.document_name || `Doc #${h.document_id}`,
        h.step_name,
        h.status,
        `${h.message} (${h.duration_ms}ms)`,
      ]),
      ...changes.map((c) => [
        c.created_at,
        c.entity_type,
        c.entity_id,
        c.action,
        c.actor,
        c.reason,
      ]),
    ];
  } else if (reportType === 'kpa_catalog') {
    sheetTitle = 'KPA Master Catalog';
    headers = [
      'System ID',
      'System Name',
      'Normalized Name',
      'Adapter',
      'Network Layer',
      'Interface Protocol',
      'Existing Status',
      'Version',
      'System Description',
      'Last Updated',
    ];
    const catalog = db.prepare(`SELECT * FROM kpa_catalog ORDER BY system_id ASC`).all() as KpaCatalogRecord[];
    rows = catalog.map((c) => [
      c.system_id,
      c.system_name,
      c.normalized_system_name,
      c.vendor,
      c.network_layer,
      c.adapter_category,
      c.existing_status,
      c.version,
      c.system_description,
      c.last_updated,
    ]);
    baseFileName = `kpa_master_catalog_${stamp}`;
  }

  if (format === 'csv') {
    return {
      buffer: toCsv(headers, rows),
      filename: `${baseFileName}.csv`,
      contentType: 'text/csv; charset=utf-8',
    };
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetTitle);
  ws.addRow(headers);
  rows.forEach((r) => ws.addRow(r));
  styleWorksheet(ws);

  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  return {
    buffer,
    filename: `${baseFileName}.xlsx`,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
}

function buildVendorSummary(systems: ExtractedSystemRecord[]): Array<Array<unknown>> {
  const map = new Map<
    string,
    { total: number; existing: number; newCnt: number; updated: number; confSum: number; adapters: Set<string> }
  >();

  for (const s of systems) {
    const entry = map.get(s.vendor) || {
      total: 0,
      existing: 0,
      newCnt: 0,
      updated: 0,
      confSum: 0,
      adapters: new Set<string>(),
    };
    entry.total += 1;
    if (s.kpa_status === 'EXISTING') entry.existing += 1;
    else if (s.kpa_status === 'NEW') entry.newCnt += 1;
    else if (s.kpa_status === 'UPDATED') entry.updated += 1;
    entry.confSum += s.confidence_score;
    entry.adapters.add(s.adapter_category);
    map.set(s.vendor, entry);
  }

  return Array.from(map.entries())
    .sort((a, b) => b[1].total - a[1].total)
    .map(([vendor, d]) => [
      vendor,
      d.total,
      d.existing,
      d.newCnt,
      d.updated,
      `${Math.round((d.confSum / Math.max(1, d.total)) * 100)}%`,
      Array.from(d.adapters).join('; '),
    ]);
}

function buildLayerSummary(systems: ExtractedSystemRecord[]): Array<Array<unknown>> {
  const map = new Map<
    string,
    { total: number; existing: number; newCnt: number; updated: number; vendors: Set<string> }
  >();

  for (const s of systems) {
    const entry = map.get(s.network_layer) || {
      total: 0,
      existing: 0,
      newCnt: 0,
      updated: 0,
      vendors: new Set<string>(),
    };
    entry.total += 1;
    if (s.kpa_status === 'EXISTING') entry.existing += 1;
    else if (s.kpa_status === 'NEW') entry.newCnt += 1;
    else if (s.kpa_status === 'UPDATED') entry.updated += 1;
    entry.vendors.add(s.vendor);
    map.set(s.network_layer, entry);
  }

  return Array.from(map.entries())
    .sort((a, b) => b[1].total - a[1].total)
    .map(([layer, d]) => [
      layer,
      d.total,
      d.existing,
      d.newCnt,
      d.updated,
      Array.from(d.vendors).join(', '),
    ]);
}
