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
  NSP: 'Network Services Platform',
  IXR: 'Interconnect Router',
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
  ONT: 'Optical Network Terminal',
  DWDM: 'Dense Wavelength Division Multiplexing System',
  SECGW: 'Security Gateway',
  SIEM: 'Security Information and Event Management',
};

/**
 * Distinct telecom role acronyms that must NEVER be merged with one another
 * (e.g., AMF != SMF, PGW != SGW, MME != HSS).
 */
const DISTINCT_ROLE_ACRONYMS = new Set([
  'mme',
  'amf',
  'smf',
  'upf',
  'ausf',
  'udm',
  'udr',
  'pcf',
  'pcrf',
  'nrf',
  'nssf',
  'hss',
  'hlr',
  'pgw',
  'sgw',
  'sbc',
  'dsr',
  'stp',
  'bsc',
  'rnc',
  'olt',
  'ont',
  'bng',
  'cgnat',
  'dpi',
  'dns',
  'dhcp',
  'aaa',
  'ims',
  'vims',
  'gnodeb',
  'enodeb',
  'gnb',
  'enb',
  'secgw',
  'siem',
]);

const KNOWN_VENDOR_PREFIXES = [
  'palo alto networks',
  'palo alto',
  'alcatel lucent',
  'juniper networks',
  'cisco systems',
  'nokia networks',
  'samsung networks',
  'f5 networks',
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
  'fortinet',
  'amdocs',
  'arista',
  'f5',
  'alu',
  'nsn',
];

const GENERIC_DESCRIPTOR_TOKENS = new Set([
  'series',
  'router',
  'routers',
  'switch',
  'switches',
  'server',
  'servers',
  'platform',
  'system',
  'systems',
  'node',
  'nodes',
  'cluster',
  'appliance',
  'device',
  'equipment',
  'solution',
  'solutions',
  'release',
  'edition',
  'version',
  'family',
  'standalone',
  'regional',
  'virtual',
  'virtualized',
  'cloud',
  'native',
]);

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
 * - Strips parenthetical version tags and trailing release/edition words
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
  // Strip outer punctuation and parenthetical version tags like "(v2.1)" or "(release 24.2)"
  s = s.replace(/\((?:v|rel|release|ver|version|r)?\.?\s*\d[\w.-]*\)/gi, ' ');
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

/**
 * Cleans a display system name for storage/UI without losing genuine product names:
 * - Strips trailing version parentheticals like "(v24.2)" or "(release 23.4)"
 * - Strips bare trailing filler words like "Release" / "Edition"
 * - Strips leading filler adjectives like "Standalone " / "Regional "
 */
export function cleanCanonicalDisplayName(rawName: string): string {
  let s = rawName.normalize('NFKC').replace(/[®™©]/g, '').replace(/\s+/g, ' ').trim();
  s = s.replace(/\s*\((?:v|ver|version|rel|release|r)\.?\s*\d[\w.-]*\)\s*$/i, '').trim();
  s = s.replace(/\s+(?:v|ver|version|rel|release)\s+\d+(?:\.\d+)*[a-z]?$/i, '').trim();
  s = s.replace(/\s+(?:release|edition|version|rev(?:ision)?)$/i, '').trim();
  s = s.replace(/^(?:standalone|regional)\s+/i, '').trim();
  s = s.replace(/\s+cluster$/i, '').trim();
  return s || rawName.trim();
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

/**
 * Strips known vendor prefix from a normalized name so vendor-omitted and vendor-prefixed
 * mentions (e.g., "ENM" vs "Ericsson ENM", "7750 SR" vs "Nokia 7750 SR") can be compared safely.
 */
function stripVendorPrefix(norm: string): string {
  for (const prefix of KNOWN_VENDOR_PREFIXES) {
    if (norm === prefix) return norm;
    if (norm.startsWith(`${prefix} `)) {
      return norm.slice(prefix.length + 1).trim();
    }
  }
  return norm;
}

/**
 * Extracts all numeric model identifiers (e.g., "1000", "9000", "7250", "7750", "2020", "5g")
 * from a normalized string to prevent merging distinct hardware models or generations.
 */
function extractModelNumbers(norm: string): string[] {
  const matches = norm.match(/\d{2,6}/g) || [];
  return Array.from(new Set(matches)).sort();
}

/**
 * Extracts distinct telecom function/role acronyms present directly or via their known full expansion.
 */
function extractRoleAcronyms(norm: string): string[] {
  const found = new Set<string>();
  const tokens = norm.split(/\s+/).filter(Boolean);
  for (const t of tokens) {
    if (DISTINCT_ROLE_ACRONYMS.has(t)) {
      found.add(t);
    }
  }
  for (const [abbr, full] of Object.entries(TELECOM_ABBREVIATIONS)) {
    const abbrLower = abbr.toLowerCase();
    const fullLower = normalizeSystemName(full);
    if (DISTINCT_ROLE_ACRONYMS.has(abbrLower) && fullLower.length > 4 && norm.includes(fullLower)) {
      found.add(abbrLower);
    }
  }
  return Array.from(found).sort();
}

/**
 * Reduces a system name into its canonical core signature(s):
 * - Replaces known long telecom expansions with their canonical acronym
 *   (e.g., "ericsson network manager enm" -> "enm", "packet data network gateway pgw" -> "pgw")
 * - Removes generic filler words ("series", "router", "switch", "server", "release", etc.)
 * - Extracts parenthetical acronyms (e.g., "(ENM)" -> "enm")
 */
function buildCanonicalSignature(rawName: string): {
  fullNorm: string;
  vendorless: string;
  coreTokens: string[];
  coreString: string;
  parentheticalAcronym: string | null;
  modelNumbers: string[];
  roleAcronyms: string[];
} {
  const fullNorm = normalizeSystemName(rawName);
  const parenMatch = rawName.match(/\(([A-Za-z0-9\-/]{2,14})\)\s*$/);
  const parentheticalAcronym = parenMatch ? normalizeSystemName(parenMatch[1]) : null;

  let reduced = stripVendorPrefix(fullNorm);

  // Collapse known full-name expansions into their canonical short acronym
  // e.g., "ericsson network manager" -> "enm", "mobility management entity" -> "mme", "interconnect router" -> "ixr"
  for (const [abbr, full] of Object.entries(TELECOM_ABBREVIATIONS)) {
    const abbrLower = abbr.toLowerCase();
    const fullNormExp = normalizeSystemName(full);
    const fullVendorless = stripVendorPrefix(fullNormExp);
    if (fullNormExp.length > 4 && reduced.includes(fullNormExp)) {
      reduced = reduced.replace(fullNormExp, abbrLower);
    } else if (fullVendorless.length > 4 && reduced.includes(fullVendorless)) {
      reduced = reduced.replace(fullVendorless, abbrLower);
    }
  }

  // Deduplicate repeated tokens (e.g., "enm enm" from "Ericsson Network Manager (ENM)" -> "enm")
  const rawTokens = reduced.split(/\s+/).filter(Boolean);
  const dedupedTokens: string[] = [];
  for (const tok of rawTokens) {
    if (!dedupedTokens.includes(tok)) dedupedTokens.push(tok);
  }

  // Strip generic trailing/descriptor tokens only if meaningful tokens remain
  const filteredTokens = dedupedTokens.filter((t) => !GENERIC_DESCRIPTOR_TOKENS.has(t));
  const coreTokens = filteredTokens.length > 0 ? filteredTokens : dedupedTokens;

  return {
    fullNorm,
    vendorless: stripVendorPrefix(fullNorm),
    coreTokens,
    coreString: coreTokens.join(' '),
    parentheticalAcronym,
    modelNumbers: extractModelNumbers(fullNorm),
    roleAcronyms: extractRoleAcronyms(fullNorm),
  };
}

function vendorsCompatible(
  vendorA?: string | null,
  vendorB?: string | null,
  strictCatalogMatch = false,
  nameA = '',
  nameB = ''
): boolean {
  const a = (vendorA || '').trim().toLowerCase();
  const b = (vendorB || '').trim().toLowerCase();
  const aUnknown = !a || a === 'unknown' || a === 'other / unknown';
  const bUnknown = !b || b === 'unknown' || b === 'other / unknown';

  if (aUnknown && bUnknown) return true;
  if (aUnknown || bUnknown) {
    if (!strictCatalogMatch) return true;
    // In strict catalog matching, never map a vendor-unspecified generic system (e.g. "MME" or "DNS Server")
    // to a vendor-specific catalog record (e.g. "Nokia MME" or "F5 BIG-IP DNS") unless the name explicitly names that vendor.
    const knownVendor = aUnknown ? b : a;
    const unknownSideName = normalizeSystemName(aUnknown ? nameA : nameB);
    return unknownSideName.includes(knownVendor);
  }
  return a === b || a.includes(b) || b.includes(a);
}

/**
 * Determines whether two extracted/catalog system names refer to the exact same
 * telecom system (catching aliases, acronym expansions, parenthetical forms,
 * vendor-omitted forms, and descriptor suffix variants) while strictly preserving
 * distinct hardware models (e.g., ASR 1000 vs ASR 9000) and distinct network functions
 * (e.g., AMF vs SMF, PGW vs SGW).
 */
export function areEquivalentSystems(
  a: { system_name: string; vendor?: string | null; expanded_name?: string | null },
  b: { system_name: string; vendor?: string | null; expanded_name?: string | null },
  options?: { strictCatalogMatch?: boolean }
): boolean {
  const strict = Boolean(options?.strictCatalogMatch);
  if (!vendorsCompatible(a.vendor, b.vendor, strict, a.system_name, b.system_name)) return false;

  const sigA = buildCanonicalSignature(a.system_name);
  const sigB = buildCanonicalSignature(b.system_name);

  if (!sigA.fullNorm || !sigB.fullNorm) return false;

  // 1. Exact normalized match
  if (sigA.fullNorm === sigB.fullNorm) return true;

  // 2. Strict conflict guard: if EITHER system specifies numeric model identifiers
  //    (e.g. ASR 1000 vs ASR 9000, U2000 vs U2020, ASR vs ASR 9000), both MUST have the exact same model numbers.
  if (sigA.modelNumbers.length > 0 || sigB.modelNumbers.length > 0) {
    if (sigA.modelNumbers.join(',') !== sigB.modelNumbers.join(',')) {
      return false;
    }
  }

  // 3. Strict conflict guard: if EITHER system specifies a distinct telecom role acronym
  //    (e.g. AMF vs SMF, PGW vs SGW, AirScale vs AirScale RNC), both MUST have the exact same role set.
  if (sigA.roleAcronyms.length > 0 || sigB.roleAcronyms.length > 0) {
    if (sigA.roleAcronyms.join(',') !== sigB.roleAcronyms.join(',')) {
      return false;
    }
  }

  // 4. Canonical core match (handles:
  //    - "Cisco ASR 9000 Series Router" == "Cisco ASR9000"
  //    - "Ericsson Network Manager (ENM)" == "Ericsson ENM" == "ENM"
  //    - "Nokia 7250 Interconnect Router" == "Nokia 7250 IXR"
  //    - "Nokia AirFrame Rackmount" == "Nokia AirFrame Rackmount Release" == "AirFrame Rackmount Server")
  if (sigA.coreString && sigA.coreString === sigB.coreString) {
    return true;
  }

  // 5. Parenthetical acronym match against other's core string (e.g., "Ericsson Network Manager (ENM)" vs "Ericsson ENM")
  if (
    (sigA.parentheticalAcronym && sigA.parentheticalAcronym === sigB.coreString) ||
    (sigB.parentheticalAcronym && sigB.parentheticalAcronym === sigA.coreString)
  ) {
    return true;
  }

  // 6. Expanded-name cross-match (e.g., one has expanded_name matching the other's system_name)
  if (a.expanded_name && normalizeSystemName(a.expanded_name) === sigB.vendorless) return true;
  if (b.expanded_name && normalizeSystemName(b.expanded_name) === sigA.vendorless) return true;

  // 7. High token similarity ONLY in non-strict deduplication mode (disabled for KPA catalog matching
  //    so genuinely new systems with overlapping words are never mapped to an unrelated KPI ID)
  if (!strict && sigA.coreTokens.length >= 2 && sigB.coreTokens.length >= 2) {
    const sim = tokenSimilarity(sigA.coreString, sigB.coreString);
    if (sim >= 0.85) return true;
  }

  return false;
}

/**
 * Picks the cleaner, more canonical surface display name when merging two equivalent systems.
 */
function pickPreferredDisplayName(existingName: string, incomingName: string): string {
  const cleanExisting = cleanCanonicalDisplayName(existingName);
  const cleanIncoming = cleanCanonicalDisplayName(incomingName);

  const existingHasVendor = KNOWN_VENDOR_PREFIXES.some((p) =>
    normalizeSystemName(cleanExisting).startsWith(`${p} `)
  );
  const incomingHasVendor = KNOWN_VENDOR_PREFIXES.some((p) =>
    normalizeSystemName(cleanIncoming).startsWith(`${p} `)
  );

  // Prefer vendor-qualified name over bare acronym (e.g., "Ericsson ENM" over "ENM")
  if (incomingHasVendor && !existingHasVendor) return cleanIncoming;
  if (existingHasVendor && !incomingHasVendor) return cleanExisting;

  // Prefer concise canonical name (without verbose bloat > 64 chars)
  if (cleanExisting.length > 64 && cleanIncoming.length <= 64) return cleanIncoming;
  if (cleanIncoming.length > 64 && cleanExisting.length <= 64) return cleanExisting;

  // If one contains a helpful parenthetical acronym like "Ericsson Network Manager (ENM)" or clean vendor+model,
  // prefer the slightly more informative clean name when reasonable length
  if (cleanIncoming.length > cleanExisting.length && cleanIncoming.length <= 48) {
    return cleanIncoming;
  }
  return cleanExisting;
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
 * Merges two DeduplicatedSystem records into one, preserving all source locations,
 * evidence snippets, highest-signal vendor/layer/adapter/version, and highest confidence.
 */
export function mergeDeduplicatedSystems(
  base: DeduplicatedSystem,
  incoming: DeduplicatedSystem,
  preferredCanonicalName?: string
): DeduplicatedSystem {
  const chosenName = preferredCanonicalName
    ? cleanCanonicalDisplayName(preferredCanonicalName)
    : pickPreferredDisplayName(base.system_name, incoming.system_name);

  const mergedLocations = [...base.source_locations];
  for (const loc of incoming.source_locations) {
    if (loc && !mergedLocations.includes(loc)) mergedLocations.push(loc);
  }

  const mergedEvidence = [...base.evidence_snippets];
  for (const ev of incoming.evidence_snippets) {
    if (ev && !mergedEvidence.includes(ev) && mergedEvidence.length < 4) {
      mergedEvidence.push(ev);
    }
  }

  const vendor =
    base.vendor !== 'Unknown' && base.vendor !== 'Other / Unknown'
      ? base.vendor
      : incoming.vendor !== 'Unknown' && incoming.vendor !== 'Other / Unknown'
      ? incoming.vendor
      : base.vendor;

  const networkLayer =
    base.network_layer !== 'Requires Review' && base.network_layer !== 'Other / Unknown'
      ? base.network_layer
      : incoming.network_layer !== 'Requires Review' && incoming.network_layer !== 'Other / Unknown'
      ? incoming.network_layer
      : base.network_layer;

  const adapterCategory =
    base.adapter_category !== 'General Mediation Adapter'
      ? base.adapter_category
      : incoming.adapter_category;

  return {
    system_name: chosenName,
    normalized_system_name: normalizeSystemName(chosenName),
    expanded_name: base.expanded_name || incoming.expanded_name || expandAcronymHint(chosenName, null),
    vendor,
    network_layer: networkLayer,
    adapter_category: adapterCategory,
    system_description:
      incoming.system_description.length > base.system_description.length
        ? incoming.system_description
        : base.system_description,
    version_detected: base.version_detected || incoming.version_detected,
    source_locations: mergedLocations,
    evidence_snippets: mergedEvidence,
    llm_confidence: Math.min(0.99, Math.max(base.llm_confidence, incoming.llm_confidence) + 0.02),
    classification_explanation:
      incoming.classification_explanation.length > base.classification_explanation.length
        ? incoming.classification_explanation
        : base.classification_explanation,
    verification_status:
      base.verification_status === 'VERIFIED' || incoming.verification_status === 'VERIFIED'
        ? 'VERIFIED'
        : base.verification_status,
    verification_notes:
      incoming.verification_notes.length > base.verification_notes.length
        ? incoming.verification_notes
        : base.verification_notes,
    occurrence_count: base.occurrence_count + incoming.occurrence_count,
  };
}

/**
 * Deduplicates extracted system candidates across multiple document chunks while
 * preserving the best canonical surface name, highest-signal vendor/layer/version,
 * verification audit notes, and all distinct source locations and evidence excerpts.
 */
export function deduplicateCandidates(candidates: LlmExtractedCandidate[]): DeduplicatedSystem[] {
  const uniqueList: DeduplicatedSystem[] = [];

  for (const c of candidates) {
    if (!c.system_name || isNonSystemTerm(c.system_name)) continue;

    const cleanName = cleanCanonicalDisplayName(c.system_name);
    const normalized = normalizeSystemName(cleanName);
    if (!normalized || isNonSystemTerm(normalized)) continue;

    const incoming: DeduplicatedSystem = {
      system_name: cleanName,
      normalized_system_name: normalized,
      expanded_name: expandAcronymHint(cleanName, c.expanded_name),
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
    };

    const matchIdx = uniqueList.findIndex((existing) =>
      areEquivalentSystems(existing, incoming)
    );

    if (matchIdx === -1) {
      uniqueList.push(incoming);
    } else {
      uniqueList[matchIdx] = mergeDeduplicatedSystems(uniqueList[matchIdx], incoming);
    }
  }

  return uniqueList;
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
