export type BackendContractType =
  | 'REAL_ESTATE_SALE'
  | 'MORTGAGE'
  | 'POWER_OF_ATTORNEY'
  | 'COMPANY_FORMATION'
  | 'OTHER';

export interface DocumentTemplateItem {
  id: string;
  contractType: BackendContractType;
  documentName: string;
  category: string;
  requiredFrom: 'CLIENT' | 'OFFICE';
  isMandatory: boolean;
}

export const DOCUMENT_TEMPLATES: DocumentTemplateItem[] = [
  // REAL_ESTATE_SALE
  {
    id: 'tpl-sale-1',
    contractType: 'REAL_ESTATE_SALE',
    documentName: 'National ID Cards (CIN) — Seller & Buyer',
    category: 'Identity',
    requiredFrom: 'CLIENT',
    isMandatory: true,
  },
  {
    id: 'tpl-sale-2',
    contractType: 'REAL_ESTATE_SALE',
    documentName: 'Certificat de Propriété (ANCFCC < 3 months)',
    category: 'Property & Registry',
    requiredFrom: 'OFFICE',
    isMandatory: true,
  },
  {
    id: 'tpl-sale-3',
    contractType: 'REAL_ESTATE_SALE',
    documentName: 'Attestation Fiscale (Quitus DGI & Taxe Habitation)',
    category: 'Tax & Fiscal',
    requiredFrom: 'CLIENT',
    isMandatory: true,
  },
  {
    id: 'tpl-sale-4',
    contractType: 'REAL_ESTATE_SALE',
    documentName: 'Note de Renseignements Urbanistiques / Plan Cadastral',
    category: 'Property & Registry',
    requiredFrom: 'OFFICE',
    isMandatory: true,
  },
  {
    id: 'tpl-sale-5',
    contractType: 'REAL_ESTATE_SALE',
    documentName: 'Mainlevée Hypothécaire (if encumbered)',
    category: 'Banking',
    requiredFrom: 'CLIENT',
    isMandatory: false,
  },

  // MORTGAGE
  {
    id: 'tpl-mort-1',
    contractType: 'MORTGAGE',
    documentName: 'Bank Loan Offer & Amortization Schedule',
    category: 'Banking',
    requiredFrom: 'CLIENT',
    isMandatory: true,
  },
  {
    id: 'tpl-mort-2',
    contractType: 'MORTGAGE',
    documentName: 'Borrower CIN & Marital Status Certificate',
    category: 'Identity',
    requiredFrom: 'CLIENT',
    isMandatory: true,
  },
  {
    id: 'tpl-mort-3',
    contractType: 'MORTGAGE',
    documentName: 'Certificat de Propriété (ANCFCC)',
    category: 'Property & Registry',
    requiredFrom: 'OFFICE',
    isMandatory: true,
  },
  {
    id: 'tpl-mort-4',
    contractType: 'MORTGAGE',
    documentName: 'Fire & Life Insurance Delegation',
    category: 'Banking',
    requiredFrom: 'CLIENT',
    isMandatory: true,
  },

  // COMPANY_FORMATION
  {
    id: 'tpl-comp-1',
    contractType: 'COMPANY_FORMATION',
    documentName: 'Certificat Négatif (OMPIC)',
    category: 'Corporate',
    requiredFrom: 'CLIENT',
    isMandatory: true,
  },
  {
    id: 'tpl-comp-2',
    contractType: 'COMPANY_FORMATION',
    documentName: 'CIN / Passports of Managing Partner & Shareholders',
    category: 'Identity',
    requiredFrom: 'CLIENT',
    isMandatory: true,
  },
  {
    id: 'tpl-comp-3',
    contractType: 'COMPANY_FORMATION',
    documentName: 'Bank Capital Deposit Certificate (Attestation de Blocage)',
    category: 'Banking',
    requiredFrom: 'CLIENT',
    isMandatory: true,
  },
  {
    id: 'tpl-comp-4',
    contractType: 'COMPANY_FORMATION',
    documentName: 'Commercial Lease or Domiciliation Contract',
    category: 'Corporate',
    requiredFrom: 'CLIENT',
    isMandatory: true,
  },
  {
    id: 'tpl-comp-5',
    contractType: 'COMPANY_FORMATION',
    documentName: 'Draft Articles of Association (Statuts)',
    category: 'Corporate',
    requiredFrom: 'OFFICE',
    isMandatory: true,
  },

  // POWER_OF_ATTORNEY
  {
    id: 'tpl-poa-1',
    contractType: 'POWER_OF_ATTORNEY',
    documentName: 'Principal CIN / Passport',
    category: 'Identity',
    requiredFrom: 'CLIENT',
    isMandatory: true,
  },
  {
    id: 'tpl-poa-2',
    contractType: 'POWER_OF_ATTORNEY',
    documentName: 'Agent (Mandataire) CIN Copy',
    category: 'Identity',
    requiredFrom: 'CLIENT',
    isMandatory: true,
  },
  {
    id: 'tpl-poa-3',
    contractType: 'POWER_OF_ATTORNEY',
    documentName: 'Supporting Title or Reference Document',
    category: 'Property & Registry',
    requiredFrom: 'CLIENT',
    isMandatory: false,
  },

  // OTHER
  {
    id: 'tpl-oth-1',
    contractType: 'OTHER',
    documentName: 'Client Identity Document (CIN / Passport)',
    category: 'Identity',
    requiredFrom: 'CLIENT',
    isMandatory: true,
  },
  {
    id: 'tpl-oth-2',
    contractType: 'OTHER',
    documentName: 'Supporting Legal Reference Document',
    category: 'Property & Registry',
    requiredFrom: 'CLIENT',
    isMandatory: true,
  },
];
