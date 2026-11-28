import type Database from 'better-sqlite3';
import { normalizeSystemName } from './deduplication.ts';
import { matchAgainstKpaCatalog } from './kpa_matcher.ts';
import { evaluateConfidenceAndReview } from './confidence_engine.ts';
import { recordChangeLog } from '../database/db.ts';
import type { ExtractedSystemRecord, KpaCatalogRecord } from '../types.ts';

function generateNextKpaSystemId(db: Database.Database): string {
  const rows = db.prepare(`SELECT system_id FROM kpa_catalog`).all() as Array<{ system_id: string }>;
  let maxNum = 0;
  const used = new Set<string>();
  for (const r of rows) {
    used.add(r.system_id);
    const match = r.system_id.match(/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  let candidateNum = maxNum + 1;
  let candidateId = `KPA-${String(candidateNum).padStart(4, '0')}`;
  while (used.has(candidateId)) {
    candidateNum += 1;
    candidateId = `KPA-${String(candidateNum).padStart(4, '0')}`;
  }
  return candidateId;
}

export function createKpaCatalogEntry(
  db: Database.Database,
  input: {
    system_name: string;
    aliases?: string[];
    vendor: string;
    network_layer: string;
    system_description: string;
    adapter_category: string;
    existing_status?: 'ACTIVE' | 'DEPRECATED' | 'PLANNED';
    version?: string;
    actor?: string;
  }
): KpaCatalogRecord {
  const normalized = normalizeSystemName(input.system_name);
  if (!normalized) {
    throw new Error('System name cannot be empty after normalization.');
  }

  const duplicate = db
    .prepare(`SELECT * FROM kpa_catalog WHERE normalized_system_name = ?`)
    .get(normalized) as KpaCatalogRecord | undefined;
  if (duplicate) {
    throw new Error(
      `System "${input.system_name}" already exists in KPA Catalog as ${duplicate.system_id} (${duplicate.system_name}).`
    );
  }

  const systemId = generateNextKpaSystemId(db);

  const tx = db.transaction(() => {
    // Ensure vendor, network_layer, and adapter_category exist in dynamic taxonomy tables
    db.prepare(`INSERT OR IGNORE INTO vendors (name, aliases, notes) VALUES (?, '[]', 'Added via KPA Catalog')`).run(
      input.vendor.trim()
    );
    db.prepare(`INSERT OR IGNORE INTO network_layers (name, description) VALUES (?, 'Added via KPA Catalog')`).run(
      input.network_layer.trim()
    );
    db.prepare(
      `INSERT OR IGNORE INTO adapter_categories (name, protocol_hint, description) VALUES (?, '', 'Added via KPA Catalog')`
    ).run(input.adapter_category.trim());

    const info = db
      .prepare(`
        INSERT INTO kpa_catalog (
          system_id, system_name, normalized_system_name, aliases,
          vendor, network_layer, system_description, adapter_category,
          existing_status, version, last_updated
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `)
      .run(
        systemId,
        input.system_name.trim(),
        normalized,
        JSON.stringify(input.aliases || []),
        input.vendor.trim(),
        input.network_layer.trim(),
        input.system_description.trim(),
        input.adapter_category.trim(),
        input.existing_status || 'ACTIVE',
        (input.version || '1.0').trim()
      );

    const created = db
      .prepare(`SELECT * FROM kpa_catalog WHERE id = ?`)
      .get(Number(info.lastInsertRowid)) as KpaCatalogRecord;

    recordChangeLog(db, {
      entityType: 'KPA_CATALOG',
      entityId: created.system_id,
      action: 'CREATE',
      beforeObj: null,
      afterObj: created,
      actor: input.actor || 'Telecom Architect',
      reason: 'Manual creation in master KPA Catalog',
    });

    return created;
  });

  return tx();
}

export function updateKpaCatalogEntry(
  db: Database.Database,
  id: number,
  updates: Partial<{
    system_name: string;
    aliases: string[];
    vendor: string;
    network_layer: string;
    system_description: string;
    adapter_category: string;
    existing_status: 'ACTIVE' | 'DEPRECATED' | 'PLANNED';
    version: string;
  }>,
  actor = 'Telecom Architect',
  reason = 'Manual update in KPA Catalog'
): KpaCatalogRecord {
  const existing = db.prepare(`SELECT * FROM kpa_catalog WHERE id = ?`).get(id) as
    | KpaCatalogRecord
    | undefined;
  if (!existing) {
    throw new Error(`KPA Catalog record #${id} not found.`);
  }

  const nextName = updates.system_name?.trim() || existing.system_name;
  const nextNorm = normalizeSystemName(nextName);

  const conflict = db
    .prepare(`SELECT id, system_id FROM kpa_catalog WHERE normalized_system_name = ? AND id != ?`)
    .get(nextNorm, id) as { id: number; system_id: string } | undefined;
  if (conflict) {
    throw new Error(`Normalized system name "${nextNorm}" conflicts with existing record ${conflict.system_id}.`);
  }

  const nextVendor = updates.vendor?.trim() || existing.vendor;
  const nextLayer = updates.network_layer?.trim() || existing.network_layer;
  const nextAdapter = updates.adapter_category?.trim() || existing.adapter_category;
  const nextDesc = updates.system_description !== undefined ? updates.system_description.trim() : existing.system_description;
  const nextStatus = updates.existing_status || existing.existing_status;
  const nextVersion = updates.version?.trim() || existing.version;
  const nextAliases = updates.aliases ? JSON.stringify(updates.aliases) : existing.aliases;

  const tx = db.transaction(() => {
    db.prepare(`INSERT OR IGNORE INTO vendors (name, aliases, notes) VALUES (?, '[]', 'Added via KPA Catalog')`).run(nextVendor);
    db.prepare(`INSERT OR IGNORE INTO network_layers (name, description) VALUES (?, 'Added via KPA Catalog')`).run(nextLayer);
    db.prepare(`INSERT OR IGNORE INTO adapter_categories (name, protocol_hint, description) VALUES (?, '', 'Added via KPA Catalog')`).run(nextAdapter);

    db.prepare(`
      UPDATE kpa_catalog
      SET system_name = ?, normalized_system_name = ?, aliases = ?,
          vendor = ?, network_layer = ?, system_description = ?,
          adapter_category = ?, existing_status = ?, version = ?,
          last_updated = datetime('now')
      WHERE id = ?
    `).run(
      nextName,
      nextNorm,
      nextAliases,
      nextVendor,
      nextLayer,
      nextDesc,
      nextAdapter,
      nextStatus,
      nextVersion,
      id
    );

    const updated = db.prepare(`SELECT * FROM kpa_catalog WHERE id = ?`).get(id) as KpaCatalogRecord;

    recordChangeLog(db, {
      entityType: 'KPA_CATALOG',
      entityId: updated.system_id,
      action: 'UPDATE',
      beforeObj: existing,
      afterObj: updated,
      actor,
      reason,
    });

    return updated;
  });

  return tx();
}

/**
 * Updates an extracted system after manual review/correction and deterministically
 * re-runs KPA Catalog matching and confidence re-calibration.
 */
export function updateExtractedSystem(
  db: Database.Database,
  id: number,
  updates: Partial<{
    system_name: string;
    expanded_name: string | null;
    vendor: string;
    network_layer: string;
    adapter_category: string;
    system_description: string;
    version_detected: string | null;
    classification_explanation: string;
  }>
): ExtractedSystemRecord {
  const existing = db.prepare(`SELECT * FROM extracted_systems WHERE id = ?`).get(id) as
    | ExtractedSystemRecord
    | undefined;
  if (!existing) {
    throw new Error(`Extracted system #${id} not found.`);
  }

  const nextName = updates.system_name?.trim() || existing.system_name;
  const nextNorm = normalizeSystemName(nextName);
  const nextExpanded = updates.expanded_name !== undefined ? updates.expanded_name : existing.expanded_name;
  const nextVendor = updates.vendor?.trim() || existing.vendor;
  const nextLayer = updates.network_layer?.trim() || existing.network_layer;
  const nextAdapter = updates.adapter_category?.trim() || existing.adapter_category;
  const nextDesc = updates.system_description !== undefined ? updates.system_description.trim() : existing.system_description;
  const nextVersion = updates.version_detected !== undefined ? updates.version_detected : existing.version_detected;
  const nextExplanation =
    updates.classification_explanation !== undefined
      ? updates.classification_explanation.trim()
      : existing.classification_explanation;

  const catalogRows = db.prepare(`SELECT * FROM kpa_catalog`).all() as KpaCatalogRecord[];
  const kpaMatch = matchAgainstKpaCatalog(catalogRows, {
    system_name: nextName,
    normalized_system_name: nextNorm,
    vendor: nextVendor,
    network_layer: nextLayer,
    adapter_category: nextAdapter,
    version_detected: nextVersion,
  });

  const conf = evaluateConfidenceAndReview({
    llmConfidence: Math.max(existing.confidence_score, 0.9),
    evidenceText: existing.evidence_text,
    vendor: nextVendor,
    vendorConfidence: nextVendor === 'Unknown' ? 0.5 : 0.95,
    networkLayer: nextLayer,
    kpaMatch,
    occurrenceCount: 1,
  });

  const tx = db.transaction(() => {
    db.prepare(`INSERT OR IGNORE INTO vendors (name, aliases, notes) VALUES (?, '[]', 'Added via manual edit')`).run(nextVendor);
    db.prepare(`INSERT OR IGNORE INTO network_layers (name, description) VALUES (?, 'Added via manual edit')`).run(nextLayer);

    db.prepare(`
      UPDATE extracted_systems
      SET system_name = ?, normalized_system_name = ?, expanded_name = ?,
          vendor = ?, network_layer = ?, adapter_category = ?,
          system_description = ?, version_detected = ?, classification_explanation = ?,
          confidence_score = ?, confidence_band = ?,
          kpa_status = ?, matched_kpa_id = ?, matched_kpa_system_id = ?,
          match_confidence = ?, changed_attributes = ?, decision_reason = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(
      nextName,
      nextNorm,
      nextExpanded,
      nextVendor,
      nextLayer,
      nextAdapter,
      nextDesc,
      nextVersion,
      nextExplanation,
      conf.confidenceScore,
      conf.confidenceBand,
      kpaMatch.kpaStatus,
      kpaMatch.matchedRecord?.id ?? null,
      kpaMatch.matchedRecord?.system_id ?? null,
      kpaMatch.matchConfidence,
      JSON.stringify(kpaMatch.changedAttributes),
      kpaMatch.decisionReason,
      id
    );

    const updated = db
      .prepare(`
        SELECT es.*, d.filename as document_name
        FROM extracted_systems es
        JOIN documents d ON d.id = es.document_id
        WHERE es.id = ?
      `)
      .get(id) as ExtractedSystemRecord;

    recordChangeLog(db, {
      entityType: 'EXTRACTED_SYSTEM',
      entityId: String(id),
      action: 'UPDATE',
      beforeObj: existing,
      afterObj: updated,
      reason: 'Manual correction by analyst; KPA match recalculated',
    });

    return updated;
  });

  return tx();
}

/**
 * Step 15: Promotes a validated extracted system into the master KPA Catalog
 * (creates a new record for NEW, or updates attributes for UPDATED) strictly
 * inside a SQLite transaction with full audit trail.
 */
export function approveExtractedSystemToCatalog(
  db: Database.Database,
  extractedId: number,
  resolutionNotes = 'Validated and approved for KPA Catalog promotion'
): { extractedSystem: ExtractedSystemRecord; catalogRecord: KpaCatalogRecord | null } {
  const item = db.prepare(`SELECT * FROM extracted_systems WHERE id = ?`).get(extractedId) as
    | ExtractedSystemRecord
    | undefined;
  if (!item) {
    throw new Error(`Extracted system #${extractedId} not found.`);
  }

  const tx = db.transaction(() => {
    let catalogRecord: KpaCatalogRecord | null = null;

    if (item.kpa_status === 'NEW') {
      // Check again by normalized name to prevent duplicates
      const existingByNorm = db
        .prepare(`SELECT * FROM kpa_catalog WHERE normalized_system_name = ?`)
        .get(item.normalized_system_name) as KpaCatalogRecord | undefined;

      if (existingByNorm) {
        catalogRecord = updateKpaCatalogEntry(
          db,
          existingByNorm.id,
          {
            vendor: item.vendor !== 'Unknown' ? item.vendor : existingByNorm.vendor,
            network_layer: item.network_layer !== 'Requires Review' ? item.network_layer : existingByNorm.network_layer,
            adapter_category: item.adapter_category,
            system_description: item.system_description || existingByNorm.system_description,
            version: item.version_detected || existingByNorm.version,
          },
          'Telecom Architect',
          resolutionNotes
        );
      } else {
        catalogRecord = createKpaCatalogEntry(db, {
          system_name: item.system_name,
          aliases: item.expanded_name ? [item.expanded_name] : [],
          vendor: item.vendor,
          network_layer: item.network_layer === 'Requires Review' ? 'Other / Unknown' : item.network_layer,
          system_description: item.system_description,
          adapter_category: item.adapter_category,
          existing_status: 'ACTIVE',
          version: item.version_detected || '1.0',
          actor: 'Telecom Architect',
        });
      }

      db.prepare(`
        UPDATE extracted_systems
        SET review_status = 'APPROVED', matched_kpa_id = ?, matched_kpa_system_id = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(catalogRecord.id, catalogRecord.system_id, extractedId);

      recordChangeLog(db, {
        entityType: 'EXTRACTED_SYSTEM',
        entityId: String(extractedId),
        action: 'APPROVE_NEW',
        beforeObj: item,
        afterObj: { catalog_system_id: catalogRecord.system_id },
        reason: resolutionNotes,
      });
    } else if (item.kpa_status === 'UPDATED' && item.matched_kpa_id) {
      const currentCatalog = db
        .prepare(`SELECT * FROM kpa_catalog WHERE id = ?`)
        .get(item.matched_kpa_id) as KpaCatalogRecord | undefined;

      if (currentCatalog) {
        catalogRecord = updateKpaCatalogEntry(
          db,
          currentCatalog.id,
          {
            vendor: item.vendor !== 'Unknown' ? item.vendor : currentCatalog.vendor,
            network_layer: item.network_layer !== 'Requires Review' ? item.network_layer : currentCatalog.network_layer,
            adapter_category:
              item.adapter_category !== 'General Mediation Adapter'
                ? item.adapter_category
                : currentCatalog.adapter_category,
            version: item.version_detected || currentCatalog.version,
            system_description: item.system_description || currentCatalog.system_description,
          },
          'Telecom Architect',
          resolutionNotes
        );
      }

      db.prepare(`
        UPDATE extracted_systems
        SET review_status = 'APPROVED', updated_at = datetime('now')
        WHERE id = ?
      `).run(extractedId);

      recordChangeLog(db, {
        entityType: 'EXTRACTED_SYSTEM',
        entityId: String(extractedId),
        action: 'APPROVE_UPDATE',
        beforeObj: item,
        afterObj: catalogRecord,
        reason: resolutionNotes,
      });
    } else {
      // EXISTING record validated
      if (item.matched_kpa_id) {
        catalogRecord = db
          .prepare(`SELECT * FROM kpa_catalog WHERE id = ?`)
          .get(item.matched_kpa_id) as KpaCatalogRecord | null;
      }
      db.prepare(`
        UPDATE extracted_systems
        SET review_status = 'APPROVED', updated_at = datetime('now')
        WHERE id = ?
      `).run(extractedId);
    }

    db.prepare(`
      UPDATE review_queue
      SET status = 'RESOLVED', resolution_notes = ?, resolved_at = datetime('now')
      WHERE extracted_system_id = ?
    `).run(resolutionNotes, extractedId);

    const updatedExtracted = db
      .prepare(`
        SELECT es.*, d.filename as document_name
        FROM extracted_systems es
        JOIN documents d ON d.id = es.document_id
        WHERE es.id = ?
      `)
      .get(extractedId) as ExtractedSystemRecord;

    return { extractedSystem: updatedExtracted, catalogRecord };
  });

  return tx();
}

export function rejectExtractedSystem(
  db: Database.Database,
  extractedId: number,
  reason = 'Marked as false positive / excluded by reviewer'
): ExtractedSystemRecord {
  const item = db.prepare(`SELECT * FROM extracted_systems WHERE id = ?`).get(extractedId) as
    | ExtractedSystemRecord
    | undefined;
  if (!item) {
    throw new Error(`Extracted system #${extractedId} not found.`);
  }

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE extracted_systems
      SET review_status = 'REJECTED', updated_at = datetime('now')
      WHERE id = ?
    `).run(extractedId);

    db.prepare(`
      UPDATE review_queue
      SET status = 'DISMISSED', resolution_notes = ?, resolved_at = datetime('now')
      WHERE extracted_system_id = ?
    `).run(reason, extractedId);

    recordChangeLog(db, {
      entityType: 'EXTRACTED_SYSTEM',
      entityId: String(extractedId),
      action: 'REJECT',
      beforeObj: item,
      afterObj: { review_status: 'REJECTED' },
      reason,
    });

    return db
      .prepare(`
        SELECT es.*, d.filename as document_name
        FROM extracted_systems es
        JOIN documents d ON d.id = es.document_id
        WHERE es.id = ?
      `)
      .get(extractedId) as ExtractedSystemRecord;
  });

  return tx();
}

/**
 * Revalidates a single extracted system:
 * - Optionally runs live Gemini audit against its verbatim evidence text.
 * - Re-applies deterministic vendor & network layer classifiers and matches
 *   against the latest master KPA Catalog to refresh diffs, confidence, and review queue.
 */
export async function revalidateExtractedSystem(
  db: Database.Database,
  extractedId: number,
  options?: { useGemini?: boolean; model?: string }
): Promise<{
  system: ExtractedSystemRecord;
  previousStatus: string;
  newStatus: string;
  verificationNotes: string;
}> {
  const { revalidateSingleSystemWithGemini } = await import('./gemini_client.ts');
  const { classifyVendor } = await import('./vendor_classifier.ts');
  const { classifyNetworkLayerAndAdapter } = await import('./network_classifier.ts');

  const existing = db.prepare(`SELECT * FROM extracted_systems WHERE id = ?`).get(extractedId) as
    | ExtractedSystemRecord
    | undefined;
  if (!existing) {
    throw new Error(`Extracted system #${extractedId} not found.`);
  }

  const existingCatalogLayer = existing.matched_kpa_id
    ? (
        db
          .prepare(`SELECT network_layer FROM kpa_catalog WHERE id = ?`)
          .get(existing.matched_kpa_id) as { network_layer: string } | undefined
      )?.network_layer ?? null
    : null;

  let nextVendor = existing.vendor;
  let nextLayer = existing.network_layer;
  let nextAdapter = existing.adapter_category;
  let adapterExplicitlyEvidenced = false;
  let nextVersion = existing.version_detected;
  let baseLlmConf = existing.confidence_score;
  let verStatus: 'VERIFIED' | 'FLAGGED' = 'VERIFIED';
  let verNotes = 'Revalidated deterministically against latest master KPA Catalog and taxonomy.';

  if (options?.useGemini) {
    const knownVendors = (db.prepare(`SELECT name FROM vendors`).all() as Array<{ name: string }>).map((v) => v.name);
    const knownLayers = (db.prepare(`SELECT name FROM network_layers`).all() as Array<{ name: string }>).map((l) => l.name);
    const knownAdapters = (db.prepare(`SELECT name FROM adapter_categories`).all() as Array<{ name: string }>).map((a) => a.name);

    const audit = await revalidateSingleSystemWithGemini({
      systemName: existing.system_name,
      vendor: existing.vendor,
      networkLayer: existing.network_layer,
      adapterCategory: existing.adapter_category,
      versionDetected: existing.version_detected,
      description: existing.system_description,
      evidenceText: existing.evidence_text || existing.system_description,
      knownVendors,
      knownLayers,
      knownAdapters,
      model: options.model,
    });

    const vendorChecked = classifyVendor(db, {
      systemName: existing.system_name,
      llmVendor: audit.recommendedVendor,
      evidenceText: existing.evidence_text,
    });

    const layerChecked = classifyNetworkLayerAndAdapter(db, {
      systemName: existing.system_name,
      expandedName: existing.expanded_name,
      llmLayer: audit.recommendedNetworkLayer,
      llmAdapter: audit.recommendedAdapterCategory,
      description: existing.system_description,
      evidenceText: existing.evidence_text,
      explanation: existing.classification_explanation,
      kpaMatchedLayer: existingCatalogLayer,
    });

    nextVendor = vendorChecked.vendor;
    nextLayer = layerChecked.networkLayer;
    nextAdapter = layerChecked.adapterCategory;
    adapterExplicitlyEvidenced = layerChecked.adapterExplicitlyEvidenced;
    if (audit.recommendedVersion !== undefined) {
      nextVersion = audit.recommendedVersion;
    }
    baseLlmConf = audit.confidenceScore;
    verStatus =
      audit.isValidTelecomSystem &&
      nextLayer !== 'Requires Review' &&
      nextLayer !== 'Other / Unknown'
        ? 'VERIFIED'
        : 'FLAGGED';
    verNotes = audit.isValidTelecomSystem
      ? audit.verificationNotes
      : `FLAGGED (Possible non-system): ${audit.verificationNotes}`;
  } else {
    const vendorChecked = classifyVendor(db, {
      systemName: existing.system_name,
      llmVendor: existing.vendor,
      evidenceText: existing.evidence_text,
    });
    const layerChecked = classifyNetworkLayerAndAdapter(db, {
      systemName: existing.system_name,
      expandedName: existing.expanded_name,
      llmLayer: existing.network_layer,
      llmAdapter: existing.adapter_category,
      description: existing.system_description,
      evidenceText: existing.evidence_text,
      explanation: existing.classification_explanation,
      kpaMatchedLayer: existingCatalogLayer,
    });
    nextVendor = vendorChecked.vendor;
    nextLayer = layerChecked.networkLayer;
    nextAdapter = layerChecked.adapterCategory;
    adapterExplicitlyEvidenced = layerChecked.adapterExplicitlyEvidenced;
    verStatus =
      nextLayer !== 'Requires Review' && nextLayer !== 'Other / Unknown'
        ? 'VERIFIED'
        : 'FLAGGED';
  }

  const catalogRows = db.prepare(`SELECT * FROM kpa_catalog`).all() as KpaCatalogRecord[];
  const kpaMatch = matchAgainstKpaCatalog(catalogRows, {
    system_name: existing.system_name,
    normalized_system_name: existing.normalized_system_name,
    vendor: nextVendor,
    network_layer: nextLayer,
    adapter_category: nextAdapter,
    adapterExplicitlyEvidenced,
    version_detected: nextVersion,
  });

  if (
    (nextLayer === 'Requires Review' || nextLayer === 'Other / Unknown') &&
    kpaMatch.matchedRecord &&
    kpaMatch.matchedRecord.network_layer &&
    kpaMatch.matchedRecord.network_layer !== 'Requires Review' &&
    kpaMatch.matchedRecord.network_layer !== 'Other / Unknown'
  ) {
    nextLayer = kpaMatch.matchedRecord.network_layer;
    verStatus = 'VERIFIED';
  }

  const conf = evaluateConfidenceAndReview({
    llmConfidence: baseLlmConf,
    evidenceText: existing.evidence_text,
    vendor: nextVendor,
    vendorConfidence: nextVendor === 'Unknown' ? 0.5 : 0.94,
    networkLayer: nextLayer,
    kpaMatch,
    occurrenceCount: 1,
  });

  if (
    nextLayer === 'Requires Review' ||
    nextLayer === 'Other / Unknown' ||
    nextVendor === 'Unknown'
  ) {
    verStatus = 'FLAGGED';
  }

  // Preserve NEW classification when revalidating a newly discovered system already linked to its own auto-created KPI ID
  const effectiveKpaStatus =
    existing.kpa_status === 'NEW' &&
    existing.matched_kpa_id !== null &&
    kpaMatch.matchedRecord?.id === existing.matched_kpa_id
      ? 'NEW'
      : kpaMatch.kpaStatus;

  const nextReviewStatus =
    existing.review_status === 'APPROVED' && effectiveKpaStatus === 'EXISTING'
      ? 'APPROVED'
      : verStatus === 'FLAGGED'
      ? 'PENDING'
      : 'AUTO_VALIDATED';

  const tx = db.transaction(() => {
    if (
      kpaMatch.matchedRecord &&
      (kpaMatch.matchedRecord.network_layer === 'Requires Review' ||
        kpaMatch.matchedRecord.network_layer === 'Other / Unknown') &&
      nextLayer !== 'Requires Review' &&
      nextLayer !== 'Other / Unknown'
    ) {
      db.prepare(
        `UPDATE kpa_catalog SET network_layer = ?, last_updated = datetime('now') WHERE id = ?`
      ).run(nextLayer, kpaMatch.matchedRecord.id);
    }

    db.prepare(`
      UPDATE extracted_systems
      SET vendor = ?, network_layer = ?, adapter_category = ?, version_detected = ?,
          confidence_score = ?, confidence_band = ?,
          kpa_status = ?, matched_kpa_id = ?, matched_kpa_system_id = ?,
          match_confidence = ?, changed_attributes = ?, decision_reason = ?,
          review_status = ?, verification_status = ?, verification_notes = ?,
          revalidated_at = datetime('now'), updated_at = datetime('now')
      WHERE id = ?
    `).run(
      nextVendor,
      nextLayer,
      nextAdapter,
      nextVersion,
      conf.confidenceScore,
      conf.confidenceBand,
      effectiveKpaStatus,
      kpaMatch.matchedRecord?.id ?? null,
      kpaMatch.matchedRecord?.system_id ?? null,
      kpaMatch.matchConfidence,
      JSON.stringify(kpaMatch.changedAttributes),
      kpaMatch.decisionReason,
      nextReviewStatus,
      verStatus,
      verNotes,
      extractedId
    );

    if (nextReviewStatus === 'PENDING') {
      db.prepare(`
        INSERT OR REPLACE INTO review_queue (extracted_system_id, reason, priority, status)
        VALUES (?, ?, ?, 'OPEN')
      `).run(
        extractedId,
        conf.reviewReason || verNotes,
        verStatus === 'FLAGGED' ? 'HIGH' : conf.reviewPriority
      );
    } else {
      db.prepare(`
        UPDATE review_queue
        SET status = 'RESOLVED', resolution_notes = 'Cleared during revalidation', resolved_at = datetime('now')
        WHERE extracted_system_id = ? AND status = 'OPEN'
      `).run(extractedId);
    }

    const updated = db
      .prepare(`
        SELECT es.*, d.filename as document_name
        FROM extracted_systems es
        JOIN documents d ON d.id = es.document_id
        WHERE es.id = ?
      `)
      .get(extractedId) as ExtractedSystemRecord;

    recordChangeLog(db, {
      entityType: 'EXTRACTED_SYSTEM',
      entityId: String(extractedId),
      action: 'UPDATE',
      beforeObj: { kpa_status: existing.kpa_status, verification_status: existing.verification_status },
      afterObj: { kpa_status: updated.kpa_status, verification_status: updated.verification_status },
      actor: options?.useGemini ? 'Gemini Revalidation Audit' : 'KPA Rules Revalidation',
      reason: verNotes,
    });

    return updated;
  });

  const updated = tx();
  return {
    system: updated,
    previousStatus: existing.kpa_status,
    newStatus: updated.kpa_status,
    verificationNotes: verNotes,
  };
}

/**
 * Batch revalidates all active (non-rejected) extracted systems against the latest
 * master KPA Catalog, optionally running live Gemini evidence verification on flagged/unverified rows.
 */
export async function revalidateAllActiveSystems(
  db: Database.Database,
  options?: { useGemini?: boolean; model?: string }
): Promise<{
  totalProcessed: number;
  verifiedCount: number;
  flaggedCount: number;
  statusChangedCount: number;
}> {
  const rows = db
    .prepare(`SELECT id FROM extracted_systems WHERE review_status != 'REJECTED' ORDER BY id ASC`)
    .all() as Array<{ id: number }>;

  let verifiedCount = 0;
  let flaggedCount = 0;
  let statusChangedCount = 0;

  for (const r of rows) {
    const res = await revalidateExtractedSystem(db, r.id, options);
    if (res.system.verification_status === 'VERIFIED') verifiedCount += 1;
    else flaggedCount += 1;
    if (res.previousStatus !== res.newStatus) statusChangedCount += 1;
  }

  return {
    totalProcessed: rows.length,
    verifiedCount,
    flaggedCount,
    statusChangedCount,
  };
}
