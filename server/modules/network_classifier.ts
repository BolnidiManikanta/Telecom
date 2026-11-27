import type Database from 'better-sqlite3';
import type { AdapterCategoryRecord, NetworkLayerRecord } from '../types.ts';

export interface NetworkClassificationResult {
  networkLayer: string;
  adapterCategory: string;
  adapterExplicitlyEvidenced: boolean;
  explanation: string;
  needsReview: boolean;
}

const LAYER_RULES: Array<{ pattern: RegExp; layer: string; adapter: string; rationale: string }> = [
  {
    pattern: /\b(enm|oss-rc|netact|u2000|u2020|netnumen|ume|nms|ems|oss|imaster\s+nce|network\s+management\s+system|element\s+management\s+system|usm)\b/i,
    layer: 'Management Layer',
    adapter: '3GPP Northbound OSS Adapter',
    rationale: 'Operates as an EMS/NMS/OSS network management and fault/performance supervision platform.',
  },
  {
    pattern: /\b(sdn\s+controller|crosswork|nce-t|dsr|diameter\s+signaling|pcrf|pcf|stp|signaling\s+transfer)\b/i,
    layer: 'Control Plane',
    adapter: 'REST / OpenAPI Adapter',
    rationale: 'Executes centralized signaling, policy control, or SDN path computation in the network control plane.',
  },
  {
    pattern: /\b(firewall|fortigate|pa-\d{4}|palo\s+alto|secgw|ddos|siem|aaa\s+server|tacacs|radius\s+server)\b/i,
    layer: 'Security Layer',
    adapter: 'Syslog / Security Telemetry Adapter',
    rationale: 'Enforces perimeter security inspection, operator AAA authentication, or encrypted security gateway termination.',
  },
  {
    pattern: /\b(hss|hlr|udm|udr|one-nds|eir|subscriber\s+data\s+repository)\b/i,
    layer: 'Data Layer',
    adapter: 'Diameter / SIP Signaling Adapter',
    rationale: 'Serves as an authoritative subscriber identity, profile, or authentication data repository.',
  },
  {
    pattern: /\b(amf|smf|upf|mme|sgw|pgw|epc|5g\s+core|ims|vims|sbc|acme\s+packet|session\s+border\s+controller|packet\s+core)\b/i,
    layer: 'Core Layer',
    adapter: 'REST / OpenAPI Adapter',
    rationale: 'Provides core mobile packet session, mobility, user-plane forwarding, or IMS voice core functionality.',
  },
  {
    pattern: /\b(asr\s?9000|asr9k|mx\d{3,4}|ptx\d{4,5}|7750\s+sr|bng|cgnat|ip\s+router|pe\s+router|p-router)\b/i,
    layer: 'IP Layer',
    adapter: 'Streaming Telemetry (gNMI) Adapter',
    rationale: 'Performs carrier IP/MPLS backbone, edge aggregation, or broadband routing in the IP layer.',
  },
  {
    pattern: /\b(ncs\s?\d{3,4}|ciena\s+6500|waveserver|dwdm|otn|pasolink|microwave|optical\s+transport|backhaul)\b/i,
    layer: 'Transport Layer',
    adapter: 'NETCONF / YANG Adapter',
    rationale: 'Delivers optical DWDM, microwave backhaul, or metro aggregation transport connectivity.',
  },
  {
    pattern: /\b(bsc|rnc|enodeb|gnodeb|airscale|vran|open\s+ran|olt|radio\s+access|base\s+station)\b/i,
    layer: 'Access Layer',
    adapter: '3GPP Northbound OSS Adapter',
    rationale: 'Terminates radio or last-mile subscriber access connectivity at the Access Layer.',
  },
  {
    pattern: /\b(dns\s+server|big-ip\s+dns|dhcp\s+server|dpi|cdn)\b/i,
    layer: 'Service Layer',
    adapter: 'SNMP / Trap Adapter',
    rationale: 'Provides subscriber-facing naming, IP address leasing, or network service delivery.',
  },
  {
    pattern: /\b(bss|amdocs|billing|charging|crm|provisioning\s+portal)\b/i,
    layer: 'Application Layer',
    adapter: 'REST / OpenAPI Adapter',
    rationale: 'Supports business operations, subscriber charging, billing, or telecom application workflows.',
  },
];

function detectExplicitAdapterProtocol(text: string): string | null {
  if (/\b(gnmi|grpc|streaming\s+telemetry)\b/i.test(text)) return 'Streaming Telemetry (gNMI) Adapter';
  if (/\b(netconf|yang|restconf)\b/i.test(text)) return 'NETCONF / YANG Adapter';
  if (/\b(3gpp\s+northbound|3gpp|corba|irp)\b/i.test(text)) return '3GPP Northbound OSS Adapter';
  if (/\b(diameter|sip|ss7|sigtran)\b/i.test(text)) return 'Diameter / SIP Signaling Adapter';
  if (/\b(syslog|cef|tacacs|radius)\b/i.test(text)) return 'Syslog / Security Telemetry Adapter';
  if (/\b(rest\s*api|openapi|http\/2|sba|service-based\s+architecture)\b/i.test(text)) return 'REST / OpenAPI Adapter';
  if (/\b(snmp|mib|trap)\b/i.test(text)) return 'SNMP / Trap Adapter';
  if (/\b(ssh|cli|tl1|mml)\b/i.test(text)) return 'CLI / SSH Mediation Adapter';
  return null;
}

function inferAdapterFromRole(text: string, fallbackAdapter: string): string {
  if (/\b(enm|netact|u2020|u2000|netnumen)\b/i.test(text)) return '3GPP Northbound OSS Adapter';
  if (/\b(ims|hss|dsr|sbc)\b/i.test(text)) return 'Diameter / SIP Signaling Adapter';
  if (/\b(firewall|fortigate|pa-\d{4}|aaa\s+server)\b/i.test(text)) return 'Syslog / Security Telemetry Adapter';
  if (/\b(amf|smf|upf|nrf|ausf|udm|pcf)\b/i.test(text)) return 'REST / OpenAPI Adapter';
  if (/\b(bsc|pasolink)\b/i.test(text)) return 'CLI / SSH Mediation Adapter';
  return fallbackAdapter;
}

/**
 * Classifies Network Layer and Adapter Category using both Gemini contextual reasoning
 * and deterministic telecom functional rules backed by the SQLite taxonomy tables.
 * Marks "Requires Review" when insufficient information exists instead of forcing a guess.
 */
export function classifyNetworkLayerAndAdapter(
  db: Database.Database,
  params: {
    systemName: string;
    expandedName: string | null;
    llmLayer: string;
    llmAdapter: string;
    description: string;
    evidenceText: string;
    explanation: string;
  }
): NetworkClassificationResult {
  const layers = db.prepare(`SELECT * FROM network_layers`).all() as NetworkLayerRecord[];
  const adapters = db.prepare(`SELECT * FROM adapter_categories`).all() as AdapterCategoryRecord[];

  const combined = `${params.systemName} ${params.expandedName || ''} ${params.description} ${params.evidenceText}`;
  const llmLayerClean = (params.llmLayer || '').trim();
  const llmAdapterClean = (params.llmAdapter || '').trim();

  // Check if LLM explicitly matched a known DB layer (case-insensitive)
  const matchedDbLayer = layers.find(
    (l) => l.name.toLowerCase() === llmLayerClean.toLowerCase()
  );

  // Check deterministic telecom functional rules
  const matchedRule = LAYER_RULES.find((r) => r.pattern.test(combined));

  let finalLayer = matchedDbLayer?.name || llmLayerClean || 'Requires Review';
  let finalAdapter =
    adapters.find((a) => a.name.toLowerCase() === llmAdapterClean.toLowerCase())?.name ||
    'General Mediation Adapter';
  let explanation = params.explanation?.trim() || '';

  if (finalLayer === 'Requires Review' || finalLayer === 'Other / Unknown') {
    if (matchedRule) {
      finalLayer = matchedRule.layer;
      if (!explanation) explanation = matchedRule.rationale;
    } else if (params.evidenceText.trim().length < 15 && params.description.trim().length < 20) {
      finalLayer = 'Requires Review';
      explanation = 'Insufficient functional context in document to reliably assign a network layer.';
    }
  } else if (!matchedDbLayer && llmLayerClean && llmLayerClean !== 'Unknown') {
    // Allow additional custom network layers proposed with strong context
    db.prepare(`INSERT OR IGNORE INTO network_layers (name, description) VALUES (?, ?)`).run(
      llmLayerClean,
      'Custom network layer discovered during automated classification'
    );
    finalLayer = llmLayerClean;
  }

  // Distinguish explicit interface/protocol evidence in document text from role-based inference
  const explicitAdapter = detectExplicitAdapterProtocol(params.evidenceText || combined);
  const adapterExplicitlyEvidenced = explicitAdapter !== null;
  if (explicitAdapter) {
    finalAdapter = explicitAdapter;
  } else {
    finalAdapter = inferAdapterFromRole(
      combined,
      finalAdapter !== 'General Mediation Adapter'
        ? finalAdapter
        : matchedRule?.adapter || 'General Mediation Adapter'
    );
  }

  if (!explanation && matchedRule) {
    explanation = matchedRule.rationale;
  } else if (!explanation) {
    explanation = `Classified into ${finalLayer} based on functional description and telecom architecture context.`;
  }

  const needsReview =
    finalLayer === 'Requires Review' || finalLayer === 'Other / Unknown';

  return {
    networkLayer: finalLayer,
    adapterCategory: finalAdapter,
    adapterExplicitlyEvidenced,
    explanation,
    needsReview,
  };
}
