import type Database from 'better-sqlite3';
import {
  extractSystemsWithGemini,
  verifyAndRevalidateCandidatesWithGemini,
} from './gemini_client.ts';
import {
  isNonSystemTerm,
  normalizeSystemName,
  TELECOM_ABBREVIATIONS,
} from './deduplication.ts';
import type { LlmExtractedCandidate, ParsedDocument } from '../types.ts';

/**
 * Deterministic telecom regex & pattern scanner that discovers candidate system
 * mentions in text/tables/config dumps to provide grounded hints to Gemini
 * without restricting extraction to a fixed list.
 */
const TELECOM_CANDIDATE_PATTERNS: RegExp[] = [
  /\b(?:Nokia|Cisco|Ericsson|Huawei|ZTE|Juniper|Samsung|Oracle|NEC|Ciena|Mavenir|Palo\s+Alto|Fortinet|F5|Amdocs|Arista|Alcatel-Lucent)\s+[A-Z0-9][A-Za-z0-9\-/]*(?:\s+[A-Z0-9][A-Za-z0-9\-/]*){0,4}\b/g,
  /\b(?:ASR\s?\d{3,4}(?:\s+Series)?|ASR9K|NCS\s?\d{3,4}|Catalyst\s?\d{3,4}|Nexus\s?\d{3,4}|Crosswork(?:\s+\w+){0,2}|MX\d{3,4}|PTX\d{4,5}|QFX\d{4}|SRX\d{3,4}|PA-\d{4}|FortiGate\s?\d+[A-Z]?|U2000|U2020|NetNumen(?:\s+U\d+)?|NetAct|MantaRay(?:\s+\w+){0,2}|AirFrame(?:\s+\w+){0,3}|CloudBand(?:\s+\w+){0,2}|CBIS|CBAM|NSP|ENM|OSS-RC|iMaster\s+NCE(?:-[A-Z]+)?|NetEngine\s*\w*|CloudUDM|Waveserver\s?\d+|1830\s+PSS|7250\s+(?:IXR|Interconnect\s+Router)|7750\s+SR|BIG-IP(?:\s+\w+){0,2}|Pasolink(?:\s+\w+)?|AirScale(?:\s+\w+)?|Flexi(?:\s+\w+){0,2}|Acme\s+Packet\s*\d*|Blue\s+Planet)\b/gi,
  /\b(?:DNS|DHCP|AAA|RADIUS|TACACS)\s+Server\b/gi,
  /\b(?:SDN\s+Controller|Network\s+Management\s+System|Element\s+Management\s+System|Operations\s+Support\s+System|Business\s+Support\s+System|Session\s+Border\s+Controller|Diameter\s+Signaling\s+Router|Mobility\s+Management\s+Entity|Packet\s+Data\s+Network\s+Gateway|Serving\s+Gateway|Network\s+Manager)\b/gi,
  /\b(?:MME|AMF|SMF|UPF|UDM|UDR|AUSF|PCF|NRF|NSSF|HSS|HLR|PCRF|PGW|SGW|IMS|vIMS|EPC|BSC|RNC|SBC|DSR|BNG|CGNAT|SecGW|gNodeB|eNodeB|OLT|ONT|vRAN)\b/g,
];

export function scanDeterministicHints(text: string): string[] {
  const found = new Set<string>();
  const seenNormalized = new Set<string>();
  for (const regex of TELECOM_CANDIDATE_PATTERNS) {
    regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const candidate = match[0].replace(/\s+/g, ' ').trim();
      const norm = normalizeSystemName(candidate);
      if (candidate.length >= 2 && norm && !seenNormalized.has(norm) && !isNonSystemTerm(candidate)) {
        seenNormalized.add(norm);
        found.add(candidate);
      }
      if (found.size >= 120) break;
    }
    if (found.size >= 120) break;
  }
  return Array.from(found);
}

/**
 * Deterministic source-grounding check: verifies that the extracted system name
 * (or its acronym / model number / verbatim evidence) actually appears in the chunk text.
 * Supports legitimate acronym expansions (e.g., "ENM" -> "Ericsson Network Manager (ENM)")
 * while blocking ungrounded hallucinations.
 */
export function isGroundedInChunk(
  systemName: string,
  chunkText: string,
  evidenceText?: string
): boolean {
  const haystack = chunkText.toLowerCase();
  const haystackCompact = haystack.replace(/[^a-z0-9]/g, '');

  // 1. Check parenthetical acronym directly in chunk (e.g. "Ericsson Network Manager (ENM)" when chunk says "ENM")
  const parenMatch = systemName.match(/\(([A-Za-z0-9\-/]{2,14})\)/);
  if (parenMatch) {
    const abbr = parenMatch[1].toLowerCase();
    const abbrRegex = new RegExp(`\\b${abbr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (abbrRegex.test(chunkText)) {
      return true;
    }
  }

  // 2. Check alphanumeric model identifiers (e.g. "7250", "7750", "9300", "asr9000", "pa5450")
  const norm = normalizeSystemName(systemName);
  const modelNumbers = norm.match(/\b[a-z]*\d{3,5}[a-z]?\b/g) || [];
  for (const modelTok of modelNumbers) {
    const digitsOnly = modelTok.replace(/[^0-9]/g, '');
    if (haystack.includes(modelTok) || haystackCompact.includes(modelTok) || (digitsOnly.length >= 4 && haystack.includes(digitsOnly))) {
      return true;
    }
  }

  // 3. Check known abbreviation reverse-lookup (e.g. systemName="Ericsson Mobility Management Entity" when chunk says "MME")
  for (const [abbr, full] of Object.entries(TELECOM_ABBREVIATIONS)) {
    const fullNorm = normalizeSystemName(full);
    if (norm.includes(fullNorm)) {
      const abbrRegex = new RegExp(`\\b${abbr}\\b`, 'i');
      if (abbrRegex.test(chunkText)) return true;
    }
  }

  // 4. Token overlap check against chunk text
  const stopWords = new Set(['the', 'and', 'for', 'system', 'platform', 'cluster', 'server', 'series', 'router', 'switch', 'network']);
  const tokens = norm
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !stopWords.has(t));

  if (tokens.length === 0) {
    return haystack.includes(systemName.toLowerCase());
  }

  let matched = 0;
  for (const token of tokens) {
    const spaced = token.replace(/^([a-z]+)(\d+)/, '$1 $2');
    if (haystack.includes(token) || haystack.includes(spaced) || haystackCompact.includes(token)) {
      matched += 1;
    }
  }
  if (matched / tokens.length >= 0.5) {
    return true;
  }

  // 5. Fallback: if verbatim evidence_text is clearly grounded in chunkText and at least 1 distinctive token matches
  if (matched >= 1 && evidenceText && evidenceText.trim().length >= 8) {
    const evTokens = normalizeSystemName(evidenceText)
      .split(/\s+/)
      .filter((t) => t.length >= 3);
    if (evTokens.length >= 2) {
      const evHits = evTokens.filter((t) => haystack.includes(t)).length;
      if (evHits / evTokens.length >= 0.6) {
        return true;
      }
    }
  }

  return false;
}

export interface HybridExtractionReport {
  candidates: LlmExtractedCandidate[];
  pass1Count: number;
  verifiedCount: number;
  droppedByAudit: number;
  recoveredByAudit: number;
}

/**
 * Runs 2-pass Hybrid Extraction + Self-Verification across all document chunks:
 * Pass 1: Deterministic regex/dictionary hint scan + Gemini contextual structured extraction (High thinking).
 * Pass 2: Independent Gemini verification, recall recovery & intra-chunk deduplication audit
 *         + deterministic source grounding check.
 */
export async function runHybridSystemExtraction(
  db: Database.Database,
  params: {
    parsed: ParsedDocument;
    model?: string;
    skipPass2?: boolean;
  }
): Promise<HybridExtractionReport> {
  const knownVendors = (db.prepare(`SELECT name FROM vendors ORDER BY name`).all() as Array<{ name: string }>).map(
    (v) => v.name
  );
  const knownLayers = (db.prepare(`SELECT name FROM network_layers ORDER BY name`).all() as Array<{ name: string }>).map(
    (l) => l.name
  );
  const knownAdapters = (
    db.prepare(`SELECT name FROM adapter_categories ORDER BY name`).all() as Array<{ name: string }>
  ).map((a) => a.name);

  const allCandidates: LlmExtractedCandidate[] = [];
  let pass1Count = 0;
  let droppedByAudit = 0;
  let recoveredByAudit = 0;

  for (const chunk of params.parsed.chunks) {
    const regexHints = scanDeterministicHints(chunk.text);

    // Pass 1: Exhaustive Extraction
    const pass1Results = await extractSystemsWithGemini({
      chunkText: chunk.text,
      chunkLocation: chunk.location,
      filename: params.parsed.filename,
      knownVendors,
      knownLayers,
      knownAdapters,
      regexHints,
      model: params.model,
    });
    pass1Count += pass1Results.length;

    // Pass 2: Verification, Recall Recovery & Intra-Chunk Deduplication Audit
    let auditedResults: LlmExtractedCandidate[];
    if (params.skipPass2) {
      auditedResults = pass1Results.map((r) => ({
        ...r,
        verification_status: 'UNVERIFIED',
        verification_notes: 'Single-pass extraction.',
      }));
    } else {
      auditedResults = await verifyAndRevalidateCandidatesWithGemini({
        chunkText: chunk.text,
        chunkLocation: chunk.location,
        filename: params.parsed.filename,
        candidates: pass1Results,
        knownVendors,
        knownLayers,
        knownAdapters,
        model: params.model,
      });

      const pass1Norms = new Set(pass1Results.map((p) => normalizeSystemName(p.system_name)));
      const auditedNorms = new Set(auditedResults.map((a) => normalizeSystemName(a.system_name)));

      for (const n of pass1Norms) {
        if (!auditedNorms.has(n)) droppedByAudit += 1;
      }
      for (const n of auditedNorms) {
        if (!pass1Norms.has(n)) recoveredByAudit += 1;
      }
    }

    // Deterministic anti-hallucination & non-system post-filter
    for (const item of auditedResults) {
      if (!item.system_name || isNonSystemTerm(item.system_name)) {
        droppedByAudit += 1;
        continue;
      }
      if (!item.evidence_text?.trim() && !item.system_description?.trim()) {
        droppedByAudit += 1;
        continue;
      }
      if (!isGroundedInChunk(item.system_name, chunk.text, item.evidence_text)) {
        droppedByAudit += 1;
        continue;
      }
      allCandidates.push({
        ...item,
        source_location: item.source_location?.trim() || chunk.location,
      });
    }
  }

  return {
    candidates: allCandidates,
    pass1Count,
    verifiedCount: allCandidates.length,
    droppedByAudit,
    recoveredByAudit,
  };
}
