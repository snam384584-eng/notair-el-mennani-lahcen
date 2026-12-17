import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calculator,
  Download,
  FileSpreadsheet,
  Landmark,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Search,
  Wallet,
  X,
} from 'lucide-react';
import { computeLedgerSummary } from '../data/mockDossiers';
import { useI18n } from '../i18n/I18nContext';
import { sanitizeCsvCell } from '../lib/csv';
import {
  Dossier,
  ElectronicSignatureRecord,
  FinancialEntry,
  OfficeOperatingEntry,
  OfficeSettings,
  OfficialStampRecord,
  PaymentMethod,
} from '../types/notary';
import { OfficialStampVisual, SignatureAndStampTools } from './SignatureAndStampTools';

interface AccountingViewProps {
  dossiers: Dossier[];
  operatingEntries: OfficeOperatingEntry[];
  officeSettings: OfficeSettings;
  canEditFinancial: boolean;
  addFormTrigger?: number;
  onSelectDossier: (dossierId: string) => void;
  onAddDossierLedgerEntry: (dossierId: string, entry: FinancialEntry) => void;
  onAddOperatingEntry: (entry: OfficeOperatingEntry) => void;
  onReverseDossierLedgerEntry?: (dossierId: string, entryId: string, reason: string) => void;
  onReverseOperatingEntry?: (entryId: string, reason: string) => void;
}

type AccountingTab = 'client-funds' | 'office-operating' | 'reconciliation' | 'fiscal-helper';

interface VoucherPreview {
  receiptNumber: string;
  date: string;
  fundScopeLabel: string;
  dossierId?: string;
  label: string;
  category: string;
  paymentMethod: string;
  amountMad: number;
  reference: string;
  status: string;
}

export function AccountingView({
  dossiers,
  operatingEntries,
  officeSettings,
  canEditFinancial,
  addFormTrigger = 0,
  onSelectDossier,
  onAddDossierLedgerEntry,
  onAddOperatingEntry,
  onReverseDossierLedgerEntry,
  onReverseOperatingEntry,
}: AccountingViewProps) {
  const {
    t,
    formatMad,
    formatDate,
    translatePaymentMethod,
    translateFinancialStatus,
    translateFinancialCategory,
  } = useI18n();

  const [activeTab, setActiveTab] = useState<AccountingTab>('client-funds');
  const [searchQuery, setSearchQuery] = useState('');
  const [methodFilter, setMethodFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [voucher, setVoucher] = useState<VoucherPreview | null>(null);
  const [voucherSignatures, setVoucherSignatures] = useState<ElectronicSignatureRecord[]>([]);
  const [voucherStamps, setVoucherStamps] = useState<OfficialStampRecord[]>([]);
  const [showVoucherSignTools, setShowVoucherSignTools] = useState(false);

  const openVoucherPreview = (nextVoucher: VoucherPreview) => {
    setVoucher(nextVoucher);
    setVoucherSignatures([]);
    setVoucherStamps([]);
    setShowVoucherSignTools(false);
  };
  const [reversalTarget, setReversalTarget] = useState<{
    scope: 'client' | 'office';
    dossierId?: string;
    entryId: string;
    label: string;
    reference: string;
    amountMad: number;
  } | null>(null);
  const [reversalReason, setReversalReason] = useState('');

  // Add Entry Form state
  const [showAddForm, setShowAddForm] = useState(false);

  useEffect(() => {
    if (addFormTrigger > 0 && canEditFinancial) {
      setShowAddForm(true);
    }
  }, [addFormTrigger, canEditFinancial]);
  const [entryMode, setEntryMode] = useState<'client' | 'office'>('client');
  const [targetDossierId, setTargetDossierId] = useState(dossiers[0]?.id || '');
  const [label, setLabel] = useState('');
  const [clientCategory, setClientCategory] =
    useState<FinancialEntry['category']>('Client Deposit');
  const [officeCategory, setOfficeCategory] =
    useState<OfficeOperatingEntry['category']>('Honoraires Notariaux');
  const [officeType, setOfficeType] = useState<'revenue' | 'expense'>('revenue');
  const [amountMad, setAmountMad] = useState('');
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>('Virement Bancaire');
  const [reference, setReference] = useState('');
  const [taxNote, setTaxNote] = useState('');

  // Strict Separation of Funds:
  // 1) Client Funds = Client Deposit + Registration Duty (DGI) + Land Registry (ANCFCC) + Stamp & Timber
  const clientFundRows = useMemo(() => {
    const rows: Array<{
      dossierId: string;
      dossierTitle: string;
      entry: FinancialEntry;
      paymentMethod: PaymentMethod;
    }> = [];
    for (const d of dossiers) {
      for (const entry of d.ledger) {
        if (entry.category !== 'Notary Fees (Honoraires)') {
          rows.push({
            dossierId: d.id,
            dossierTitle: d.title,
            entry,
            paymentMethod:
              entry.paymentMethod ||
              (entry.reference.startsWith('ESP')
                ? 'Espèces'
                : entry.reference.startsWith('CHQ')
                ? 'Chèque Certifié'
                : 'Virement Bancaire'),
          });
        }
      }
    }
    return rows;
  }, [dossiers]);

  const activeClientFundRows = clientFundRows.filter(
    (r) => r.entry.status !== 'Reversed' && !r.entry.reversalOfEntryId
  );

  const totalClientDeposits = activeClientFundRows
    .filter((r) => r.entry.type === 'credit')
    .reduce((acc, r) => acc + r.entry.amountMad, 0);

  const totalClientDisbursements = activeClientFundRows
    .filter((r) => r.entry.type === 'debit')
    .reduce((acc, r) => acc + r.entry.amountMad, 0);

  const netClientEscrowBalance = totalClientDeposits - totalClientDisbursements;

  // 2) Office Fees & Operating Expenses
  const activeOperatingEntries = operatingEntries.filter(
    (e) => e.status !== 'Reversed' && !e.reversalOfEntryId
  );
  const officeRevenue = activeOperatingEntries
    .filter((e) => e.type === 'revenue')
    .reduce((acc, e) => acc + e.amountMad, 0);
  const officeExpenses = activeOperatingEntries
    .filter((e) => e.type === 'expense')
    .reduce((acc, e) => acc + e.amountMad, 0);
  const officeNetResult = officeRevenue - officeExpenses;

  const tvaCollected = activeOperatingEntries
    .filter((e) => e.type === 'revenue')
    .reduce((acc, e) => acc + e.tvaAmountMad, 0);
  const tvaDeductible = activeOperatingEntries
    .filter((e) => e.type === 'expense')
    .reduce((acc, e) => acc + e.tvaAmountMad, 0);

  const q = searchQuery.trim().toLowerCase();

  const filteredClientRows = clientFundRows.filter((row) => {
    const matchesSearch =
      !q ||
      row.dossierId.toLowerCase().includes(q) ||
      row.entry.label.toLowerCase().includes(q) ||
      row.entry.reference.toLowerCase().includes(q);
    const matchesMethod =
      methodFilter === 'All' || row.paymentMethod === methodFilter;
    const matchesStatus =
      statusFilter === 'All' || row.entry.status === statusFilter;
    return matchesSearch && matchesMethod && matchesStatus;
  });

  const filteredOfficeRows = operatingEntries.filter((row) => {
    const matchesSearch =
      !q ||
      row.label.toLowerCase().includes(q) ||
      row.invoiceRef.toLowerCase().includes(q) ||
      (row.dossierId || '').toLowerCase().includes(q);
    const matchesMethod =
      methodFilter === 'All' || row.paymentMethod === methodFilter;
    const matchesStatus = statusFilter === 'All' || row.status === statusFilter;
    return matchesSearch && matchesMethod && matchesStatus;
  });

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    const numeric = Number(amountMad);
    if (!canEditFinancial || !label.trim() || !numeric || numeric <= 0) return;

    const seq = Math.floor(1000 + Math.random() * 8999);
    const todayDate = new Date().toISOString().slice(0, 10);
    if (entryMode === 'client') {
      const targetId = targetDossierId || dossiers[0]?.id;
      if (!targetId) return;
      onAddDossierLedgerEntry(targetId, {
        id: `led-${Date.now()}`,
        date: todayDate,
        label: label.trim(),
        category: clientCategory,
        type: clientCategory === 'Client Deposit' ? 'credit' : 'debit',
        amountMad: numeric,
        reference: reference.trim() || `VIR-${seq}`,
        status: clientCategory === 'Client Deposit' ? 'Settled' : 'Pending',
        fundScope: 'CLIENT_FUNDS',
        paymentMethod,
        receiptNumber: `REC-CL-${seq}`,
      });
    } else {
      const tvaRate =
        officeCategory === 'Honoraires Notariaux'
          ? 0.1
          : officeCategory === 'Fournitures & Télécoms'
          ? 0.2
          : 0;
      const tvaAmountMad = Number(((numeric * tvaRate) / (1 + tvaRate)).toFixed(2));
      onAddOperatingEntry({
        id: `op-${Date.now()}`,
        date: todayDate,
        dossierId: targetDossierId || undefined,
        label: label.trim(),
        category: officeCategory,
        type: officeType,
        amountMad: numeric,
        tvaAmountMad,
        paymentMethod,
        invoiceRef: reference.trim() || `FAC-2026-${seq}`,
        status: 'Settled',
        taxNote: taxNote.trim() || undefined,
      });
    }

    setLabel('');
    setAmountMad('');
    setReference('');
    setTaxNote('');
    setShowAddForm(false);
  };

  const handleConfirmReversal = (e: FormEvent) => {
    e.preventDefault();
    if (!canEditFinancial || !reversalTarget || !reversalReason.trim()) return;
    if (reversalTarget.scope === 'client' && reversalTarget.dossierId) {
      onReverseDossierLedgerEntry?.(
        reversalTarget.dossierId,
        reversalTarget.entryId,
        reversalReason.trim()
      );
    } else if (reversalTarget.scope === 'office') {
      onReverseOperatingEntry?.(reversalTarget.entryId, reversalReason.trim());
    }
    setReversalTarget(null);
    setReversalReason('');
  };

  const handleExportFiduciaireCsv = () => {
    const headerBlock = [
      sanitizeCsvCell(`${t('meta.brandTitle')} — ${officeSettings.notaryName}`),
      [
        sanitizeCsvCell(officeSettings.city),
        sanitizeCsvCell(`${t('common.phonePrefix')} ${officeSettings.phone}`),
      ].join(','),
      sanitizeCsvCell(t('accounting.title')),
      '',
    ];
    const cols = [
      t('accounting.dossierTab.colDate'),
      t('accounting.voucherAccountLabel'),
      t('accounting.colDossier'),
      t('accounting.dossierTab.colRef'),
      t('accounting.colDescription'),
      t('accounting.colCategory'),
      t('accounting.colMethod'),
      t('accounting.colAmountTtc'),
      t('accounting.colTva'),
      t('accounting.dossierTab.colStatus'),
    ].map((c) => sanitizeCsvCell(c));

    const clientCsvRows = clientFundRows.map((r) => [
      sanitizeCsvCell(r.entry.date),
      sanitizeCsvCell(t('accounting.clientScopeLabel')),
      sanitizeCsvCell(r.dossierId),
      sanitizeCsvCell(r.entry.reference),
      sanitizeCsvCell(r.entry.label),
      sanitizeCsvCell(translateFinancialCategory(r.entry.category)),
      sanitizeCsvCell(translatePaymentMethod(r.paymentMethod)),
      sanitizeCsvCell(
        r.entry.type === 'credit' ? r.entry.amountMad : -r.entry.amountMad
      ),
      '0.00',
      sanitizeCsvCell(translateFinancialStatus(r.entry.status)),
    ]);

    const officeCsvRows = operatingEntries.map((o) => [
      sanitizeCsvCell(o.date),
      sanitizeCsvCell(t('accounting.officeScopeLabel')),
      sanitizeCsvCell(o.dossierId || 'CABINET'),
      sanitizeCsvCell(o.invoiceRef),
      sanitizeCsvCell(o.label),
      sanitizeCsvCell(translateFinancialCategory(o.category)),
      sanitizeCsvCell(translatePaymentMethod(o.paymentMethod)),
      sanitizeCsvCell(o.type === 'revenue' ? o.amountMad : -o.amountMad),
      sanitizeCsvCell(o.tvaAmountMad),
      sanitizeCsvCell(translateFinancialStatus(o.status)),
    ]);

    const csv =
      '\uFEFF' +
      [
        ...headerBlock,
        cols.join(','),
        ...clientCsvRows.map((r) => r.join(',')),
        ...officeCsvRows.map((r) => r.join(',')),
      ].join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Comptabilite_Fiduciaire_${officeSettings.city}_2026.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    setExportNotice(t('accounting.exportNotice'));
    setTimeout(() => setExportNotice(null), 3500);
  };

  return (
    <div className="space-y-6">
      {/* Header & Exports */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#475569]">
            {t('common.officeIdentityLine', {
              notaryName: officeSettings.notaryName,
              city: officeSettings.city,
            })}{' '}
            · {t('common.phonePrefix')}{' '}
            <span dir="ltr" className="font-mono-tabular inline-block">
              {officeSettings.phone}
            </span>
          </p>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A] mt-0.5">
            {t('accounting.title')}
          </h1>
          <p className="text-sm text-[#475569] mt-0.5">
            {t('accounting.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 no-print shrink-0">
          <button
            onClick={() => window.print()}
            className="h-9 px-3 bg-white border border-slate-200 hover:border-[#0F172A] text-xs font-medium text-[#0F172A] rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{t('common.printPdf')}</span>
          </button>
          <button
            onClick={handleExportFiduciaireCsv}
            className="h-9 px-3 bg-white border border-slate-200 hover:border-[#0F172A] text-xs font-medium text-[#0F172A] rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{t('accounting.exportFiduciaire')}</span>
          </button>
          {canEditFinancial && (
            <button
              onClick={() => setShowAddForm((prev) => !prev)}
              className="h-9 px-3.5 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-amber-400" />
              <span>{t('accounting.recordEntry')}</span>
            </button>
          )}
        </div>
      </div>

      {exportNotice && (
        <div className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-medium text-emerald-800 flex items-center gap-2">
          <Download className="w-4 h-4 shrink-0" />
          <span>{exportNotice}</span>
        </div>
      )}

      {/* Dual-Account KPI Strip: Strict Separation */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#475569]">
            <span>{t('accounting.kpiProvisions')}</span>
            <Wallet className="w-4 h-4 text-emerald-700" />
          </div>
          <p className="text-2xl font-semibold text-emerald-700 font-mono-tabular mt-3">
            <span dir="ltr" className="inline-block">
              {formatMad(totalClientDeposits)}
            </span>
          </p>
          <p className="text-xs text-[#475569] mt-1">
            {t('accounting.kpiProvisionsSub')}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#475569]">
            <span>{t('accounting.kpiEscrowNet')}</span>
            <Landmark className="w-4 h-4 text-[#0F172A]" />
          </div>
          <p
            className={`text-2xl font-semibold font-mono-tabular mt-3 ${
              netClientEscrowBalance >= 0 ? 'text-[#0F172A]' : 'text-[#B45309]'
            }`}
          >
            <span dir="ltr" className="inline-block">
              {formatMad(netClientEscrowBalance)}
            </span>
          </p>
          <p className="text-xs text-[#475569] mt-1">
            {t('accounting.kpiDisbursedPrefix')}{' '}
            <span dir="ltr" className="font-mono-tabular inline-block">
              {formatMad(totalClientDisbursements)}
            </span>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#475569]">
            <span>{t('accounting.kpiOfficeRevenue')}</span>
            <Building2 className="w-4 h-4 text-[#B45309]" />
          </div>
          <p className="text-2xl font-semibold text-[#0F172A] font-mono-tabular mt-3">
            <span dir="ltr" className="inline-block">
              {formatMad(officeRevenue)}
            </span>
          </p>
          <p className="text-xs text-[#475569] mt-1">
            {t('accounting.kpiOperatingExpensesPrefix')}{' '}
            <span dir="ltr" className="font-mono-tabular inline-block">
              {formatMad(officeExpenses)}
            </span>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#475569]">
            <span>{t('accounting.kpiCabinetNet')}</span>
            <Calculator className="w-4 h-4 text-slate-500" />
          </div>
          <p className="text-2xl font-semibold text-[#0F172A] font-mono-tabular mt-3">
            <span dir="ltr" className="inline-block">
              {formatMad(officeNetResult)}
            </span>
          </p>
          <p className="text-xs text-[#475569] mt-1">
            {t('accounting.kpiNetTvaPrefix')}{' '}
            <span dir="ltr" className="font-mono-tabular inline-block">
              {formatMad(Math.max(0, tvaCollected - tvaDeductible))}
            </span>
          </p>
        </div>
      </div>

      {/* Add Entry Form */}
      {showAddForm && canEditFinancial && (
        <form
          onSubmit={handleAddSubmit}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 no-print"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <h2 className="text-sm font-semibold text-[#0F172A]">
              {t('accounting.formTitle')}
            </h2>
            <div className="flex items-center gap-1 p-1 bg-[#F8FAFC] border border-slate-200 rounded-lg">
              <button
                type="button"
                onClick={() => setEntryMode('client')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  entryMode === 'client'
                    ? 'bg-[#0F172A] text-white'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {t('accounting.modeClient')}
              </button>
              <button
                type="button"
                onClick={() => setEntryMode('office')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  entryMode === 'office'
                    ? 'bg-[#0F172A] text-white'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {t('accounting.modeOffice')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                {entryMode === 'client'
                  ? t('accounting.dossierRequired')
                  : t('accounting.dossierOptional')}
              </label>
              <select
                value={targetDossierId}
                onChange={(e) => setTargetDossierId(e.target.value)}
                className="w-full h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-lg"
              >
                {entryMode === 'office' && (
                  <option value="">{t('accounting.generalOfficeOption')}</option>
                )}
                {dossiers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.id} — {d.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                {t('accounting.categoryLabel')}
              </label>
              {entryMode === 'client' ? (
                <select
                  value={clientCategory}
                  onChange={(e) =>
                    setClientCategory(e.target.value as FinancialEntry['category'])
                  }
                  className="w-full h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-lg"
                >
                  <option value="Client Deposit">{translateFinancialCategory('Client Deposit')}</option>
                  <option value="Registration Duty (DGI)">{translateFinancialCategory('Registration Duty (DGI)')}</option>
                  <option value="Land Registry (ANCFCC)">{translateFinancialCategory('Land Registry (ANCFCC)')}</option>
                  <option value="TGR / Paiements Tiers">{translateFinancialCategory('TGR / Paiements Tiers')}</option>
                  <option value="Stamp & Timber">{translateFinancialCategory('Stamp & Timber')}</option>
                </select>
              ) : (
                <select
                  value={officeCategory}
                  onChange={(e) => {
                    const cat = e.target.value as OfficeOperatingEntry['category'];
                    setOfficeCategory(cat);
                    setOfficeType(cat === 'Honoraires Notariaux' ? 'revenue' : 'expense');
                  }}
                  className="w-full h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-lg"
                >
                  <option value="Honoraires Notariaux">{translateFinancialCategory('Honoraires Notariaux')}</option>
                  <option value="Loyer & Charges Étude">{translateFinancialCategory('Loyer & Charges Étude')}</option>
                  <option value="Fournitures & Télécoms">{translateFinancialCategory('Fournitures & Télécoms')}</option>
                  <option value="Salaires & CNSS">{translateFinancialCategory('Salaires & CNSS')}</option>
                  <option value="TVA & Impôts Cabinet">{translateFinancialCategory('TVA & Impôts Cabinet')}</option>
                </select>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                {t('accounting.paymentMethodLabel')}
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-lg"
              >
                <option value="Virement Bancaire">{translatePaymentMethod('Virement Bancaire')}</option>
                <option value="Chèque Certifié">{translatePaymentMethod('Chèque Certifié')}</option>
                <option value="Espèces">{translatePaymentMethod('Espèces')}</option>
                <option value="Carte / En ligne">{translatePaymentMethod('Carte / En ligne')}</option>
                <option value="Prélèvement">{translatePaymentMethod('Prélèvement')}</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                {t('accounting.amountMadLabel')}
              </label>
              <input
                type="number"
                required
                min="1"
                dir="ltr"
                value={amountMad}
                onChange={(e) => setAmountMad(e.target.value)}
                placeholder="25000"
                className="w-full h-9 px-3 text-xs font-mono-tabular bg-white border border-slate-200 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                {t('accounting.descriptionLabel')}
              </label>
              <input
                type="text"
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={t('accounting.descriptionPlaceholder')}
                className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                {t('accounting.receiptRefLabel')}
              </label>
              <input
                type="text"
                dir="ltr"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="VIR-2026-091"
                className="w-full h-9 px-3 text-xs font-mono-tabular bg-white border border-slate-200 rounded-lg"
              />
            </div>

            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="h-9 px-3 text-xs font-medium text-[#475569] border border-slate-200 rounded-lg"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                className="flex-1 h-9 px-4 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                {t('accounting.saveEntry')}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Segmented Accounting Workspace Tabs & Filters */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F8FAFC] border border-slate-200 rounded-lg">
            {[
              { id: 'client-funds', label: t('accounting.tabs.clientFunds') },
              { id: 'office-operating', label: t('accounting.tabs.officeOperating') },
              { id: 'reconciliation', label: t('accounting.tabs.reconciliation') },
              { id: 'fiscal-helper', label: t('accounting.tabs.fiscalHelper') },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as AccountingTab)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-[#0F172A] text-white'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {(activeTab === 'client-funds' || activeTab === 'office-operating') && (
            <div className="flex flex-wrap items-center gap-2 no-print">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('accounting.filterPlaceholder')}
                  className="h-8 ps-8 pe-3 text-xs bg-[#F8FAFC] border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
                />
              </div>

              <select
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value)}
                aria-label={t('accounting.paymentMethodLabel')}
                className="h-8 px-2.5 text-xs bg-[#F8FAFC] border border-slate-200 rounded-lg"
              >
                <option value="All">{t('accounting.allMethods')}</option>
                <option value="Virement Bancaire">{translatePaymentMethod('Virement Bancaire')}</option>
                <option value="Chèque Certifié">{translatePaymentMethod('Chèque Certifié')}</option>
                <option value="Espèces">{translatePaymentMethod('Espèces')}</option>
                <option value="Carte / En ligne">{translatePaymentMethod('Carte / En ligne')}</option>
                <option value="Prélèvement">{translatePaymentMethod('Prélèvement')}</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label={t('accounting.allStatuses')}
                className="h-8 px-2.5 text-xs bg-[#F8FAFC] border border-slate-200 rounded-lg"
              >
                <option value="All">{t('accounting.allStatuses')}</option>
                <option value="Settled">{translateFinancialStatus('Settled')}</option>
                <option value="Pending">{translateFinancialStatus('Pending')}</option>
                <option value="Scheduled">{translateFinancialStatus('Scheduled')}</option>
                <option value="Reversed">{translateFinancialStatus('Reversed')}</option>
              </select>
            </div>
          )}
        </div>

        {/* Tab 1: Client Funds & Escrow */}
        {activeTab === 'client-funds' && (
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                  <th className="py-2.5 px-5 text-start">{t('accounting.colDateRef')}</th>
                  <th className="py-2.5 px-4 text-start">{t('accounting.colDossier')}</th>
                  <th className="py-2.5 px-4 text-start">{t('accounting.colDescription')}</th>
                  <th className="py-2.5 px-4 text-start">{t('accounting.colMethod')}</th>
                  <th className="py-2.5 px-4 text-end">{t('accounting.colProvisionPlus')}</th>
                  <th className="py-2.5 px-4 text-end">{t('accounting.colDeboursMinus')}</th>
                  <th className="py-2.5 px-5 text-end">{t('accounting.colVoucher')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredClientRows.map((row) => (
                  <tr key={`${row.dossierId}-${row.entry.id}`} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 px-5 font-mono-tabular whitespace-nowrap">
                      <p className="text-[#0F172A] font-medium">
                        <span dir="ltr" className="inline-block">
                          {formatDate(row.entry.date)}
                        </span>
                      </p>
                      <p className="text-[11px] text-[#475569]">
                        <span dir="ltr" className="inline-block">
                          {row.entry.reference}
                        </span>
                      </p>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <button
                        onClick={() => onSelectDossier(row.dossierId)}
                        className="font-mono-tabular font-semibold text-[#0F172A] hover:text-[#B45309] cursor-pointer"
                      >
                        <span dir="ltr" className="inline-block">{row.dossierId}</span>
                      </button>
                    </td>
                    <td className="py-3 px-4">
                      <p
                        className={`font-medium ${
                          row.entry.status === 'Reversed'
                            ? 'line-through text-slate-400'
                            : 'text-[#0F172A]'
                        }`}
                      >
                        {row.entry.label}
                      </p>
                      <p className="text-[11px] text-[#475569]">
                        {translateFinancialCategory(row.entry.category)} ·{' '}
                        <span
                          className={
                            row.entry.status === 'Reversed'
                              ? 'text-red-700 font-semibold'
                              : row.entry.reversalOfEntryId
                              ? 'text-[#B45309] font-semibold'
                              : ''
                          }
                        >
                          {row.entry.reversalOfEntryId
                            ? t('accounting.reversalBadge')
                            : translateFinancialStatus(row.entry.status)}
                        </span>
                        {row.entry.correctionReason ? ` · ${row.entry.correctionReason}` : ''}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-[#475569] whitespace-nowrap">
                      {translatePaymentMethod(row.paymentMethod)}
                    </td>
                    <td className="py-3 px-4 text-end font-mono-tabular font-semibold text-emerald-700 whitespace-nowrap">
                      <span dir="ltr" className="inline-block">
                        {row.entry.type === 'credit' ? formatMad(row.entry.amountMad) : '—'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-end font-mono-tabular font-medium text-[#0F172A] whitespace-nowrap">
                      <span dir="ltr" className="inline-block">
                        {row.entry.type === 'debit' ? formatMad(row.entry.amountMad) : '—'}
                      </span>
                    </td>
                    <td className="py-3 px-5 text-end whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {canEditFinancial &&
                          onReverseDossierLedgerEntry &&
                          row.entry.status !== 'Reversed' &&
                          !row.entry.reversalOfEntryId && (
                            <button
                              type="button"
                              onClick={() => {
                                setReversalReason('');
                                setReversalTarget({
                                  scope: 'client',
                                  dossierId: row.dossierId,
                                  entryId: row.entry.id,
                                  label: row.entry.label,
                                  reference: row.entry.reference,
                                  amountMad: row.entry.amountMad,
                                });
                              }}
                              className="px-2 py-1 text-[11px] font-medium text-[#B45309] border border-amber-200 bg-amber-50/70 rounded-md hover:border-[#B45309] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>{t('accounting.reverseBtn')}</span>
                            </button>
                          )}
                        <button
                          onClick={() =>
                            openVoucherPreview({
                              receiptNumber:
                                row.entry.receiptNumber || `REC-${row.entry.reference}`,
                              date: row.entry.date,
                              fundScopeLabel: t('accounting.clientScopeLabel'),
                              dossierId: row.dossierId,
                              label: row.entry.label,
                              category: translateFinancialCategory(row.entry.category),
                              paymentMethod: translatePaymentMethod(row.paymentMethod),
                              amountMad: row.entry.amountMad,
                              reference: row.entry.reference,
                              status: translateFinancialStatus(row.entry.status),
                            })
                          }
                          className="px-2.5 py-1 text-[11px] font-medium text-[#0F172A] border border-slate-200 rounded-md hover:border-[#0F172A] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Receipt className="w-3 h-3" />
                          <span>{t('accounting.receiptBtn')}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 2: Office Fees & Operating Expenses */}
        {activeTab === 'office-operating' && (
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                  <th className="py-2.5 px-5 text-start">{t('accounting.colDateInvoice')}</th>
                  <th className="py-2.5 px-4 text-start">{t('accounting.colCategory')}</th>
                  <th className="py-2.5 px-4 text-start">{t('accounting.colDescription')}</th>
                  <th className="py-2.5 px-4 text-start">{t('accounting.colMethod')}</th>
                  <th className="py-2.5 px-4 text-end">{t('accounting.colTva')}</th>
                  <th className="py-2.5 px-4 text-end">{t('accounting.colAmountTtc')}</th>
                  <th className="py-2.5 px-5 text-end">{t('accounting.colVoucher')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredOfficeRows.map((op) => (
                  <tr key={op.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 px-5 font-mono-tabular whitespace-nowrap">
                      <p className="text-[#0F172A] font-medium">
                        <span dir="ltr" className="inline-block">
                          {formatDate(op.date)}
                        </span>
                      </p>
                      <p className="text-[11px] text-[#475569]">
                        <span dir="ltr" className="inline-block">
                          {op.invoiceRef}
                        </span>
                      </p>
                    </td>
                    <td className="py-3 px-4 font-medium text-[#0F172A] whitespace-nowrap">
                      {translateFinancialCategory(op.category)}
                    </td>
                    <td className="py-3 px-4">
                      <p
                        className={`font-medium ${
                          op.status === 'Reversed'
                            ? 'line-through text-slate-400'
                            : 'text-[#0F172A]'
                        }`}
                      >
                        {op.label}
                      </p>
                      <p className="text-[11px] text-[#475569] mt-0.5">
                        <span
                          className={
                            op.status === 'Reversed'
                              ? 'text-red-700 font-semibold'
                              : op.reversalOfEntryId
                              ? 'text-[#B45309] font-semibold'
                              : ''
                          }
                        >
                          {op.reversalOfEntryId
                            ? t('accounting.reversalBadge')
                            : translateFinancialStatus(op.status)}
                        </span>
                        {op.correctionReason
                          ? ` · ${op.correctionReason}`
                          : op.taxNote
                          ? ` · ${op.taxNote}`
                          : ''}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-[#475569] whitespace-nowrap">
                      {translatePaymentMethod(op.paymentMethod)}
                    </td>
                    <td className="py-3 px-4 text-end font-mono-tabular text-[#475569] whitespace-nowrap">
                      <span dir="ltr" className="inline-block">
                        {formatMad(op.tvaAmountMad)}
                      </span>
                    </td>
                    <td
                      className={`py-3 px-4 text-end font-mono-tabular font-semibold whitespace-nowrap ${
                        op.type === 'revenue' ? 'text-emerald-700' : 'text-[#0F172A]'
                      }`}
                    >
                      <span dir="ltr" className="inline-block">
                        {op.type === 'revenue' ? '+' : '-'} {formatMad(op.amountMad)}
                      </span>
                    </td>
                    <td className="py-3 px-5 text-end whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {canEditFinancial &&
                          onReverseOperatingEntry &&
                          op.status !== 'Reversed' &&
                          !op.reversalOfEntryId && (
                            <button
                              type="button"
                              onClick={() => {
                                setReversalReason('');
                                setReversalTarget({
                                  scope: 'office',
                                  dossierId: op.dossierId,
                                  entryId: op.id,
                                  label: op.label,
                                  reference: op.invoiceRef,
                                  amountMad: op.amountMad,
                                });
                              }}
                              className="px-2 py-1 text-[11px] font-medium text-[#B45309] border border-amber-200 bg-amber-50/70 rounded-md hover:border-[#B45309] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>{t('accounting.reverseBtn')}</span>
                            </button>
                          )}
                        <button
                          onClick={() =>
                            openVoucherPreview({
                              receiptNumber: op.invoiceRef,
                              date: op.date,
                              fundScopeLabel: t('accounting.officeScopeLabel'),
                              dossierId: op.dossierId,
                              label: op.label,
                              category: translateFinancialCategory(op.category),
                              paymentMethod: translatePaymentMethod(op.paymentMethod),
                              amountMad: op.amountMad,
                              reference: op.invoiceRef,
                              status: translateFinancialStatus(op.status),
                            })
                          }
                          className="px-2.5 py-1 text-[11px] font-medium text-[#0F172A] border border-slate-200 rounded-md hover:border-[#0F172A] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Receipt className="w-3 h-3" />
                          <span>{t('accounting.voucherBtn')}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 3: Per-Dossier Reconciliation */}
        {activeTab === 'reconciliation' && (
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                  <th className="py-2.5 px-5 text-start">{t('accounting.reconcileColDossier')}</th>
                  <th className="py-2.5 px-4 text-end">{t('accounting.reconcileColReceived')}</th>
                  <th className="py-2.5 px-4 text-end">{t('accounting.reconcileColDisbursed')}</th>
                  <th className="py-2.5 px-4 text-end">{t('accounting.reconcileColRemaining')}</th>
                  <th className="py-2.5 px-5 text-end">{t('accounting.reconcileColAction')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {dossiers.map((d) => {
                  const s = computeLedgerSummary(d);
                  return (
                    <tr key={d.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-3.5 px-5">
                        <p className="font-mono-tabular font-semibold text-[#0F172A]">
                          <span dir="ltr" className="inline-block">{d.id}</span>
                        </p>
                        <p className="text-xs text-[#475569] truncate max-w-xs">
                          {d.title}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-end font-mono-tabular font-semibold text-emerald-700 whitespace-nowrap">
                        <span dir="ltr" className="inline-block">
                          {formatMad(s.deposits)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-end font-mono-tabular text-[#0F172A] whitespace-nowrap">
                        <span dir="ltr" className="inline-block">
                          {formatMad(s.totalCharges)}
                        </span>
                      </td>
                      <td
                        className={`py-3.5 px-4 text-end font-mono-tabular font-semibold whitespace-nowrap ${
                          s.balanceDue > 0 ? 'text-[#B45309]' : 'text-emerald-700'
                        }`}
                      >
                        <span dir="ltr" className="inline-block">
                          {s.balanceDue > 0
                            ? formatMad(s.balanceDue)
                            : formatMad(Math.abs(s.balanceDue))}
                        </span>{' '}
                        {s.balanceDue > 0 ? t('common.due') : t('common.surplus')}
                      </td>
                      <td className="py-3.5 px-5 text-end">
                        <button
                          onClick={() => onSelectDossier(d.id)}
                          className="px-3 py-1 text-xs font-medium text-[#0F172A] border border-slate-200 rounded-md hover:border-[#0F172A] cursor-pointer"
                        >
                          {t('accounting.openLedger')}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 4: Fiscal & Tax Preparation Helper */}
        {activeTab === 'fiscal-helper' && (
          <div className="p-5 space-y-5">
            <div className="p-4 bg-amber-50/70 border border-amber-200/80 rounded-xl flex items-start gap-3 text-xs">
              <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
              <div className="space-y-1 text-[#0F172A]">
                <p className="font-semibold">
                  {t('accounting.fiscalDisclaimerTitle')}
                </p>
                <p className="text-[#475569] leading-relaxed">
                  {t('accounting.fiscalDisclaimerBody', {
                    notaryName: officeSettings.notaryName,
                  })}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-xl space-y-1">
                <p className="text-xs font-medium text-[#475569]">
                  {t('accounting.tvaCollected')}
                </p>
                <p className="text-xl font-semibold font-mono-tabular text-[#0F172A]">
                  <span dir="ltr" className="inline-block">
                    {formatMad(tvaCollected)}
                  </span>
                </p>
              </div>
              <div className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-xl space-y-1">
                <p className="text-xs font-medium text-[#475569]">
                  {t('accounting.tvaDeductible')}
                </p>
                <p className="text-xl font-semibold font-mono-tabular text-emerald-700">
                  <span dir="ltr" className="inline-block">
                    {formatMad(tvaDeductible)}
                  </span>
                </p>
              </div>
              <div className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-xl space-y-1">
                <p className="text-xs font-medium text-[#475569]">
                  {t('accounting.netTvaDue')}
                </p>
                <p className="text-xl font-semibold font-mono-tabular text-[#B45309]">
                  <span dir="ltr" className="inline-block">
                    {formatMad(Math.max(0, tvaCollected - tvaDeductible))}
                  </span>
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {operatingEntries.map((op) => (
                <div
                  key={op.id}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-[#0F172A]">
                      <span dir="ltr" className="font-mono-tabular inline-block">
                        {op.invoiceRef}
                      </span>{' '}
                      — {op.label}
                    </p>
                    <p className="text-[#475569] mt-0.5">
                      {op.taxNote || t('accounting.standardEntryNote')}
                    </p>
                  </div>
                  <div className="font-mono-tabular text-end shrink-0">
                    <span className="font-semibold text-[#0F172A]">
                      {t('accounting.colTva')}:{' '}
                      <span dir="ltr" className="inline-block">
                        {formatMad(op.tvaAmountMad)}
                      </span>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Printable Official Receipt / Voucher Modal */}
      {voucher && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/45 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl overflow-hidden shadow-xl max-h-[90vh] flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between no-print shrink-0">
              <h3 className="text-sm font-semibold text-[#0F172A]">
                {t('accounting.voucherModalTitle')}
              </h3>
              <button
                onClick={() => setVoucher(null)}
                className="p-1 text-slate-400 hover:text-[#0F172A]"
                aria-label={t('common.close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5 overflow-y-auto">
              <div className="flex items-start justify-between border-b border-slate-200 pb-4">
                <div>
                  <p className="text-[11px] font-semibold text-[#475569]">
                    {t('meta.kingdomHeader')}
                  </p>
                  <p className="text-base font-semibold text-[#0F172A] mt-0.5">
                    {officeSettings.notaryName} — {officeSettings.city}
                  </p>
                  <p className="text-xs font-mono-tabular text-[#475569]">
                    {t('common.phonePrefix')}{' '}
                    <span dir="ltr" className="inline-block">
                      {officeSettings.phone}
                    </span>
                  </p>
                </div>
                <div className="text-end font-mono-tabular text-xs">
                  <p className="font-semibold text-[#0F172A]">
                    <span dir="ltr" className="inline-block">
                      {voucher.receiptNumber}
                    </span>
                  </p>
                  <p className="text-[#475569] mt-0.5">
                    <span dir="ltr" className="inline-block">
                      {formatDate(voucher.date)}
                    </span>
                  </p>
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div className="col-span-2">
                  <dt className="text-[#475569]">{t('accounting.voucherAccountLabel')}</dt>
                  <dd className="font-semibold text-[#0F172A] mt-0.5">
                    {voucher.fundScopeLabel}
                  </dd>
                </div>
                {voucher.dossierId && (
                  <div>
                    <dt className="text-[#475569]">{t('accounting.voucherDossierRef')}</dt>
                    <dd className="font-mono-tabular font-semibold text-[#0F172A] mt-0.5">
                      <span dir="ltr" className="inline-block">
                        {voucher.dossierId}
                      </span>
                    </dd>
                  </div>
                )}
                <div>
                  <dt className="text-[#475569]">{t('accounting.voucherPaymentMethod')}</dt>
                  <dd className="font-medium text-[#0F172A] mt-0.5">
                    {voucher.paymentMethod}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-[#475569]">{t('accounting.voucherDescription')}</dt>
                  <dd className="font-medium text-[#0F172A] mt-0.5">{voucher.label}</dd>
                </div>
                <div>
                  <dt className="text-[#475569]">{t('accounting.voucherCategory')}</dt>
                  <dd className="text-[#0F172A] mt-0.5">{voucher.category}</dd>
                </div>
                <div>
                  <dt className="text-[#475569]">{t('accounting.voucherTotalAmount')}</dt>
                  <dd className="text-base font-mono-tabular font-semibold text-[#0F172A] mt-0.5">
                    <span dir="ltr" className="inline-block">
                      {formatMad(voucher.amountMad)}
                    </span>
                  </dd>
                </div>
              </dl>

              {(voucherSignatures.length > 0 || voucherStamps.length > 0) && (
                <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-3">
                    {voucherSignatures.map((sig) => (
                      <div key={sig.id} className="space-y-0.5 text-[11px]">
                        <img
                          src={sig.dataUrl}
                          alt={sig.signerName}
                          className="h-12 w-auto object-contain border border-slate-200 rounded bg-white p-1"
                        />
                        <p className="font-semibold text-[#0F172A]">
                          {t('accounting.voucherCertifiedBy')} {sig.signerName}
                        </p>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {voucherStamps.map((stp) => (
                      <OfficialStampVisual
                        key={stp.id}
                        stamp={stp}
                        officeSettings={officeSettings}
                      />
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-slate-200 flex items-center justify-between text-[11px] text-[#475569]">
                <span>
                  <span dir="ltr" className="inline-block">
                    {voucher.reference}
                  </span>{' '}
                  · {voucher.status}
                </span>
                <span>{t('accounting.voucherSignatureSeal')}</span>
              </div>

              {showVoucherSignTools && (
                <div className="no-print">
                  <SignatureAndStampTools
                    compact
                    officeSettings={officeSettings}
                    signatures={voucherSignatures}
                    stamps={voucherStamps}
                    onAddSignature={(sig) =>
                      setVoucherSignatures((prev) => [...prev, sig])
                    }
                    onRemoveSignature={(id) =>
                      setVoucherSignatures((prev) => prev.filter((s) => s.id !== id))
                    }
                    onAddStamp={(stp) =>
                      setVoucherStamps((prev) => [...prev, stp])
                    }
                    onRemoveStamp={(id) =>
                      setVoucherStamps((prev) => prev.filter((s) => s.id !== id))
                    }
                  />
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 bg-[#F8FAFC] border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 no-print shrink-0">
              <button
                type="button"
                onClick={() => setShowVoucherSignTools((v) => !v)}
                className="px-3 py-2 text-xs font-medium text-[#0F172A] bg-white border border-slate-200 hover:border-[#0F172A] rounded-lg cursor-pointer"
              >
                {t('accounting.voucherAttachSealBtn')}
              </button>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setVoucher(null)}
                  className="px-3.5 py-2 text-xs font-medium text-[#475569] border border-slate-200 rounded-lg"
                >
                  {t('common.close')}
                </button>
                <button
                  onClick={() => window.print()}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0F172A] hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{t('accounting.printVoucher')}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Non-Destructive Contra-Entry Reversal Modal */}
      {reversalTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/45 backdrop-blur-xs">
          <form
            onSubmit={handleConfirmReversal}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F172A]">
                {t('accounting.reversalModalTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setReversalTarget(null)}
                className="p-1 text-slate-400 hover:text-[#0F172A]"
                aria-label={t('common.close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3 bg-[#F8FAFC] border border-slate-200 rounded-lg space-y-1">
                <p className="text-[#475569]">{t('accounting.reversalOriginalLabel')}</p>
                <p className="font-semibold text-[#0F172A]">{reversalTarget.label}</p>
                <p className="font-mono-tabular text-[#475569]">
                  <span dir="ltr" className="inline-block">
                    {reversalTarget.reference} · {formatMad(reversalTarget.amountMad)}
                  </span>
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
                  {t('accounting.reversalReasonLabel')}
                </label>
                <textarea
                  rows={3}
                  required
                  value={reversalReason}
                  onChange={(e) => setReversalReason(e.target.value)}
                  placeholder={t('accounting.reversalReasonPlaceholder')}
                  className="w-full p-2.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 bg-[#F8FAFC] border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setReversalTarget(null)}
                className="px-3.5 py-2 text-xs font-medium text-[#475569] border border-slate-200 rounded-lg cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={!reversalReason.trim()}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#B45309] hover:bg-amber-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t('accounting.reversalConfirmBtn')}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
