import path from 'path';

const SUPPORTED_MODELS = [
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen (Recommended)',
    description: 'High-accuracy contextual extraction, abbreviation expansion, and telecom disambiguation.',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite (Fast)',
    description: 'Low-latency extraction optimized for large tabular spreadsheets and batch runs.',
  },
] as const;

const ALLOWED_MODEL_IDS = new Set<string>(SUPPORTED_MODELS.map((m) => m.id));
const configuredModel = (process.env.GEMINI_MODEL || '').trim();

export const APP_CONFIG = {
  port: Number(process.env.PORT || 3000),
  dbPath: path.resolve(process.cwd(), 'data', 'kpa_catalog.db'),
  outputDir: path.resolve(process.cwd(), 'output'),
  defaultGeminiModel: ALLOWED_MODEL_IDS.has(configuredModel) ? configuredModel : 'gemini-4-hydrogen',
  supportedModels: SUPPORTED_MODELS,
  maxFileSizeBytes: 20 * 1024 * 1024, // 20 MB per file
  maxFilesPerUpload: 12,
  chunkSizeChars: 11000,
  chunkOverlapChars: 600,
  allowedExtensions: new Set([
    '.pdf',
    '.xlsx',
    '.xls',
    '.csv',
    '.docx',
    '.txt',
    '.md',
    '.log',
    '.cfg',
    '.conf',
    '.json',
    '.xml',
    '.png',
    '.jpg',
    '.jpeg',
  ]),
} as const;

export const INITIAL_VENDORS: Array<{ name: string; aliases: string[]; notes: string }> = [
  { name: 'Nokia', aliases: ['nokia', 'alcatel-lucent', 'alu', 'nsn', 'nokia networks', 'netact', 'airscale'], notes: 'RAN, 4G/5G Core, Optical, IP Routing & OSS' },
  { name: 'Cisco', aliases: ['cisco', 'cisco systems', 'asr9000', 'asr9k', 'ncs', 'ios-xr', 'nexus', 'firepower', 'crosswork'], notes: 'IP Routing, Transport, Security & SDN' },
  { name: 'Ericsson', aliases: ['ericsson', 'enm', 'oss-rc', 'ericsson network manager', 'mini-link'], notes: 'RAN, Core, OSS & Microwave Transport' },
  { name: 'Huawei', aliases: ['huawei', 'u2000', 'u2020', 'iMaster', 'nce', 'netengine', 'cloudcore'], notes: 'RAN, Transport, Core, IP & NMS' },
  { name: 'ZTE', aliases: ['zte', 'netnumen', 'zxr10', 'ume'], notes: 'RAN, Core, Optical & NMS' },
  { name: 'Juniper', aliases: ['juniper', 'juniper networks', 'junos', 'mx960', 'ptx', 'qfx', 'srx', 'contrail'], notes: 'IP Core, Edge Routing & Security' },
  { name: 'Samsung', aliases: ['samsung', 'samsung networks', 'usm', 'cognitiv'], notes: 'vRAN, 5G Core & EMS' },
  { name: 'Oracle', aliases: ['oracle', 'tekelec', 'acme packet', 'dsr', 'occn', 'sbc'], notes: 'Signaling, SBC, Diameter & Core Policy' },
  { name: 'NEC', aliases: ['nec', 'netcracker', 'pasolink'], notes: 'Microwave Transport, OSS/BSS & 5G' },
  { name: 'Ciena', aliases: ['ciena', 'blue planet', 'waveserver', '6500'], notes: 'Optical Transport & Automation' },
  { name: 'Mavenir', aliases: ['mavenir', 'mstore', 'vims', 'openbeam'], notes: 'Cloud-Native IMS, Open RAN & 5G Core' },
  { name: 'Palo Alto Networks', aliases: ['palo alto', 'pan-os', 'panorama', 'pa-5450', 'pa-5250'], notes: 'Next-Generation Telecom Firewalls' },
  { name: 'F5', aliases: ['f5', 'big-ip', 'f5 networks'], notes: 'DNS, ADC, CGNAT & Security' },
  { name: 'Fortinet', aliases: ['fortinet', 'fortigate', 'fortimanager', 'fortianalyzer'], notes: 'Security Gateways & Firewalls' },
  { name: 'Amdocs', aliases: ['amdocs', 'ces', 'amdocs oss', 'amdocs bss'], notes: 'Telecom BSS, Charging & Service Orchestration' },
  { name: 'Unknown', aliases: [], notes: 'Vendor not determinable from document evidence' },
];

export const INITIAL_NETWORK_LAYERS: Array<{ name: string; description: string }> = [
  { name: 'Access Layer', description: 'Radio Access Network (RAN), eNodeB, gNodeB, BSC, RNC, OLT, and last-mile access nodes.' },
  { name: 'Transport Layer', description: 'Optical DWDM, OTN, microwave backhaul, MPLS-TP, and fronthaul/midhaul transport systems.' },
  { name: 'Core Layer', description: 'Mobile packet core (EPC, 5G Core), AMF, SMF, UPF, MME, SGW, PGW, and IMS core.' },
  { name: 'IP Layer', description: 'IP/MPLS backbone routers, PE/P routers, broadband network gateways (BNG), and CGNAT.' },
  { name: 'Control Plane', description: 'Signaling, session control, routing controllers, SDN controllers, Diameter/STP, PCRF/PCF.' },
  { name: 'Management Layer', description: 'EMS, NMS, OSS, fault/performance/configuration management, and network orchestration.' },
  { name: 'Security Layer', description: 'Telecom firewalls, Gi-LAN security, DDoS mitigation, AAA, SecGW, and SIEM platforms.' },
  { name: 'Application Layer', description: 'BSS, billing, CRM, provisioning portals, VoLTE/VoNR application servers, and messaging.' },
  { name: 'Service Layer', description: 'DNS, DHCP, CDN, DPI, policy enforcement, and subscriber-facing value-added services.' },
  { name: 'Data Layer', description: 'Subscriber data repositories, HSS, UDM, UDR, HLR, EIR, and telecom telemetry data lakes.' },
  { name: 'Requires Review', description: 'Insufficient technical evidence in the source text to determine network layer reliably.' },
  { name: 'Other / Unknown', description: 'Auxiliary or non-standard telecom infrastructure outside primary layer taxonomy.' },
];

export const INITIAL_ADAPTER_CATEGORIES: Array<{ name: string; protocol_hint: string; description: string }> = [
  { name: 'NETCONF / YANG Adapter', protocol_hint: 'NETCONF, YANG, RESTCONF', description: 'Model-driven configuration and telemetry adapter for modern IP/Core/SDN elements.' },
  { name: 'SNMP / Trap Adapter', protocol_hint: 'SNMPv2c/v3, MIB', description: 'Fault and performance polling adapter for routers, firewalls, and legacy network elements.' },
  { name: '3GPP Northbound OSS Adapter', protocol_hint: 'CORBA, 3GPP IRP, REST', description: 'Element Management System (EMS/NMS/ENM/NetAct/U2020) northbound fault/PM/CM integration.' },
  { name: 'REST / OpenAPI Adapter', protocol_hint: 'HTTPS, JSON, OpenAPI 3.0', description: 'Cloud-native 5G Core, SDN controller, and OSS/BSS API integration adapter.' },
  { name: 'CLI / SSH Mediation Adapter', protocol_hint: 'SSH, TL1, MML', description: 'Command-line mediation adapter for legacy BSC, optical, and router platforms.' },
  { name: 'Diameter / SIP Signaling Adapter', protocol_hint: 'Diameter, SIP, SS7/SIGTRAN', description: 'Signaling probe and subscriber control integration for IMS, HSS, DSR, and PCRF.' },
  { name: 'Syslog / Security Telemetry Adapter', protocol_hint: 'Syslog, CEF, NetFlow, IPFIX', description: 'Security event and flow collection adapter for Firewalls, AAA, DNS, and SecGW.' },
  { name: 'Streaming Telemetry (gNMI) Adapter', protocol_hint: 'gRPC, gNMI, Protobuf', description: 'High-frequency model-driven streaming telemetry for ASR9000, NCS, and Juniper MX/PTX.' },
  { name: 'General Mediation Adapter', protocol_hint: 'File/SFTP, CSV, XML', description: 'Batch file or custom mediation adapter when specific interface protocol is unconfirmed.' },
];
