-- ============================================================================
-- Étude Notariale (المناني لحسن — انزكان) — PostgreSQL DDL
-- Strictly synchronized with docs/schema.prisma
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ENUMS
CREATE TYPE user_role AS ENUM ('NOTARY', 'CLERC', 'ACCOUNTANT', 'ADMIN');
CREATE TYPE client_type AS ENUM ('INDIVIDUAL', 'COMPANY');
CREATE TYPE contract_type AS ENUM ('REAL_ESTATE_SALE', 'MORTGAGE', 'POWER_OF_ATTORNEY', 'COMPANY_FORMATION', 'OTHER');
CREATE TYPE dossier_status AS ENUM ('MISSING_DOCS', 'DRAFTING', 'READY_TO_SIGN', 'REGISTRATION', 'COMPLETED', 'ARCHIVED');
CREATE TYPE party_role AS ENUM ('SELLER', 'BUYER', 'BORROWER', 'LENDER', 'PROXY', 'PARTNER', 'OTHER');
CREATE TYPE document_status AS ENUM ('PENDING', 'UPLOADED', 'VERIFIED', 'REJECTED', 'EXPIRED');
CREATE TYPE institution_type AS ENUM ('ANCFCC', 'DGI_SIMPL', 'TGR', 'JUSTICE_COMPLIANCE', 'OTHER');
CREATE TYPE institutional_procedure_type AS ENUM (
  'CERTIFICAT_PROPRIETE',
  'PLAN_CADASTRAL',
  'REQUISITION_INSCRIPTION',
  'FISCAL_ATTESTATION_TH_TSC',
  'ENREGISTREMENT',
  'TGR_QUITTANCE',
  'JUSTICE_INSPECTION_CHECK',
  'OTHER'
);
CREATE TYPE filing_status AS ENUM ('PENDING_PREP', 'SUBMITTED', 'IN_PROCESSING', 'ACTION_REQUIRED', 'COMPLETED', 'REJECTED');
CREATE TYPE draft_language AS ENUM ('FR', 'AR');
CREATE TYPE approval_status AS ENUM ('DRAFT', 'PENDING_REVIEW', 'VALIDATED_BY_NOTARY', 'REJECTED');
CREATE TYPE ledger_category AS ENUM ('CLIENT_PROVISION', 'DISBURSEMENT_ANCFCC_DGI_TGR', 'OFFICE_HONORAIRES', 'OFFICE_EXPENSE');
CREATE TYPE entry_direction AS ENUM ('IN', 'OUT');
CREATE TYPE payment_method AS ENUM ('CASH', 'CHECK', 'BANK_TRANSFER', 'CARD_OR_ONLINE', 'OTHER');
CREATE TYPE entry_status AS ENUM ('RECORDED', 'RECONCILED', 'REVERSED');
CREATE TYPE appointment_status AS ENUM ('SCHEDULED', 'COMPLETED', 'CANCELLED', 'RESCHEDULED');
CREATE TYPE ai_scope AS ENUM ('INTERNAL_STAFF', 'CLIENT_PORTAL');

-- OFFICE SETTINGS & USERS
CREATE TABLE office_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  notary_name VARCHAR(160) NOT NULL DEFAULT 'المناني لحسن',
  city VARCHAR(120) NOT NULL DEFAULT 'انزكان',
  phone VARCHAR(40) NOT NULL DEFAULT '0666020217',
  maps_url TEXT NOT NULL DEFAULT 'https://maps.app.goo.gl/Hn9Zd4aydtBGcYjG9',
  address TEXT,
  working_hours VARCHAR(160),
  jurisdiction_note TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO office_settings (notary_name, city, phone, maps_url, working_hours, jurisdiction_note)
VALUES (
  'المناني لحسن',
  'انزكان',
  '0666020217',
  'https://maps.app.goo.gl/Hn9Zd4aydtBGcYjG9',
  'Lun–Ven 08:30–16:30 · Sam 09:00–12:30',
  'Ressort du Tribunal de Première Instance d’Inezgane & Conservation Foncière d’Inezgane–Ait Melloul'
);

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(160) NOT NULL,
  email VARCHAR(180) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role user_role NOT NULL DEFAULT 'CLERC',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

-- CLIENTS & DOSSIERS
CREATE TABLE clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_type client_type NOT NULL DEFAULT 'INDIVIDUAL',
  full_name VARCHAR(160) NOT NULL,
  cin_number VARCHAR(64) UNIQUE,
  rc_number VARCHAR(64),
  ice_number VARCHAR(32),
  phone VARCHAR(40),
  email VARCHAR(180),
  address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX idx_clients_full_name ON clients (full_name);
CREATE INDEX idx_clients_cin_number ON clients (cin_number);

CREATE TABLE dossiers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code VARCHAR(64) NOT NULL UNIQUE,
  title VARCHAR(200) NOT NULL,
  contract_type contract_type NOT NULL,
  status dossier_status NOT NULL DEFAULT 'MISSING_DOCS',
  titre_foncier_number VARCHAR(64),
  cadastre_jurisdiction VARCHAR(120),
  property_location TEXT,
  client_tracking_token UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  sla_due_at TIMESTAMPTZ,
  blocker_reason TEXT,
  internal_notes TEXT,
  assigned_clerc_id UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX idx_dossiers_reference ON dossiers (reference_code);
CREATE INDEX idx_dossiers_titre_foncier ON dossiers (titre_foncier_number);
CREATE INDEX idx_dossiers_status ON dossiers (status);

CREATE TABLE dossier_parties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id UUID NOT NULL REFERENCES dossiers(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id),
  role party_role NOT NULL,
  share_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (dossier_id, client_id, role)
);

-- SMART SCAN (OCR) & DOCUMENTS
CREATE TABLE document_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_type contract_type NOT NULL,
  document_name VARCHAR(200) NOT NULL,
  is_mandatory BOOLEAN NOT NULL DEFAULT TRUE,
  max_age_days INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE dossier_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id UUID NOT NULL REFERENCES dossiers(id) ON DELETE CASCADE,
  document_name VARCHAR(200) NOT NULL,
  status document_status NOT NULL DEFAULT 'PENDING',
  approval_status approval_status NOT NULL DEFAULT 'PENDING_REVIEW',
  file_url TEXT,
  file_hash VARCHAR(64),
  mime_type VARCHAR(100),
  issued_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  ocr_extracted_json JSONB,
  ocr_confidence DOUBLE PRECISION,
  ocr_verified_at TIMESTAMPTZ,
  rejection_reason TEXT,
  uploaded_by_id UUID REFERENCES users(id),
  verified_by_id UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX idx_dossier_documents_dossier ON dossier_documents (dossier_id);
CREATE INDEX idx_dossier_documents_expires ON dossier_documents (expires_at);

-- INSTITUTIONAL HUB (ANCFCC, DGI, TGR, JUSTICE)
CREATE TABLE institutional_filings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id UUID NOT NULL REFERENCES dossiers(id) ON DELETE CASCADE,
  institution institution_type NOT NULL,
  procedure_type institutional_procedure_type NOT NULL,
  external_reference VARCHAR(120),
  official_portal_url TEXT,
  submission_date TIMESTAMPTZ,
  issued_date TIMESTAMPTZ,
  expected_response_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  status filing_status NOT NULL DEFAULT 'PENDING_PREP',
  recency_warning_days INTEGER DEFAULT 30,
  notes TEXT,
  created_by_id UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_institutional_filings_dossier ON institutional_filings (dossier_id);
CREATE INDEX idx_institutional_filings_institution ON institutional_filings (institution);
CREATE INDEX idx_institutional_filings_status ON institutional_filings (status);

-- DEED DRAFTING
CREATE TABLE deed_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id UUID NOT NULL REFERENCES dossiers(id) ON DELETE CASCADE,
  title VARCHAR(240) NOT NULL,
  contract_type contract_type NOT NULL,
  language draft_language NOT NULL DEFAULT 'FR',
  approval_status approval_status NOT NULL DEFAULT 'DRAFT',
  current_version INTEGER NOT NULL DEFAULT 1,
  structured_clauses JSONB,
  rendered_content TEXT NOT NULL,
  validation_warnings JSONB,
  author_id UUID REFERENCES users(id),
  validator_id UUID REFERENCES users(id),
  validated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_deed_drafts_dossier ON deed_drafts (dossier_id);
CREATE INDEX idx_deed_drafts_approval ON deed_drafts (approval_status);

CREATE TABLE deed_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id UUID NOT NULL REFERENCES deed_drafts(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  approval_status approval_status NOT NULL,
  rendered_content TEXT NOT NULL,
  change_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (draft_id, version_number)
);

-- ACCOUNTING
CREATE TABLE accounting_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id UUID REFERENCES dossiers(id),
  category ledger_category NOT NULL,
  direction entry_direction NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'MAD',
  payment_method payment_method NOT NULL DEFAULT 'BANK_TRANSFER',
  reference_code VARCHAR(100),
  description TEXT NOT NULL,
  correction_reason TEXT,
  status entry_status NOT NULL DEFAULT 'RECORDED',
  entry_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reconciled_at TIMESTAMPTZ,
  reversal_of_entry_id UUID UNIQUE REFERENCES accounting_entries(id),
  created_by_id UUID REFERENCES users(id),
  approved_by_id UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_accounting_entries_dossier ON accounting_entries (dossier_id);
CREATE INDEX idx_accounting_entries_category ON accounting_entries (category);
CREATE INDEX idx_accounting_entries_date ON accounting_entries (entry_date);

-- APPOINTMENTS, TIMELINE, AI & AUDIT
CREATE TABLE appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id UUID REFERENCES dossiers(id),
  title VARCHAR(180) NOT NULL,
  scheduled_at TIMESTAMPTZ NOT NULL,
  status appointment_status NOT NULL DEFAULT 'SCHEDULED',
  notes TEXT,
  created_by_id UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_appointments_scheduled ON appointments (scheduled_at);

CREATE TABLE dossier_timeline (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id UUID NOT NULL REFERENCES dossiers(id) ON DELETE CASCADE,
  stage_label VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  visible_to_client BOOLEAN NOT NULL DEFAULT FALSE,
  created_by_id UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_dossier_timeline_dossier ON dossier_timeline (dossier_id);

CREATE TABLE ai_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope ai_scope NOT NULL DEFAULT 'INTERNAL_STAFF',
  title VARCHAR(200),
  user_id UUID REFERENCES users(id),
  client_id UUID REFERENCES clients(id),
  dossier_id UUID REFERENCES dossiers(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_ai_conversations_dossier ON ai_conversations (dossier_id);

CREATE TABLE ai_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  sender_role VARCHAR(20) NOT NULL,
  content TEXT NOT NULL,
  citations_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_ai_messages_conversation ON ai_messages (conversation_id);

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id),
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id VARCHAR(128) NOT NULL,
  metadata JSONB,
  ip_address VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_audit_logs_entity ON audit_logs (entity_type, entity_id);
CREATE INDEX idx_audit_logs_created_at ON audit_logs (created_at);
