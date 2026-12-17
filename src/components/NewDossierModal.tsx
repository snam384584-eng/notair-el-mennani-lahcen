import { FormEvent, useState } from 'react';
import { X } from 'lucide-react';
import {
  CONTRACT_TYPES,
  getChecklistTemplate,
  getWorkflowTemplate,
} from '../data/mockDossiers';
import { useI18n } from '../i18n/I18nContext';
import { ContractType, Dossier, OfficeSettings, Party } from '../types/notary';

interface NewDossierModalProps {
  open: boolean;
  existingIds?: string[];
  officeSettings: OfficeSettings;
  onClose: () => void;
  onCreateDossier: (dossier: Dossier) => void;
}

export function NewDossierModal({
  open,
  existingIds = [],
  officeSettings,
  onClose,
  onCreateDossier,
}: NewDossierModalProps) {
  const { t, translateContractType } = useI18n();

  const [title, setTitle] = useState('');
  const [contractType, setContractType] =
    useState<ContractType>('Real Estate Sale');
  const [assignedClerc, setAssignedClerc] = useState('Salma Idrissi');
  const [partyOneName, setPartyOneName] = useState('');
  const [partyOneCin, setPartyOneCin] = useState('');
  const [partyOnePhone, setPartyOnePhone] = useState('+212 6');
  const [partyTwoName, setPartyTwoName] = useState('');
  const [partyTwoCin, setPartyTwoCin] = useState('');
  const [titreFoncier, setTitreFoncier] = useState('');
  const [conservation, setConservation] = useState('انزكان — آيت ملول');
  const [declaredValueMad, setDeclaredValueMad] = useState('3200000');

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !partyOneName.trim()) return;

    const year = new Date().getFullYear();
    const existingSet = new Set(existingIds);
    let seq = Number(String(Date.now()).slice(-4));
    let id = `DOS-${year}-${String(seq).padStart(4, '0')}`;
    while (existingSet.has(id)) {
      seq += 1;
      id = `DOS-${year}-${String(seq).padStart(4, '0')}`;
    }
    const bytes = new Uint8Array(24);
    window.crypto.getRandomValues(bytes);
    const b64 = btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const token = `TRK-${b64}`;

    const primaryRole: Party['role'] =
      contractType === 'Real Estate Sale'
        ? 'Seller'
        : contractType === 'Mortgage'
        ? 'Borrower'
        : contractType === 'Company Formation'
        ? 'Managing Partner'
        : 'Principal';

    const secondaryRole: Party['role'] =
      contractType === 'Real Estate Sale'
        ? 'Buyer'
        : contractType === 'Mortgage'
        ? 'Lender Bank'
        : contractType === 'Company Formation'
        ? 'Shareholder'
        : 'Agent';

    const parties: Party[] = [
      {
        id: `p-${Date.now()}-1`,
        role: primaryRole,
        fullName: partyOneName.trim(),
        cinOrRc: partyOneCin.trim() || 'BK000000',
        phone: partyOnePhone.trim(),
        email: 'client@etude-notariale.ma',
        city: officeSettings.city,
      },
    ];

    if (partyTwoName.trim()) {
      parties.push({
        id: `p-${Date.now()}-2`,
        role: secondaryRole,
        fullName: partyTwoName.trim(),
        cinOrRc: partyTwoCin.trim() || 'A000000',
        phone: '+212 661 00 00 00',
        email: 'counterparty@etude-notariale.ma',
        city: officeSettings.city,
      });
    }

    const numericVal = Number(declaredValueMad) || 0;
    const todayDate = new Date().toISOString().slice(0, 10);
    const nowStamp = new Date().toISOString().slice(0, 16).replace('T', ' ');

    const newDossier: Dossier = {
      id,
      title: title.trim(),
      contractType,
      stage: 'Missing Docs',
      assignedClerc,
      createdAt: todayDate,
      updatedAt: nowStamp,
      clientToken: token,
      propertyTitle:
        contractType === 'Real Estate Sale' || contractType === 'Mortgage'
          ? {
              titreFoncier: titreFoncier.trim() || 'TF 50211/I',
              conservation,
              address: `${officeSettings.city} — Circonscription Foncière`,
              surfaceSqm: 180,
              declaredValueMad: numericVal,
            }
          : undefined,
      corporateInfo:
        contractType === 'Company Formation'
          ? {
              companyName: title.trim().toUpperCase(),
              legalForm: 'SARL',
              capitalMad: numericVal || 100000,
              certificatNegatif: titreFoncier.trim() || 'CN-2026-99104',
              city: officeSettings.city,
            }
          : undefined,
      parties,
      checklist: getChecklistTemplate(contractType),
      workflow: getWorkflowTemplate(),
      internalNotes: [
        {
          id: `note-${Date.now()}`,
          author: assignedClerc,
          authorRole: 'Clerc',
          createdAt: nowStamp,
          content: `Dossier opened for ${contractType}. Smart checklist auto-populated.`,
        },
      ],
      ledger: [
        {
          id: `led-${Date.now()}-1`,
          date: todayDate,
          label: 'Honoraires Prévisionnels de l’Étude',
          category: 'Notary Fees (Honoraires)',
          type: 'debit',
          amountMad: contractType === 'Power of Attorney' ? 2500 : 18500,
          reference: `HON-${seq}`,
          status: 'Pending',
        },
      ],
    };

    onCreateDossier(newDossier);
    setTitle('');
    setPartyOneName('');
    setPartyOneCin('');
    setPartyTwoName('');
    setPartyTwoCin('');
    setTitreFoncier('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/45 backdrop-blur-xs">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl overflow-hidden shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">
              {t('modals.newDossier.title')}
            </h2>
            <p className="text-xs text-[#475569] mt-0.5">
              {t('modals.newDossier.subtitle')}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-[#0F172A] rounded-lg"
            aria-label={t('common.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
                {t('modals.newDossier.matterTitle')}
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('modals.newDossier.matterPlaceholder')}
                className="w-full h-9 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
                {t('modals.newDossier.contractType')}
              </label>
              <select
                value={contractType}
                onChange={(e) => setContractType(e.target.value as ContractType)}
                className="w-full h-9 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
              >
                {CONTRACT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {translateContractType(type)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
                {t('modals.newDossier.assignedClerc')}
              </label>
              <select
                value={assignedClerc}
                onChange={(e) => setAssignedClerc(e.target.value)}
                className="w-full h-9 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
              >
                <option value="Salma Idrissi">Salma Idrissi</option>
                <option value="Youssef Berrada">Youssef Berrada</option>
                <option value={officeSettings.notaryName}>
                  {officeSettings.notaryName}
                </option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
                {contractType === 'Company Formation'
                  ? t('modals.newDossier.certificatNegatifLabel')
                  : t('modals.newDossier.titreFoncierLabel')}
              </label>
              <input
                type="text"
                dir="ltr"
                value={titreFoncier}
                onChange={(e) => setTitreFoncier(e.target.value)}
                placeholder={
                  contractType === 'Company Formation' ? 'CN-2026-99104' : 'TF 50211/C'
                }
                className="w-full h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
                {t('modals.newDossier.declaredValueLabel')}
              </label>
              <input
                type="number"
                dir="ltr"
                value={declaredValueMad}
                onChange={(e) => setDeclaredValueMad(e.target.value)}
                className="w-full h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
              />
            </div>

            {contractType !== 'Company Formation' &&
              contractType !== 'Power of Attorney' && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
                    {t('modals.newDossier.conservationLabel')}
                  </label>
                  <input
                    type="text"
                    value={conservation}
                    onChange={(e) => setConservation(e.target.value)}
                    className="w-full h-9 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
                  />
                </div>
              )}

            <div className="sm:col-span-2 pt-2 border-t border-slate-100">
              <p className="text-xs font-semibold text-[#475569] mb-2">
                {t('modals.newDossier.primaryPartyHeading')}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={partyOneName}
                  onChange={(e) => setPartyOneName(e.target.value)}
                  placeholder={t('modals.newDossier.fullNamePlaceholder')}
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
                />
                <input
                  type="text"
                  dir="ltr"
                  value={partyOneCin}
                  onChange={(e) => setPartyOneCin(e.target.value)}
                  placeholder={t('modals.newDossier.cinRcPlaceholder')}
                  className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
                />
                <input
                  type="text"
                  dir="ltr"
                  value={partyOnePhone}
                  onChange={(e) => setPartyOnePhone(e.target.value)}
                  placeholder={t('modals.newDossier.phonePlaceholder')}
                  className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
                />
              </div>
            </div>

            <div className="sm:col-span-2">
              <p className="text-xs font-semibold text-[#475569] mb-2">
                {t('modals.newDossier.counterpartyHeading')}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={partyTwoName}
                  onChange={(e) => setPartyTwoName(e.target.value)}
                  placeholder={t('modals.newDossier.counterpartyPlaceholder')}
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
                />
                <input
                  type="text"
                  dir="ltr"
                  value={partyTwoCin}
                  onChange={(e) => setPartyTwoCin(e.target.value)}
                  placeholder={t('modals.newDossier.cinRcPlaceholder')}
                  className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
                />
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-[#475569] hover:text-[#0F172A] border border-slate-200 rounded-lg transition-colors"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0F172A] hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            >
              {t('modals.newDossier.createBtn')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
