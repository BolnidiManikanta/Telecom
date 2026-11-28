import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import { APP_CONFIG } from '../config.ts';
import type { LlmExtractedCandidate, VerificationStatus } from '../types.ts';

let aiClient: GoogleGenAI | null = null;
let cachedApiKey: string | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim().replace(/^["']|["']$/g, '');
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add a valid GEMINI_API_KEY in your .env file (or Settings > Secrets) and restart the server.'
    );
  }
  if (!aiClient || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiClient;
}

const CandidateZodSchema = z.object({
  system_name: z.string().min(2).max(120),
  expanded_name: z.string().max(200).nullable().optional(),
  vendor: z.string().min(1).max(80),
  network_layer: z.string().min(1).max(80),
  adapter_category: z.string().min(1).max(100),
  system_description: z.string().max(600),
  version_detected: z.string().max(60).nullable().optional(),
  source_location: z.string().max(160),
  evidence_text: z.string().max(500),
  llm_confidence: z.number().min(0).max(1),
  classification_explanation: z.string().max(500),
});

const ExtractionResponseZodSchema = z.object({
  systems: z.array(CandidateZodSchema),
});

const VerifiedCandidateZodSchema = CandidateZodSchema.extend({
  is_valid_system: z.boolean(),
  verification_status: z.enum(['VERIFIED', 'FLAGGED']),
  verification_notes: z.string().max(500),
});

const VerificationResponseZodSchema = z.object({
  verified_systems: z.array(VerifiedCandidateZodSchema),
  missed_systems: z.array(CandidateZodSchema).default([]),
});

const SingleRevalidationZodSchema = z.object({
  is_valid_telecom_system: z.boolean(),
  verification_status: z.enum(['VERIFIED', 'FLAGGED']),
  recommended_vendor: z.string().min(1).max(80),
  recommended_network_layer: z.string().min(1).max(80),
  recommended_adapter_category: z.string().min(1).max(100),
  recommended_version: z.string().max(60).nullable().optional(),
  confidence_score: z.number().min(0).max(1),
  verification_notes: z.string().max(600),
});

const ConsolidationResponseZodSchema = z.object({
  unique_groups: z.array(
    z.object({
      canonical_name: z.string().min(2).max(120),
      indices: z.array(z.number().int().min(0)).min(1),
      drop_as_non_system: z.boolean().default(false),
    })
  ),
});

const CANDIDATE_OBJECT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    system_name: {
      type: Type.STRING,
      description:
        'Exact telecom/network system name preserving original naming without trailing parenthetical version tags (e.g., "Nokia AMF", "Cisco ASR9000", "Ericsson ENM", "Ciena Waveserver 5", "DHCP Server").',
    },
    expanded_name: {
      type: Type.STRING,
      nullable: true,
      description:
        'Expanded full name if the system name contains a telecom acronym (e.g., "Access and Mobility Management Function"), or null if none.',
    },
    vendor: {
      type: Type.STRING,
      description:
        'Identified telecom vendor (e.g., Nokia, Cisco, Ericsson, Huawei, ZTE, Juniper, Samsung, Oracle, NEC, Ciena, Mavenir, Palo Alto Networks, Fortinet, F5, Amdocs) or "Unknown" if unspecified/ambiguous.',
    },
    network_layer: {
      type: Type.STRING,
      description:
        'Appropriate network layer based on telecom functionality (Access Layer, Transport Layer, Core Layer, IP Layer, Control Plane, Management Layer, Security Layer, Application Layer, Service Layer, Data Layer, Requires Review, or Other / Unknown).',
    },
    adapter_category: {
      type: Type.STRING,
      description:
        'Best-fit mediation/integration adapter category (NETCONF / YANG Adapter, SNMP / Trap Adapter, 3GPP Northbound OSS Adapter, REST / OpenAPI Adapter, CLI / SSH Mediation Adapter, Diameter / SIP Signaling Adapter, Syslog / Security Telemetry Adapter, Streaming Telemetry (gNMI) Adapter, or General Mediation Adapter).',
    },
    system_description: {
      type: Type.STRING,
      description: 'Concise 1-2 sentence technical description grounded strictly in the document context.',
    },
    version_detected: {
      type: Type.STRING,
      nullable: true,
      description:
        'Exact software/hardware release version explicitly stated as the CURRENT/TARGET version for this system (e.g., "24.2", "7.9.1", "R22.3", "V100R022") — NOT an old "upgraded from" version — or null if none.',
    },
    source_location: {
      type: Type.STRING,
      description: 'Specific location label from the chunk (e.g., "Page 2", "Sheet: Core, Row 5", "Row 4", "Line 14").',
    },
    evidence_text: {
      type: Type.STRING,
      description: 'Exact verbatim quote from the source chunk proving this is a real deployed or referenced telecom system.',
    },
    llm_confidence: {
      type: Type.NUMBER,
      description: 'Calibrated confidence score from 0.0 to 1.0 based on clarity of textual evidence.',
    },
    classification_explanation: {
      type: Type.STRING,
      description:
        'Short explanation justifying why this entity is a genuine telecom system and why it belongs to the selected vendor and network layer.',
    },
  },
  required: [
    'system_name',
    'vendor',
    'network_layer',
    'adapter_category',
    'system_description',
    'source_location',
    'evidence_text',
    'llm_confidence',
    'classification_explanation',
  ],
};

const EXTRACTION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    systems: {
      type: Type.ARRAY,
      description: 'List of actual telecom or network systems discovered in the document chunk.',
      items: CANDIDATE_OBJECT_SCHEMA,
    },
  },
  required: ['systems'],
};

const VERIFICATION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    verified_systems: {
      type: Type.ARRAY,
      description: 'Audited and corrected version of each Pass-1 candidate.',
      items: {
        type: Type.OBJECT,
        properties: {
          ...CANDIDATE_OBJECT_SCHEMA.properties,
          is_valid_system: {
            type: Type.BOOLEAN,
            description:
              'True ONLY if this candidate is genuinely a telecom/network system grounded in the source text. False for protocols, APIs, generic concepts, or hallucinations.',
          },
          verification_status: {
            type: Type.STRING,
            enum: ['VERIFIED', 'FLAGGED'],
            description:
              'VERIFIED if grounded with unambiguous vendor, layer, and version. FLAGGED if vendor is unknown, layer is ambiguous, or text is incomplete.',
          },
          verification_notes: {
            type: Type.STRING,
            description:
              'Concise audit statement explaining what was verified or corrected during Pass-2 revalidation.',
          },
        },
        required: [
          ...CANDIDATE_OBJECT_SCHEMA.required,
          'is_valid_system',
          'verification_status',
          'verification_notes',
        ],
      },
    },
    missed_systems: {
      type: Type.ARRAY,
      description:
        'Any genuine telecom systems present in the source text that Pass-1 failed to extract (empty array if none missed).',
      items: CANDIDATE_OBJECT_SCHEMA,
    },
  },
  required: ['verified_systems', 'missed_systems'],
};

const SINGLE_REVALIDATION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    is_valid_telecom_system: { type: Type.BOOLEAN },
    verification_status: { type: Type.STRING, enum: ['VERIFIED', 'FLAGGED'] },
    recommended_vendor: { type: Type.STRING },
    recommended_network_layer: { type: Type.STRING },
    recommended_adapter_category: { type: Type.STRING },
    recommended_version: { type: Type.STRING, nullable: true },
    confidence_score: { type: Type.NUMBER },
    verification_notes: { type: Type.STRING },
  },
  required: [
    'is_valid_telecom_system',
    'verification_status',
    'recommended_vendor',
    'recommended_network_layer',
    'recommended_adapter_category',
    'confidence_score',
    'verification_notes',
  ],
};

const CONSOLIDATION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    unique_groups: {
      type: Type.ARRAY,
      description:
        'Partition of input indices into strictly unique telecom systems. Equivalent aliases/variants share one group; distinct hardware models or distinct network functions stay in separate groups.',
      items: {
        type: Type.OBJECT,
        properties: {
          canonical_name: {
            type: Type.STRING,
            description: 'Cleanest canonical telecom system name for this unique system (no trailing version or release filler).',
          },
          indices: {
            type: Type.ARRAY,
            items: { type: Type.INTEGER },
            description: 'Zero-based input indices belonging to this single unique system.',
          },
          drop_as_non_system: {
            type: Type.BOOLEAN,
            description: 'True ONLY if all entries in this group are corporate boilerplate, section headers, or protocols rather than a real telecom system.',
          },
        },
        required: ['canonical_name', 'indices', 'drop_as_non_system'],
      },
    },
  },
  required: ['unique_groups'],
};

function isRetryableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('503') ||
    msg.includes('500') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('fetch failed')
  );
}

function isServiceUnavailable(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand');
}

function extractCauseDetails(err: unknown): { code?: string; message?: string } {
  if (!err || typeof err !== 'object') return {};
  const record = err as {
    code?: unknown;
    message?: unknown;
    cause?: unknown;
    errors?: unknown[];
  };

  if (record.cause && typeof record.cause === 'object') {
    const nested = extractCauseDetails(record.cause);
    if (nested.code || nested.message) return nested;
  }

  if (Array.isArray(record.errors) && record.errors.length > 0) {
    const first = extractCauseDetails(record.errors[0]);
    if (first.code || first.message) return first;
  }

  return {
    code: typeof record.code === 'string' ? record.code : undefined,
    message: typeof record.message === 'string' ? record.message : undefined,
  };
}

function formatGeminiError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw);
    const nestedMsg = parsed?.error?.message;
    const nestedCode = parsed?.error?.code;
    if (typeof nestedMsg === 'string') {
      if (nestedCode === 403 || nestedCode === 400) {
        return new Error(`${nestedMsg} Please check your GEMINI_API_KEY in .env or Settings > Secrets.`);
      }
      return new Error(`Gemini API (${nestedCode ?? 'error'}): ${nestedMsg}`);
    }
  } catch {
    // not JSON
  }

  // Unwrap Node.js fetch() underlying network/TLS/proxy cause so users never see a bare "fetch failed"
  if (raw.toLowerCase().includes('fetch failed') && err && typeof err === 'object') {
    const cause = extractCauseDetails((err as { cause?: unknown }).cause);
    console.error('[Gemini API Network Error]', raw, cause);

    const code = cause.code || '';
    const detail = [code, cause.message].filter(Boolean).join(': ');

    if (
      code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' ||
      code === 'SELF_SIGNED_CERT_IN_CHAIN' ||
      code === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
      code === 'CERT_HAS_EXPIRED' ||
      (cause.message || '').toLowerCase().includes('certificate')
    ) {
      return new Error(
        `Network TLS error reaching Gemini API (${detail}). On a corporate network/VPN, start Node with --use-system-ca or set NODE_EXTRA_CA_CERTS to your corporate root CA certificate.`
      );
    }

    if (code === 'ENOTFOUND' || code === 'ECONNREFUSED' || code === 'ETIMEDOUT' || code === 'ECONNRESET') {
      return new Error(
        `Cannot reach generativelanguage.googleapis.com (${detail}). If you are behind a corporate proxy or firewall, set HTTPS_PROXY and NODE_USE_ENV_PROXY=1 in your environment.`
      );
    }

    if (code === 'ERR_INVALID_CHAR') {
      return new Error(
        `Invalid character in request header (${detail}). Check that GEMINI_API_KEY in .env has no extra spaces, quotes, or hidden characters.`
      );
    }

    return new Error(
      `Network error reaching Gemini API: fetch failed${detail ? ` (${detail})` : ''}. Check internet access, VPN/corporate proxy (HTTPS_PROXY + NODE_USE_ENV_PROXY=1), or SSL root certificates.`
    );
  }

  return err instanceof Error ? err : new Error(raw);
}

async function withExponentialBackoff<T>(
  operation: () => Promise<T>,
  maxRetries = 2,
  baseDelayMs = 700
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      if (attempt === maxRetries || !isRetryableError(err)) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 250);
      const delay = baseDelayMs * Math.pow(2, attempt) + jitter;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

/**
 * Invokes Gemini with exponential backoff AND automatic failover between
 * supported models (gemini-4-hydrogen <-> gemini-3.1-flash-lite) when a model
 * experiences temporary 503 UNAVAILABLE high-demand spikes.
 */
async function generateContentWithFailover(params: {
  primaryModel: string;
  contents: unknown;
  config?: Record<string, unknown>;
  thinkingLevel?: ThinkingLevel;
}) {
  const ai = getAiClient();
  const fallbackModel =
    params.primaryModel === 'gemini-4-hydrogen'
      ? 'gemini-3.1-flash-lite'
      : 'gemini-4-hydrogen';

  const buildConfig = (modelName: string) => {
    const cfg: Record<string, unknown> = { ...(params.config || {}) };
    if (modelName === 'gemini-4-hydrogen' && params.thinkingLevel) {
      cfg.thinkingConfig = { thinkingLevel: params.thinkingLevel };
    } else {
      delete cfg.thinkingConfig;
    }
    return cfg;
  };

  try {
    return await withExponentialBackoff(() =>
      ai.models.generateContent({
        model: params.primaryModel,
        contents: params.contents as Parameters<typeof ai.models.generateContent>[0]['contents'],
        config: buildConfig(params.primaryModel),
      })
    );
  } catch (primaryErr) {
    if (!isServiceUnavailable(primaryErr)) {
      throw formatGeminiError(primaryErr);
    }
    try {
      return await withExponentialBackoff(() =>
        ai.models.generateContent({
          model: fallbackModel,
          contents: params.contents as Parameters<typeof ai.models.generateContent>[0]['contents'],
          config: buildConfig(fallbackModel),
        })
      );
    } catch (fallbackErr) {
      throw formatGeminiError(fallbackErr);
    }
  }
}

export function resolveModelName(requestedModel?: string): string {
  const allowed = new Set<string>(APP_CONFIG.supportedModels.map((m) => m.id));
  if (requestedModel && allowed.has(requestedModel)) {
    return requestedModel;
  }
  return APP_CONFIG.defaultGeminiModel;
}

/**
 * Pass 1: Contextual Telecom System Extraction via Gemini structured JSON output.
 */
export async function extractSystemsWithGemini(params: {
  chunkText: string;
  chunkLocation: string;
  filename: string;
  knownVendors: string[];
  knownLayers: string[];
  knownAdapters: string[];
  regexHints: string[];
  model?: string;
}): Promise<LlmExtractedCandidate[]> {
  const ai = getAiClient();
  const model = resolveModelName(params.model);

  const systemInstruction = `You are a Principal Telecom Network Architect and High-Recall, Zero-Duplicate Inventory Extraction Engine.
Analyze technical telecom documents, spreadsheets, configuration dumps, and network design specs and extract EVERY REAL TELECOM / NETWORK SYSTEM, NETWORK ELEMENT, HARDWARE CHASSIS, CLOUD/NFVI PLATFORM, OR MANAGEMENT/OSS/BSS SYSTEM without missing any and without emitting duplicates.

STRICT EXTRACTION & UNIQUENESS RULES:
1. EXHAUSTIVE RECALL — SCAN EVERY SINGLE LINE, TABLE ROW, BULLET, HEADING, DIAGRAM LABEL, AND CAPTION:
   - Extract ALL real telecom/network systems mentioned in the chunk: e.g., Nokia MME, Nokia AMF, Nokia SMF, Nokia One-NDS HSS, Nokia 7750 SR, Nokia 7250 IXR, Nokia AirFrame Rackmount, Nokia Airframe Datacenter Manager MantaRay, Nokia AirScale RNC, Nokia NetAct, Nokia NSP, Cisco ASR 1000, Cisco ASR9000, Cisco Catalyst 9300, Cisco NCS 5500, Cisco Crosswork SDN Controller, Ericsson ENM, Ericsson MME, Ericsson PGW, Ericsson SGW, Ericsson AirScale gNodeB, Huawei U2020, Huawei iMaster NCE-T, Huawei iMaster NCE-IP, Huawei CloudUDM, ZTE NetNumen U31, ZTE UME, Juniper MX960, Juniper PTX10008, Ciena Waveserver 5, Oracle DSR, Oracle Acme Packet 6350 SBC, Mavenir vIMS, Palo Alto PA-5450 Firewall, Fortinet FortiGate 4400F, NEC Pasolink NEO, F5 BIG-IP DNS, DNS Server, DHCP Server, AAA Server, PCRF, UPF, HSS, SDN Controller, EMS, NMS, OSS, BSS, and ANY OTHER real vendor/network systems present in the text.
   - Do NOT skip systems that appear inside tables, parentheses, sub-bullets, integration matrices, or secondary paragraphs.
2. STRICT ZERO-DUPLICATE CANONICALIZATION:
   - Emit EACH distinct system ONLY ONCE in the returned array, even if it appears multiple times under slightly different spellings or abbreviations in the chunk.
   - Merge alias variants of the same system into ONE canonical entry (e.g., if both "Ericsson Network Manager (ENM)" and "ENM" appear, emit ONE entry; if both "Cisco ASR 9000 Series Router" and "Cisco ASR9000" appear, emit ONE entry; if both "Nokia AirFrame Rackmount" and "Nokia AirFrame Rackmount Release" appear, emit ONE entry).
   - NEVER merge genuinely distinct hardware models or distinct network functions (e.g., Cisco ASR 1000 and Cisco ASR 9000 are SEPARATE systems; Ericsson PGW and Ericsson SGW are SEPARATE systems; Nokia AMF and Nokia SMF are SEPARATE systems).
   - Strip trailing version tags ("(v24.2)", "Release 22") and filler words ("Release", "Edition", "Standalone", "Regional ... cluster") from system_name.
3. NEVER EXTRACT NON-SYSTEMS OR BOILERPLATE:
   - Protocols or interfaces: BGP, OSPF, IS-IS, MPLS, EVPN, SRv6, SIP, Diameter, GTP, GTP-U, PFCP, NGAP, S1AP, S6a, N1/N2/N3/N4/N6, HTTP/2, REST API, SNMP, NETCONF, YANG, gNMI, Syslog, IPsec, TLS, RADIUS, TACACS+.
   - Standalone vendor names or corporate/document boilerplate: "Nokia", "Nokia Corporation", "Nokia Solutions", "Nokia Support Portal", "Table of Contents", "References", "Appendix".
   - Generic technologies or concepts (5G SA, 4G LTE, VoLTE, VoNR, NFV, Cloud, latency, redundancy, network, traffic, SBA).
   - Pure IT tools (Kubernetes, Docker, Kafka, PostgreSQL) unless explicitly deployed as a named telecom network element.
   - Never extract anything the text explicitly states is NOT a system or says not to index.
4. VERSION EXTRACTION PRECISION:
   - Extract ONLY the current/target version explicitly stated for that system (e.g. "Upgraded from 23.4 to 24.2" -> version_detected: "24.2"; "IOS-XR 7.9.1" -> "7.9.1"; "release 22.4" -> "22.4").
   - Do NOT include words like "version", "release", "v", or "IOS-XR" inside version_detected unless part of the vendor release string (like "V100R022", "R22.3", "23.2R1").
   - If no version is stated, set version_detected to null.
5. VENDOR DISCIPLINE:
   - Identify vendor from system name or surrounding context.
   - NEVER guess a vendor for an unspecified/TBD or ambiguous generic system -> set vendor to "Unknown".
6. NETWORK LAYER DISCIPLINE:
   - Classify strictly by telecom function using the reference layers: ${params.knownLayers.join(', ')}.
   - Specifically: HSS/UDM/UDR/HLR/AirFrame/NFVI/Data Center Rackmount -> Data Layer; AMF/SMF/UPF/MME/PGW/SGW/IMS/SBC -> Core Layer; DSR/PCRF/PCF/SDN Controller -> Control Plane; ENM/NetAct/MantaRay/NSP/U2000/U2020/NetNumen/UME/NMS/EMS/OSS/iMaster NCE -> Management Layer; ASR1000/ASR9000/Catalyst/Nexus/MX960/PTX10008/7750 SR/7250 IXR -> IP Layer; NCS 5500/Ciena 6500/Waveserver/1830 PSS/Pasolink/DWDM -> Transport Layer; gNodeB/eNodeB/AirScale/BSC/RNC/OLT -> Access Layer; Firewalls/FortiGate/PA-5450/AAA/SecGW -> Security Layer; DNS/DHCP/DPI/CDN -> Service Layer; BSS/Billing/CRM -> Application Layer.
   - Always pick the closest valid telecom layer whenever function is clear; only use "Requires Review" if evidence is completely opaque.`;

  const prompt = `Document: ${params.filename}
Chunk Location: ${params.chunkLocation}
Reference Vendors: ${params.knownVendors.join(', ')}
Reference Network Layers: ${params.knownLayers.join(', ')}
Reference Adapter Categories: ${params.knownAdapters.join(', ')}
${params.regexHints.length > 0 ? `Deterministic Pattern Hints Detected (verify context, include all genuine systems, discard false positives): ${params.regexHints.join(', ')}` : ''}

--- BEGIN DOCUMENT CONTENT ---
${params.chunkText}
--- END DOCUMENT CONTENT ---

Scan every single line and table row above and extract EVERY unique genuine telecom/network system (with zero duplicates) as strict JSON matching the schema.`;

  const response = await generateContentWithFailover({
    primaryModel: model,
    contents: prompt,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: EXTRACTION_RESPONSE_SCHEMA,
    },
    thinkingLevel: ThinkingLevel.HIGH,
  });

  const rawText = (response.text ?? '{"systems":[]}').trim();
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new Error(`Gemini Pass-1 returned malformed JSON for ${params.chunkLocation}.`);
  }

  const validated = ExtractionResponseZodSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error(
      `Gemini Pass-1 output failed schema validation: ${validated.error.issues.map((i) => i.message).join('; ')}`
    );
  }

  return validated.data.systems.map((item) => ({
    ...item,
    expanded_name: item.expanded_name ?? null,
    version_detected: item.version_detected ?? null,
    source_location: item.source_location || params.chunkLocation,
  }));
}

/**
 * Pass 2: Automated Verification & Revalidation Audit via Gemini.
 * Audits every Pass-1 candidate against the raw source chunk to:
 * 1. Eliminate any false positives (protocols, concepts, ungrounded hallucinations).
 * 2. Correct system naming, vendor attribution, network layer, and version strings.
 * 3. Recover any missed genuine telecom systems to maximize recall.
 */
export async function verifyAndRevalidateCandidatesWithGemini(params: {
  chunkText: string;
  chunkLocation: string;
  filename: string;
  candidates: LlmExtractedCandidate[];
  knownVendors: string[];
  knownLayers: string[];
  knownAdapters: string[];
  model?: string;
}): Promise<LlmExtractedCandidate[]> {
  const model = resolveModelName(params.model);

  const systemInstruction = `You are an Independent Telecom Quality Assurance, Recall & Deduplication Auditor.
You are auditing Pass-1 system extraction results against the raw source document text.
Your job is strict verification, 100% recall recovery, and strict uniqueness (zero duplicates):
1. Audit & Deduplicate Pass-1 candidates (verified_systems):
   - Verify each candidate actually appears in the source text as a genuine telecom/network system (not a protocol like BGP/OSPF/PFCP/HTTP/2/SNMP/Diameter/SIP, not generic concepts like 5G SA/Kubernetes, not corporate boilerplate like "Nokia Corporation"/"Nokia Solutions"/"Support Portal"). Set is_valid_system=false to drop any false positive.
   - Deduplicate: If two Pass-1 candidates refer to the exact same system (e.g., "Ericsson Network Manager (ENM)" and "Ericsson ENM", or "Nokia AirFrame Rackmount" and "Nokia AirFrame Rackmount Release"), keep ONLY ONE canonical entry with is_valid_system=true and set the duplicate to is_valid_system=false.
   - Keep distinct models and distinct functions separate (e.g., ASR 1000 vs ASR 9000, AMF vs SMF, PGW vs SGW).
   - Ensure system_name is clean and canonical (strip filler adjectives like "Standalone"/"Regional ... cluster", trailing "Release"/"Edition", and parenthetical version tags).
   - Verify version_detected matches the CURRENT/NEW version stated in the text (not an old "upgraded from" version).
   - Verify vendor is backed by text evidence; set to "Unknown" if vendor is unspecified/TBD/ambiguous.
   - Verify network_layer matches the system's telecom function from: ${params.knownLayers.join(', ')}.
   - Provide a concise verification_notes sentence stating what was verified or adjusted.
2. Exhaustive Recall Audit (missed_systems):
   - Re-read EVERY SINGLE LINE, TABLE ROW, AND BULLET of the source text.
   - If ANY genuine telecom system was missed by Pass-1 (and is NOT already in verified_systems under any alias or abbreviation), return it in missed_systems with full verbatim evidence.
   - Ensure missed_systems contains NO duplicates of verified_systems and NO internal duplicates.`;

  const prompt = `Document: ${params.filename} (${params.chunkLocation})
Reference Vendors: ${params.knownVendors.join(', ')}
Reference Layers: ${params.knownLayers.join(', ')}
Reference Adapters: ${params.knownAdapters.join(', ')}

--- PASS-1 EXTRACTED CANDIDATES TO AUDIT ---
${JSON.stringify(params.candidates, null, 2)}

--- ORIGINAL SOURCE DOCUMENT CHUNK ---
${params.chunkText}

Audit every Pass-1 candidate for accuracy, grounding, deduplication, vendor, layer, and version, and recover ALL missed unique telecom systems in strict JSON.`;

  const response = await generateContentWithFailover({
    primaryModel: model,
    contents: prompt,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: VERIFICATION_RESPONSE_SCHEMA,
    },
    thinkingLevel: ThinkingLevel.MEDIUM,
  });

  const rawText = (response.text ?? '{"verified_systems":[],"missed_systems":[]}').trim();
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new Error(`Gemini Pass-2 verification returned malformed JSON for ${params.chunkLocation}.`);
  }

  const validated = VerificationResponseZodSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error(
      `Gemini Pass-2 verification failed schema validation: ${validated.error.issues.map((i) => i.message).join('; ')}`
    );
  }

  const kept: LlmExtractedCandidate[] = validated.data.verified_systems
    .filter((item) => item.is_valid_system)
    .map((item) => ({
      system_name: item.system_name,
      expanded_name: item.expanded_name ?? null,
      vendor: item.vendor,
      network_layer: item.network_layer,
      adapter_category: item.adapter_category,
      system_description: item.system_description,
      version_detected: item.version_detected ?? null,
      source_location: item.source_location || params.chunkLocation,
      evidence_text: item.evidence_text,
      llm_confidence: item.llm_confidence,
      classification_explanation: item.classification_explanation,
      verification_status: item.verification_status as VerificationStatus,
      verification_notes: item.verification_notes,
    }));

  const recovered: LlmExtractedCandidate[] = validated.data.missed_systems.map((item) => ({
    ...item,
    expanded_name: item.expanded_name ?? null,
    version_detected: item.version_detected ?? null,
    source_location: item.source_location || params.chunkLocation,
    verification_status: 'VERIFIED',
    verification_notes: 'Recovered during Pass-2 recall audit and grounded in source text.',
  }));

  return [...kept, ...recovered];
}

/**
 * On-demand single-record revalidation using Gemini against its stored verbatim evidence
 * and current master taxonomy.
 */
export async function revalidateSingleSystemWithGemini(params: {
  systemName: string;
  vendor: string;
  networkLayer: string;
  adapterCategory: string;
  versionDetected: string | null;
  description: string;
  evidenceText: string;
  knownVendors: string[];
  knownLayers: string[];
  knownAdapters: string[];
  model?: string;
}): Promise<{
  isValidTelecomSystem: boolean;
  verificationStatus: VerificationStatus;
  recommendedVendor: string;
  recommendedNetworkLayer: string;
  recommendedAdapterCategory: string;
  recommendedVersion: string | null;
  confidenceScore: number;
  verificationNotes: string;
}> {
  const model = resolveModelName(params.model);

  const prompt = `Revalidate this extracted telecom system record strictly against its verbatim source evidence.

Extracted Record:
- System Name: ${params.systemName}
- Current Vendor: ${params.vendor}
- Current Network Layer: ${params.networkLayer}
- Current Adapter Category: ${params.adapterCategory}
- Current Version: ${params.versionDetected ?? 'None'}
- Description: ${params.description}

Verbatim Source Evidence:
"""
${params.evidenceText}
"""

Allowed Network Layers: ${params.knownLayers.join(', ')}
Allowed Vendors: ${params.knownVendors.join(', ')} (or another vendor if explicitly named in evidence, or "Unknown" if unspecified)
Allowed Adapters: ${params.knownAdapters.join(', ')}

Verify:
1. Is this a genuine telecom/network system (not a protocol/API/concept)?
2. Does the evidence support the vendor (never guess vendor if unspecified/TBD -> "Unknown")?
3. Does the network layer accurately reflect the system's telecom function?
4. Is the version accurately grounded in the evidence?
Return strict JSON.`;

  const response = await generateContentWithFailover({
    primaryModel: model,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: SINGLE_REVALIDATION_SCHEMA,
    },
    thinkingLevel: ThinkingLevel.LOW,
  });

  const rawText = (response.text ?? '{}').trim();
  const validated = SingleRevalidationZodSchema.safeParse(JSON.parse(rawText));
  if (!validated.success) {
    throw new Error('Revalidation response failed schema validation.');
  }

  return {
    isValidTelecomSystem: validated.data.is_valid_telecom_system,
    verificationStatus: validated.data.verification_status,
    recommendedVendor: validated.data.recommended_vendor,
    recommendedNetworkLayer: validated.data.recommended_network_layer,
    recommendedAdapterCategory: validated.data.recommended_adapter_category,
    recommendedVersion: validated.data.recommended_version ?? null,
    confidenceScore: validated.data.confidence_score,
    verificationNotes: validated.data.verification_notes,
  };
}

/**
 * Multimodal OCR extraction for scanned PDFs (when text layer is empty/sparse)
 * or uploaded network diagram / screenshot images (PNG/JPEG).
 */
export async function performGeminiOcr(params: {
  buffer: Buffer;
  mimeType: string;
  filename: string;
  model?: string;
}): Promise<string> {
  const model = resolveModelName(params.model);

  const base64Data = params.buffer.toString('base64');
  const response = await generateContentWithFailover({
    primaryModel: model,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: params.mimeType,
            data: base64Data,
          },
        },
        {
          text: `Perform high-precision OCR and table transcription on this telecom technical document ("${params.filename}").
Preserve every system name, equipment model, vendor name, version number, network layer label, heading, and table row faithfully.
Format tables cleanly with pipe separators (|). Prefix each page with [Page N] if multiple pages are visible. Return plain transcribed text only without commentary.`,
        },
      ],
    },
  });

  return (response.text ?? '').trim();
}

/**
 * Pass 3: Document-Level Semantic Deduplication & Canonical Consolidation.
 * Consolidates cross-chunk alias/abbreviation duplicates (e.g., "Nokia 7250 IXR" vs
 * "Nokia 7250 Interconnect Router", "Ericsson ENM" vs "Ericsson Network Manager")
 * into strictly unique telecom systems while preserving distinct models and functions.
 */
export async function consolidateUniqueSystemsWithGemini(params: {
  filename: string;
  items: Array<{
    index: number;
    system_name: string;
    expanded_name: string | null;
    vendor: string;
    network_layer: string;
    version_detected: string | null;
  }>;
  model?: string;
}): Promise<
  Array<{
    canonical_name: string;
    indices: number[];
    drop_as_non_system: boolean;
  }>
> {
  const model = resolveModelName(params.model);

  const systemInstruction = `You are a Telecom Inventory Canonicalization Specialist.
Given a list of extracted telecom system names from a single document, partition EVERY input index (0..N-1) into strictly unique telecom systems with ZERO duplicates.

RULES:
1. MERGE into one group ONLY when two entries clearly refer to the EXACT same telecom system under different naming/abbreviations/suffixes:
   - Acronym vs full name: "Ericsson ENM" + "Ericsson Network Manager (ENM)" + "ENM" -> ONE group.
   - Product code vs expanded name: "Nokia 7250 IXR" + "Nokia 7250 Interconnect Router" -> ONE group.
   - Suffix/release/series variants: "Cisco ASR 9000 Series Router" + "Cisco ASR9000" -> ONE group; "Nokia AirFrame Rackmount" + "Nokia AirFrame Rackmount Release" -> ONE group.
   - Vendor-omitted vs vendor-prefixed: "NetAct" + "Nokia NetAct" -> ONE group.
2. NEVER MERGE distinct hardware models, distinct generations, or distinct network functions:
   - "Cisco ASR 1000 Router" and "Cisco ASR 9000 Series Router" MUST stay separate.
   - "Nokia AMF", "Nokia SMF", "Nokia UPF", "Nokia MME" MUST stay separate.
   - "Ericsson PGW", "Ericsson SGW", "Ericsson MME" MUST stay separate.
   - "Huawei U2000" and "Huawei U2020" MUST stay separate.
   - Same function from DIFFERENT vendors (e.g., "Nokia MME" vs "Ericsson MME") MUST stay separate.
3. Mark drop_as_non_system=true ONLY for obvious non-system boilerplate (e.g., "Nokia Corporation", "Nokia Solutions", "Support Portal", "Table of Contents", "References", bare protocols).
4. EVERY input index from 0 to ${params.items.length - 1} must appear in AT MOST one group (prefer including every index exactly once).`;

  const prompt = `Document: ${params.filename}
Extracted System Candidates (${params.items.length}):
${JSON.stringify(params.items, null, 2)}

Return the exact unique_groups partition in strict JSON.`;

  const response = await generateContentWithFailover({
    primaryModel: model,
    contents: prompt,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: CONSOLIDATION_RESPONSE_SCHEMA,
    },
    thinkingLevel: ThinkingLevel.LOW,
  });

  const rawText = (response.text ?? '{"unique_groups":[]}').trim();
  const parsed = ConsolidationResponseZodSchema.safeParse(JSON.parse(rawText));
  if (!parsed.success) {
    throw new Error('Consolidation pass failed schema validation.');
  }
  return parsed.data.unique_groups;
}

