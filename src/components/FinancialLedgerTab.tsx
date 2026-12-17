import { FormEvent, useState } from 'react';
import { Download, FileSpreadsheet, Plus, Printer, RotateCcw, X } from 'lucide-react';
import { computeLedgerSummary } from '../data/mockDossiers';
import { useI18n } from '../i18n/I18nContext';
import { sanitizeCsvCell } from '../lib/csv';
import { Dossier, FinancialEntry, OfficeSettings } from '../types/notary';

interface FinancialLedgerTabProps {
  dossier: Dossier;
  officeSettings: OfficeSettings;
  canEditFinancial: boolean;
  onAddEntry: (entry: FinancialEntry) => void;
  onReverseEntry?: (entryId: string, reason: string) => void;
}

export function FinancialLedgerTab({
  dossier,
  officeSettings,
  canEditFinancial,
  onAddEntry,
  onReverseEntry,
}: FinancialLedgerTabProps) {
  const {
    t,
    formatMad,
    formatDate,
    translateFinancialStatus,
    translateFinancialCategory,
  } = useI18n();

  const [showAddForm, setShowAddForm] = useState(false);
  const [label, setLabel] = useState('');
  const [category, setCategory] =
    useState<FinancialEntry['category']>('Client Deposit');
  const [type, setType] = useState<'credit' | 'debit'>('credit');
  const [amountMad, setAmountMad] = useState('');
  const [reference, setReference] = useState('');
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [reversalTarget, setReversalTarget] = useState<FinancialEntry | null>(null);
  const [reversalReason, setReversalReason] = useState('');

  const summary = computeLedgerSummary(dossier);

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(amountMad);
    if (!label.trim() || !numericAmount || numericAmount <= 0) return;

    const newEntry: FinancialEntry = {
      id: `led-${Date.now()}`,
      date: new Date().toISOString().slice(0, 10),
      label: label.trim(),
      category,
      type,
      amountMad: numericAmount,
      reference: reference.trim() || `REF-${Math.floor(1000 + Math.random() * 8999)}`,
      status: type === 'credit' ? 'Settled' : 'Pending',
    };

    onAddEntry(newEntry);
    setLabel('');
    setAmountMad('');
    setReference('');
    setShowAddForm(false);
  };

  const handleConfirmReversal = (e: FormEvent) => {
    e.preventDefault();
    if (!canEditFinancial || !onReverseEntry || !reversalTarget || !reversalReason.trim()) {
      return;
    }
    onReverseEntry(reversalTarget.id, reversalReason.trim());
    setReversalTarget(null);
    setReversalReason('');
  };

  const handleExportCsv = () => {
    const officeHeaderRows = [
      sanitizeCsvCell(`${t('meta.brandTitle')} — ${officeSettings.notaryName}`),
      [
        sanitizeCsvCell(officeSettings.city),
        sanitizeCsvCell(`${t('common.phonePrefix')} ${officeSettings.phone}`),
      ].join(','),
      [sanitizeCsvCell(dossier.id), sanitizeCsvCell(dossier.title)].join(','),
      '',
    ];
    const headers = [
      t('accounting.dossierTab.colDate'),
      t('accounting.dossierTab.colRef'),
      t('accounting.dossierTab.colItem'),
      t('accounting.dossierTab.colCategory'),
      t('accounting.dossierTab.colStatus'),
      t('accounting.dossierTab.colCredit'),
      t('accounting.dossierTab.colDebit'),
    ].map((h) => sanitizeCsvCell(h));
    const rows = dossier.ledger.map((e) => [
      sanitizeCsvCell(e.date),
      sanitizeCsvCell(e.reference),
      sanitizeCsvCell(e.label),
      sanitizeCsvCell(translateFinancialCategory(e.category)),
      sanitizeCsvCell(translateFinancialStatus(e.status)),
      e.type === 'credit' ? sanitizeCsvCell(e.amountMad) : '',
      e.type === 'debit' ? sanitizeCsvCell(e.amountMad) : '',
    ]);
    const csvContent =
      '\uFEFF' +
      [...officeHeaderRows, headers.join(','), ...rows.map((r) => r.join(','))].join(
        '\n'
      );

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${dossier.id}_Financial_Ledger.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setExportMessage(t('accounting.dossierTab.csvSuccess'));
    setTimeout(() => setExportMessage(null), 3500);
  };

  const handleExportPdf = () => {
    setExportMessage(t('accounting.dossierTab.pdfNotice'));
    setTimeout(() => {
      window.print();
      setExportMessage(null);
    }, 250);
  };

  return (
    <div className="space-y-6">
      {/* Official Office Letterhead for Print & Statement Clarity */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold text-[#475569] uppercase tracking-wider">
            {t('meta.kingdomHeader')}
          </p>
          <p className="text-sm font-semibold text-[#0F172A] mt-0.5">
            {officeSettings.notaryName} — {officeSettings.city}
          </p>
        </div>
        <div className="text-xs text-[#475569] sm:text-end font-mono-tabular">
          <p>
            {t('common.phonePrefix')}{' '}
            <span dir="ltr" className="inline-block">
              {officeSettings.phone}
            </span>
          </p>
          <p className="text-[#0F172A] font-medium mt-0.5">
            {t('accounting.dossierTab.statementLabel')} ·{' '}
            <span dir="ltr" className="inline-block">
              {dossier.id}
            </span>
          </p>
        </div>
      </div>

      {/* Financial KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-[#475569]">
            {t('accounting.dossierTab.declaredValue')}
          </p>
          <p className="text-xl font-semibold text-[#0F172A] font-mono-tabular mt-2">
            <span dir="ltr" className="inline-block">
              {dossier.propertyTitle
                ? formatMad(dossier.propertyTitle.declaredValueMad)
                : dossier.corporateInfo
                ? formatMad(dossier.corporateInfo.capitalMad)
                : t('common.naMandate')}
            </span>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-[#475569]">
            {t('accounting.dossierTab.depositsReceived')}
          </p>
          <p className="text-xl font-semibold text-emerald-700 font-mono-tabular mt-2">
            <span dir="ltr" className="inline-block">
              {formatMad(summary.deposits)}
            </span>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-[#475569]">
            {t('accounting.dossierTab.totalDutiesFees')}
          </p>
          <p className="text-xl font-semibold text-[#0F172A] font-mono-tabular mt-2">
            <span dir="ltr" className="inline-block">
              {formatMad(summary.totalCharges)}
            </span>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-[#475569]">
            {t('accounting.dossierTab.remainingDue')}
          </p>
          <p
            className={`text-xl font-semibold font-mono-tabular mt-2 ${
              summary.balanceDue > 0 ? 'text-[#B45309]' : 'text-emerald-700'
            }`}
          >
            {summary.balanceDue > 0 ? (
              <span dir="ltr" className="inline-block">
                {formatMad(summary.balanceDue)}
              </span>
            ) : (
              <span>
                <span dir="ltr" className="inline-block">
                  {formatMad(Math.abs(summary.balanceDue))}
                </span>{' '}
                ({t('common.surplus')})
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Toolbar & Export Buttons */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A]">
              {t('accounting.dossierTab.ledgerTitle')}
            </h3>
            <p className="text-xs text-[#475569] mt-0.5">
              {t('accounting.dossierTab.ledgerSub')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            <button
              onClick={handleExportPdf}
              className="h-9 px-3 text-xs font-medium text-[#0F172A] bg-white border border-slate-200 rounded-lg hover:bg-[#F8FAFC] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t('common.exportPdf')}</span>
            </button>
            <button
              onClick={handleExportCsv}
              className="h-9 px-3 text-xs font-medium text-[#0F172A] bg-white border border-slate-200 rounded-lg hover:bg-[#F8FAFC] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>{t('common.exportExcel')}</span>
            </button>
            {canEditFinancial ? (
              <button
                onClick={() => setShowAddForm((prev) => !prev)}
                className="h-9 px-3.5 text-xs font-semibold text-white bg-[#0F172A] hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('accounting.dossierTab.recordTransaction')}</span>
              </button>
            ) : (
              <span className="text-[11px] font-medium text-[#475569] px-2.5 py-1.5 bg-[#F8FAFC] border border-slate-200 rounded-lg">
                {t('accounting.dossierTab.readOnlyNotice')}
              </span>
            )}
          </div>
        </div>

        {exportMessage && (
          <div className="px-5 py-2.5 bg-[#F8FAFC] border-b border-slate-200 text-xs text-[#0F172A] flex items-center gap-2">
            <Download className="w-3.5 h-3.5 text-emerald-700" />
            <span>{exportMessage}</span>
          </div>
        )}

        {/* Inline Add Transaction Form */}
        {showAddForm && (
          <form
            onSubmit={handleAddSubmit}
            className="p-5 bg-[#F8FAFC] border-b border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end no-print"
          >
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                {t('accounting.descriptionLabel')}
              </label>
              <input
                type="text"
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={t('accounting.descriptionPlaceholder')}
                className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                {t('accounting.categoryLabel')}
              </label>
              <select
                value={category}
                onChange={(e) => {
                  const val = e.target.value as FinancialEntry['category'];
                  setCategory(val);
                  setType(val === 'Client Deposit' ? 'credit' : 'debit');
                }}
                className="w-full h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
              >
                <option value="Client Deposit">{translateFinancialCategory('Client Deposit')}</option>
                <option value="Registration Duty (DGI)">
                  {translateFinancialCategory('Registration Duty (DGI)')}
                </option>
                <option value="Land Registry (ANCFCC)">
                  {translateFinancialCategory('Land Registry (ANCFCC)')}
                </option>
                <option value="Stamp & Timber">{translateFinancialCategory('Stamp & Timber')}</option>
                <option value="Notary Fees (Honoraires)">
                  {translateFinancialCategory('Notary Fees (Honoraires)')}
                </option>
              </select>
            </div>

            <div className="sm:col-span-2">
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
                placeholder="15000"
                className="w-full h-9 px-3 text-xs font-mono-tabular bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                {t('accounting.dossierTab.colRef')}
              </label>
              <input
                type="text"
                dir="ltr"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="VIR-2026"
                className="w-full h-9 px-3 text-xs font-mono-tabular bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
              />
            </div>

            <div className="sm:col-span-1 flex justify-end">
              <button
                type="submit"
                className="w-full h-9 px-3 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                {t('common.add')}
              </button>
            </div>
          </form>
        )}

        {/* Ledger Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-start border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                <th className="py-2.5 px-5 text-start">{t('accounting.dossierTab.colDate')}</th>
                <th className="py-2.5 px-4 text-start">{t('accounting.dossierTab.colRef')}</th>
                <th className="py-2.5 px-4 text-start">{t('accounting.dossierTab.colItem')}</th>
                <th className="py-2.5 px-4 text-start">{t('accounting.dossierTab.colCategory')}</th>
                <th className="py-2.5 px-4 text-start">{t('accounting.dossierTab.colStatus')}</th>
                <th className="py-2.5 px-4 text-end">{t('accounting.dossierTab.colCredit')}</th>
                <th className="py-2.5 px-5 text-end">{t('accounting.dossierTab.colDebit')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {dossier.ledger.map((entry) => (
                <tr key={entry.id} className="hover:bg-[#F8FAFC] transition-colors">
                  <td className="py-3 px-5 font-mono-tabular text-xs text-[#475569] whitespace-nowrap">
                    <span dir="ltr" className="inline-block">
                      {formatDate(entry.date)}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono-tabular text-xs text-[#0F172A] whitespace-nowrap">
                    <span dir="ltr" className="inline-block">
                      {entry.reference}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs">
                    <p
                      className={`font-medium ${
                        entry.status === 'Reversed'
                          ? 'line-through text-slate-400'
                          : 'text-[#0F172A]'
                      }`}
                    >
                      {entry.label}
                    </p>
                    {entry.correctionReason && (
                      <p className="text-[11px] text-[#B45309] mt-0.5">
                        {entry.correctionReason}
                      </p>
                    )}
                  </td>
                  <td className="py-3 px-4 text-xs text-[#475569] whitespace-nowrap">
                    {translateFinancialCategory(entry.category)}
                  </td>
                  <td className="py-3 px-4 text-xs whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <span
                        className={
                          entry.status === 'Reversed'
                            ? 'text-red-700 font-medium'
                            : entry.reversalOfEntryId
                            ? 'text-[#B45309] font-medium'
                            : entry.status === 'Settled'
                            ? 'text-emerald-700 font-medium'
                            : entry.status === 'Scheduled'
                            ? 'text-sky-700 font-medium'
                            : 'text-[#B45309] font-medium'
                        }
                      >
                        {entry.reversalOfEntryId
                          ? t('accounting.reversalBadge')
                          : translateFinancialStatus(entry.status)}
                      </span>
                      {canEditFinancial &&
                        onReverseEntry &&
                        entry.status !== 'Reversed' &&
                        !entry.reversalOfEntryId && (
                          <button
                            type="button"
                            onClick={() => {
                              setReversalReason('');
                              setReversalTarget(entry);
                            }}
                            className="px-1.5 py-0.5 text-[10px] font-medium text-[#B45309] border border-amber-200 bg-amber-50/70 rounded hover:border-[#B45309] inline-flex items-center gap-1 cursor-pointer no-print"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                            <span>{t('accounting.reverseBtn')}</span>
                          </button>
                        )}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-end font-mono-tabular text-xs text-emerald-700 font-semibold whitespace-nowrap">
                    <span dir="ltr" className="inline-block">
                      {entry.type === 'credit' ? formatMad(entry.amountMad) : '—'}
                    </span>
                  </td>
                  <td className="py-3 px-5 text-end font-mono-tabular text-xs text-[#0F172A] font-medium whitespace-nowrap">
                    <span dir="ltr" className="inline-block">
                      {entry.type === 'debit' ? formatMad(entry.amountMad) : '—'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-[#F8FAFC] text-xs font-semibold text-[#0F172A]">
                <td colSpan={5} className="py-3 px-5 text-end">
                  {t('accounting.dossierTab.ledgerTotals')}
                </td>
                <td className="py-3 px-4 text-end font-mono-tabular text-emerald-700 whitespace-nowrap">
                  <span dir="ltr" className="inline-block">
                    {formatMad(summary.deposits)}
                  </span>
                </td>
                <td className="py-3 px-5 text-end font-mono-tabular whitespace-nowrap">
                  <span dir="ltr" className="inline-block">
                    {formatMad(summary.totalCharges)}
                  </span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {reversalTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/45 backdrop-blur-xs no-print">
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
