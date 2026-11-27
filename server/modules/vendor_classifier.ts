import type Database from 'better-sqlite3';
import type { VendorRecord } from '../types.ts';

export interface VendorClassificationResult {
  vendor: string;
  confidence: number;
  reason: string;
  isNewVendor: boolean;
}

const GENERIC_AMBIGUOUS_ACRONYMS = new Set([
  'mme',
  'amf',
  'smf',
  'upf',
  'hss',
  'hlr',
  'pcrf',
  'ims',
  'epc',
  '5g core',
  'dns server',
  'dhcp server',
  'aaa server',
  'firewall',
  'ip router',
  'ems',
  'nms',
  'oss',
  'bss',
  'sdn controller',
  'network management system',
  'sbc',
  'bng',
  'cgnat',
]);

function normalizeToken(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Identifies the telecom vendor from the system name, document evidence, and LLM suggestion
 * backed dynamically by the SQLite `vendors` table.
 * Enforces the rule: never assume a vendor for a generic ambiguous acronym without textual evidence.
 * Automatically supports previously unseen vendors discovered in documents without code changes.
 */
export function classifyVendor(
  db: Database.Database,
  params: {
    systemName: string;
    llmVendor: string;
    evidenceText: string;
  }
): VendorClassificationResult {
  const vendorRows = db.prepare(`SELECT * FROM vendors`).all() as VendorRecord[];
  const nameLower = normalizeToken(params.systemName);
  const evidenceLower = normalizeToken(params.evidenceText);
  const combined = `${nameLower} ${evidenceLower}`;

  // 1. Direct match against DB vendors + aliases in system name (highest precision)
  for (const row of vendorRows) {
    if (row.name === 'Unknown') continue;
    const aliases: string[] = safeParseJsonArray(row.aliases);
    const terms = [row.name, ...aliases].map((t) => normalizeToken(t)).filter((t) => t.length >= 2);

    for (const term of terms) {
      const boundaryRegex = new RegExp(`(?:^|\\s)${escapeRegex(term)}(?:\\s|$)`, 'i');
      if (boundaryRegex.test(nameLower)) {
        return {
          vendor: row.name,
          confidence: 0.96,
          reason: `Vendor "${row.name}" explicitly identified in system name ("${params.systemName}").`,
          isNewVendor: false,
        };
      }
    }
  }

  // 2. Check evidence text for explicit vendor mention (if evidence explicitly says TBD/unspecified, stay Unknown)
  const explicitlyUnspecified = /\b(vendor\s+(?:unspecified|unknown|tbd|missing|pending)|vendor="tbd"|unspecified\s+vendor)\b/i.test(
    params.evidenceText
  );
  if (explicitlyUnspecified) {
    return {
      vendor: 'Unknown',
      confidence: 0.45,
      reason: 'Source evidence explicitly indicates vendor is unspecified or pending confirmation.',
      isNewVendor: false,
    };
  }

  for (const row of vendorRows) {
    if (row.name === 'Unknown') continue;
    const aliases: string[] = safeParseJsonArray(row.aliases);
    const terms = [row.name, ...aliases].map((t) => normalizeToken(t)).filter((t) => t.length >= 3);

    for (const term of terms) {
      const boundaryRegex = new RegExp(`(?:^|\\s)${escapeRegex(term)}(?:\\s|$)`, 'i');
      if (boundaryRegex.test(evidenceLower)) {
        return {
          vendor: row.name,
          confidence: 0.88,
          reason: `Vendor "${row.name}" corroborated from surrounding document evidence.`,
          isNewVendor: false,
        };
      }
    }
  }

  // 3. Evaluate LLM-provided vendor suggestion
  const cleanedLlmVendor = (params.llmVendor || '').trim();
  if (
    !cleanedLlmVendor ||
    /^(unknown|other|other\s*\/\s*unknown|n\/a|none|tbd|unspecified)$/i.test(cleanedLlmVendor)
  ) {
    return {
      vendor: 'Unknown',
      confidence: 0.5,
      reason: 'No vendor name found in system name or document context; marked Unknown for review.',
      isNewVendor: false,
    };
  }

  // Guard against guessing a vendor on a bare generic acronym with no evidence mention
  if (
    GENERIC_AMBIGUOUS_ACRONYMS.has(nameLower) &&
    !combined.includes(normalizeToken(cleanedLlmVendor))
  ) {
    return {
      vendor: 'Unknown',
      confidence: 0.48,
      reason: `Refused to assume vendor "${cleanedLlmVendor}" for ambiguous acronym "${params.systemName}" without explicit textual evidence.`,
      isNewVendor: false,
    };
  }

  // Match LLM vendor case-insensitively to canonical DB vendor name
  const canonicalMatch = vendorRows.find(
    (v) => v.name.toLowerCase() === cleanedLlmVendor.toLowerCase()
  );
  if (canonicalMatch) {
    return {
      vendor: canonicalMatch.name,
      confidence: 0.82,
      reason: `Vendor "${canonicalMatch.name}" inferred via Gemini contextual analysis.`,
      isNewVendor: false,
    };
  }

  // Dynamic support for a new real vendor discovered in a document without code changes
  db.prepare(`INSERT OR IGNORE INTO vendors (name, aliases, notes) VALUES (?, '[]', ?)`).run(
    cleanedLlmVendor,
    'Auto-registered from extracted document context'
  );
  return {
    vendor: cleanedLlmVendor,
    confidence: 0.78,
    reason: `Newly observed vendor "${cleanedLlmVendor}" registered dynamically from document context.`,
    isNewVendor: true,
  };
}

function safeParseJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
