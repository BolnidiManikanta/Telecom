import type Database from 'better-sqlite3';
import { extractDocumentContent } from './text_extractor.ts';
import { runHybridSystemExtraction } from './system_extractor.ts';
import { deduplicateCandidates } from './deduplication.ts';
import { classifyVendor } from './vendor_classifier.ts';
import { classifyNetworkLayerAndAdapter } from './network_classifier.ts';
import { matchAgainstKpaCatalog } from './kpa_matcher.ts';
import { evaluateConfidenceAndReview } from './confidence_engine.ts';
import { resolveModelName } from './gemini_client.ts';
import { logProcessingStep, recordChangeLog } from '../database/db.ts';
import type { DocumentRecord, ExtractedSystemRecord, KpaCatalogRecord } from '../types.ts';

export interface ProcessDocumentResult {
  document: DocumentRecord;
  extractedSystems: ExtractedSystemRecord[];
  logs: Array<{ step: string; status: string; message: string; duration_ms: number }>;
  summary: {
    totalDetected: number;
    existing: number;
    newSystems: number;
    updated: number;
    verified: number;
    flagged: number;
    pendingReviews: number;
    catalogStored: number;
    catalogUpdated: number;
  };
}

function generateNextKpaSystemId(db: Database.Database): string {
  const row = db
    .prepare(`SELECT system_id FROM kpa_catalog ORDER BY id DESC LIMIT 1`)
    .get() as { system_id: string } | undefined;
  if (!row) return 'KPA-0001';
  const match = row.system_id.match(/(\d+)$/);
  const nextNum = match ? Number(match[1]) + 1 : 1;
  return `KPA-${String(nextNum).padStart(4, '0')}`;
}

/**
 * Executes the complete 2-pass Extract + Verify/Revalidate telecom document pipeline:
 * Detect format -> Extract text/tables (with Gemini OCR fallback) -> Pass-1 Gemini + Regex Extraction
 * -> Pass-2 Gemini Self-Verification & Grounding Audit -> Deduplicate & Normalize
 * -> Classify Adapter & Network Layer/Protocol -> Deterministic KPA Matching (Existing / New / Updated)
 * -> Auto-Store NEW & Sync UPDATED records into Master KPA Catalog -> Confidence & Review Queue
 * -> Persist transactionally to SQLite with full audit trail.
 */
export async function processUploadedDocument(
  db: Database.Database,
  params: {
    filename: string;
    buffer: Buffer;
    mimetype?: string;
    model?: string;
  }
): Promise<ProcessDocumentResult> {
  const modelUsed = resolveModelName(params.model);
  const logs: Array<{ step: string; status: string; message: string; duration_ms: number }> = [];

  const insertDoc = db.prepare(`
    INSERT INTO documents (filename, file_type, file_size, status, model_used)
    VALUES (?, ?, ?, 'PROCESSING', ?)
  `);
  const initialExt = params.filename.includes('.')
    ? params.filename.slice(params.filename.lastIndexOf('.')).toLowerCase()
    : '.txt';
  const docInfo = insertDoc.run(params.filename, initialExt, params.buffer.length, modelUsed);
  const documentId = Number(docInfo.lastInsertRowid);

  const pushLog = (
    step: string,
    status: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR',
    message: string,
    durationMs = 0
  ) => {
    logProcessingStep(db, documentId, step, status, message, durationMs);
    logs.push({ step, status, message, duration_ms: Math.round(durationMs) });
  };

  try {
    // Step 1-3: File type detection & text/table extraction
    const tExtract = Date.now();
    pushLog(
      'Document Parsing',
      'INFO',
      `Inspecting "${params.filename}" (${(params.buffer.length / 1024).toFixed(1)} KB)...`
    );
    const parsed = await extractDocumentContent({
      filename: params.filename,
      buffer: params.buffer,
      mimetype: params.mimetype,
      model: modelUsed,
    });

    db.prepare(`
      UPDATE documents
      SET filename = ?, file_type = ?, page_or_sheet_count = ?, chunk_count = ?, ocr_used = ?
      WHERE id = ?
    `).run(
      parsed.filename,
      parsed.fileType,
      parsed.pageOrSheetCount,
      parsed.chunks.length,
      parsed.ocrUsed ? 1 : 0,
      documentId
    );

    for (const w of parsed.warnings) {
      pushLog('Document Parsing', 'WARNING', w, 0);
    }
    pushLog(
      'Document Parsing',
      'SUCCESS',
      `Extracted ${parsed.rawCharCount.toLocaleString()} chars across ${parsed.chunks.length} chunk(s) (${parsed.pageOrSheetCount} page/sheet unit${parsed.pageOrSheetCount === 1 ? '' : 's'}${parsed.ocrUsed ? ', Gemini OCR enabled' : ''}).`,
      Date.now() - tExtract
    );

    // Step 4: Two-Pass Hybrid Extraction + Automated Self-Verification
    const tLlm = Date.now();
    pushLog(
      '2-Pass AI Extraction & Verification',
      'INFO',
      `Running Pass-1 extraction + Pass-2 grounding & recall verification with ${modelUsed} across ${parsed.chunks.length} chunk(s)...`
    );
    const hybridReport = await runHybridSystemExtraction(db, {
      parsed,
      model: modelUsed,
    });
    pushLog(
      '2-Pass AI Extraction & Verification',
      'SUCCESS',
      `Pass-1 found ${hybridReport.pass1Count} candidate(s); Pass-2 audit verified ${hybridReport.verifiedCount} grounded system(s) (${hybridReport.droppedByAudit} false positive(s) filtered, ${hybridReport.recoveredByAudit} missed system(s) recovered).`,
      Date.now() - tLlm
    );

    // Step 5: Normalization & Deduplication
    const tDedup = Date.now();
    const deduplicated = deduplicateCandidates(hybridReport.candidates);
    pushLog(
      'Normalization & Deduplication',
      'SUCCESS',
      `Consolidated ${hybridReport.candidates.length} verified mention(s) into ${deduplicated.length} unique canonical telecom system(s).`,
      Date.now() - tDedup
    );

    // Step 6-11: Adapter Classification, Network Layer & Protocol Classification, KPA Matching & Auto-Storage
    const tClassify = Date.now();
    const catalogRows = db.prepare(`SELECT * FROM kpa_catalog`).all() as KpaCatalogRecord[];

    let existingCount = 0;
    let newCount = 0;
    let updatedCount = 0;
    let verifiedCount = 0;
    let flaggedCount = 0;
    let pendingReviews = 0;
    let catalogStored = 0;
    let catalogUpdated = 0;

    const insertSystem = db.prepare(`
      INSERT OR REPLACE INTO extracted_systems (
        document_id, system_name, normalized_system_name, expanded_name,
        vendor, network_layer, adapter_category, system_description, version_detected,
        source_location, evidence_text, extraction_method,
        confidence_score, confidence_band,
        kpa_status, matched_kpa_id, matched_kpa_system_id, match_confidence,
        changed_attributes, classification_explanation, decision_reason, review_status,
        verification_status, verification_notes, revalidated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `);

    const insertCatalog = db.prepare(`
      INSERT INTO kpa_catalog (
        system_id, system_name, normalized_system_name, aliases,
        vendor, network_layer, system_description, adapter_category,
        existing_status, version, last_updated
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, datetime('now'))
    `);

    const updateCatalog = db.prepare(`
      UPDATE kpa_catalog
      SET vendor = ?, network_layer = ?, adapter_category = ?,
          system_description = ?, version = ?, last_updated = datetime('now')
      WHERE id = ?
    `);

    const insertReview = db.prepare(`
      INSERT OR REPLACE INTO review_queue (extracted_system_id, reason, priority, status)
      VALUES (?, ?, ?, 'OPEN')
    `);

    const persistTx = db.transaction(() => {
      for (const item of deduplicated) {
        const vendorResult = classifyVendor(db, {
          systemName: item.system_name,
          llmVendor: item.vendor,
          evidenceText: item.evidence_snippets.join(' '),
        });

        const layerResult = classifyNetworkLayerAndAdapter(db, {
          systemName: item.system_name,
          expandedName: item.expanded_name,
          llmLayer: item.network_layer,
          llmAdapter: item.adapter_category,
          description: item.system_description,
          evidenceText: item.evidence_snippets.join(' '),
          explanation: item.classification_explanation,
        });

        const kpaMatch = matchAgainstKpaCatalog(catalogRows, {
          system_name: item.system_name,
          normalized_system_name: item.normalized_system_name,
          vendor: vendorResult.vendor,
          network_layer: layerResult.networkLayer,
          adapter_category: layerResult.adapterCategory,
          adapterExplicitlyEvidenced: layerResult.adapterExplicitlyEvidenced,
          version_detected: item.version_detected,
        });

        // If matched KPA catalog record already has a valid network layer and extracted layer is unresolved, inherit it
        if (
          (layerResult.networkLayer === 'Requires Review' || layerResult.networkLayer === 'Other / Unknown') &&
          kpaMatch.matchedRecord &&
          kpaMatch.matchedRecord.network_layer !== 'Requires Review' &&
          kpaMatch.matchedRecord.network_layer !== 'Other / Unknown'
        ) {
          layerResult.networkLayer = kpaMatch.matchedRecord.network_layer;
          layerResult.needsReview = false;
        }

        const confidenceEval = evaluateConfidenceAndReview({
          llmConfidence: item.llm_confidence,
          evidenceText: item.evidence_snippets.join(' | '),
          vendor: vendorResult.vendor,
          vendorConfidence: vendorResult.confidence,
          networkLayer: layerResult.networkLayer,
          kpaMatch,
          occurrenceCount: item.occurrence_count,
        });

        // Confirm valid classified telecom systems as VERIFIED rather than flagging every row
        let finalVerificationStatus: 'VERIFIED' | 'FLAGGED' =
          item.verification_status === 'FLAGGED' ? 'FLAGGED' : 'VERIFIED';
        if (
          layerResult.networkLayer !== 'Requires Review' &&
          layerResult.networkLayer !== 'Other / Unknown'
        ) {
          finalVerificationStatus = 'VERIFIED';
        } else if (
          layerResult.networkLayer === 'Requires Review' &&
          vendorResult.vendor === 'Unknown' &&
          confidenceEval.confidenceBand === 'Low'
        ) {
          finalVerificationStatus = 'FLAGGED';
        }

        if (finalVerificationStatus === 'VERIFIED') verifiedCount += 1;
        else flaggedCount += 1;

        if (kpaMatch.kpaStatus === 'EXISTING') existingCount += 1;
        else if (kpaMatch.kpaStatus === 'NEW') newCount += 1;
        else if (kpaMatch.kpaStatus === 'UPDATED') updatedCount += 1;

        // Automatically store NEW systems and sync UPDATED systems into Master KPA Catalog
        let linkedKpaId: number | null = kpaMatch.matchedRecord?.id ?? null;
        let linkedKpaSystemId: string | null = kpaMatch.matchedRecord?.system_id ?? null;

        if (kpaMatch.kpaStatus === 'NEW') {
          db.prepare(
            `INSERT OR IGNORE INTO vendors (name, aliases, notes) VALUES (?, '[]', 'Discovered during automated extraction')`
          ).run(vendorResult.vendor);
          db.prepare(
            `INSERT OR IGNORE INTO network_layers (name, description) VALUES (?, 'Discovered during automated extraction')`
          ).run(layerResult.networkLayer);
          db.prepare(
            `INSERT OR IGNORE INTO adapter_categories (name, protocol_hint, description) VALUES (?, '', 'Discovered during automated extraction')`
          ).run(layerResult.adapterCategory);

          const existingByNorm = db
            .prepare(`SELECT * FROM kpa_catalog WHERE normalized_system_name = ?`)
            .get(item.normalized_system_name) as KpaCatalogRecord | undefined;

          if (existingByNorm) {
            linkedKpaId = existingByNorm.id;
            linkedKpaSystemId = existingByNorm.system_id;
          } else {
            const newSystemId = generateNextKpaSystemId(db);
            const aliases = item.expanded_name ? [item.expanded_name] : [];
            const catRes = insertCatalog.run(
              newSystemId,
              item.system_name,
              item.normalized_system_name,
              JSON.stringify(aliases),
              vendorResult.vendor,
              layerResult.networkLayer,
              item.system_description || `${item.system_name} extracted from ${params.filename}`,
              layerResult.adapterCategory,
              item.version_detected || '1.0'
            );
            linkedKpaId = Number(catRes.lastInsertRowid);
            linkedKpaSystemId = newSystemId;

            const insertedCat = db
              .prepare(`SELECT * FROM kpa_catalog WHERE id = ?`)
              .get(linkedKpaId) as KpaCatalogRecord;
            catalogRows.push(insertedCat);
            catalogStored += 1;

            recordChangeLog(db, {
              entityType: 'KPA_CATALOG',
              entityId: newSystemId,
              action: 'AUTO_STORE',
              beforeObj: null,
              afterObj: insertedCat,
              actor: `Pipeline (${modelUsed})`,
              reason: `Automatically stored newly extracted system "${item.system_name}" from ${params.filename}`,
            });
          }
        } else if (kpaMatch.kpaStatus === 'UPDATED' && kpaMatch.matchedRecord) {
          const prevRec = kpaMatch.matchedRecord;
          const nextVendor = vendorResult.vendor !== 'Unknown' ? vendorResult.vendor : prevRec.vendor;
          const nextLayer =
            layerResult.networkLayer !== 'Requires Review' && layerResult.networkLayer !== 'Other / Unknown'
              ? layerResult.networkLayer
              : prevRec.network_layer;
          const nextAdapter =
            layerResult.adapterExplicitlyEvidenced && layerResult.adapterCategory !== 'General Mediation Adapter'
              ? layerResult.adapterCategory
              : prevRec.adapter_category;
          const nextVersion = item.version_detected || prevRec.version;
          const nextDesc = item.system_description || prevRec.system_description;

          updateCatalog.run(nextVendor, nextLayer, nextAdapter, nextDesc, nextVersion, prevRec.id);
          const refreshedCat = db
            .prepare(`SELECT * FROM kpa_catalog WHERE id = ?`)
            .get(prevRec.id) as KpaCatalogRecord;

          const idx = catalogRows.findIndex((c) => c.id === prevRec.id);
          if (idx >= 0) catalogRows[idx] = refreshedCat;
          catalogUpdated += 1;

          recordChangeLog(db, {
            entityType: 'KPA_CATALOG',
            entityId: prevRec.system_id,
            action: 'AUTO_UPDATE',
            beforeObj: prevRec,
            afterObj: refreshedCat,
            actor: `Pipeline (${modelUsed})`,
            reason: `Automatically synced updated attributes for "${item.system_name}" from ${params.filename}`,
          });
        }

        const requiresReview = confidenceEval.requiresReview || finalVerificationStatus === 'FLAGGED';
        const reviewStatus = requiresReview ? 'PENDING' : 'AUTO_VALIDATED';
        if (requiresReview) pendingReviews += 1;

        const combinedExplanation = [layerResult.explanation, vendorResult.reason]
          .filter(Boolean)
          .join(' ');

        const verificationNotes =
          item.verification_notes ||
          (finalVerificationStatus === 'VERIFIED'
            ? 'Verified grounded in source document with consistent adapter, layer, and KPA rules.'
            : 'Flagged for analyst review due to missing adapter, ambiguous layer, or low confidence.');

        const decisionWithStorage =
          kpaMatch.kpaStatus === 'NEW' && linkedKpaSystemId
            ? `${kpaMatch.decisionReason} Stored automatically in Master KPA Catalog as ${linkedKpaSystemId}.`
            : kpaMatch.kpaStatus === 'UPDATED' && linkedKpaSystemId
            ? `${kpaMatch.decisionReason} Synced changes to Master KPA Catalog (${linkedKpaSystemId}).`
            : kpaMatch.decisionReason;

        const res = insertSystem.run(
          documentId,
          item.system_name,
          item.normalized_system_name,
          item.expanded_name,
          vendorResult.vendor,
          layerResult.networkLayer,
          layerResult.adapterCategory,
          item.system_description,
          item.version_detected,
          item.source_locations.slice(0, 4).join('; '),
          item.evidence_snippets.join(' | '),
          `2-Pass Verified (${modelUsed} + Telecom Rules)`,
          confidenceEval.confidenceScore,
          confidenceEval.confidenceBand,
          kpaMatch.kpaStatus,
          linkedKpaId,
          linkedKpaSystemId,
          kpaMatch.matchConfidence,
          JSON.stringify(kpaMatch.changedAttributes),
          combinedExplanation,
          decisionWithStorage,
          reviewStatus,
          finalVerificationStatus,
          verificationNotes
        );

        const extractedSystemId = Number(res.lastInsertRowid);
        if (requiresReview) {
          insertReview.run(
            extractedSystemId,
            confidenceEval.reviewReason || verificationNotes,
            finalVerificationStatus === 'FLAGGED' ? 'HIGH' : confidenceEval.reviewPriority
          );
        }
      }

      db.prepare(`
        UPDATE documents
        SET status = 'COMPLETED', systems_found = ?, processed_at = datetime('now')
        WHERE id = ?
      `).run(deduplicated.length, documentId);
    });

    persistTx();

    pushLog(
      'Classification & KPA Catalog Storage',
      'SUCCESS',
      `Classified ${deduplicated.length} systems (${existingCount} Existing, ${newCount} New, ${updatedCount} Updated). Stored ${catalogStored} new and synced ${catalogUpdated} updated records directly into Master KPA Catalog.`,
      Date.now() - tClassify
    );

    const document = db.prepare(`SELECT * FROM documents WHERE id = ?`).get(documentId) as DocumentRecord;
    const extractedSystems = db
      .prepare(`
        SELECT es.*, d.filename as document_name
        FROM extracted_systems es
        JOIN documents d ON d.id = es.document_id
        WHERE es.document_id = ?
        ORDER BY es.confidence_score DESC, es.system_name ASC
      `)
      .all(documentId) as ExtractedSystemRecord[];

    return {
      document,
      extractedSystems,
      logs,
      summary: {
        totalDetected: deduplicated.length,
        existing: existingCount,
        newSystems: newCount,
        updated: updatedCount,
        verified: verifiedCount,
        flagged: flaggedCount,
        pendingReviews,
        catalogStored,
        catalogUpdated,
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected processing error';
    db.prepare(`
      UPDATE documents
      SET status = 'FAILED', error_message = ?, processed_at = datetime('now')
      WHERE id = ?
    `).run(message, documentId);
    pushLog('Pipeline Error', 'ERROR', message, 0);
    throw err;
  }
}
