import 'dotenv/config';
import dns from 'node:dns';
import express from 'express';
import path from 'path';
import multer from 'multer';
import { z } from 'zod';
import { APP_CONFIG } from './server/config.ts';
import { configureSystemTlsAndProxy } from './server/utils/system_ca.ts';
import { getDb, SAMPLE_DOCUMENTS, recordChangeLog } from './server/database/db.ts';
import { areEquivalentSystems, normalizeSystemName } from './server/modules/deduplication.ts';
import { processUploadedDocument } from './server/modules/document_processor.ts';
import {
  approveExtractedSystemToCatalog,
  createKpaCatalogEntry,
  rejectExtractedSystem,
  revalidateAllActiveSystems,
  revalidateExtractedSystem,
  updateExtractedSystem,
  updateKpaCatalogEntry,
} from './server/modules/catalog_manager.ts';
import { generateReportFile, type ReportFormat, type ReportType } from './server/modules/report_generator.ts';
import { runDeterministicUnitTests, runLiveGeminiBenchmark } from './server/modules/evaluation.ts';
import type {
  AdapterCategoryRecord,
  ChangeLogRecord,
  DisplayMatchStatus,
  DocumentRecord,
  ExtractedSystemRecord,
  KpaCatalogRecord,
  NetworkLayerRecord,
  ProcessingHistoryRecord,
  SystemType,
  VendorRecord,
} from './server/types.ts';

dns.setDefaultResultOrder('ipv4first');
configureSystemTlsAndProxy();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: APP_CONFIG.maxFileSizeBytes,
    files: APP_CONFIG.maxFilesPerUpload,
  },
});

const KpaCreateSchema = z.object({
  system_name: z.string().min(2).max(120),
  aliases: z.array(z.string().max(120)).optional(),
  vendor: z.string().min(1).max(80),
  network_layer: z.string().min(1).max(80),
  system_description: z.string().max(800).default(''),
  adapter_category: z.string().min(1).max(100).default('General Mediation Adapter'),
  existing_status: z.enum(['ACTIVE', 'DEPRECATED', 'PLANNED']).optional(),
  version: z.string().max(60).optional(),
});

const KpaUpdateSchema = KpaCreateSchema.partial();

const ExtractedUpdateSchema = z.object({
  system_name: z.string().min(2).max(120).optional(),
  expanded_name: z.string().max(200).nullable().optional(),
  vendor: z.string().min(1).max(80).optional(),
  network_layer: z.string().min(1).max(80).optional(),
  adapter_category: z.string().min(1).max(100).optional(),
  system_description: z.string().max(800).optional(),
  version_detected: z.string().max(60).nullable().optional(),
  classification_explanation: z.string().max(600).optional(),
});

const TaxonomyCreateSchema = z.object({
  type: z.enum(['vendor', 'network_layer', 'adapter_category']),
  name: z.string().min(2).max(100),
  notes: z.string().max(400).optional(),
  aliases: z.array(z.string().max(80)).optional(),
  protocol_hint: z.string().max(160).optional(),
});

const ALLOWED_REPORTS = new Set<ReportType>([
  'complete_workbook',
  'all_extracted',
  'new_systems',
  'updated_systems',
  'existing_systems',
  'adapter_summary',
  'vendor_summary',
  'network_layer_summary',
  'extraction_audit',
  'kpa_catalog',
]);

async function startServer() {
  const db = getDb();
  const app = express();

  app.use(express.json({ limit: '4mb' }));

  // --- Config & Reference Meta ---
  app.get('/api/meta', (_req, res) => {
    const vendors = db.prepare(`SELECT * FROM vendors ORDER BY name ASC`).all() as VendorRecord[];
    const networkLayers = db.prepare(`SELECT * FROM network_layers ORDER BY name ASC`).all() as NetworkLayerRecord[];
    const adapterCategories = db
      .prepare(`SELECT * FROM adapter_categories ORDER BY name ASC`)
      .all() as AdapterCategoryRecord[];

    res.json({
      defaultModel: APP_CONFIG.defaultGeminiModel,
      supportedModels: APP_CONFIG.supportedModels,
      allowedExtensions: Array.from(APP_CONFIG.allowedExtensions),
      maxFileSizeMb: Math.round(APP_CONFIG.maxFileSizeBytes / (1024 * 1024)),
      vendors,
      networkLayers,
      adapterCategories,
      sampleDocuments: SAMPLE_DOCUMENTS.map(({ id, filename, fileType, title, summary }) => ({
        id,
        filename,
        fileType,
        title,
        summary,
      })),
    });
  });

  // Compute authoritative System Type (OLD/NEW) and display Match Status from actual KPI Catalogue matching
  function enrichExtractedRow<
    T extends {
      kpa_status: string;
      matched_kpa_system_id?: string | null;
      network_layer: string;
      kpa_existing_layer?: string | null;
      vendor?: string;
      verification_status?: string;
      review_status?: string;
    },
  >(row: T): T & { system_type: SystemType; match_status: DisplayMatchStatus } {
    const resolvedLayer =
      row.network_layer &&
      row.network_layer !== 'Requires Review' &&
      row.network_layer !== 'Other / Unknown'
        ? row.network_layer
        : row.kpa_existing_layer &&
          row.kpa_existing_layer !== 'Requires Review' &&
          row.kpa_existing_layer !== 'Other / Unknown'
        ? row.kpa_existing_layer
        : row.network_layer;

    // Based on actual KPI Catalogue matching:
    // Matched an existing Master KPI Catalogue entry (EXISTING/UPDATED) -> OLD
    // Newly identified without an existing Master KPI Catalogue match -> NEW
    const system_type: SystemType =
      row.kpa_status === 'NEW' || !row.matched_kpa_system_id ? 'NEW' : 'OLD';

    const layerUnresolved =
      !resolvedLayer ||
      resolvedLayer === 'Requires Review' ||
      resolvedLayer === 'Other / Unknown';
    const vendorUnknown = !row.vendor || row.vendor.trim() === '' || row.vendor === 'Unknown';
    const flaggedPending =
      row.verification_status === 'FLAGGED' && row.review_status !== 'APPROVED';

    let match_status: DisplayMatchStatus;
    if (layerUnresolved || vendorUnknown || flaggedPending) {
      match_status = 'Needs Review';
    } else if (system_type === 'OLD') {
      match_status = 'Existing Match';
    } else {
      match_status = 'New System';
    }

    return {
      ...row,
      network_layer: resolvedLayer,
      system_type,
      match_status,
    };
  }

  // Deduplicate extracted systems across documents so every unique telecom system appears once
  function deduplicateExtractedRows<
    T extends {
      system_name: string;
      expanded_name?: string | null;
      vendor?: string;
      normalized_system_name: string;
      kpa_status: string;
      matched_kpa_system_id?: string | null;
      network_layer: string;
      kpa_existing_layer?: string | null;
      verification_status?: string;
      confidence_score?: number;
      review_status?: string;
    },
  >(rows: T[]): Array<T & { system_type: SystemType; match_status: DisplayMatchStatus }> {
    const unique: Array<T & { system_type: SystemType; match_status: DisplayMatchStatus }> = [];
    for (const row of rows) {
      const enrichedRow = enrichExtractedRow(row);
      const existingIdx = unique.findIndex(
        (existing) =>
          (existing.matched_kpa_system_id &&
            enrichedRow.matched_kpa_system_id &&
            existing.matched_kpa_system_id === enrichedRow.matched_kpa_system_id) ||
          areEquivalentSystems(existing, enrichedRow, { strictCatalogMatch: true })
      );

      if (existingIdx === -1) {
        unique.push(enrichedRow);
      } else {
        const existing = unique[existingIdx];
        // Rows arrive newest-first; only replace with an older row if the newer row is unresolved while the older is resolved
        const existingResolved =
          existing.network_layer !== 'Requires Review' && existing.network_layer !== 'Other / Unknown';
        const incomingResolved =
          enrichedRow.network_layer !== 'Requires Review' && enrichedRow.network_layer !== 'Other / Unknown';
        if (incomingResolved && !existingResolved) {
          unique[existingIdx] = enrichedRow;
        }
      }
    }
    return unique;
  }

  // --- Dashboard Metrics & Analytics ---
  app.get('/api/dashboard', (_req, res) => {
    const docs = db.prepare(`SELECT * FROM documents ORDER BY uploaded_at DESC`).all() as DocumentRecord[];
    const rawActiveExtracted = db
      .prepare(`
        SELECT es.*, d.filename as document_name, kc.network_layer as kpa_existing_layer
        FROM extracted_systems es
        JOIN documents d ON d.id = es.document_id
        LEFT JOIN kpa_catalog kc ON kc.id = es.matched_kpa_id
        WHERE es.review_status != 'REJECTED'
        ORDER BY es.created_at DESC, es.id DESC
      `)
      .all() as Array<ExtractedSystemRecord & { kpa_existing_layer?: string | null }>;
    const activeExtracted = deduplicateExtractedRows(rawActiveExtracted);

    const catalogCount = (db.prepare(`SELECT COUNT(*) as c FROM kpa_catalog`).get() as { c: number }).c;
    const pendingReviews = (
      db.prepare(`SELECT COUNT(*) as c FROM review_queue WHERE status = 'OPEN'`).get() as { c: number }
    ).c;

    const existingCount = activeExtracted.filter((s) => s.kpa_status === 'EXISTING').length;
    const newCount = activeExtracted.filter((s) => s.kpa_status === 'NEW').length;
    const updatedCount = activeExtracted.filter((s) => s.kpa_status === 'UPDATED').length;

    const completedDocs = docs.filter((d) => d.status === 'COMPLETED').length;
    const extractionSuccessRate = docs.length > 0 ? Number(((completedDocs / docs.length) * 100).toFixed(1)) : 100;

    // Distinct vendors observed across catalog & extractions
    const vendorSet = new Set<string>();
    const vendorCounts = new Map<string, { vendor: string; total: number; existing: number; newCount: number; updated: number }>();
    const layerCounts = new Map<string, { layer: string; count: number }>();
    const confidenceCounts = { High: 0, Medium: 0, Low: 0 };

    for (const s of activeExtracted) {
      vendorSet.add(s.vendor);
      const vc = vendorCounts.get(s.vendor) || {
        vendor: s.vendor,
        total: 0,
        existing: 0,
        newCount: 0,
        updated: 0,
      };
      vc.total += 1;
      if (s.kpa_status === 'EXISTING') vc.existing += 1;
      else if (s.kpa_status === 'NEW') vc.newCount += 1;
      else if (s.kpa_status === 'UPDATED') vc.updated += 1;
      vendorCounts.set(s.vendor, vc);

      const lc = layerCounts.get(s.network_layer) || { layer: s.network_layer, count: 0 };
      lc.count += 1;
      layerCounts.set(s.network_layer, lc);

      if (s.confidence_band in confidenceCounts) {
        confidenceCounts[s.confidence_band] += 1;
      }
    }

    // If no documents uploaded yet, provide master KPA catalog distribution for immediate architectural visibility
    const catalogLayerDist = db
      .prepare(`SELECT network_layer as layer, COUNT(*) as count FROM kpa_catalog GROUP BY network_layer ORDER BY count DESC`)
      .all() as Array<{ layer: string; count: number }>;

    const catalogVendorDist = db
      .prepare(`SELECT vendor, COUNT(*) as total FROM kpa_catalog GROUP BY vendor ORDER BY total DESC`)
      .all() as Array<{ vendor: string; total: number }>;

    const totalVendorsCount = (db.prepare(`SELECT COUNT(*) as c FROM vendors WHERE name != 'Unknown'`).get() as { c: number }).c;

    const recentLogs = db
      .prepare(`
        SELECT ph.*, d.filename as document_name
        FROM processing_history ph
        JOIN documents d ON d.id = ph.document_id
        ORDER BY ph.created_at DESC
        LIMIT 20
      `)
      .all() as ProcessingHistoryRecord[];

    res.json({
      kpis: {
        totalDocuments: docs.length,
        totalSystemsDetected: activeExtracted.length,
        existingSystems: existingCount,
        newSystems: newCount,
        updatedSystems: updatedCount,
        totalVendors: activeExtracted.length > 0 ? vendorSet.size : totalVendorsCount,
        masterCatalogSize: catalogCount,
        extractionSuccessRate,
        pendingReviews,
      },
      networkLayerDistribution:
        activeExtracted.length > 0
          ? Array.from(layerCounts.values()).sort((a, b) => b.count - a.count)
          : catalogLayerDist,
      distributionSource: activeExtracted.length > 0 ? 'extracted' : 'catalog_baseline',
      vendorBreakdown:
        activeExtracted.length > 0
          ? Array.from(vendorCounts.values()).sort((a, b) => b.total - a.total)
          : catalogVendorDist.map((v) => ({
              vendor: v.vendor,
              total: v.total,
              existing: v.total,
              newCount: 0,
              updated: 0,
            })),
      confidenceBreakdown: confidenceCounts,
      recentDocuments: docs.slice(0, 10),
      recentLogs,
    });
  });

  // --- Multi-File Document Upload & Immediate Processing ---
  app.post('/api/documents/upload', upload.array('files', APP_CONFIG.maxFilesPerUpload), async (req, res) => {
    const files = (req.files as Express.Multer.File[]) || [];
    const model = typeof req.body?.model === 'string' ? req.body.model : undefined;

    if (files.length === 0) {
      res.status(400).json({ error: 'No files uploaded. Please attach one or more supported documents.' });
      return;
    }

    const results = [];
    const errors: Array<{ filename: string; error: string }> = [];

    for (const file of files) {
      try {
        const result = await processUploadedDocument(db, {
          filename: file.originalname,
          buffer: file.buffer,
          mimetype: file.mimetype,
          model,
        });
        results.push(result);
      } catch (err) {
        errors.push({
          filename: file.originalname,
          error: err instanceof Error ? err.message : 'Document processing failed.',
        });
      }
    }

    if (results.length === 0 && errors.length > 0) {
      res.status(422).json({ error: errors[0].error, errors, results: [] });
      return;
    }

    res.json({ results, errors });
  });

  // --- Process Built-in Sample Telecom Document (Real Live Gemini Pipeline) ---
  app.post('/api/documents/process-sample', async (req, res) => {
    const sampleId = typeof req.body?.sampleId === 'string' ? req.body.sampleId : '';
    const model = typeof req.body?.model === 'string' ? req.body.model : undefined;

    const sample = SAMPLE_DOCUMENTS.find((s) => s.id === sampleId);
    if (!sample) {
      res.status(404).json({ error: 'Sample document not found.' });
      return;
    }

    try {
      const result = await processUploadedDocument(db, {
        filename: sample.filename,
        buffer: Buffer.from(sample.content, 'utf-8'),
        mimetype: sample.fileType === '.csv' ? 'text/csv' : 'text/plain',
        model,
      });
      res.json({ results: [result], errors: [] });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to process sample document.',
      });
    }
  });

  // --- Documents List & Logs ---
  app.get('/api/documents', (_req, res) => {
    const docs = db.prepare(`SELECT * FROM documents ORDER BY uploaded_at DESC`).all() as DocumentRecord[];
    res.json({ documents: docs });
  });

  app.delete('/api/documents/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid document ID.' });
      return;
    }
    const info = db.prepare(`DELETE FROM documents WHERE id = ?`).run(id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  app.get('/api/processing-history', (req, res) => {
    const docId = req.query.documentId ? Number(req.query.documentId) : null;
    if (docId && Number.isInteger(docId)) {
      const logs = db
        .prepare(`
          SELECT ph.*, d.filename as document_name
          FROM processing_history ph
          JOIN documents d ON d.id = ph.document_id
          WHERE ph.document_id = ?
          ORDER BY ph.id ASC
        `)
        .all(docId) as ProcessingHistoryRecord[];
      res.json({ logs });
      return;
    }
    const logs = db
      .prepare(`
        SELECT ph.*, d.filename as document_name
        FROM processing_history ph
        JOIN documents d ON d.id = ph.document_id
        ORDER BY ph.id DESC
        LIMIT 100
      `)
      .all() as ProcessingHistoryRecord[];
    res.json({ logs });
  });

  // --- Extracted Systems & Classification View ---
  app.get('/api/extracted-systems', (req, res) => {
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (typeof req.query.vendor === 'string' && req.query.vendor && req.query.vendor !== 'ALL') {
      clauses.push('es.vendor = ?');
      params.push(req.query.vendor);
    }
    if (typeof req.query.layer === 'string' && req.query.layer && req.query.layer !== 'ALL') {
      clauses.push('es.network_layer = ?');
      params.push(req.query.layer);
    }
    if (typeof req.query.kpaStatus === 'string' && req.query.kpaStatus && req.query.kpaStatus !== 'ALL') {
      clauses.push('es.kpa_status = ?');
      params.push(req.query.kpaStatus);
    }
    if (typeof req.query.reviewStatus === 'string' && req.query.reviewStatus && req.query.reviewStatus !== 'ALL') {
      clauses.push('es.review_status = ?');
      params.push(req.query.reviewStatus);
    }
    if (typeof req.query.documentId === 'string' && req.query.documentId) {
      const docId = Number(req.query.documentId);
      if (Number.isInteger(docId) && docId > 0) {
        clauses.push('es.document_id = ?');
        params.push(docId);
      }
    }
    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const q = `%${req.query.search.trim()}%`;
      clauses.push(
        '(es.system_name LIKE ? OR es.vendor LIKE ? OR es.network_layer LIKE ? OR es.system_description LIKE ? OR d.filename LIKE ?)'
      );
      params.push(q, q, q, q, q);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(`
        SELECT es.*, d.filename as document_name,
               kc.system_name as kpa_existing_name,
               kc.vendor as kpa_existing_vendor,
               kc.network_layer as kpa_existing_layer,
               kc.adapter_category as kpa_existing_adapter,
               kc.version as kpa_existing_version,
               kc.system_description as kpa_existing_description,
               rq.reason as review_reason,
               rq.priority as review_priority
        FROM extracted_systems es
        JOIN documents d ON d.id = es.document_id
        LEFT JOIN kpa_catalog kc ON kc.id = es.matched_kpa_id
        LEFT JOIN review_queue rq ON rq.extracted_system_id = es.id AND rq.status = 'OPEN'
        ${whereSql}
        ORDER BY es.created_at DESC, es.id DESC
      `)
      .all(...params) as Array<ExtractedSystemRecord & { kpa_existing_layer?: string | null }>;

    const includeDuplicates = req.query.includeDuplicates === 'true';
    const systems = includeDuplicates
      ? rows.map((row) => enrichExtractedRow(row))
      : deduplicateExtractedRows(rows);

    res.json({ systems });
  });

  app.put('/api/extracted-systems/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid extracted system ID.' });
      return;
    }
    const parsed = ExtractedUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join('; ') });
      return;
    }
    try {
      const updated = updateExtractedSystem(db, id, parsed.data);
      res.json({ system: updated });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Update failed.' });
    }
  });

  app.post('/api/extracted-systems/:id/approve', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid extracted system ID.' });
      return;
    }
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.slice(0, 400) : undefined;
    try {
      const outcome = approveExtractedSystemToCatalog(db, id, notes);
      res.json(outcome);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Approval failed.' });
    }
  });

  app.post('/api/extracted-systems/:id/reject', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid extracted system ID.' });
      return;
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 400) : undefined;
    try {
      const updated = rejectExtractedSystem(db, id, reason);
      res.json({ system: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Rejection failed.' });
    }
  });

  app.post('/api/extracted-systems/revalidate-all', async (req, res) => {
    const useGemini = Boolean(req.body?.useGemini);
    const model = typeof req.body?.model === 'string' ? req.body.model : undefined;
    try {
      const summary = await revalidateAllActiveSystems(db, { useGemini, model });
      res.json(summary);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Batch revalidation failed.',
      });
    }
  });

  app.post('/api/extracted-systems/:id/revalidate', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid extracted system ID.' });
      return;
    }
    const useGemini = req.body?.useGemini !== false;
    const model = typeof req.body?.model === 'string' ? req.body.model : undefined;
    try {
      const result = await revalidateExtractedSystem(db, id, { useGemini, model });
      res.json(result);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'System revalidation failed.',
      });
    }
  });

  // --- KPA Master Catalog CRUD & Change Logs ---
  app.get('/api/kpa-catalog', (req, res) => {
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (typeof req.query.vendor === 'string' && req.query.vendor && req.query.vendor !== 'ALL') {
      clauses.push('vendor = ?');
      params.push(req.query.vendor);
    }
    if (typeof req.query.layer === 'string' && req.query.layer && req.query.layer !== 'ALL') {
      clauses.push('network_layer = ?');
      params.push(req.query.layer);
    }
    if (typeof req.query.status === 'string' && req.query.status && req.query.status !== 'ALL') {
      clauses.push('existing_status = ?');
      params.push(req.query.status);
    }
    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const q = `%${req.query.search.trim()}%`;
      clauses.push(
        '(system_id LIKE ? OR system_name LIKE ? OR normalized_system_name LIKE ? OR vendor LIKE ? OR network_layer LIKE ? OR system_description LIKE ?)'
      );
      params.push(q, q, q, q, q, q);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const orderSql =
      req.query.sort === 'id'
        ? 'ORDER BY system_id ASC'
        : 'ORDER BY last_updated DESC, id DESC';
    const rawRecords = db
      .prepare(`SELECT * FROM kpa_catalog ${whereSql} ${orderSql}`)
      .all(...params) as KpaCatalogRecord[];

    const uniqueCatalog: KpaCatalogRecord[] = [];
    for (const rec of rawRecords) {
      const existingIdx = uniqueCatalog.findIndex(
        (existing) =>
          (normalizeSystemName(existing.system_name) || existing.normalized_system_name) ===
            (normalizeSystemName(rec.system_name) || rec.normalized_system_name) ||
          areEquivalentSystems(existing, rec, { strictCatalogMatch: true })
      );
      if (existingIdx === -1) {
        uniqueCatalog.push(rec);
      } else {
        const existing = uniqueCatalog[existingIdx];
        const existingResolved =
          existing.network_layer !== 'Requires Review' && existing.network_layer !== 'Other / Unknown';
        const incomingResolved =
          rec.network_layer !== 'Requires Review' && rec.network_layer !== 'Other / Unknown';
        if (incomingResolved && !existingResolved) {
          uniqueCatalog[existingIdx] = rec;
        }
      }
    }

    res.json({ catalog: uniqueCatalog });
  });

  app.post('/api/kpa-catalog', (req, res) => {
    const parsed = KpaCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join('; ') });
      return;
    }
    try {
      const record = createKpaCatalogEntry(db, parsed.data);
      res.status(201).json({ record });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Failed to create KPA record.' });
    }
  });

  app.put('/api/kpa-catalog/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid KPA Catalog ID.' });
      return;
    }
    const parsed = KpaUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join('; ') });
      return;
    }
    try {
      const record = updateKpaCatalogEntry(db, id, parsed.data);
      res.json({ record });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update KPA record.' });
    }
  });

  app.delete('/api/kpa-catalog/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid KPA Catalog ID.' });
      return;
    }
    const existing = db.prepare(`SELECT * FROM kpa_catalog WHERE id = ?`).get(id) as KpaCatalogRecord | undefined;
    if (!existing) {
      res.status(404).json({ error: 'KPA Catalog record not found.' });
      return;
    }
    db.prepare(`DELETE FROM kpa_catalog WHERE id = ?`).run(id);
    recordChangeLog(db, {
      entityType: 'KPA_CATALOG',
      entityId: existing.system_id,
      action: 'DELETE',
      beforeObj: existing,
      afterObj: null,
      reason: 'Deleted from master KPA Catalog',
    });
    res.json({ deleted: true });
  });

  // --- Dynamic Taxonomy Management (Vendors, Network Layers, Adapter Categories) ---
  app.post('/api/taxonomy', (req, res) => {
    const parsed = TaxonomyCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join('; ') });
      return;
    }
    const { type, name, notes, aliases, protocol_hint } = parsed.data;
    try {
      if (type === 'vendor') {
        db.prepare(`INSERT INTO vendors (name, aliases, notes) VALUES (?, ?, ?)`).run(
          name.trim(),
          JSON.stringify(aliases || []),
          (notes || '').trim()
        );
      } else if (type === 'network_layer') {
        db.prepare(`INSERT INTO network_layers (name, description) VALUES (?, ?)`).run(
          name.trim(),
          (notes || '').trim()
        );
      } else {
        db.prepare(`INSERT INTO adapter_categories (name, protocol_hint, description) VALUES (?, ?, ?)`).run(
          name.trim(),
          (protocol_hint || '').trim(),
          (notes || '').trim()
        );
      }
      recordChangeLog(db, {
        entityType: 'TAXONOMY',
        entityId: `${type}:${name.trim()}`,
        action: 'CREATE',
        beforeObj: null,
        afterObj: parsed.data,
        reason: `Added new ${type} without code changes`,
      });
      res.status(201).json({ created: true });
    } catch (err) {
      res.status(409).json({
        error: err instanceof Error && err.message.includes('UNIQUE')
          ? `"${name}" already exists.`
          : 'Failed to add taxonomy entry.',
      });
    }
  });

  app.get('/api/change-logs', (_req, res) => {
    const logs = db.prepare(`SELECT * FROM change_logs ORDER BY id DESC LIMIT 100`).all() as ChangeLogRecord[];
    res.json({ logs });
  });

  // --- Reports & Exports ---
  app.get('/api/reports/summary', (_req, res) => {
    const all = (
      db.prepare(`SELECT COUNT(*) as c FROM extracted_systems WHERE review_status != 'REJECTED'`).get() as { c: number }
    ).c;
    const newCnt = (
      db
        .prepare(`SELECT COUNT(*) as c FROM extracted_systems WHERE kpa_status = 'NEW' AND review_status != 'REJECTED'`)
        .get() as { c: number }
    ).c;
    const updatedCnt = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM extracted_systems WHERE kpa_status = 'UPDATED' AND review_status != 'REJECTED'`
        )
        .get() as { c: number }
    ).c;
    const existingCnt = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM extracted_systems WHERE kpa_status = 'EXISTING' AND review_status != 'REJECTED'`
        )
        .get() as { c: number }
    ).c;
    const catalogCnt = (db.prepare(`SELECT COUNT(*) as c FROM kpa_catalog`).get() as { c: number }).c;
    const auditCnt =
      (db.prepare(`SELECT COUNT(*) as c FROM processing_history`).get() as { c: number }).c +
      (db.prepare(`SELECT COUNT(*) as c FROM change_logs`).get() as { c: number }).c;

    res.json({
      counts: {
        all_extracted: all,
        new_systems: newCnt,
        updated_systems: updatedCnt,
        existing_systems: existingCnt,
        kpa_catalog: catalogCnt,
        extraction_audit: auditCnt,
      },
    });
  });

  app.get('/api/reports/download', async (req, res) => {
    const reportType = String(req.query.type || 'complete_workbook') as ReportType;
    const format = (String(req.query.format || 'xlsx').toLowerCase() === 'csv' ? 'csv' : 'xlsx') as ReportFormat;

    if (!ALLOWED_REPORTS.has(reportType)) {
      res.status(400).json({ error: `Invalid report type "${reportType}".` });
      return;
    }

    try {
      const file = await generateReportFile(
        db,
        reportType,
        reportType === 'complete_workbook' ? 'xlsx' : format
      );
      res.setHeader('Content-Type', file.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
      res.send(file.buffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Report generation failed.' });
    }
  });

  // --- Accuracy Evaluation & Automated Tests ---
  app.post('/api/evaluation/unit-tests', (_req, res) => {
    const report = runDeterministicUnitTests(db);
    res.json(report);
  });

  app.post('/api/evaluation/live-benchmark', async (req, res) => {
    const model = typeof req.body?.model === 'string' ? req.body.model : undefined;
    try {
      const report = await runLiveGeminiBenchmark(db, model);
      res.json(report);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Live Gemini benchmark failed.',
      });
    }
  });

  // Multer & global error handler
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof multer.MulterError) {
      res.status(400).json({ error: `Upload error: ${err.message}` });
      return;
    }
    if (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Internal server error' });
      return;
    }
    next();
  });

  // Vite Dev Middleware or Production Static Assets
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(APP_CONFIG.port, '0.0.0.0', () => {
    console.log(`Telecom KPA Catalog Intelligence server running at http://0.0.0.0:${APP_CONFIG.port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
