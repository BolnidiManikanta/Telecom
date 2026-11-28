import { areEquivalentSystems, normalizeSystemName } from './deduplication.ts';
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

/**
 * Product-specific aliases that uniquely identify a single vendor platform even when
 * the vendor word is omitted (e.g., "ENM", "NetAct", "ASR9000", "MX960", "U2020").
 * Generic 3GPP role names (like bare "HSS", "DSR", "MME", "DNS Server") are NOT in this set,
 * preventing an Unknown-vendor generic system from colliding with a vendor-specific KPI ID.
 */
const VENDOR_UNIQUE_BRAND_ALIASES = new Set([
  'netact',
  'enm',
  'oss rc',
  'u2000',
  'u2020',
  'netnumen',
  'netnumen u31',
  'asr9000',
  'asr9k',
  'ncs5500',
  'mx960',
  'pa5450',
  'big ip dns',
  'one nds',
  'crosswork',
  'crosswork network controller',
  'mantaray',
  'airframe',
  'waveserver',
  'pasolink',
]);

function isVendorSafeForCatalogMatch(
  recordVendor: string,
  extractedVendor: string,
  matchedAliasOrName: string
): boolean {
  const rv = normCompare(recordVendor);
  const ev = normCompare(extractedVendor);
  const rUnknown = !rv || rv === 'unknown' || rv === 'other / unknown';
  const eUnknown = !ev || ev === 'unknown' || ev === 'other / unknown';

  if (rUnknown && eUnknown) return true;
  if (!rUnknown && !eUnknown) {
    return rv === ev || rv.includes(ev) || ev.includes(rv);
  }

  // One side is Unknown and the other has a concrete vendor:
  // Only allow match if the matched name/alias explicitly includes the vendor or is a vendor-unique product brand.
  const normText = normalizeSystemName(matchedAliasOrName);
  const knownVendor = rUnknown ? ev : rv;
  if (normText.includes(knownVendor)) return true;
  if (VENDOR_UNIQUE_BRAND_ALIASES.has(normText)) return true;
  return false;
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
 * Strict Deterministic KPA Catalog Matching Engine:
 * 1. Exact normalized system name match (with vendor safety guard) -> confidence 1.00
 * 2. Exact catalog alias match (with vendor/brand safety guard) -> confidence 0.96
 * 3. Strict canonical equivalence (exact model-number, role-acronym, and vendor match;
 *    handles acronym expansions & descriptor suffixes without loose fuzzy collisions) -> confidence 0.93
 *
 * Intentionally avoids loose Jaccard fuzzy matching so a genuinely NEW system is NEVER
 * incorrectly mapped to an unrelated existing KPI ID.
 *
 * Assigns:
 * - EXISTING: matched existing Master KPI record and attributes align -> System Type = OLD
 * - UPDATED: matched existing Master KPI record with attribute/version changes -> System Type = OLD
 * - NEW: no matching record exists in Master KPI Catalogue -> System Type = NEW (assigns fresh KPI ID)
 */
export function matchAgainstKpaCatalog(
  catalog: KpaCatalogRecord[],
  extracted: {
    system_name: string;
    normalized_system_name?: string;
    expanded_name?: string | null;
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
    const recNorm = record.normalized_system_name || normalizeSystemName(record.system_name);

    // 1. Exact normalized name match (guarded against cross-vendor collisions)
    if (
      recNorm === targetNorm &&
      isVendorSafeForCatalogMatch(record.vendor, extracted.vendor, extracted.system_name)
    ) {
      bestMatch = record;
      bestScore = 1.0;
      matchMethod = 'exact normalized name';
      break;
    }

    // 2. Explicit catalog alias match (guarded against generic cross-vendor collisions)
    const aliases = parseAliases(record.aliases);
    for (const alias of aliases) {
      if (
        normalizeSystemName(alias) === targetNorm &&
        isVendorSafeForCatalogMatch(record.vendor, extracted.vendor, alias)
      ) {
        if (0.96 > bestScore) {
          bestMatch = record;
          bestScore = 0.96;
          matchMethod = `catalog alias ("${alias}")`;
        }
      }
    }

    // 3. Strict canonical equivalence (e.g., "Ericsson Network Manager (ENM)" <-> "Ericsson ENM",
    //    "Cisco ASR 9000 Series Router" <-> "Cisco ASR9000", "Nokia 7250 Interconnect Router" <-> "Nokia 7250 IXR")
    if (
      0.93 > bestScore &&
      areEquivalentSystems(
        { system_name: record.system_name, vendor: record.vendor },
        {
          system_name: extracted.system_name,
          vendor: extracted.vendor,
          expanded_name: extracted.expanded_name,
        },
        { strictCatalogMatch: true }
      )
    ) {
      bestMatch = record;
      bestScore = 0.93;
      matchMethod = 'canonical system equivalence';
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
