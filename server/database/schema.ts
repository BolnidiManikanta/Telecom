import Database from 'better-sqlite3';

/**
 * Creates all 9 required relational tables with foreign keys, uniqueness constraints,
 * and auditability. SQL syntax stays ANSI-compatible for straightforward migration
 * to PostgreSQL or MySQL when scaling beyond local SQLite.
 */
export function initializeSchema(db: Database.Database): void {
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    -- 1. documents
    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      file_type TEXT NOT NULL,
      file_size INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PROCESSING',
      page_or_sheet_count INTEGER NOT NULL DEFAULT 1,
      chunk_count INTEGER NOT NULL DEFAULT 0,
      systems_found INTEGER NOT NULL DEFAULT 0,
      ocr_used INTEGER NOT NULL DEFAULT 0,
      model_used TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
      error_message TEXT,
      uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
      processed_at TEXT
    );

    -- 2. vendors
    CREATE TABLE IF NOT EXISTS vendors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      aliases TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 3. network_layers
    CREATE TABLE IF NOT EXISTS network_layers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 4. adapter_categories
    CREATE TABLE IF NOT EXISTS adapter_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      protocol_hint TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 5. kpa_catalog (Master Reference Catalog)
    CREATE TABLE IF NOT EXISTS kpa_catalog (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      system_id TEXT NOT NULL UNIQUE,
      system_name TEXT NOT NULL,
      normalized_system_name TEXT NOT NULL UNIQUE,
      aliases TEXT NOT NULL DEFAULT '[]',
      vendor TEXT NOT NULL,
      network_layer TEXT NOT NULL,
      system_description TEXT NOT NULL DEFAULT '',
      adapter_category TEXT NOT NULL DEFAULT 'General Mediation Adapter',
      existing_status TEXT NOT NULL DEFAULT 'ACTIVE',
      version TEXT NOT NULL DEFAULT '1.0',
      last_updated TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 6. extracted_systems
    CREATE TABLE IF NOT EXISTS extracted_systems (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER NOT NULL,
      system_name TEXT NOT NULL,
      normalized_system_name TEXT NOT NULL,
      expanded_name TEXT,
      vendor TEXT NOT NULL DEFAULT 'Unknown',
      network_layer TEXT NOT NULL DEFAULT 'Requires Review',
      adapter_category TEXT NOT NULL DEFAULT 'General Mediation Adapter',
      system_description TEXT NOT NULL DEFAULT '',
      version_detected TEXT,
      source_location TEXT NOT NULL DEFAULT 'Document Body',
      evidence_text TEXT NOT NULL DEFAULT '',
      extraction_method TEXT NOT NULL DEFAULT 'Hybrid (Gemini + Rules)',
      confidence_score REAL NOT NULL DEFAULT 0.0,
      confidence_band TEXT NOT NULL DEFAULT 'Medium',
      kpa_status TEXT NOT NULL DEFAULT 'NEW',
      matched_kpa_id INTEGER,
      matched_kpa_system_id TEXT,
      match_confidence REAL NOT NULL DEFAULT 0.0,
      changed_attributes TEXT NOT NULL DEFAULT '[]',
      classification_explanation TEXT NOT NULL DEFAULT '',
      decision_reason TEXT NOT NULL DEFAULT '',
      review_status TEXT NOT NULL DEFAULT 'PENDING',
      verification_status TEXT NOT NULL DEFAULT 'UNVERIFIED',
      verification_notes TEXT NOT NULL DEFAULT '',
      revalidated_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
      FOREIGN KEY (matched_kpa_id) REFERENCES kpa_catalog(id) ON DELETE SET NULL,
      UNIQUE(document_id, normalized_system_name)
    );

    -- 7. processing_history
    CREATE TABLE IF NOT EXISTS processing_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER NOT NULL,
      step_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'INFO',
      message TEXT NOT NULL,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    -- 8. change_logs
    CREATE TABLE IF NOT EXISTS change_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      action TEXT NOT NULL,
      before_json TEXT,
      after_json TEXT,
      actor TEXT NOT NULL DEFAULT 'System',
      reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 9. review_queue
    CREATE TABLE IF NOT EXISTS review_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      extracted_system_id INTEGER NOT NULL UNIQUE,
      reason TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'MEDIUM',
      status TEXT NOT NULL DEFAULT 'OPEN',
      resolution_notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT,
      FOREIGN KEY (extracted_system_id) REFERENCES extracted_systems(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_extracted_doc ON extracted_systems(document_id);
    CREATE INDEX IF NOT EXISTS idx_extracted_kpa_status ON extracted_systems(kpa_status);
    CREATE INDEX IF NOT EXISTS idx_extracted_vendor ON extracted_systems(vendor);
    CREATE INDEX IF NOT EXISTS idx_extracted_layer ON extracted_systems(network_layer);
    CREATE INDEX IF NOT EXISTS idx_kpa_vendor ON kpa_catalog(vendor);
    CREATE INDEX IF NOT EXISTS idx_kpa_layer ON kpa_catalog(network_layer);
    CREATE INDEX IF NOT EXISTS idx_history_doc ON processing_history(document_id);
    CREATE INDEX IF NOT EXISTS idx_review_status ON review_queue(status);
  `);

  // Safe idempotent migration for pre-existing SQLite databases
  const existingCols = (
    db.prepare(`PRAGMA table_info(extracted_systems)`).all() as Array<{ name: string }>
  ).map((c) => c.name);

  if (!existingCols.includes('verification_status')) {
    db.exec(`ALTER TABLE extracted_systems ADD COLUMN verification_status TEXT NOT NULL DEFAULT 'UNVERIFIED'`);
  }
  if (!existingCols.includes('verification_notes')) {
    db.exec(`ALTER TABLE extracted_systems ADD COLUMN verification_notes TEXT NOT NULL DEFAULT ''`);
  }
  if (!existingCols.includes('revalidated_at')) {
    db.exec(`ALTER TABLE extracted_systems ADD COLUMN revalidated_at TEXT`);
  }
}
