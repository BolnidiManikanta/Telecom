import type { LlmExtractedCandidate } from '../types.ts';

/**
 * Known telecom acronym expansions used to enrich normalized comparison
 * without inventing vendor affiliations or collapsing distinct network functions.
 */
export const TELECOM_ABBREVIATIONS: Record<string, string> = {
  MME: 'Mobility Management Entity',
  AMF: 'Access and Mobility Management Function',
  SMF: 'Session Management Function',
  UPF: 'User Plane Function',
  AUSF: 'Authentication Server Function',
  UDM: 'Unified Data Management',
  UDR: 'Unified Data Repository',
  PCF: 'Policy Control Function',
  NRF: 'Network Repository Function',
  NSSF: 'Network Slice Selection Function',
  HSS: 'Home Subscriber Server',
  HLR: 'Home Location Register',
  PCRF: 'Policy and Charging Rules Function',
  PGW: 'Packet Data Network Gateway',
  SGW: 'Serving Gateway',
  EPC: 'Evolved Packet Core',
  IMS: 'IP Multimedia Subsystem',
  SBC: 'Session Border Controller',
  DSR: 'Diameter Signaling Router',
  STP: 'Signaling Transfer Point',
  BSC: 'Base Station Controller',
  RNC: 'Radio Network Controller',
  ENM: 'Ericsson Network Manager',
  OSS: 'Operations Support System',
  BSS: 'Business Support System',
  EMS: 'Element Management System',
  NMS: 'Network Management System',
  BNG: 'Broadband Network Gateway',
  CGNAT: 'Carrier-Grade Network Address Translation',
  DPI: 'Deep Packet Inspection',
  AAA: 'Authentication, Authorization, and Accounting Server',
  DNS: 'Domain Name System Server',
  DHCP: 'Dynamic Host Configuration Protocol Server',
  SDN: 'Software-Defined Networking Controller',
  OLT: 'Optical Line Terminal',
  DWDM: 'Dense Wavelength Division Multiplexing System',
  SECGW: 'Security Gateway',
  SIEM: 'Security Information and Event Management',
};

/**
 * Non-system technical terms (protocols, APIs, standards, generic nouns)
 * that should NOT be accepted as standalone telecom systems unless paired
 * with a concrete vendor/product or system qualifier.
 */
export const NON_SYSTEM_BLOCKLIST = new Set([
  'bgp',
  'ospf',
  'isis',
  'is-is',
  'mpls',
  'ldp',
  'rsvp',
  'rsvp-te',
  'tcp',
  'udp',
  'sctp',
  'http',
  'https',
  'http2',
  'http/2',
  'grpc',
  'rest',
  'rest api',
  'openapi',
  'soap',
  'json',
  'xml',
  'yaml',
  'yang',
  'netconf',
  'restconf',
  'snmp',
  'snmpv2',
  'snmpv3',
  'syslog',
  'ipfix',
  'netflow',
  'sflow',
  'diameter',
  'sip',
  'rtp',
  'rtcp',
  'ss7',
  'sigtran',
  'gtp',
  'gtp-u',
  'gtp-c',
  'pfcp',
  'ngap',
  's1ap',
  'x2ap',
  'xn',
  'n1',
  'n2',
  'n3',
  'n4',
  'n6',
  's6a',
  'gx',
  'gy',
  'rx',
  'cx',
  'sh',
  'ipv4',
  'ipv6',
  'vlan',
  'vxlan',
  'evpn',
  'ipsec',
  'tls',
  'ssl',
  'ssh',
  'sftp',
  'ftp',
  'ldap',
  'radius',
  'tacacs',
  'tacacs+',
  '3gpp',
  'etsi',
  'ietf',
  'itu-t',
  'tm forum',
  'tmf',
  'lte',
  '4g',
  '5g',
  '5g nr',
  '5g sa',
  '5g nsa',
  '3g',
  '2g',
  'gsm',
  'umts',
  'volte',
  'vonr',
  'vowifi',
  'nfv',
  'mano',
  'kubernetes',
  'docker',
  'linux',
  'oracle db',
  'postgresql',
  'mysql',
  'mongodb',
  'redis',
  'kafka',
  'prometheus',
  'grafana',
  'nokia',
  'cisco',
  'ericsson',
  'huawei',
  'zte',
  'juniper',
  'samsung',
  'oracle',
  'nec',
  'ciena',
  'mavenir',
  'palo alto',
  'fortinet',
  'amdocs',
  'network',
  'system',
  'server',
  'router',
  'switch',
  'node',
  'interface',
  'protocol',
  'database',
  'api',
  'cloud',
  'traffic',
  'packet',
  'latency',
  'bandwidth',
  'throughput',
  'redundancy',
  'failover',
]);

/**
 * Deterministic system name normalization:
 * - Lowercases, strips trademark symbols, trims punctuation
 * - Collapses hyphens/underscores/extra whitespace
 * - Normalizes common model spacing (e.g., "ASR 9000" -> "asr9000", "NCS 5500" -> "ncs5500")
 */
export function normalizeSystemName(rawName: string): string {
  let s = rawName
    .normalize('NFKC')
    .replace(/[®™©]/g, '')
    .toLowerCase()
    .trim();

  // Replace underscores, slashes, and hyphens with spaces
  s = s.replace(/[_/]+/g, ' ').replace(/-/g, ' ');
  // Strip outer punctuation and parenthetical version tags like "(v2.1)"
  s = s.replace(/\((?:v|rel|release|ver)?\.?\s*\d[\w.-]*\)/gi, ' ');
  // Remove standalone trailing version suffix like " v22.4", " R19.2", or bare trailing " release" / " edition"
  s = s.replace(/\s+(?:v|ver|version|rel|release|r)\s*\d+(?:\.\d+)*[a-z]?$/i, '');
  s = s.replace(/\s+(?:release|edition|version|rev(?:ision)?)$/i, '');
  // Collapse whitespace
  s = s.replace(/[^a-z0-9\s+]/g, ' ').replace(/\s+/g, ' ').trim();

  // Canonicalize well-known alphanumeric model spacing (e.g., "asr 9000" -> "asr9000", "u 2020" -> "u2020")
  s = s.replace(/\b(asr|ncs|crs|mx|ptx|qfx|srx|pa|u|osn|ne|zxr|s|m|c)\s+(\d{2,5}[a-z]?)\b/g, '$1$2');
  // Canonicalize "9k" -> "9000" for ASR9K
  s = s.replace(/\basr9k\b/g, 'asr9000');

  return s.trim();
}

const BOILERPLATE_NON_SYSTEM_PATTERNS: RegExp[] = [
  /^(?:nokia|cisco|ericsson|huawei|zte|juniper|samsung|oracle|nec|ciena|mavenir|fortinet|amdocs)\s+(?:corporation|corp|inc|ltd|solutions|solutions\s+and\s+networks|networks|systems|technologies|group|support|support\s+portal|documentation|manual|guide|copyright|confidential)$/i,
  /\b(?:references?\s*\d*|table\s+of\s+contents|appendix\s+[a-z0-9]+|copyright|all\s+rights\s+reserved|page\s+\d+|figure\s+\d+|section\s+\d+)\b/i,
];

export function isNonSystemTerm(rawName: string): boolean {
  const cleaned = rawName.toLowerCase().trim().replace(/\s+/g, ' ');
  if (cleaned.length < 2) return true;
  if (NON_SYSTEM_BLOCKLIST.has(cleaned)) return true;

  const normalized = normalizeSystemName(rawName);
  if (normalized.length < 2) return true;
  if (NON_SYSTEM_BLOCKLIST.has(normalized)) return true;

  // Reject pure numbers or IP addresses
  if (/^[\d.\s:/-]+$/.test(cleaned)) return true;

  // Reject corporate boilerplate and document section headings
  for (const pat of BOILERPLATE_NON_SYSTEM_PATTERNS) {
    if (pat.test(cleaned) || pat.test(normalized)) {
      return true;
    }
  }

  return false;
}

export function expandAcronymHint(systemName: string, providedExpansion: string | null): string | null {
  if (providedExpansion && providedExpansion.trim().length > 2) {
    return providedExpansion.trim();
  }
  const tokens = systemName.toUpperCase().split(/[\s\-_/()]+/);
  for (const token of tokens) {
    if (TELECOM_ABBREVIATIONS[token]) {
      return TELECOM_ABBREVIATIONS[token];
    }
  }
  return null;
}

export interface DeduplicatedSystem {
  system_name: string;
  normalized_system_name: string;
  expanded_name: string | null;
  vendor: string;
  network_layer: string;
  adapter_category: string;
  system_description: string;
  version_detected: string | null;
  source_locations: string[];
  evidence_snippets: string[];
  llm_confidence: number;
  classification_explanation: string;
  verification_status: 'VERIFIED' | 'FLAGGED' | 'UNVERIFIED';
  verification_notes: string;
  occurrence_count: number;
}

/**
 * Deduplicates extracted system candidates across multiple document chunks while
 * preserving the best canonical surface name, highest-signal vendor/layer/version,
 * verification audit notes, and all distinct source locations and evidence excerpts.
 */
export function deduplicateCandidates(candidates: LlmExtractedCandidate[]): DeduplicatedSystem[] {
  const map = new Map<string, DeduplicatedSystem>();

  for (const c of candidates) {
    if (!c.system_name || isNonSystemTerm(c.system_name)) continue;

    const normalized = normalizeSystemName(c.system_name);
    if (!normalized || isNonSystemTerm(normalized)) continue;

    let existing = map.get(normalized);
    if (!existing) {
      // Check for near-duplicate variants with the same vendor (e.g., "Nokia AirFrame Rackmount" vs "Nokia AirFrame Rackmount Release")
      const incomingVendor = (c.vendor || '').trim().toLowerCase();
      for (const candidateExisting of map.values()) {
        const existingVendor = candidateExisting.vendor.trim().toLowerCase();
        const sameVendor =
          !incomingVendor ||
          incomingVendor === 'unknown' ||
          !existingVendor ||
          existingVendor === 'unknown' ||
          incomingVendor === existingVendor;
        if (sameVendor && tokenSimilarity(normalized, candidateExisting.normalized_system_name) >= 0.85) {
          existing = candidateExisting;
          break;
        }
      }
    }

    if (!existing) {
      map.set(normalized, {
        system_name: c.system_name.trim(),
        normalized_system_name: normalized,
        expanded_name: expandAcronymHint(c.system_name, c.expanded_name),
        vendor: c.vendor?.trim() || 'Unknown',
        network_layer: c.network_layer?.trim() || 'Requires Review',
        adapter_category: c.adapter_category?.trim() || 'General Mediation Adapter',
        system_description: c.system_description?.trim() || '',
        version_detected: c.version_detected?.trim() || null,
        source_locations: c.source_location ? [c.source_location.trim()] : ['Document Body'],
        evidence_snippets: c.evidence_text ? [c.evidence_text.trim()] : [],
        llm_confidence: Math.max(0, Math.min(1, Number(c.llm_confidence) || 0.7)),
        classification_explanation: c.classification_explanation?.trim() || '',
        verification_status: c.verification_status || 'UNVERIFIED',
        verification_notes: c.verification_notes?.trim() || '',
        occurrence_count: 1,
      });
    } else {
      existing.occurrence_count += 1;

      if (
        c.system_name.trim().length > existing.system_name.length &&
        c.system_name.trim().length <= 64
      ) {
        existing.system_name = c.system_name.trim();
      }

      if (!existing.expanded_name) {
        existing.expanded_name = expandAcronymHint(c.system_name, c.expanded_name);
      }

      if (
        (existing.vendor === 'Unknown' || existing.vendor === 'Other / Unknown') &&
        c.vendor &&
        c.vendor !== 'Unknown' &&
        c.vendor !== 'Other / Unknown'
      ) {
        existing.vendor = c.vendor.trim();
      }

      if (
        (existing.network_layer === 'Requires Review' || existing.network_layer === 'Other / Unknown') &&
        c.network_layer &&
        c.network_layer !== 'Requires Review' &&
        c.network_layer !== 'Other / Unknown'
      ) {
        existing.network_layer = c.network_layer.trim();
      }

      if (
        existing.adapter_category === 'General Mediation Adapter' &&
        c.adapter_category &&
        c.adapter_category !== 'General Mediation Adapter'
      ) {
        existing.adapter_category = c.adapter_category.trim();
      }

      if (!existing.version_detected && c.version_detected?.trim()) {
        existing.version_detected = c.version_detected.trim();
      }

      if (c.system_description && c.system_description.length > existing.system_description.length) {
        existing.system_description = c.system_description.trim();
      }

      if (c.classification_explanation && c.classification_explanation.length > existing.classification_explanation.length) {
        existing.classification_explanation = c.classification_explanation.trim();
      }

      if (c.verification_status === 'VERIFIED' && existing.verification_status !== 'VERIFIED') {
        existing.verification_status = 'VERIFIED';
      }
      if (c.verification_notes && c.verification_notes.length > existing.verification_notes.length) {
        existing.verification_notes = c.verification_notes.trim();
      }

      const loc = c.source_location?.trim();
      if (loc && !existing.source_locations.includes(loc)) {
        existing.source_locations.push(loc);
      }

      const ev = c.evidence_text?.trim();
      if (ev && !existing.evidence_snippets.includes(ev) && existing.evidence_snippets.length < 3) {
        existing.evidence_snippets.push(ev);
      }

      existing.llm_confidence = Math.min(0.99, Math.max(existing.llm_confidence, c.llm_confidence) + 0.02);
    }
  }

  return Array.from(map.values());
}

/**
 * Token-level Jaccard similarity for deterministic fuzzy matching against KPA Catalog.
 */
export function tokenSimilarity(a: string, b: string): number {
  const setA = new Set(a.split(/\s+/).filter(Boolean));
  const setB = new Set(b.split(/\s+/).filter(Boolean));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}
