import type Database from 'better-sqlite3';
import {
  extractSystemsWithGemini,
  verifyAndRevalidateCandidatesWithGemini,
} from './gemini_client.ts';
import { isNonSystemTerm, normalizeSystemName } from './deduplication.ts';
import type { LlmExtractedCandidate, ParsedDocument } from '../types.ts';

/**
 * Deterministic telecom regex & pattern scanner that discovers candidate system
 * mentions in text/tables/config dumps to provide grounded hints to Gemini
 * without restricting extraction to a fixed list.
 */
const TELECOM_CANDIDATE_PATTERNS: RegExp[] = [
  /\b(?:Nokia|Cisco|Ericsson|Huawei|ZTE|Juniper|Samsung|Oracle|NEC|Ciena|Mavenir|Palo\s+Alto|Fortinet|F5|Amdocs)\s+[A-Z0-9][A-Za-z0-9\-/]*(?:\s+[A-Z0-9][A-Za-z0-9\-/]*){0,3}\b/g,
  /\b(?:ASR\s?9000|ASR9K|NCS\s?\d{3,4}|MX\d{3,4}|PTX\d{4,5}|PA-\d{4}|FortiGate\s?\d+[A-Z]?|U2000|U2020|NetNumen(?:\s+U\d+)?|NetAct|ENM|OSS-RC|iMaster\s+NCE(?:-[A-Z])?|Waveserver\s?\d+|BIG-IP\s+DNS|Pasolink(?:\s+\w+)?|AirScale(?:\s+\w+)?|7750\s+SR)\b/gi,
  /\b(?:DNS|DHCP|AAA|RADIUS|TACACS)\s+Server\b/gi,
  /\b(?:SDN\s+Controller|Network\s+Management\s+System|Element\s+Management\s+System|Operations\s+Support\s+System|Business\s+Support\s+System|Session\s+Border\s+Controller|Diameter\s+Signaling\s+Router)\b/gi,
  /\b(?:MME|AMF|SMF|UPF|UDM|UDR|AUSF|PCF|NRF|NSSF|HSS|HLR|PCRF|PGW|SGW|IMS|vIMS|EPC|BSC|RNC|SBC|DSR|BNG|CGNAT|SecGW|gNodeB|eNodeB)\b/g,
];

export function scanDeterministicHints(text: string): string[] {
  const found = new Set<string>();
  for (const regex of TELECOM_CANDIDATE_PATTERNS) {
    regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const candidate = match[0].replace(/\s+/g, ' ').trim();
      if (candidate.length >= 2 && !isNonSystemTerm(candidate)) {
        found.add(candidate);
      }
      if (found.size >= 40) break;
    }
  }
  return Array.from(found);
}

/**
 * Deterministic source-grounding check: verifies that significant tokens of the
 * extracted system name actually appear in the chunk text (prevents model hallucination).
 */
export function isGroundedInChunk(systemName: string, chunkText: string): boolean {
  const haystack = chunkText.toLowerCase();
  const tokens = normalizeSystemName(systemName)
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !['the', 'and', 'for', 'system', 'platform', 'cluster', 'server'].includes(t));

  if (tokens.length === 0) {
    return haystack.includes(systemName.toLowerCase());
  }

  let matched = 0;
  for (const token of tokens) {
    // Also check spaced variant (e.g., "asr9000" matches "asr 9000" or "asr9k")
    const spaced = token.replace(/^([a-z]+)(\d+)/, '$1 $2');
    if (haystack.includes(token) || haystack.includes(spaced)) {
      matched += 1;
    }
  }
  return matched / tokens.length >= 0.5;
}

export interface HybridExtractionReport {
  candidates: LlmExtractedCandidate[];
  pass1Count: number;
  verifiedCount: number;
  droppedByAudit: number;
  recoveredByAudit: number;
}

function buildDeterministicCandidates(
  hints: string[],
  chunkText: string,
  chunkLocation: string
): LlmExtractedCandidate[] {
  return hints.map((systemName) => {
    const haystack = chunkText.toLowerCase();
    const needle = systemName.toLowerCase();
    const index = haystack.indexOf(needle);
    const evidenceStart = index >= 0 ? Math.max(0, index - 80) : 0;
    const evidenceText = chunkText.slice(evidenceStart, evidenceStart + 500).trim();

    return {
      system_name: systemName,
      expanded_name: null,
      vendor: 'Unknown',
      network_layer: 'Requires Review',
      adapter_category: 'General Mediation Adapter',
      system_description: `Deterministically detected telecom system mention from source document; AI verification unavailable.`,
      version_detected: null,
      source_location: chunkLocation,
      evidence_text: evidenceText || systemName,
      llm_confidence: 0.55,
      classification_explanation: 'Detected by grounded deterministic telecom pattern; requires AI or manual revalidation.',
      verification_status: 'FLAGGED',
      verification_notes: 'Gemini unavailable; candidate retained for manual verification.',
    };
  });
}

/**
 * Runs 2-pass Hybrid Extraction + Self-Verification across all document chunks:
 * Pass 1: Deterministic regex/dictionary hint scan + Gemini contextual structured extraction.
 * Pass 2: Independent Gemini verification & revalidation audit (drops false positives,
 *         corrects vendor/layer/version, recovers missed systems) + deterministic source grounding check.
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
    let usedDeterministicFallback = false;

    // Pass 1: Extraction
    let pass1Results: LlmExtractedCandidate[];
    try {
      pass1Results = await extractSystemsWithGemini({
        chunkText: chunk.text,
        chunkLocation: chunk.location,
        filename: params.parsed.filename,
        knownVendors,
        knownLayers,
        knownAdapters,
        regexHints,
        model: params.model,
      });
    } catch (err) {
      console.warn(
        `[Ingestion] Gemini unavailable for "${params.parsed.filename}" (${chunk.location}); using deterministic extraction:`,
        err instanceof Error ? err.message : String(err)
      );
      pass1Results = buildDeterministicCandidates(regexHints, chunk.text, chunk.location);
      usedDeterministicFallback = true;
    }
    pass1Count += pass1Results.length;

    // Pass 2: Verification & Revalidation Audit
    let auditedResults: LlmExtractedCandidate[];
    if (usedDeterministicFallback) {
      auditedResults = pass1Results;
    } else if (params.skipPass2) {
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
      if (!isGroundedInChunk(item.system_name, chunk.text)) {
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
