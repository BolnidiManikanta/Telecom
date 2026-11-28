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
    pattern:
      /\b(enm|oss-rc|netact|mantaray|manta\s*ray|5620\s*sam|nsp|network\s+services\s+platform|u2000|u2020|netnumen|ume|nms|ems|oss|imaster\s+nce|network\s+management|element\s+management|datacenter\s+manager|data\s+center\s+manager|cloud\s+manager|operations\s+manager|usm|cbam|vnfm|nfvo|mano|orchestrator|service\s+aware\s+manager|panorama|fortimanager|fortianalyzer|blue\s+planet|netcracker|assurance|telemetry\s+collector|fault\s+management|performance\s+management)\b/i,
    layer: 'Management Layer',
    adapter: '3GPP Northbound OSS Adapter',
    rationale: 'Operates as an EMS/NMS/OSS network management, orchestration, or datacenter supervision platform.',
  },
  {
    pattern:
      /\b(sdn\s+controller|crosswork|nce-t|dsr|diameter\s+signaling|pcrf|pcf|nrf|nssf|ausf|stp|signaling\s+transfer|contrail|route\s+reflector|path\s+computation|policy\s+controller)\b/i,
    layer: 'Control Plane',
    adapter: 'REST / OpenAPI Adapter',
    rationale: 'Executes centralized signaling, policy control, or SDN path computation in the network control plane.',
  },
  {
    pattern:
      /\b(firewall|fortigate|pa-\d{4}|palo\s+alto|secgw|security\s+gateway|ddos|siem|aaa\s+server|tacacs|radius\s+server|srx\d*|firepower|waf|ips|ids|pki|kms|iam|security\s+appliance)\b/i,
    layer: 'Security Layer',
    adapter: 'Syslog / Security Telemetry Adapter',
    rationale: 'Enforces perimeter security inspection, operator AAA authentication, or encrypted security gateway termination.',
  },
  {
    pattern:
      /\b(hss|hlr|udm|udr|udsf|one-nds|eir|subscriber\s+data\s+repository|airframe|cbis|cloudband|nfvi|data\s*center|datacenter|rackmount|storage\s+array|data\s+lake|psu|power\s+supply\s+unit|server\s+chassis|compute\s+node)\b/i,
    layer: 'Data Layer',
    adapter: 'REST / OpenAPI Adapter',
    rationale: 'Provides subscriber data repository, NFVI/cloud data center compute, or infrastructure data layer capabilities.',
  },
  {
    pattern:
      /\b(amf|smf|upf|mme|sgw|pgw|epc|5g\s+core|5gc|ims|vims|sbc|acme\s+packet|session\s+border\s+controller|packet\s+core|cmm|cmg|cscf|tas|mgw|msc|ggsn|sgsn|cloudcore|core\s+gateway|core\s+network)\b/i,
    layer: 'Core Layer',
    adapter: 'REST / OpenAPI Adapter',
    rationale: 'Provides core mobile packet session, mobility, user-plane forwarding, or IMS voice core functionality.',
  },
  {
    pattern:
      /\b(asr\s?\d{3,4}|asr9k|mx\d{2,4}|ptx\d{3,5}|qfx\d{3,5}|7750\s*sr|7250\s*ixr|7705\s*sar|7950\s*xrs|interconnect\s+router|catalyst\s*\d*|nexus\s*\d*|netengine|zxr10|bng|cgnat|ip\s+router|pe\s+router|p-router|core\s+router|edge\s+router|aggregation\s+router|router|switch)\b/i,
    layer: 'IP Layer',
    adapter: 'Streaming Telemetry (gNMI) Adapter',
    rationale: 'Performs carrier IP/MPLS backbone, edge aggregation, switching, or broadband routing in the IP layer.',
  },
  {
    pattern:
      /\b(ncs\s?\d{3,4}|ciena\s*6500|waveserver|1830\s*pss|dwdm|otn|pasolink|mini-link|microwave|optical\s+transport|optical|roadm|transponder|backhaul|fronthaul|midhaul|wdm|sdh|sonet|transport)\b/i,
    layer: 'Transport Layer',
    adapter: 'NETCONF / YANG Adapter',
    rationale: 'Delivers optical DWDM, microwave backhaul, or metro aggregation transport connectivity.',
  },
  {
    pattern:
      /\b(bsc|rnc|enodeb|gnodeb|enb|gnb|airscale|flexi|vran|open\s+ran|o-ran|ran\b|olt|ont|onu|dslam|gpon|xgs-pon|radio\s+access|base\s+station|bbu|rru|aau|small\s+cell|access\s+node)\b/i,
    layer: 'Access Layer',
    adapter: '3GPP Northbound OSS Adapter',
    rationale: 'Terminates radio or last-mile subscriber access connectivity at the Access Layer.',
  },
  {
    pattern:
      /\b(dns\s+server|big-ip\s+dns|dhcp\s+server|dns|dhcp|dpi|cdn|load\s+balancer|adc|ntp|proxy|smsc|mmsc|iptv|voicemail)\b/i,
    layer: 'Service Layer',
    adapter: 'SNMP / Trap Adapter',
    rationale: 'Provides subscriber-facing naming, IP address leasing, or network service delivery.',
  },
  {
    pattern:
      /\b(bss|amdocs|billing|charging|ocs|crm|provisioning\s+portal|support\s+portal|portal|self-care|analytics|reporting|application\s+server)\b/i,
    layer: 'Application Layer',
    adapter: 'REST / OpenAPI Adapter',
    rationale: 'Supports business operations, subscriber charging, billing, portal, or telecom application workflows.',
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
  if (/\b(enm|netact|mantaray|u2020|u2000|netnumen)\b/i.test(text)) return '3GPP Northbound OSS Adapter';
  if (/\b(ims|hss|dsr|sbc)\b/i.test(text)) return 'Diameter / SIP Signaling Adapter';
  if (/\b(firewall|fortigate|pa-\d{4}|aaa\s+server)\b/i.test(text)) return 'Syslog / Security Telemetry Adapter';
  if (/\b(amf|smf|upf|nrf|ausf|udm|pcf)\b/i.test(text)) return 'REST / OpenAPI Adapter';
  if (/\b(bsc|pasolink)\b/i.test(text)) return 'CLI / SSH Mediation Adapter';
  return fallbackAdapter;
}

/**
 * Classifies Network Layer and Adapter Category using both Gemini contextual reasoning
 * and deterministic telecom functional rules backed by the SQLite taxonomy tables.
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
    kpaMatchedLayer?: string | null;
  }
): NetworkClassificationResult {
  const layers = db.prepare(`SELECT * FROM network_layers`).all() as NetworkLayerRecord[];
  const adapters = db.prepare(`SELECT * FROM adapter_categories`).all() as AdapterCategoryRecord[];

  const combined = `${params.systemName} ${params.expandedName || ''} ${params.description} ${params.evidenceText}`;
  const llmLayerClean = (params.llmLayer || '').trim();
  const llmAdapterClean = (params.llmAdapter || '').trim();
  const kpaLayerClean = (params.kpaMatchedLayer || '').trim();

  // Check if LLM explicitly matched a known DB layer (case-insensitive)
  const matchedDbLayer = layers.find(
    (l) => l.name.toLowerCase() === llmLayerClean.toLowerCase()
  );

  // Check deterministic telecom functional rules (prioritize systemName + expandedName first so surrounding text doesn't misclassify)
  const nameText = `${params.systemName} ${params.expandedName || ''}`;
  const matchedRule =
    LAYER_RULES.find((r) => r.pattern.test(nameText)) ||
    LAYER_RULES.find((r) => r.pattern.test(combined));

  let finalLayer = matchedDbLayer?.name || llmLayerClean || 'Requires Review';
  let finalAdapter =
    adapters.find((a) => a.name.toLowerCase() === llmAdapterClean.toLowerCase())?.name ||
    'General Mediation Adapter';
  let explanation = params.explanation?.trim() || '';

  if (finalLayer === 'Requires Review' || finalLayer === 'Other / Unknown' || !finalLayer) {
    if (matchedRule) {
      finalLayer = matchedRule.layer;
      if (!explanation) explanation = matchedRule.rationale;
    } else if (
      kpaLayerClean &&
      kpaLayerClean !== 'Requires Review' &&
      kpaLayerClean !== 'Other / Unknown'
    ) {
      finalLayer = kpaLayerClean;
      if (!explanation) {
        explanation = `Assigned ${kpaLayerClean} from matched master KPI/KPA Catalogue baseline.`;
      }
    } else if (/\b(manager|monitor|console|controller|orchestrat|admin)\b/i.test(combined)) {
      finalLayer = 'Management Layer';
      explanation = 'Classified into Management Layer based on management/control role indicators.';
    } else if (/\b(solution|platform|system|hardware|server|rack|chassis|cloud)\b/i.test(combined)) {
      finalLayer = 'Core Layer';
      explanation = 'Classified into Core Layer based on telecom platform infrastructure context.';
    } else if (params.evidenceText.trim().length < 15 && params.description.trim().length < 20) {
      finalLayer = 'Requires Review';
      explanation = 'Insufficient functional context in document to reliably assign a network layer.';
    } else {
      finalLayer = 'Core Layer';
      explanation = 'Classified into Core Layer based on telecom network system context.';
    }
  } else if (!matchedDbLayer && llmLayerClean && llmLayerClean !== 'Unknown') {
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
