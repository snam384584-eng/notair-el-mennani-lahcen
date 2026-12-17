import { ChangeEvent, PointerEvent, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eraser,
  PenTool,
  ShieldCheck,
  Stamp,
  Trash2,
  Upload,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import {
  ElectronicSignatureRecord,
  OfficeSettings,
  OfficialStampRecord,
} from '../types/notary';

async function computeSignatureSha256(payload: string): Promise<string> {
  try {
    if (typeof window !== 'undefined' && window.crypto?.subtle) {
      const encoded = new TextEncoder().encode(payload);
      const digest = await window.crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below when subtle crypto is unavailable
  }
  let h = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fallback-${(h >>> 0).toString(16).padStart(8, '0')}`;
}

export function OfficialStampVisual({
  stamp,
  officeSettings,
}: {
  stamp: OfficialStampRecord;
  officeSettings: OfficeSettings;
}) {
  if (stamp.stampType === 'CUSTOM_UPLOAD' && stamp.customImageUrl) {
    return (
      <div className="inline-flex flex-col items-center gap-1 p-2 border border-slate-200 rounded-lg bg-white">
        <img
          src={stamp.customImageUrl}
          alt={stamp.label}
          className="h-16 w-auto object-contain"
        />
        <span className="text-[10px] font-mono-tabular text-[#475569]">
          {stamp.appliedBy}
        </span>
      </div>
    );
  }

  const isCertified = stamp.stampType === 'CERTIFIED_COPY';
  const isMinute = stamp.stampType === 'REGISTERED_MINUTE';
  const ringColor = isCertified
    ? '#047857'
    : isMinute
    ? '#B45309'
    : '#1E3A8A';

  return (
    <div
      className="inline-flex flex-col items-center justify-center rounded-full border-2 border-dashed px-4 py-2.5 text-center select-none bg-white/95"
      style={{ borderColor: ringColor, color: ringColor }}
    >
      <span className="text-[9px] font-bold tracking-wider uppercase">
        {isCertified
          ? 'COPIE CERTIFIÉE CONFORME'
          : isMinute
          ? `MINUTE ENREGISTRÉE · ${officeSettings.city}`
          : `ROYAUME DU MAROC · NOTAIRE`}
      </span>
      <span className="text-[11px] font-bold mt-0.5">{officeSettings.notaryName}</span>
      <span className="text-[9px] font-semibold">
        {isCertified
          ? 'نسخة مطابقة للأصل'
          : isMinute
          ? 'سجل التوثيق الرسمي'
          : `${officeSettings.city} · ${officeSettings.phone}`}
      </span>
    </div>
  );
}

interface SignatureAndStampToolsProps {
  officeSettings: OfficeSettings;
  signerDefaultName?: string;
  signerDefaultRole?: string;
  signatures: ElectronicSignatureRecord[];
  stamps: OfficialStampRecord[];
  onAddSignature: (sig: ElectronicSignatureRecord) => void;
  onRemoveSignature?: (id: string) => void;
  onAddStamp: (stamp: OfficialStampRecord) => void;
  onRemoveStamp?: (id: string) => void;
  compact?: boolean;
}

export function SignatureAndStampTools({
  officeSettings,
  signerDefaultName = '',
  signerDefaultRole = '',
  signatures,
  stamps,
  onAddSignature,
  onRemoveSignature,
  onAddStamp,
  onRemoveStamp,
  compact = false,
}: SignatureAndStampToolsProps) {
  const { t, formatDate } = useI18n();
  const [activeMode, setActiveMode] = useState<'pad' | 'upload' | 'stamps'>('pad');
  const [signerName, setSignerName] = useState(
    signerDefaultName || officeSettings.notaryName
  );
  const [signerRole, setSignerRole] = useState(signerDefaultRole || t('roles.notary'));
  const [hasStroke, setHasStroke] = useState(false);
  const [padError, setPadError] = useState<string | null>(null);
  const [selectedStampPreset, setSelectedStampPreset] = useState<
    'NOTARY_OFFICIAL' | 'CERTIFIED_COPY' | 'REGISTERED_MINUTE'
  >('NOTARY_OFFICIAL');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  const getCanvasPoint = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.setPointerCapture(e.pointerId);
    const pt = getCanvasPoint(e);
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    drawingRef.current = true;
    setHasStroke(true);
    setPadError(null);
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pt = getCanvasPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
  };

  const handleClearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
    setPadError(null);
  };

  const handleApplyDrawnSignature = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasStroke) {
      setPadError(t('signatureTools.signatureEmptyError'));
      return;
    }
    const dataUrl = canvas.toDataURL('image/png');
    const signedAt = new Date().toISOString();
    const cleanName = signerName.trim() || officeSettings.notaryName;
    const cleanRole = signerRole.trim() || t('roles.notary');
    const sha256Hash = await computeSignatureSha256(
      `${cleanName}|${cleanRole}|${signedAt}|${dataUrl.slice(0, 128)}`
    );
    onAddSignature({
      id: `esig-${Date.now()}`,
      signerName: cleanName,
      signerRole: cleanRole,
      dataUrl,
      signedAt,
      sha256Hash,
    });
    handleClearCanvas();
  };

  const handleUploadSignatureFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const signedAt = new Date().toISOString();
      const cleanName = signerName.trim() || officeSettings.notaryName;
      const cleanRole = signerRole.trim() || t('roles.notary');
      const sha256Hash = await computeSignatureSha256(
        `${cleanName}|${cleanRole}|${signedAt}|${dataUrl.slice(0, 128)}`
      );
      onAddSignature({
        id: `esig-up-${Date.now()}`,
        signerName: cleanName,
        signerRole: cleanRole,
        dataUrl,
        signedAt,
        sha256Hash,
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleApplyPresetStamp = () => {
    const labelMap: Record<typeof selectedStampPreset, string> = {
      NOTARY_OFFICIAL: t('signatureTools.stampNotaryOfficial'),
      CERTIFIED_COPY: t('signatureTools.stampCertifiedCopy'),
      REGISTERED_MINUTE: t('signatureTools.stampRegisteredMinute'),
    };
    onAddStamp({
      id: `stamp-${Date.now()}`,
      stampType: selectedStampPreset,
      label: labelMap[selectedStampPreset],
      appliedAt: new Date().toISOString(),
      appliedBy: signerName.trim() || officeSettings.notaryName,
    });
  };

  const handleUploadCustomStamp = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      onAddStamp({
        id: `stamp-custom-${Date.now()}`,
        stampType: 'CUSTOM_UPLOAD',
        label: file.name,
        customImageUrl: dataUrl,
        appliedAt: new Date().toISOString(),
        appliedBy: signerName.trim() || officeSettings.notaryName,
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h3 className="text-xs sm:text-sm font-semibold text-[#0F172A] inline-flex items-center gap-1.5">
            <PenTool className="w-3.5 h-3.5 text-[#B45309]" />
            <span>{t('signatureTools.title')}</span>
          </h3>
          {!compact && (
            <p className="text-[11px] text-[#475569] mt-0.5">
              {t('signatureTools.subtitle')}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F8FAFC] border border-slate-200 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveMode('pad')}
            className={`px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer ${
              activeMode === 'pad'
                ? 'bg-[#0F172A] text-white'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {t('signatureTools.padTab')}
          </button>
          <button
            type="button"
            onClick={() => setActiveMode('upload')}
            className={`px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer ${
              activeMode === 'upload'
                ? 'bg-[#0F172A] text-white'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {t('signatureTools.uploadTab')}
          </button>
          <button
            type="button"
            onClick={() => setActiveMode('stamps')}
            className={`px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer ${
              activeMode === 'stamps'
                ? 'bg-[#0F172A] text-white'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {t('signatureTools.stampsTab')}
          </button>
        </div>
      </div>

      {/* Signer / Actor Meta */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
        <div>
          <label className="block text-[11px] font-semibold text-[#475569] mb-1">
            {t('signatureTools.signerNameLabel')}
          </label>
          <input
            type="text"
            value={signerName}
            onChange={(e) => setSignerName(e.target.value)}
            className="w-full h-8 px-2.5 text-xs bg-[#F8FAFC] border border-slate-200 rounded-lg text-[#0F172A]"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-[#475569] mb-1">
            {t('signatureTools.signerRoleLabel')}
          </label>
          <input
            type="text"
            value={signerRole}
            onChange={(e) => setSignerRole(e.target.value)}
            className="w-full h-8 px-2.5 text-xs bg-[#F8FAFC] border border-slate-200 rounded-lg text-[#0F172A]"
          />
        </div>
      </div>

      {/* Mode 1: Freehand Canvas Pad */}
      {activeMode === 'pad' && (
        <div className="space-y-2.5">
          <p className="text-[11px] text-[#475569]">
            {t('signatureTools.drawHint')}
          </p>
          <div className="border border-dashed border-slate-300 rounded-lg bg-[#F8FAFC] overflow-hidden">
            <canvas
              ref={canvasRef}
              width={560}
              height={150}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              className="w-full h-36 bg-white touch-none cursor-crosshair block"
            />
          </div>
          {padError && (
            <p className="text-[11px] font-medium text-red-700">{padError}</p>
          )}
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleClearCanvas}
              className="h-8 px-3 bg-white border border-slate-200 hover:border-[#0F172A] text-xs font-medium text-[#475569] rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Eraser className="w-3.5 h-3.5" />
              <span>{t('signatureTools.clearPad')}</span>
            </button>
            <button
              type="button"
              onClick={handleApplyDrawnSignature}
              className="h-8 px-3.5 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>{t('signatureTools.applySignature')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Mode 2: Upload PNG/JPG Signature */}
      {activeMode === 'upload' && (
        <div className="p-4 bg-[#F8FAFC] border border-dashed border-slate-300 rounded-lg text-center space-y-2">
          <Upload className="w-5 h-5 text-[#B45309] mx-auto" />
          <p className="text-xs text-[#475569]">
            {t('signatureTools.uploadSignatureHint')}
          </p>
          <label className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>{t('signatureTools.uploadSignatureLabel')}</span>
            <input
              type="file"
              accept="image/png,image/jpeg"
              className="hidden"
              onChange={handleUploadSignatureFile}
            />
          </label>
        </div>
      )}

      {/* Mode 3: Official Notary Stamps */}
      {activeMode === 'stamps' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {(
              [
                ['NOTARY_OFFICIAL', t('signatureTools.stampNotaryOfficial')],
                ['CERTIFIED_COPY', t('signatureTools.stampCertifiedCopy')],
                ['REGISTERED_MINUTE', t('signatureTools.stampRegisteredMinute')],
              ] as const
            ).map(([preset, label]) => (
              <button
                key={preset}
                type="button"
                onClick={() => setSelectedStampPreset(preset)}
                className={`p-2.5 text-xs font-medium rounded-lg border text-start cursor-pointer transition-colors ${
                  selectedStampPreset === preset
                    ? 'border-[#0F172A] bg-[#F8FAFC] text-[#0F172A] font-semibold'
                    : 'border-slate-200 text-[#475569] hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <Stamp className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
                  <span className="truncate">{label}</span>
                </div>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="h-8 px-3 bg-white border border-slate-200 hover:border-[#0F172A] text-xs font-medium text-[#0F172A] rounded-lg inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>{t('signatureTools.stampCustomUpload')}</span>
              <input
                type="file"
                accept="image/png,image/jpeg"
                className="hidden"
                onChange={handleUploadCustomStamp}
              />
            </label>

            <button
              type="button"
              onClick={handleApplyPresetStamp}
              className="h-8 px-3.5 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Stamp className="w-3.5 h-3.5 text-amber-400" />
              <span>{t('signatureTools.applyStamp')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Applied Signatures & Stamps Summary */}
      {(signatures.length > 0 || stamps.length > 0) && (
        <div className="pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="space-y-2">
            <p className="font-semibold text-[#0F172A] text-[11px]">
              {t('signatureTools.appliedSignatures')} ({signatures.length})
            </p>
            {signatures.length === 0 ? (
              <p className="text-[11px] text-[#475569]">
                {t('signatureTools.noSignaturesYet')}
              </p>
            ) : (
              signatures.map((sig) => (
                <div
                  key={sig.id}
                  className="p-2.5 bg-[#F8FAFC] border border-slate-200 rounded-lg flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={sig.dataUrl}
                      alt={sig.signerName}
                      className="h-10 w-20 object-contain bg-white border border-slate-200 rounded shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="font-semibold text-[#0F172A] truncate">
                        {sig.signerName} ({sig.signerRole})
                      </p>
                      <p className="text-[10px] font-mono-tabular text-[#475569] truncate">
                        {formatDate(sig.signedAt, true)}
                      </p>
                      <p
                        dir="ltr"
                        className="text-[10px] font-mono-tabular text-emerald-700 inline-flex items-center gap-1"
                      >
                        <ShieldCheck className="w-3 h-3 shrink-0" />
                        <span>
                          {t('signatureTools.shaSealPrefix')} {sig.sha256Hash.slice(0, 10)}
                        </span>
                      </p>
                    </div>
                  </div>
                  {onRemoveSignature && (
                    <button
                      type="button"
                      onClick={() => onRemoveSignature(sig.id)}
                      className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      aria-label={t('signatureTools.removeBtn')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="space-y-2">
            <p className="font-semibold text-[#0F172A] text-[11px]">
              {t('signatureTools.appliedStamps')} ({stamps.length})
            </p>
            {stamps.length === 0 ? (
              <p className="text-[11px] text-[#475569]">
                {t('signatureTools.noStampsYet')}
              </p>
            ) : (
              stamps.map((stp) => (
                <div
                  key={stp.id}
                  className="p-2.5 bg-[#F8FAFC] border border-slate-200 rounded-lg flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <OfficialStampVisual stamp={stp} officeSettings={officeSettings} />
                    <div className="min-w-0">
                      <p className="font-semibold text-[#0F172A] truncate">
                        {stp.label}
                      </p>
                      <p className="text-[10px] font-mono-tabular text-[#475569]">
                        {formatDate(stp.appliedAt, true)}
                      </p>
                    </div>
                  </div>
                  {onRemoveStamp && (
                    <button
                      type="button"
                      onClick={() => onRemoveStamp(stp.id)}
                      className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      aria-label={t('signatureTools.removeBtn')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
