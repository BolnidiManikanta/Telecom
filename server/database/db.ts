import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import {
  APP_CONFIG,
  INITIAL_ADAPTER_CATEGORIES,
  INITIAL_NETWORK_LAYERS,
  INITIAL_VENDORS,
} from '../config.ts';
import { initializeSchema } from './schema.ts';
import { normalizeSystemName } from '../modules/deduplication.ts';
import { classifyNetworkLayerAndAdapter } from '../modules/network_classifier.ts';

let dbInstance: Database.Database | null = null;

interface SeedKpaItem {
  system_id: string;
  system_name: string;
  aliases: string[];
  vendor: string;
  network_layer: string;
  system_description: string;
  adapter_category: string;
  existing_status: 'ACTIVE' | 'DEPRECATED' | 'PLANNED';
  version: string;
}

export const INITIAL_KPA_CATALOG: SeedKpaItem[] = [
  {
    system_id: 'KPA-0001',
    system_name: 'Nokia MME',
    aliases: ['Nokia Flexi NS MME', 'ALU MME', 'Nokia Mobility Management Entity'],
    vendor: 'Nokia',
    network_layer: 'Core Layer',
    system_description: '4G LTE Mobility Management Entity handling UE attach, authentication, tracking area updates, and bearer setup.',
    adapter_category: '3GPP Northbound OSS Adapter',
    existing_status: 'ACTIVE',
    version: '21.8',
  },
  {
    system_id: 'KPA-0002',
    system_name: 'Nokia AMF',
    aliases: ['Nokia CMM AMF', 'Nokia Cloud Mobility Manager AMF'],
    vendor: 'Nokia',
    network_layer: 'Core Layer',
    system_description: '5G Core Access and Mobility Management Function terminating N1/N2 signaling and registration procedures.',
    adapter_category: 'REST / OpenAPI Adapter',
    existing_status: 'ACTIVE',
    version: '23.4',
  },
  {
    system_id: 'KPA-0003',
    system_name: 'Nokia SMF',
    aliases: ['Nokia CMG SMF', 'Nokia Cloud Mobile Gateway SMF'],
    vendor: 'Nokia',
    network_layer: 'Core Layer',
    system_description: '5G Core Session Management Function controlling PDU sessions, IP allocation, and UPF selection over N4.',
    adapter_category: 'REST / OpenAPI Adapter',
    existing_status: 'ACTIVE',
    version: '23.4',
  },
  {
    system_id: 'KPA-0004',
    system_name: 'Nokia NetAct',
    aliases: ['NetAct', 'Nokia NetAct OSS'],
    vendor: 'Nokia',
    network_layer: 'Management Layer',
    system_description: 'Centralized Nokia OSS platform for multi-technology RAN and Core fault, configuration, and performance management.',
    adapter_category: '3GPP Northbound OSS Adapter',
    existing_status: 'ACTIVE',
    version: '22.0',
  },
  {
    system_id: 'KPA-0005',
    system_name: 'Cisco ASR9000',
    aliases: ['Cisco ASR 9000', 'ASR9000', 'ASR9K', 'Cisco ASR 9922'],
    vendor: 'Cisco',
    network_layer: 'IP Layer',
    system_description: 'Carrier-grade IP/MPLS edge and aggregation router family running IOS-XR for backbone and mobile backhaul.',
    adapter_category: 'Streaming Telemetry (gNMI) Adapter',
    existing_status: 'ACTIVE',
    version: '7.5.2',
  },
  {
    system_id: 'KPA-0006',
    system_name: 'Cisco NCS 5500',
    aliases: ['Cisco NCS', 'NCS 5500', 'Cisco Network Convergence System 5500'],
    vendor: 'Cisco',
    network_layer: 'Transport Layer',
    system_description: 'High-density WAN aggregation and metro transport routing platform supporting Segment Routing and EVPN.',
    adapter_category: 'NETCONF / YANG Adapter',
    existing_status: 'ACTIVE',
    version: '7.7.1',
  },
  {
    system_id: 'KPA-0007',
    system_name: 'Ericsson ENM',
    aliases: ['ENM', 'Ericsson Network Manager'],
    vendor: 'Ericsson',
    network_layer: 'Management Layer',
    system_description: 'Unified Ericsson network management system for 3G/4G/5G RAN, Core, and transport nodes.',
    adapter_category: '3GPP Northbound OSS Adapter',
    existing_status: 'ACTIVE',
    version: '22.4',
  },
  {
    system_id: 'KPA-0008',
    system_name: 'Ericsson OSS-RC',
    aliases: ['Ericsson OSS', 'OSS-RC'],
    vendor: 'Ericsson',
    network_layer: 'Management Layer',
    system_description: 'Legacy Ericsson Operations Support System for Radio and Core network fault and configuration management.',
    adapter_category: '3GPP Northbound OSS Adapter',
    existing_status: 'DEPRECATED',
    version: '18.2',
  },
  {
    system_id: 'KPA-0009',
    system_name: 'Ericsson BSC',
    aliases: ['Ericsson Base Station Controller', 'AXE BSC'],
    vendor: 'Ericsson',
    network_layer: 'Access Layer',
    system_description: '2G GSM Base Station Controller managing radio channel allocation, handovers, and BTS sites.',
    adapter_category: 'CLI / SSH Mediation Adapter',
    existing_status: 'ACTIVE',
    version: '19.1',
  },
  {
    system_id: 'KPA-0010',
    system_name: 'Huawei U2000',
    aliases: ['iManager U2000', 'U2000'],
    vendor: 'Huawei',
    network_layer: 'Management Layer',
    system_description: 'Huawei unified Element Management System overseeing transport, access, and IP equipment.',
    adapter_category: '3GPP Northbound OSS Adapter',
    existing_status: 'DEPRECATED',
    version: 'V200R018',
  },
  {
    system_id: 'KPA-0011',
    system_name: 'Huawei U2020',
    aliases: ['iManager U2020', 'U2020', 'Huawei MAE U2020'],
    vendor: 'Huawei',
    network_layer: 'Management Layer',
    system_description: 'Next-generation Huawei NMS/EMS replacing U2000 for mobile and fixed broadband network management.',
    adapter_category: '3GPP Northbound OSS Adapter',
    existing_status: 'ACTIVE',
    version: 'V300R021',
  },
  {
    system_id: 'KPA-0012',
    system_name: 'ZTE NetNumen U31',
    aliases: ['ZTE NetNumen', 'NetNumen', 'NetNumen U31'],
    vendor: 'ZTE',
    network_layer: 'Management Layer',
    system_description: 'ZTE unified network management platform for wireless, core, bearer, and optical transport domains.',
    adapter_category: '3GPP Northbound OSS Adapter',
    existing_status: 'ACTIVE',
    version: 'R21.1',
  },
  {
    system_id: 'KPA-0013',
    system_name: 'Juniper MX960',
    aliases: ['MX960', 'Juniper MX960 Universal Routing Platform'],
    vendor: 'Juniper',
    network_layer: 'IP Layer',
    system_description: 'High-capacity SDN-ready IP/MPLS edge router supporting BNG, peering, and mobile backhaul services.',
    adapter_category: 'NETCONF / YANG Adapter',
    existing_status: 'ACTIVE',
    version: '21.4R3',
  },
  {
    system_id: 'KPA-0014',
    system_name: 'Oracle DSR',
    aliases: ['Oracle Diameter Signaling Router', 'Tekelec DSR', 'DSR'],
    vendor: 'Oracle',
    network_layer: 'Control Plane',
    system_description: 'Carrier-grade Diameter Signaling Router providing centralized routing, congestion control, and roaming mediation.',
    adapter_category: 'Diameter / SIP Signaling Adapter',
    existing_status: 'ACTIVE',
    version: '8.5',
  },
  {
    system_id: 'KPA-0015',
    system_name: 'Ciena 6500',
    aliases: ['Ciena 6500 Packet-Optical Platform', '6500 DWDM'],
    vendor: 'Ciena',
    network_layer: 'Transport Layer',
    system_description: 'Converged packet-optical DWDM and OTN transport chassis for metro and long-haul optical backbones.',
    adapter_category: 'CLI / SSH Mediation Adapter',
    existing_status: 'ACTIVE',
    version: '14.2',
  },
  {
    system_id: 'KPA-0016',
    system_name: 'Mavenir vIMS',
    aliases: ['Mavenir IMS', 'Mavenir Virtualized IMS'],
    vendor: 'Mavenir',
    network_layer: 'Core Layer',
    system_description: 'Cloud-native IP Multimedia Subsystem delivering VoLTE, VoWiFi, and VoNR voice and messaging services.',
    adapter_category: 'Diameter / SIP Signaling Adapter',
    existing_status: 'ACTIVE',
    version: '6.2',
  },
  {
    system_id: 'KPA-0017',
    system_name: 'Palo Alto PA-5450 Firewall',
    aliases: ['PA-5450', 'Palo Alto Gi Firewall', 'Palo Alto PA-5450'],
    vendor: 'Palo Alto Networks',
    network_layer: 'Security Layer',
    system_description: 'High-throughput next-generation Gi/SGi and N6 telecom security firewall enforcing GTP/SCTP inspection.',
    adapter_category: 'Syslog / Security Telemetry Adapter',
    existing_status: 'ACTIVE',
    version: '10.2.5',
  },
  {
    system_id: 'KPA-0018',
    system_name: 'F5 BIG-IP DNS',
    aliases: ['BIG-IP DNS', 'F5 DNS Server', 'F5 GTM'],
    vendor: 'F5',
    network_layer: 'Service Layer',
    system_description: 'High-availability carrier DNS resolution and global server load balancing platform for mobile subscribers.',
    adapter_category: 'SNMP / Trap Adapter',
    existing_status: 'ACTIVE',
    version: '16.1.3',
  },
  {
    system_id: 'KPA-0019',
    system_name: 'Nokia One-NDS HSS',
    aliases: ['Nokia HSS', 'One-NDS', 'HSS'],
    vendor: 'Nokia',
    network_layer: 'Data Layer',
    system_description: 'Centralized subscriber data repository and Home Subscriber Server storing LTE/IMS authentication profiles.',
    adapter_category: 'Diameter / SIP Signaling Adapter',
    existing_status: 'ACTIVE',
    version: '20.5',
  },
  {
    system_id: 'KPA-0020',
    system_name: 'Cisco Crosswork SDN Controller',
    aliases: ['Cisco Crosswork', 'Crosswork Network Controller'],
    vendor: 'Cisco',
    network_layer: 'Control Plane',
    system_description: 'Closed-loop SDN transport controller automating Segment Routing traffic engineering and topology visibility.',
    adapter_category: 'REST / OpenAPI Adapter',
    existing_status: 'ACTIVE',
    version: '5.0',
  },
  {
    system_id: 'KPA-0021',
    system_name: 'Amdocs CES BSS',
    aliases: ['Amdocs BSS', 'Amdocs CES'],
    vendor: 'Amdocs',
    network_layer: 'Application Layer',
    system_description: 'Business Support System managing subscriber charging, convergent billing, order management, and CRM.',
    adapter_category: 'REST / OpenAPI Adapter',
    existing_status: 'ACTIVE',
    version: '21.0',
  },
  {
    system_id: 'KPA-0022',
    system_name: 'Samsung vRAN EMS',
    aliases: ['Samsung USM', 'Samsung Unified System Manager'],
    vendor: 'Samsung',
    network_layer: 'Management Layer',
    system_description: 'Element Management System governing Samsung virtualized 5G CU/DU radio access network workloads.',
    adapter_category: '3GPP Northbound OSS Adapter',
    existing_status: 'ACTIVE',
    version: '23.1',
  },
];

export interface SampleDocumentTemplate {
  id: string;
  filename: string;
  fileType: string;
  title: string;
  summary: string;
  content: string;
}

export const SAMPLE_DOCUMENTS: SampleDocumentTemplate[] = [
  {
    id: 'sample-5g-migration',
    filename: '5G_SA_Core_Migration_HLD_v3.txt',
    fileType: '.txt',
    title: '5G SA Core & Transport Migration HLD',
    summary: 'Mixed engineering prose containing existing Nokia/Cisco nodes, version upgrades, newly introduced UPF/UDM/NCE systems, and protocol decoys (BGP, PFCP, HTTP/2, Diameter).',
    content: `DOCUMENT: National 5G Standalone Core & Metro Transport Expansion HLD
REVISION: 3.4 | REGION: North & Central Core POPs

1. EXECUTIVE ARCHITECTURE OVERVIEW
This High-Level Design defines the migration from legacy 4G EPC toward 5G Standalone (5G SA) over SRv6 and MPLS transport. Control signaling leverages HTTP/2 REST APIs over SBA, PFCP over N4, NGAP over N2, and Diameter S6a for interworking. Note that BGP EVPN and OSPF are routing protocols only and are managed inside the IP routing nodes.

2. CORE & SUBSCRIBER DATA SYSTEMS
- Nokia AMF (release 24.2): Upgraded from release 23.4 to support 5G SA slicing and enhanced N2 load balancing across regional gNodeB clusters.
- Nokia SMF (release 23.4): Existing Cloud Mobile Gateway Session Management Function handling PDU sessions across N4 interfaces.
- Ericsson Packet Core Gateway UPF (release 24.1): Newly onboarded User Plane Function deployed at regional edge data centers for low-latency N3/N6 packet forwarding.
- Huawei CloudUDM (version 23.0): New Unified Data Management and subscriber repository replacing legacy HLR tables for 5G SA authentication vectors.
- Nokia One-NDS HSS (release 20.5): Existing subscriber data repository retained for 4G LTE and VoLTE interworking over Diameter.

3. IP BACKBONE, TRANSPORT & SECURITY
- Cisco ASR9000 (IOS-XR 7.9.1): Upgraded edge aggregation routers providing redundant 400G PE links and gNMI streaming telemetry.
- Ciena Waveserver 5 (release 2.4): Newly procured compact coherent optical DWDM interconnect platform linking Core POP-1 and Core POP-2.
- Palo Alto PA-5450 Firewall (PAN-OS 11.0.2): Upgraded Gi/N6 security firewall inspecting GTP-U and SCTP tunnels with Syslog forwarding.
- Fortinet FortiGate 4400F (FortiOS 7.4): New carrier security gateway deployed for OAM management plane isolation and SecGW termination.

4. MANAGEMENT & ORCHESTRATION
- Ericsson ENM (release 22.4): Existing unified OSS/EMS managing Ericsson RAN and Packet Core nodes via 3GPP northbound interfaces.
- Huawei iMaster NCE-T (V100R022): Newly introduced transport SDN controller and management platform unifying optical and microwave automation.
- Nokia NetAct (release 22.0): Existing OSS platform continuing fault and performance collection for Nokia 4G/5G Core elements.

5. UNCONFIRMED LEGACY INTERFACES
- Regional DHCP Server cluster (vendor unspecified in site survey) leases management IPv4 pools to OAM switches via standard DHCP relay.
- Standalone AAA Server handles TACACS+ and RADIUS operator logins; hardware vendor pending audit confirmation.
`,
  },
  {
    id: 'sample-inventory-csv',
    filename: 'Q4_MultiVendor_Network_Inventory.csv',
    fileType: '.csv',
    title: 'Q4 Multi-Vendor Network Inventory (CSV)',
    summary: 'Structured tabular NOC asset sheet covering Ericsson, ZTE, Juniper, Oracle, Cisco, and F5 systems with versions and deployment notes.',
    content: `Asset_Tag,System_Name,Vendor,Domain_Role,Software_Version,Management_Interface,Notes
INV-101,Cisco NCS 5500,Cisco,Metro Aggregation Transport Router,7.9.2,NETCONF/YANG,Upgraded from 7.7.1 for SRv6 support
INV-102,Juniper MX960,Juniper,IP Core Edge & BNG Router,21.4R3,NETCONF/YANG,Matches existing KPA baseline
INV-103,ZTE NetNumen U31,ZTE,Unified NMS/EMS for Wireless and Bearer,R22.3,3GPP CORBA/REST,Upgraded software release for 5G PM counters
INV-104,Oracle DSR,Oracle,Diameter Signaling Router Control Plane,8.5,Diameter/SNMP,Existing production roaming hub
INV-105,F5 BIG-IP DNS,F5,Subscriber DNS Resolution Service,16.1.3,SNMPv3/iControl,Active-active dual DC deployment
INV-106,Juniper PTX10008,Juniper,High-Capacity IP Core Backbone Router,23.2R1,gNMI/NETCONF,New 400G P-router expansion chassis
INV-107,Ericsson AirScale gNodeB,Ericsson,5G NR Radio Access Base Station,24.Q1,3GPP Northbound via ENM,New urban macro RAN cluster deployment
INV-108,Huawei U2020,Huawei,Legacy RAN & Transport EMS,V300R021,3GPP IRP/SNMP,Existing EMS scheduled for NCE migration
INV-109,Oracle Acme Packet 6350 SBC,Oracle,IMS Interconnect Session Border Controller,9.2,SIP/SNMP,New VoLTE/VoNR interconnect SBC pair
INV-110,NEC Pasolink NEO,NEC,Microwave Backhaul Transport Radio,4.8,SNMP/CLI,New rural cell-site backhaul link
`,
  },
  {
    id: 'sample-noc-audit',
    filename: 'NOC_OSS_Audit_Log_Dump.txt',
    fileType: '.txt',
    title: 'NOC Fault & Mediation Audit Dump',
    summary: 'Raw operational log excerpt mentioning NMS/OSS collectors, Mavenir vIMS, Cisco Crosswork, ZTE UME, and ambiguous acronyms.',
    content: `[2026-10-14 08:12:04] AUDIT_START target="Core-Mediation-Cluster-02"
[2026-10-14 08:12:05] COLLECTOR_SYNC system="Cisco Crosswork SDN Controller" vendor="Cisco" ver="6.0" proto="REST/gNMI" status="UPGRADED_FROM_5.0"
[2026-10-14 08:12:08] COLLECTOR_SYNC system="Mavenir vIMS" vendor="Mavenir" ver="6.2" proto="SIP/Diameter" status="NOMINAL"
[2026-10-14 08:12:10] COLLECTOR_SYNC system="ZTE UME" vendor="ZTE" ver="R23.0" proto="REST/3GPP" note="Unified Management Expert cloud EMS onboarding for 5G RAN"
[2026-10-14 08:12:12] COLLECTOR_SYNC system="Nokia 7750 SR" vendor="Nokia" ver="23.10.R2" proto="NETCONF/gNMI" note="Service Router handling mobile backhaul L3VPN and BNG"
[2026-10-14 08:12:15] COLLECTOR_SYNC system="Amdocs CES BSS" vendor="Amdocs" ver="21.0" proto="REST API" status="NOMINAL"
[2026-10-14 08:12:18] COLLECTOR_WARN system="PCRF-East-01" vendor="TBD" note="Legacy Policy and Charging Rules Function node; vendor contract missing in CMDB"
[2026-10-14 08:12:20] TRANSPORT_NOTE: Do not index SNMP, NETCONF, BGP, TLS 1.3, or JSON payloads as standalone network systems.
[2026-10-14 08:12:22] AUDIT_END
`,
  },
];

export function getDb(): Database.Database {
  if (dbInstance) return dbInstance;

  const dataDir = path.dirname(APP_CONFIG.dbPath);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  if (!fs.existsSync(APP_CONFIG.outputDir)) {
    fs.mkdirSync(APP_CONFIG.outputDir, { recursive: true });
  }

  dbInstance = new Database(APP_CONFIG.dbPath);
  initializeSchema(dbInstance);
  seedReferenceData(dbInstance);
  repairExistingCatalogAndExtractedSystems(dbInstance);
  return dbInstance;
}

/**
 * Idempotent self-healing pass on startup:
 * - Resolves any existing kpa_catalog or extracted_systems rows stuck on "Requires Review"
 *   using the expanded telecom network layer classifier & matched catalog baselines.
 * - Upgrades valid classified extracted systems from FLAGGED/UNVERIFIED to VERIFIED.
 */
function repairExistingCatalogAndExtractedSystems(db: Database.Database): void {
  const tx = db.transaction(() => {
    const staleCatalog = db
      .prepare(
        `SELECT id, system_name, network_layer, adapter_category, system_description
         FROM kpa_catalog
         WHERE network_layer IN ('Requires Review', 'Other / Unknown', '')`
      )
      .all() as Array<{
      id: number;
      system_name: string;
      network_layer: string;
      adapter_category: string;
      system_description: string;
    }>;

    const updateCatLayer = db.prepare(
      `UPDATE kpa_catalog SET network_layer = ?, adapter_category = ? WHERE id = ?`
    );

    for (const row of staleCatalog) {
      const classified = classifyNetworkLayerAndAdapter(db, {
        systemName: row.system_name,
        expandedName: null,
        llmLayer: row.network_layer,
        llmAdapter: row.adapter_category,
        description: row.system_description || row.system_name,
        evidenceText: row.system_name,
        explanation: '',
      });
      if (classified.networkLayer !== row.network_layer) {
        updateCatLayer.run(classified.networkLayer, classified.adapterCategory, row.id);
      }
    }

    const allExtracted = db
      .prepare(
        `SELECT es.id, es.document_id, es.system_name, es.normalized_system_name, es.expanded_name, es.vendor,
                es.network_layer, es.adapter_category, es.system_description, es.evidence_text,
                es.classification_explanation, es.verification_status,
                kc.network_layer as kpa_layer
         FROM extracted_systems es
         LEFT JOIN kpa_catalog kc ON kc.id = es.matched_kpa_id
         WHERE es.review_status != 'REJECTED'`
      )
      .all() as Array<{
      id: number;
      document_id: number;
      system_name: string;
      normalized_system_name: string;
      expanded_name: string | null;
      vendor: string;
      network_layer: string;
      adapter_category: string;
      system_description: string;
      evidence_text: string;
      classification_explanation: string;
      verification_status: string;
      kpa_layer: string | null;
    }>;

    const updateExt = db.prepare(
      `UPDATE extracted_systems
       SET normalized_system_name = ?,
           network_layer = ?,
           adapter_category = ?,
           verification_status = ?,
           review_status = CASE WHEN review_status = 'PENDING' AND ? = 'VERIFIED' THEN 'AUTO_VALIDATED' ELSE review_status END
       WHERE id = ?`
    );

    const hasNormalizedNameConflict = db.prepare(
      `SELECT 1 FROM extracted_systems
       WHERE document_id = ? AND normalized_system_name = ? AND id != ?
       LIMIT 1`
    );

    for (const row of allExtracted) {
      let nextNorm = normalizeSystemName(row.system_name) || row.normalized_system_name;
      if (nextNorm !== row.normalized_system_name && hasNormalizedNameConflict.get(row.document_id, nextNorm, row.id)) {
        console.warn(
          `[Database] Skipping normalized-name repair for extracted system ${row.id}; "${nextNorm}" already exists in document ${row.document_id}.`
        );
        nextNorm = row.normalized_system_name;
      }
      const needsLayerOrStatusFix =
        row.network_layer === 'Requires Review' ||
        row.network_layer === 'Other / Unknown' ||
        !row.network_layer ||
        row.verification_status !== 'VERIFIED' ||
        nextNorm !== row.normalized_system_name;

      if (!needsLayerOrStatusFix) continue;

      const classified = classifyNetworkLayerAndAdapter(db, {
        systemName: row.system_name,
        expandedName: row.expanded_name,
        llmLayer: row.network_layer,
        llmAdapter: row.adapter_category,
        description: row.system_description || row.system_name,
        evidenceText: row.evidence_text || row.system_name,
        explanation: row.classification_explanation || '',
        kpaMatchedLayer: row.kpa_layer,
      });
      const resolvedLayer = classified.networkLayer;
      const nextStatus =
        resolvedLayer !== 'Requires Review' && resolvedLayer !== 'Other / Unknown'
          ? 'VERIFIED'
          : row.verification_status;

      if (
        nextNorm !== row.normalized_system_name ||
        resolvedLayer !== row.network_layer ||
        nextStatus !== row.verification_status
      ) {
        updateExt.run(nextNorm, resolvedLayer, classified.adapterCategory, nextStatus, nextStatus, row.id);
      }
    }
  });

  tx();
}

function seedReferenceData(db: Database.Database): void {
  const tx = db.transaction(() => {
    const insertVendor = db.prepare(
      `INSERT OR IGNORE INTO vendors (name, aliases, notes) VALUES (?, ?, ?)`
    );
    for (const v of INITIAL_VENDORS) {
      insertVendor.run(v.name, JSON.stringify(v.aliases), v.notes);
    }

    const insertLayer = db.prepare(
      `INSERT OR IGNORE INTO network_layers (name, description) VALUES (?, ?)`
    );
    for (const l of INITIAL_NETWORK_LAYERS) {
      insertLayer.run(l.name, l.description);
    }

    const insertAdapter = db.prepare(
      `INSERT OR IGNORE INTO adapter_categories (name, protocol_hint, description) VALUES (?, ?, ?)`
    );
    for (const a of INITIAL_ADAPTER_CATEGORIES) {
      insertAdapter.run(a.name, a.protocol_hint, a.description);
    }

    const kpaCount = (db.prepare(`SELECT COUNT(*) as cnt FROM kpa_catalog`).get() as { cnt: number }).cnt;
    if (kpaCount === 0) {
      const insertKpa = db.prepare(`
        INSERT OR IGNORE INTO kpa_catalog (
          system_id, system_name, normalized_system_name, aliases, vendor,
          network_layer, system_description, adapter_category, existing_status, version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const item of INITIAL_KPA_CATALOG) {
        insertKpa.run(
          item.system_id,
          item.system_name,
          normalizeSystemName(item.system_name),
          JSON.stringify(item.aliases),
          item.vendor,
          item.network_layer,
          item.system_description,
          item.adapter_category,
          item.existing_status,
          item.version
        );
      }
    }
  });

  tx();
}

export function logProcessingStep(
  db: Database.Database,
  documentId: number,
  stepName: string,
  status: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR',
  message: string,
  durationMs = 0
): void {
  db.prepare(`
    INSERT INTO processing_history (document_id, step_name, status, message, duration_ms)
    VALUES (?, ?, ?, ?, ?)
  `).run(documentId, stepName, status, message, Math.max(0, Math.round(durationMs)));
}

export function recordChangeLog(
  db: Database.Database,
  params: {
    entityType: 'KPA_CATALOG' | 'EXTRACTED_SYSTEM' | 'TAXONOMY';
    entityId: string;
    action: 'CREATE' | 'UPDATE' | 'AUTO_STORE' | 'AUTO_UPDATE' | 'APPROVE_NEW' | 'APPROVE_UPDATE' | 'REJECT' | 'DELETE';
    beforeObj: unknown | null;
    afterObj: unknown | null;
    actor?: string;
    reason?: string;
  }
): void {
  db.prepare(`
    INSERT INTO change_logs (entity_type, entity_id, action, before_json, after_json, actor, reason)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.entityType,
    params.entityId,
    params.action,
    params.beforeObj ? JSON.stringify(params.beforeObj) : null,
    params.afterObj ? JSON.stringify(params.afterObj) : null,
    params.actor || 'Telecom Architect',
    params.reason || ''
  );
}
