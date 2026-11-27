import { normalizeSystemName, tokenSimilarity } from './deduplication.ts';
import type { ChangedAttribute, KpaCatalogRecord, KpaMatchResult } from '../types.ts';

function parseAliases(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function normCompare(val: string | null | undefined): string {
  return (val || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normVersion(val: string | null | undefined): string {
  return normCompare(val).replace(/^(?:version|ver\.?|rel(?:ease)?\.?|v)\s*/i, '');
}

function detectAttributeChanges(
  existing: KpaCatalogRecord,
  extracted: {
    vendor: string;
    network_layer: string;
    adapter_category: string;
    adapterExplicitlyEvidenced?: boolean;
    version_detected: string | null;
  }
): ChangedAttribute[] {
  const changes: ChangedAttribute[] = [];

  // Vendor change (only flag if extracted vendor is known and differs)
  if (
    extracted.vendor &&
    extracted.vendor !== 'Unknown' &&
    normCompare(existing.vendor) !== normCompare(extracted.vendor)
  ) {
    changes.push({
      field: 'vendor',
      existing_value: existing.vendor,
      extracted_value: extracted.vendor,
    });
  }

  // Network layer change (ignore Requires Review / Other)
  if (
    extracted.network_layer &&
    extracted.network_layer !== 'Requires Review' &&
    extracted.network_layer !== 'Other / Unknown' &&
    normCompare(existing.network_layer) !== normCompare(extracted.network_layer)
  ) {
    changes.push({
      field: 'network_layer',
      existing_value: existing.network_layer,
      extracted_value: extracted.network_layer,
    });
  }

  // Version change (only when document explicitly states a different software/hardware version)
  if (
    extracted.version_detected &&
    extracted.version_detected.trim().length > 0 &&
    normVersion(existing.version) !== normVersion(extracted.version_detected)
  ) {
    changes.push({
      field: 'version',
      existing_value: existing.version,
      extracted_value: extracted.version_detected.trim(),
    });
  }

  // Adapter category change (only when explicitly evidenced in source text or manually edited)
  if (
    extracted.adapterExplicitlyEvidenced !== false &&
    extracted.adapter_category &&
    extracted.adapter_category !== 'General Mediation Adapter' &&
    normCompare(existing.adapter_category) !== normCompare(extracted.adapter_category)
  ) {
    changes.push({
      field: 'adapter_category',
      existing_value: existing.adapter_category,
      extracted_value: extracted.adapter_category,
    });
  }

  return changes;
}

/**
 * Deterministic KPA Catalog Matching Engine:
 * 1. Exact normalized system name match -> confidence 1.00
 * 2. Exact alias match -> confidence 0.94
 * 3. High token similarity (>= 0.72) with compatible vendor -> confidence proportional
 *
 * Assigns:
 * - EXISTING: matched record found and no relevant attributes changed
 * - UPDATED: matched record found and one or more relevant attributes (version, layer, vendor, adapter) changed
 * - NEW: no matching record exists in the master KPA Catalog
 */
export function matchAgainstKpaCatalog(
  catalog: KpaCatalogRecord[],
  extracted: {
    system_name: string;
    normalized_system_name?: string;
    vendor: string;
    network_layer: string;
    adapter_category: string;
    adapterExplicitlyEvidenced?: boolean;
    version_detected: string | null;
  }
): KpaMatchResult {
  const targetNorm = extracted.normalized_system_name || normalizeSystemName(extracted.system_name);

  let bestMatch: KpaCatalogRecord | null = null;
  let bestScore = 0;
  let matchMethod = '';

  for (const record of catalog) {
    // 1. Exact normalized name match
    if (record.normalized_system_name === targetNorm) {
      bestMatch = record;
      bestScore = 1.0;
      matchMethod = 'exact normalized name';
      break;
    }

    // 2. Alias match
    const aliases = parseAliases(record.aliases);
    for (const alias of aliases) {
      if (normalizeSystemName(alias) === targetNorm) {
        if (0.94 > bestScore) {
          bestMatch = record;
          bestScore = 0.94;
          matchMethod = `catalog alias ("${alias}")`;
        }
      }
    }

    // 3. Token similarity match (guard against cross-vendor collisions like "Nokia AMF" vs "Ericsson AMF")
    const sim = tokenSimilarity(targetNorm, record.normalized_system_name);
    const sameOrUnknownVendor =
      extracted.vendor === 'Unknown' ||
      normCompare(record.vendor) === normCompare(extracted.vendor);

    if (sim >= 0.75 && sameOrUnknownVendor && sim * 0.9 > bestScore) {
      bestMatch = record;
      bestScore = Number((sim * 0.9).toFixed(2));
      matchMethod = `token similarity (${Math.round(sim * 100)}%)`;
    }
  }

  if (!bestMatch) {
    return {
      kpaStatus: 'NEW',
      matchedRecord: null,
      matchConfidence: 0,
      changedAttributes: [],
      decisionReason: `No matching system found in master KPA Catalog for normalized key "${targetNorm}". Classified as NEW system candidate.`,
    };
  }

  const changedAttributes = detectAttributeChanges(bestMatch, extracted);
  if (changedAttributes.length === 0) {
    return {
      kpaStatus: 'EXISTING',
      matchedRecord: bestMatch,
      matchConfidence: bestScore,
      changedAttributes: [],
      decisionReason: `Matched master KPA record ${bestMatch.system_id} (${bestMatch.system_name}) via ${matchMethod}; vendor, network layer, adapter, and version align with baseline.`,
    };
  }

  const diffSummary = changedAttributes
    .map((c) => `${c.field}: "${c.existing_value}" -> "${c.extracted_value}"`)
    .join('; ');

  return {
    kpaStatus: 'UPDATED',
    matchedRecord: bestMatch,
    matchConfidence: bestScore,
    changedAttributes,
    decisionReason: `Matched master KPA record ${bestMatch.system_id} (${bestMatch.system_name}) via ${matchMethod}, but detected attribute changes: ${diffSummary}.`,
  };
}
