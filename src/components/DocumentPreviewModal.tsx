import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  FileText,
  ShieldCheck,
  Stamp,
  X,
} from 'lucide-react';
import {
  ChecklistDocument,
  Dossier,
  ElectronicSignatureRecord,
  OfficeSettings,
  OfficialStampRecord,
} from '../types/notary';
import { useI18n } from '../i18n/I18nContext';
import { OfficialStampVisual, SignatureAndStampTools } from './SignatureAndStampTools';
import { DocStatusText } from './StageIndicator';

interface DocumentPreviewModalProps {
  doc: ChecklistDocument | null;
  dossier: Dossier;
  officeSettings: OfficeSettings;
  onClose: () => void;
  onVerify: (docId: string) => void;
  onUpdateDocSignaturesAndStamps?: (
    docId: string,
    signatures: ElectronicSignatureRecord[],
    stamps: OfficialStampRecord[]
  ) => void;
}

export function DocumentPreviewModal({
  doc,
  dossier,
  officeSettings,
  onClose,
  onVerify,
  onUpdateDocSignaturesAndStamps,
}: DocumentPreviewModalProps) {
  const {
    t,
    formatNumber,
    translateDocCategory,
    translateRequiredFrom,
    translatePartyRole,
    formatDate,
  } = useI18n();

  const [showOriginal, setShowOriginal] = useState(false);

  useEffect(() => {
    setShowOriginal(false);
  }, [doc?.id]);

  if (!doc) return null;

  const activeUrl =
    showOriginal && doc.originalSignedUrl ? doc.originalSignedUrl : doc.signedUrl;
  const docSignatures = doc.signatures || [];
  const docStamps = doc.stamps || [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/50 backdrop-blur-xs">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl overflow-hidden shadow-xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <FileText className="w-5 h-5 text-[#0F172A] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[#0F172A] truncate">
                {doc.title}
              </h3>
              <p className="text-xs text-[#475569] font-mono-tabular truncate mt-0.5">
                <span dir="ltr" className="inline-block">
                  {doc.fileName || t('dossiers.detail.noFileUploaded')}
                </span>{' '}
                ·{' '}
                <span dir="ltr" className="inline-block">
                  {dossier.id}
                </span>
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-[#0F172A] rounded-lg cursor-pointer"
            aria-label={t('common.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Signed Inline File Preview + Extracted Assets + Legal Document Sheet */}
        <div className="p-6 bg-[#F8FAFC] max-h-[70vh] overflow-y-auto space-y-4">
          {activeUrl && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-mono-tabular text-[#0F172A] truncate" dir="ltr">
                  {doc.fileName}
                </span>
                <div className="flex items-center gap-2">
                  {doc.originalSignedUrl && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setShowOriginal(false)}
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                          !showOriginal
                            ? 'bg-[#0F172A] text-white'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {t('studio.ocr.viewProcessed')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowOriginal(true)}
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                          showOriginal
                            ? 'bg-amber-700 text-white'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        <Eye className="w-3 h-3" />
                        <span>{t('studio.ocr.viewOriginal')}</span>
                      </button>
                    </div>
                  )}
                  <a
                    href={activeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#0F172A] hover:text-[#B45309] shrink-0"
                  >
                    <span>{t('common.open')}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
              {doc.mimeType?.startsWith('image/') ||
              /\.(png|jpe?g)$/i.test(doc.fileName || '') ? (
                <div className="p-3 bg-slate-950/5 flex items-center justify-center">
                  <img
                    src={activeUrl}
                    alt={doc.title}
                    className="max-h-72 w-auto object-contain rounded border border-slate-200"
                  />
                </div>
              ) : (
                <iframe
                  src={activeUrl}
                  title={doc.title}
                  className="w-full h-72 bg-white"
                />
              )}
            </div>
          )}

          {doc.extractedAssets && doc.extractedAssets.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
              <p className="text-xs font-semibold text-[#0F172A] inline-flex items-center gap-1.5">
                <Stamp className="w-3.5 h-3.5 text-[#B45309]" />
                <span>{t('studio.ocr.extractedSealsTitle')}</span>
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {doc.extractedAssets.map((asset) => (
                  <div
                    key={asset.id}
                    className="p-2.5 bg-[#F8FAFC] border border-slate-200 rounded-lg flex items-center gap-2.5"
                  >
                    {asset.croppedDataUrl && (
                      <img
                        src={asset.croppedDataUrl}
                        alt={asset.label}
                        className="w-16 h-12 object-contain bg-white border border-slate-200 rounded shrink-0"
                      />
                    )}
                    <div className="min-w-0 text-xs">
                      <p className="font-semibold text-[#0F172A] truncate">
                        {asset.label}
                      </p>
                      {asset.textInStamp && (
                        <p className="text-[11px] text-[#475569] truncate">
                          {asset.textInStamp}
                        </p>
                      )}
                      <p className="text-[10px] font-mono-tabular text-emerald-700 font-semibold">
                        {asset.pageOrSide} · {formatNumber(asset.confidencePercent)}%
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8 space-y-5">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <p className="text-xs font-semibold text-[#475569]">
                  {t('meta.kingdomHeader')} — {officeSettings.notaryName}
                </p>
                <p className="text-[11px] text-[#475569] mt-0.5 font-mono-tabular">
                  {officeSettings.city} · {t('common.phonePrefix')}{' '}
                  <span dir="ltr" className="inline-block">
                    {officeSettings.phone}
                  </span>
                </p>
                <p className="text-base font-semibold text-[#0F172A] mt-1.5">
                  {doc.title}
                </p>
              </div>
              <DocStatusText status={doc.status} />
            </div>

            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <p className="text-[#475569]">
                  {t('modals.documentPreview.dossierRef')}
                </p>
                <p
                  dir="ltr"
                  className="font-mono-tabular font-semibold text-[#0F172A] mt-0.5 inline-block"
                >
                  {dossier.id}
                </p>
              </div>
              <div>
                <p className="text-[#475569]">
                  {t('modals.documentPreview.docCategory')}
                </p>
                <p className="font-medium text-[#0F172A] mt-0.5">
                  {translateDocCategory(doc.category)}
                </p>
              </div>
              <div>
                <p className="text-[#475569]">
                  {t('modals.documentPreview.uploadedDate')}
                </p>
                <p className="font-mono-tabular text-[#0F172A] mt-0.5">
                  {doc.uploadedAt
                    ? formatDate(doc.uploadedAt)
                    : t('modals.documentPreview.pendingUpload')}
                </p>
              </div>
              <div>
                <p className="text-[#475569]">
                  {t('modals.documentPreview.validityExpiration')}
                </p>
                <p className="font-mono-tabular text-[#0F172A] mt-0.5">
                  {doc.expiresAt
                    ? formatDate(doc.expiresAt)
                    : t('modals.documentPreview.standardValidity')}
                </p>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 space-y-2.5 text-xs text-[#475569] leading-relaxed">
              <p className="font-semibold text-[#0F172A]">
                {t('modals.documentPreview.inspectionSummary')}
              </p>
              <p>
                {t('modals.documentPreview.matterLabel')}{' '}
                <span className="text-[#0F172A] font-medium">
                  {dossier.title}
                </span>
              </p>
              {dossier.propertyTitle && (
                <p>
                  {t('modals.documentPreview.landTitleLabel')}{' '}
                  <span
                    dir="ltr"
                    className="inline-block font-mono-tabular text-[#0F172A]"
                  >
                    {dossier.propertyTitle.titreFoncier}
                  </span>{' '}
                  ({dossier.propertyTitle.conservation}) —{' '}
                  {dossier.propertyTitle.address}
                </p>
              )}
              <p>
                {t('modals.documentPreview.involvedPartiesLabel')}{' '}
                {dossier.parties
                  .map(
                    (p) =>
                      `${p.fullName} (${translatePartyRole(p.role)}, ${p.cinOrRc})`
                  )
                  .join(' · ')}
              </p>
              {doc.notes && (
                <p className="p-3 bg-[#F8FAFC] border border-slate-200 rounded-lg text-[#0F172A]">
                  {t('modals.documentPreview.clerkNotePrefix')} {doc.notes}
                </p>
              )}
            </div>

            {(docSignatures.length > 0 || docStamps.length > 0) && (
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <p className="text-xs font-semibold text-[#0F172A]">
                  {t('modals.documentPreview.signaturesAndStampsTitle')}
                </p>
                <div className="flex flex-wrap items-center gap-4">
                  {docSignatures.map((sig) => (
                    <div key={sig.id} className="space-y-1 text-[11px]">
                      <img
                        src={sig.dataUrl}
                        alt={sig.signerName}
                        className="h-12 w-auto object-contain border border-slate-200 rounded bg-white p-1"
                      />
                      <p className="font-semibold text-[#0F172A]">
                        {sig.signerName} ({sig.signerRole})
                      </p>
                      <p dir="ltr" className="text-[10px] font-mono-tabular text-emerald-700">
                        SHA-256: {sig.sha256Hash.slice(0, 12)}
                      </p>
                    </div>
                  ))}
                  {docStamps.map((stp) => (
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
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#0F172A] shrink-0" />
                <span>
                  {t('modals.documentPreview.archivedIn', {
                    notaryName: officeSettings.notaryName,
                    city: officeSettings.city,
                  })}
                </span>
              </span>
              <span dir="ltr" className="font-mono-tabular">
                {t('modals.documentPreview.sha256Verified')}
              </span>
            </div>
          </div>

          {onUpdateDocSignaturesAndStamps && (
            <SignatureAndStampTools
              compact
              officeSettings={officeSettings}
              signatures={docSignatures}
              stamps={docStamps}
              onAddSignature={(sig) =>
                onUpdateDocSignaturesAndStamps(
                  doc.id,
                  [...docSignatures, sig],
                  docStamps
                )
              }
              onRemoveSignature={(id) =>
                onUpdateDocSignaturesAndStamps(
                  doc.id,
                  docSignatures.filter((s) => s.id !== id),
                  docStamps
                )
              }
              onAddStamp={(stp) =>
                onUpdateDocSignaturesAndStamps(
                  doc.id,
                  docSignatures,
                  [...docStamps, stp]
                )
              }
              onRemoveStamp={(id) =>
                onUpdateDocSignaturesAndStamps(
                  doc.id,
                  docSignatures,
                  docStamps.filter((s) => s.id !== id)
                )
              }
            />
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 bg-white flex items-center justify-between gap-3">
          <span className="text-xs text-[#475569]">
            {t('modals.documentPreview.sourcePrefix')}{' '}
            {translateRequiredFrom(doc.requiredFrom)}
          </span>
          <div className="flex items-center gap-2.5">
            <button
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-[#475569] border border-slate-200 rounded-lg hover:text-[#0F172A] transition-colors cursor-pointer"
            >
              {t('common.close')}
            </button>
            {doc.status !== 'Verified' && (
              <button
                onClick={() => {
                  onVerify(doc.id);
                  onClose();
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0F172A] hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{t('modals.documentPreview.markVerified')}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
