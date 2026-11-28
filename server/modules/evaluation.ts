import type Database from 'better-sqlite3';
import {
  deduplicateCandidates,
  isNonSystemTerm,
  normalizeSystemName,
} from './deduplication.ts';
import { classifyVendor } from './vendor_classifier.ts';
import { classifyNetworkLayerAndAdapter } from './network_classifier.ts';
import { matchAgainstKpaCatalog } from './kpa_matcher.ts';
import { evaluateConfidenceAndReview } from './confidence_engine.ts';
import {
  extractSystemsWithGemini,
  verifyAndRevalidateCandidatesWithGemini,
} from './gemini_client.ts';
import { isGroundedInChunk, scanDeterministicHints } from './system_extractor.ts';
import { INITIAL_KPA_CATALOG } from '../database/db.ts';
import type { KpaCatalogRecord } from '../types.ts';

function getBaselineCatalogFixture(): KpaCatalogRecord[] {
  return INITIAL_KPA_CATALOG.map((item, idx) => ({
    id: idx + 1,
    system_id: item.system_id,
    system_name: item.system_name,
    normalized_system_name: normalizeSystemName(item.system_name),
    aliases: JSON.stringify(item.aliases),
    vendor: item.vendor,
    network_layer: item.network_layer,
    system_description: item.system_description,
    adapter_category: item.adapter_category,
    existing_status: item.existing_status,
    version: item.version,
    last_updated: '2026-01-01T00:00:00Z',
  }));
}

export interface UnitTestCaseResult {
  suite: string;
  name: string;
  passed: boolean;
  details: string;
}

export interface UnitTestSuiteReport {
  total: number;
  passed: number;
  failed: number;
  passRate: number;
  executedAt: string;
  results: UnitTestCaseResult[];
}

export interface GroundTruthItem {
  system_name: string;
  vendor: string;
  network_layer: string;
  expected_kpa_status: 'EXISTING' | 'NEW' | 'UPDATED';
}

export interface LiveBenchmarkReport {
  modelUsed: string;
  executedAt: string;
  durationMs: number;
  groundTruthCount: number;
  predictedCount: number;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  precision: number;
  recall: number;
  f1Score: number;
  exactSystemMatchAccuracy: number;
  vendorAccuracy: number;
  networkLayerAccuracy: number;
  kpaMatchingAccuracy: number;
  comparisons: Array<{
    expectedName: string;
    predictedName: string | null;
    matched: boolean;
    expectedVendor: string;
    predictedVendor: string | null;
    vendorCorrect: boolean;
    expectedLayer: string;
    predictedLayer: string | null;
    layerCorrect: boolean;
    expectedKpa: string;
    predictedKpa: string | null;
    kpaCorrect: boolean;
  }>;
  unexpectedExtractions: string[];
}

/**
 * Curated ground-truth telecom document mixing EXISTING, UPDATED, NEW systems,
 * ambiguous-vendor systems, and non-system protocol decoys (BGP, OSPF, SIP, Diameter, REST API, HTTP/2).
 */
export const BENCHMARK_DOCUMENT = `TELECOM NETWORK BENCHMARK EVALUATION SPEC
Section 1: Core & Signaling
- Nokia AMF (version 24.5): Upgraded 5G Core Access and Mobility Management Function handling N1/N2 registration.
- Nokia SMF (version 23.4): Existing 5G Core Session Management Function controlling PDU sessions over PFCP.
- Ericsson ENM (version 22.4): Existing Ericsson Network Manager OSS platform overseeing RAN and Core nodes via 3GPP northbound interfaces.
- Cisco ASR9000 (version 7.5.2): Existing IP/MPLS edge router running IOS-XR with gNMI streaming telemetry.
- Huawei iMaster NCE-IP (version V100R022): Newly deployed IP SDN Controller and management system for automated SRv6 path computation.
- Juniper PTX10008 (version 23.2R1): Newly procured IP Core backbone router handling 400G transit links.
- Oracle DSR (version 9.0): Upgraded Diameter Signaling Router in the Control Plane (upgraded from 8.5).
- Standalone DHCP Server (vendor unspecified): Leases management IP addresses for OAM subnets.

Section 2: Protocols & Non-System Reference (Not Telecom Systems)
Standard signaling protocols referenced include BGP, OSPF, MPLS, PFCP, HTTP/2, REST API, SNMP, Diameter, SIP, and JSON telemetry schemas. Do not treat these protocols or generic technologies like 5G SA or Kubernetes as network systems.`;

export const BENCHMARK_GROUND_TRUTH: GroundTruthItem[] = [
  { system_name: 'Nokia AMF', vendor: 'Nokia', network_layer: 'Core Layer', expected_kpa_status: 'UPDATED' },
  { system_name: 'Nokia SMF', vendor: 'Nokia', network_layer: 'Core Layer', expected_kpa_status: 'EXISTING' },
  { system_name: 'Ericsson ENM', vendor: 'Ericsson', network_layer: 'Management Layer', expected_kpa_status: 'EXISTING' },
  { system_name: 'Cisco ASR9000', vendor: 'Cisco', network_layer: 'IP Layer', expected_kpa_status: 'EXISTING' },
  { system_name: 'Huawei iMaster NCE-IP', vendor: 'Huawei', network_layer: 'Management Layer', expected_kpa_status: 'NEW' },
  { system_name: 'Juniper PTX10008', vendor: 'Juniper', network_layer: 'IP Layer', expected_kpa_status: 'NEW' },
  { system_name: 'Oracle DSR', vendor: 'Oracle', network_layer: 'Control Plane', expected_kpa_status: 'UPDATED' },
  { system_name: 'DHCP Server', vendor: 'Unknown', network_layer: 'Service Layer', expected_kpa_status: 'NEW' },
];

/**
 * Deterministic Automated Test Suite covering:
 * - Extraction false-positive filtering (protocols, APIs, generic keywords)
 * - Name normalization & deduplication
 * - Vendor identification & ambiguous-acronym protection
 * - Network layer & adapter classification
 * - KPA Catalog matching (EXISTING / NEW / UPDATED + attribute diff detection)
 * - Confidence calibration & review queue triggering
 */
export function runDeterministicUnitTests(db: Database.Database): UnitTestSuiteReport {
  const results: UnitTestCaseResult[] = [];
  const catalog = getBaselineCatalogFixture();

  const test = (suite: string, name: string, fn: () => { pass: boolean; details: string }) => {
    try {
      const outcome = fn();
      results.push({ suite, name, passed: outcome.pass, details: outcome.details });
    } catch (err) {
      results.push({
        suite,
        name,
        passed: false,
        details: err instanceof Error ? err.message : String(err),
      });
    }
  };

  // Suite 1: Extraction & Filtering
  test('Extraction', 'Blocks non-system protocols and generic keywords', () => {
    const decoys = ['BGP', 'OSPF', 'REST API', 'Diameter', 'HTTP/2', 'Nokia', '5G SA', 'PostgreSQL', 'SNMP'];
    const leaked = decoys.filter((d) => !isNonSystemTerm(d));
    return {
      pass: leaked.length === 0,
      details: leaked.length === 0 ? `Correctly rejected all ${decoys.length} protocol/generic decoys.` : `Leaked: ${leaked.join(', ')}`,
    };
  });

  test('Extraction', 'Accepts real vendor and generic telecom system names', () => {
    const valid = ['Nokia AMF', 'Cisco ASR9000', 'Ericsson ENM', 'Huawei U2020', 'ZTE NetNumen U31', 'DHCP Server', 'SDN Controller'];
    const rejected = valid.filter((v) => isNonSystemTerm(v));
    return {
      pass: rejected.length === 0,
      details: rejected.length === 0 ? `Accepted all ${valid.length} genuine telecom systems.` : `Incorrectly rejected: ${rejected.join(', ')}`,
    };
  });

  test('Extraction', 'Normalizes spacing, version suffixes, and model aliases (ASR 9000 / ASR9K -> asr9000)', () => {
    const a = normalizeSystemName('Cisco ASR 9000 (v7.5.2)');
    const b = normalizeSystemName('Cisco ASR9K');
    const c = normalizeSystemName('Cisco ASR9000');
    const pass = a === 'cisco asr9000' && b === 'cisco asr9000' && c === 'cisco asr9000';
    return { pass, details: `Normalized outputs: "${a}", "${b}", "${c}".` };
  });

  test('Extraction', 'Deduplicates repeated mentions across chunks while merging source locations', () => {
    const deduped = deduplicateCandidates([
      {
        system_name: 'Nokia AMF',
        expanded_name: null,
        vendor: 'Nokia',
        network_layer: 'Core Layer',
        adapter_category: 'REST / OpenAPI Adapter',
        system_description: '5G Core AMF',
        version_detected: '24.2',
        source_location: 'Page 1',
        evidence_text: 'Nokia AMF release 24.2 deployed.',
        llm_confidence: 0.9,
        classification_explanation: '5G Core mobility management.',
      },
      {
        system_name: 'Nokia AMF (v24.2)',
        expanded_name: 'Access and Mobility Management Function',
        vendor: 'Nokia',
        network_layer: 'Core Layer',
        adapter_category: 'REST / OpenAPI Adapter',
        system_description: '5G Core Access and Mobility Management Function.',
        version_detected: '24.2',
        source_location: 'Page 4',
        evidence_text: 'Nokia AMF terminates N1/N2.',
        llm_confidence: 0.93,
        classification_explanation: 'Core Layer network function.',
      },
    ]);
    const pass =
      deduped.length === 1 &&
      deduped[0].source_locations.length === 2 &&
      deduped[0].expanded_name === 'Access and Mobility Management Function';
    return {
      pass,
      details: `Consolidated 2 occurrences into ${deduped.length} unique record with ${deduped[0]?.source_locations.length ?? 0} source locations.`,
    };
  });

  test('Extraction', 'Merges acronym, full-name, and suffix variants while preserving distinct models and roles', () => {
    const deduped = deduplicateCandidates([
      {
        system_name: 'Ericsson Network Manager (ENM)',
        expanded_name: 'Ericsson Network Manager',
        vendor: 'Ericsson',
        network_layer: 'Management Layer',
        adapter_category: '3GPP Northbound OSS Adapter',
        system_description: 'Unified OSS.',
        version_detected: '22.4',
        source_location: 'Page 1',
        evidence_text: 'Ericsson Network Manager (ENM)',
        llm_confidence: 0.94,
        classification_explanation: 'Management Layer.',
      },
      {
        system_name: 'Ericsson ENM',
        expanded_name: null,
        vendor: 'Ericsson',
        network_layer: 'Management Layer',
        adapter_category: '3GPP Northbound OSS Adapter',
        system_description: 'OSS.',
        version_detected: null,
        source_location: 'Page 3',
        evidence_text: 'Ericsson ENM collects KPIs.',
        llm_confidence: 0.92,
        classification_explanation: 'Management Layer.',
      },
      {
        system_name: 'Cisco ASR 9000 Series Router',
        expanded_name: null,
        vendor: 'Cisco',
        network_layer: 'IP Layer',
        adapter_category: 'Streaming Telemetry (gNMI) Adapter',
        system_description: 'Edge router.',
        version_detected: null,
        source_location: 'Page 2',
        evidence_text: 'Cisco ASR 9000 Series Router',
        llm_confidence: 0.93,
        classification_explanation: 'IP Layer.',
      },
      {
        system_name: 'Cisco ASR9000',
        expanded_name: null,
        vendor: 'Cisco',
        network_layer: 'IP Layer',
        adapter_category: 'Streaming Telemetry (gNMI) Adapter',
        system_description: 'Edge router.',
        version_detected: '7.5.2',
        source_location: 'Page 5',
        evidence_text: 'Cisco ASR9000 7.5.2',
        llm_confidence: 0.95,
        classification_explanation: 'IP Layer.',
      },
      {
        system_name: 'Cisco ASR 1000 Router',
        expanded_name: null,
        vendor: 'Cisco',
        network_layer: 'IP Layer',
        adapter_category: 'NETCONF / YANG Adapter',
        system_description: 'Aggregation router.',
        version_detected: null,
        source_location: 'Page 2',
        evidence_text: 'Cisco ASR 1000 Router',
        llm_confidence: 0.91,
        classification_explanation: 'IP Layer.',
      },
      {
        system_name: 'Nokia 7250 IXR',
        expanded_name: null,
        vendor: 'Nokia',
        network_layer: 'IP Layer',
        adapter_category: 'NETCONF / YANG Adapter',
        system_description: 'Interconnect router.',
        version_detected: null,
        source_location: 'Page 4',
        evidence_text: 'Nokia 7250 IXR',
        llm_confidence: 0.92,
        classification_explanation: 'IP Layer.',
      },
      {
        system_name: 'Nokia 7250 Interconnect Router',
        expanded_name: null,
        vendor: 'Nokia',
        network_layer: 'IP Layer',
        adapter_category: 'NETCONF / YANG Adapter',
        system_description: 'Interconnect router.',
        version_detected: null,
        source_location: 'Page 6',
        evidence_text: 'Nokia 7250 Interconnect Router',
        llm_confidence: 0.93,
        classification_explanation: 'IP Layer.',
      },
      {
        system_name: 'Ericsson PGW',
        expanded_name: 'Packet Data Network Gateway',
        vendor: 'Ericsson',
        network_layer: 'Core Layer',
        adapter_category: 'REST / OpenAPI Adapter',
        system_description: 'PDN Gateway.',
        version_detected: null,
        source_location: 'Page 7',
        evidence_text: 'Ericsson PGW',
        llm_confidence: 0.9,
        classification_explanation: 'Core Layer.',
      },
      {
        system_name: 'Ericsson SGW',
        expanded_name: 'Serving Gateway',
        vendor: 'Ericsson',
        network_layer: 'Core Layer',
        adapter_category: 'REST / OpenAPI Adapter',
        system_description: 'Serving Gateway.',
        version_detected: null,
        source_location: 'Page 7',
        evidence_text: 'Ericsson SGW',
        llm_confidence: 0.9,
        classification_explanation: 'Core Layer.',
      },
    ]);

    // Expected 6 unique systems: Ericsson ENM, Cisco ASR 9000, Cisco ASR 1000, Nokia 7250 IXR, Ericsson PGW, Ericsson SGW
    const pass = deduped.length === 6;
    return {
      pass,
      details: `Collapsed 9 mentions (with aliases & distinct models) into ${deduped.length} unique systems: ${deduped.map((d) => d.system_name).join(', ')}.`,
    };
  });

  test('Extraction', 'Allows acronym-expanded system names during grounding check while blocking hallucinations', () => {
    const chunk = 'Regional core connects ENM, PGW, and 7250 IXR nodes across Metro POPs.';
    const okEnm = isGroundedInChunk('Ericsson Network Manager (ENM)', chunk, 'Regional core connects ENM');
    const okIxr = isGroundedInChunk('Nokia 7250 Interconnect Router', chunk, '7250 IXR nodes');
    const blockedHallucination = !isGroundedInChunk('Juniper QFX9999 Switch', chunk, 'unmentioned');
    const pass = okEnm && okIxr && blockedHallucination;
    return {
      pass,
      details: `ENM expanded grounded=${okEnm}, 7250 expanded grounded=${okIxr}, hallucination blocked=${blockedHallucination}.`,
    };
  });

  // Suite 2: Vendor & Network Layer Classification
  test('Classification', 'Identifies Nokia, Cisco, Ericsson, Huawei, ZTE, Juniper accurately', () => {
    const cases = [
      { name: 'Nokia MME', expected: 'Nokia' },
      { name: 'Cisco NCS 5500', expected: 'Cisco' },
      { name: 'Ericsson ENM', expected: 'Ericsson' },
      { name: 'Huawei U2020', expected: 'Huawei' },
      { name: 'ZTE NetNumen U31', expected: 'ZTE' },
      { name: 'Juniper MX960', expected: 'Juniper' },
    ];
    const mismatches = cases.filter((c) => {
      const res = classifyVendor(db, { systemName: c.name, llmVendor: c.expected, evidenceText: c.name });
      return res.vendor !== c.expected;
    });
    return {
      pass: mismatches.length === 0,
      details: mismatches.length === 0 ? 'All 6 Tier-1 telecom vendors classified accurately.' : `Mismatches: ${mismatches.map((m) => m.name).join(', ')}`,
    };
  });

  test('Classification', 'Refuses to guess vendor for ambiguous generic acronym without evidence', () => {
    const res = classifyVendor(db, {
      systemName: 'AAA Server',
      llmVendor: 'Cisco',
      evidenceText: 'Standalone AAA Server handles operator TACACS+ logins; vendor unspecified.',
    });
    return {
      pass: res.vendor === 'Unknown',
      details: `Assigned vendor="${res.vendor}" (${res.reason})`,
    };
  });

  test('Classification', 'Classifies Core, Management, IP, Transport, and Security layers with adapter mapping', () => {
    const checks = [
      { name: 'Nokia AMF', llmLayer: 'Core Layer', expected: 'Core Layer' },
      { name: 'Ericsson ENM', llmLayer: 'Management Layer', expected: 'Management Layer' },
      { name: 'Cisco ASR9000', llmLayer: 'IP Layer', expected: 'IP Layer' },
      { name: 'Ciena Waveserver 5', llmLayer: 'Transport Layer', expected: 'Transport Layer' },
      { name: 'Palo Alto PA-5450 Firewall', llmLayer: 'Security Layer', expected: 'Security Layer' },
    ];
    const failed = checks.filter((c) => {
      const r = classifyNetworkLayerAndAdapter(db, {
        systemName: c.name,
        expandedName: null,
        llmLayer: c.llmLayer,
        llmAdapter: 'General Mediation Adapter',
        description: c.name,
        evidenceText: c.name,
        explanation: '',
      });
      return r.networkLayer !== c.expected;
    });
    return {
      pass: failed.length === 0,
      details: failed.length === 0 ? 'All 5 network layer classifications verified.' : `Failed: ${failed.map((f) => f.name).join(', ')}`,
    };
  });

  // Suite 3: KPA Catalog Matching & Diff Detection
  test('KPA Matching', 'Matches identical baseline record as EXISTING', () => {
    const match = matchAgainstKpaCatalog(catalog, {
      system_name: 'Nokia SMF',
      vendor: 'Nokia',
      network_layer: 'Core Layer',
      adapter_category: 'REST / OpenAPI Adapter',
      version_detected: '23.4',
    });
    return {
      pass: match.kpaStatus === 'EXISTING' && match.matchedRecord?.system_id === 'KPA-0003',
      details: `Status=${match.kpaStatus}, Matched=${match.matchedRecord?.system_id}, Confidence=${match.matchConfidence}`,
    };
  });

  test('KPA Matching', 'Detects version upgrade on cataloged system as UPDATED with exact diff', () => {
    const match = matchAgainstKpaCatalog(catalog, {
      system_name: 'Nokia AMF',
      vendor: 'Nokia',
      network_layer: 'Core Layer',
      adapter_category: 'REST / OpenAPI Adapter',
      version_detected: '24.2',
    });
    const hasVersionDiff = match.changedAttributes.some(
      (c) => c.field === 'version' && c.existing_value === '23.4' && c.extracted_value === '24.2'
    );
    return {
      pass: match.kpaStatus === 'UPDATED' && hasVersionDiff,
      details: `Status=${match.kpaStatus}, Diff=${JSON.stringify(match.changedAttributes)}`,
    };
  });

  test('KPA Matching', 'Identifies uncataloged system as NEW without false collisions', () => {
    const match = matchAgainstKpaCatalog(catalog, {
      system_name: 'Ciena Waveserver 5',
      vendor: 'Ciena',
      network_layer: 'Transport Layer',
      adapter_category: 'NETCONF / YANG Adapter',
      version_detected: '2.4',
    });
    return {
      pass: match.kpaStatus === 'NEW' && match.matchedRecord === null,
      details: `Status=${match.kpaStatus}, Reason=${match.decisionReason}`,
    };
  });

  test('KPA Matching', 'Never maps distinct models or Unknown-vendor systems to unrelated existing KPI IDs', () => {
    const asr1000 = matchAgainstKpaCatalog(catalog, {
      system_name: 'Cisco ASR 1000 Router',
      vendor: 'Cisco',
      network_layer: 'IP Layer',
      adapter_category: 'NETCONF / YANG Adapter',
      version_detected: null,
    });
    const unknownMme = matchAgainstKpaCatalog(catalog, {
      system_name: 'MME',
      vendor: 'Unknown',
      network_layer: 'Core Layer',
      adapter_category: 'General Mediation Adapter',
      version_detected: null,
    });
    const nokiaNewModel = matchAgainstKpaCatalog(catalog, {
      system_name: 'Nokia 7250 IXR',
      vendor: 'Nokia',
      network_layer: 'IP Layer',
      adapter_category: 'NETCONF / YANG Adapter',
      version_detected: null,
    });
    const ericssonEnmExpanded = matchAgainstKpaCatalog(catalog, {
      system_name: 'Ericsson Network Manager (ENM)',
      expanded_name: 'Ericsson Network Manager',
      vendor: 'Ericsson',
      network_layer: 'Management Layer',
      adapter_category: '3GPP Northbound OSS Adapter',
      version_detected: '22.4',
    });
    const ciscoAsr9kVariant = matchAgainstKpaCatalog(catalog, {
      system_name: 'Cisco ASR 9000 Series Router',
      vendor: 'Cisco',
      network_layer: 'IP Layer',
      adapter_category: 'Streaming Telemetry (gNMI) Adapter',
      version_detected: '7.5.2',
    });
    const pass =
      asr1000.kpaStatus === 'NEW' &&
      asr1000.matchedRecord === null &&
      unknownMme.kpaStatus === 'NEW' &&
      unknownMme.matchedRecord === null &&
      nokiaNewModel.kpaStatus === 'NEW' &&
      nokiaNewModel.matchedRecord === null &&
      ericssonEnmExpanded.kpaStatus === 'EXISTING' &&
      ericssonEnmExpanded.matchedRecord?.system_id === 'KPA-0007' &&
      ciscoAsr9kVariant.kpaStatus === 'EXISTING' &&
      ciscoAsr9kVariant.matchedRecord?.system_id === 'KPA-0005';
    return {
      pass,
      details: `ASR1000=${asr1000.kpaStatus}, UnknownMME=${unknownMme.kpaStatus}, Nokia7250=${nokiaNewModel.kpaStatus}, ENM=${ericssonEnmExpanded.matchedRecord?.system_id}, ASR9K=${ciscoAsr9kVariant.matchedRecord?.system_id}`,
    };
  });

  test('Confidence & Review', 'Routes ambiguous / UPDATED items to manual review queue', () => {
    const match = matchAgainstKpaCatalog(catalog, {
      system_name: 'Cisco ASR9000',
      vendor: 'Cisco',
      network_layer: 'IP Layer',
      adapter_category: 'Streaming Telemetry (gNMI) Adapter',
      version_detected: '7.9.1',
    });
    const evalRes = evaluateConfidenceAndReview({
      llmConfidence: 0.91,
      evidenceText: 'Cisco ASR9000 IOS-XR 7.9.1 upgraded edge routers.',
      vendor: 'Cisco',
      vendorConfidence: 0.96,
      networkLayer: 'IP Layer',
      kpaMatch: match,
      occurrenceCount: 1,
    });
    return {
      pass: evalRes.requiresReview === true && evalRes.confidenceBand === 'High',
      details: `Score=${evalRes.confidenceScore} (${evalRes.confidenceBand}), RequiresReview=${evalRes.requiresReview}`,
    };
  });

  const passed = results.filter((r) => r.passed).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    passRate: results.length ? Number(((passed / results.length) * 100).toFixed(1)) : 0,
    executedAt: new Date().toISOString(),
    results,
  };
}

/**
 * Runs a REAL end-to-end Gemini evaluation against the curated ground-truth
 * telecom benchmark document and computes Precision, Recall, F1, Exact Name Match,
 * Vendor Accuracy, Network Layer Accuracy, and KPA Matching Accuracy.
 */
export async function runLiveGeminiBenchmark(
  db: Database.Database,
  model?: string
): Promise<LiveBenchmarkReport> {
  const started = Date.now();
  const knownVendors = (db.prepare(`SELECT name FROM vendors`).all() as Array<{ name: string }>).map((v) => v.name);
  const knownLayers = (db.prepare(`SELECT name FROM network_layers`).all() as Array<{ name: string }>).map((l) => l.name);
  const knownAdapters = (db.prepare(`SELECT name FROM adapter_categories`).all() as Array<{ name: string }>).map((a) => a.name);
  const catalog = getBaselineCatalogFixture();

  const hints = scanDeterministicHints(BENCHMARK_DOCUMENT);
  const pass1 = await extractSystemsWithGemini({
    chunkText: BENCHMARK_DOCUMENT,
    chunkLocation: 'Benchmark Doc',
    filename: 'telecom_ground_truth_benchmark.txt',
    knownVendors,
    knownLayers,
    knownAdapters,
    regexHints: hints,
    model,
  });

  const audited = await verifyAndRevalidateCandidatesWithGemini({
    chunkText: BENCHMARK_DOCUMENT,
    chunkLocation: 'Benchmark Doc',
    filename: 'telecom_ground_truth_benchmark.txt',
    candidates: pass1,
    knownVendors,
    knownLayers,
    knownAdapters,
    model,
  });

  const grounded = audited.filter(
    (c) =>
      c.system_name &&
      !isNonSystemTerm(c.system_name) &&
      isGroundedInChunk(c.system_name, BENCHMARK_DOCUMENT, c.evidence_text)
  );

  const deduped = deduplicateCandidates(grounded);

  const predicted = deduped.map((item) => {
    const v = classifyVendor(db, {
      systemName: item.system_name,
      llmVendor: item.vendor,
      evidenceText: item.evidence_snippets.join(' '),
    });
    const l = classifyNetworkLayerAndAdapter(db, {
      systemName: item.system_name,
      expandedName: item.expanded_name,
      llmLayer: item.network_layer,
      llmAdapter: item.adapter_category,
      description: item.system_description,
      evidenceText: item.evidence_snippets.join(' '),
      explanation: item.classification_explanation,
    });
    const k = matchAgainstKpaCatalog(catalog, {
      system_name: item.system_name,
      normalized_system_name: item.normalized_system_name,
      vendor: v.vendor,
      network_layer: l.networkLayer,
      adapter_category: l.adapterCategory,
      adapterExplicitlyEvidenced: l.adapterExplicitlyEvidenced,
      version_detected: item.version_detected,
    });
    return {
      system_name: item.system_name,
      normalized: item.normalized_system_name,
      vendor: v.vendor,
      network_layer: l.networkLayer,
      kpa_status: k.kpaStatus,
    };
  });

  const matchedPredictedIndices = new Set<number>();
  let exactNameMatches = 0;
  let vendorCorrectCount = 0;
  let layerCorrectCount = 0;
  let kpaCorrectCount = 0;

  const comparisons = BENCHMARK_GROUND_TRUTH.map((gt) => {
    const gtNorm = normalizeSystemName(gt.system_name);
    let foundIdx = predicted.findIndex(
      (p, idx) => !matchedPredictedIndices.has(idx) && p.normalized === gtNorm
    );
    if (foundIdx === -1) {
      // Allow partial containment match (e.g. "Standalone DHCP Server" matching "DHCP Server")
      foundIdx = predicted.findIndex(
        (p, idx) =>
          !matchedPredictedIndices.has(idx) &&
          (p.normalized.includes(gtNorm) || gtNorm.includes(p.normalized))
      );
    }

    if (foundIdx === -1) {
      return {
        expectedName: gt.system_name,
        predictedName: null,
        matched: false,
        expectedVendor: gt.vendor,
        predictedVendor: null,
        vendorCorrect: false,
        expectedLayer: gt.network_layer,
        predictedLayer: null,
        layerCorrect: false,
        expectedKpa: gt.expected_kpa_status,
        predictedKpa: null,
        kpaCorrect: false,
      };
    }

    matchedPredictedIndices.add(foundIdx);
    const p = predicted[foundIdx];
    const isExact = p.normalized === gtNorm;
    if (isExact) exactNameMatches += 1;

    const vendorOk = p.vendor.toLowerCase() === gt.vendor.toLowerCase();
    // Accept Control Plane or Management Layer for dual-role SDN controller (Huawei iMaster NCE-IP)
    const layerOk =
      p.network_layer.toLowerCase() === gt.network_layer.toLowerCase() ||
      (gt.system_name === 'Huawei iMaster NCE-IP' &&
        (p.network_layer === 'Control Plane' || p.network_layer === 'Management Layer'));
    const kpaOk = p.kpa_status === gt.expected_kpa_status;

    if (vendorOk) vendorCorrectCount += 1;
    if (layerOk) layerCorrectCount += 1;
    if (kpaOk) kpaCorrectCount += 1;

    return {
      expectedName: gt.system_name,
      predictedName: p.system_name,
      matched: true,
      expectedVendor: gt.vendor,
      predictedVendor: p.vendor,
      vendorCorrect: vendorOk,
      expectedLayer: gt.network_layer,
      predictedLayer: p.network_layer,
      layerCorrect: layerOk,
      expectedKpa: gt.expected_kpa_status,
      predictedKpa: p.kpa_status,
      kpaCorrect: kpaOk,
    };
  });

  const tp = matchedPredictedIndices.size;
  const fp = predicted.length - tp;
  const fn = BENCHMARK_GROUND_TRUTH.length - tp;
  const precision = predicted.length > 0 ? tp / predicted.length : 0;
  const recall = BENCHMARK_GROUND_TRUTH.length > 0 ? tp / BENCHMARK_GROUND_TRUTH.length : 0;
  const f1Score = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  const unexpectedExtractions = predicted
    .filter((_, idx) => !matchedPredictedIndices.has(idx))
    .map((p) => p.system_name);

  return {
    modelUsed: model || 'gemini-4-hydrogen',
    executedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    groundTruthCount: BENCHMARK_GROUND_TRUTH.length,
    predictedCount: predicted.length,
    truePositives: tp,
    falsePositives: fp,
    falseNegatives: fn,
    precision: Number((precision * 100).toFixed(1)),
    recall: Number((recall * 100).toFixed(1)),
    f1Score: Number((f1Score * 100).toFixed(1)),
    exactSystemMatchAccuracy: Number(((exactNameMatches / BENCHMARK_GROUND_TRUTH.length) * 100).toFixed(1)),
    vendorAccuracy: tp > 0 ? Number(((vendorCorrectCount / tp) * 100).toFixed(1)) : 0,
    networkLayerAccuracy: tp > 0 ? Number(((layerCorrectCount / tp) * 100).toFixed(1)) : 0,
    kpaMatchingAccuracy: tp > 0 ? Number(((kpaCorrectCount / tp) * 100).toFixed(1)) : 0,
    comparisons,
    unexpectedExtractions,
  };
}
