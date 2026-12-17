import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Crop,
  Download,
  Eye,
  FileCheck2,
  FileText,
  History,
  IdCard,
  Plus,
  Printer,
  RotateCcw,
  RotateCw,
  ScanLine,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Stamp,
  Upload,
} from 'lucide-react';
import { CONTRACT_TYPES } from '../data/mockDossiers';
import { useI18n } from '../i18n/I18nContext';
import {
  confirmOcrExtractionApi,
  requestDeedDraft,
  runOcrExtraction,
  saveDeedDraftVersionApi,
  updateDeedDraftStatusApi,
} from '../lib/apiClient';
import {
  ContractType,
  DeedClause,
  DeedDraftVersion,
  DeedMissingItem,
  Dossier,
  ElectronicSignatureRecord,
  OcrExtractionPayload,
  OfficeSettings,
  OfficialStampRecord,
} from '../types/notary';
import { OfficialStampVisual, SignatureAndStampTools } from './SignatureAndStampTools';

interface StudioViewProps {
  dossiers: Dossier[];
  initialDossierId?: string | null;
  initialTab?: 'ocr' | 'drafting';
  officeSettings: OfficeSettings;
  canValidateRecords: boolean;
  draftVersions: DeedDraftVersion[];
  onApplyOcrToDossier: (
    dossierId: string,
    extraction: OcrExtractionPayload,
    fileName: string,
    markOfficial: boolean
  ) => void;
  onSaveDraftVersion: (draft: DeedDraftVersion) => void;
  onToggleValidateDraft: (versionId: string) => void;
  onSelectDossier: (dossierId: string) => void;
}

type FramePreset = 'full' | 'cin' | 'titre';

const FRAME_ASPECTS: Record<FramePreset, { label: string; cropRatio: number }> = {
  full: { label: 'Full Page A4', cropRatio: 1 },
  cin: { label: 'CIN / ID Card', cropRatio: 0.72 },
  titre: { label: 'Titre Foncier', cropRatio: 0.88 },
};

async function buildProcessedImageFile(
  imgElement: HTMLImageElement,
  fileName: string,
  rotateDeg: number,
  deskewDeg: number,
  highContrast: boolean,
  preset: FramePreset
): Promise<File> {
  const totalRad = ((rotateDeg + deskewDeg) * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(totalRad));
  const absSin = Math.abs(Math.sin(totalRad));

  const srcW = imgElement.naturalWidth || imgElement.width;
  const srcH = imgElement.naturalHeight || imgElement.height;

  const cropFactor = FRAME_ASPECTS[preset].cropRatio;
  const cropW = Math.round(srcW * cropFactor);
  const cropH = Math.round(srcH * cropFactor);
  const cropX = Math.round((srcW - cropW) / 2);
  const cropY = Math.round((srcH - cropH) / 2);

  const outW = Math.max(1, Math.round(cropW * absCos + cropH * absSin));
  const outH = Math.max(1, Math.round(cropW * absSin + cropH * absCos));

  const maxDim = 2000;
  const scale = Math.min(1, maxDim / Math.max(outW, outH));

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(outW * scale));
  canvas.height = Math.max(1, Math.round(outH * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas processing unavailable in this browser.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (highContrast) {
    ctx.filter = 'grayscale(100%) contrast(135%) brightness(104%)';
  }

  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(totalRad);
  ctx.scale(scale, scale);
  ctx.drawImage(
    imgElement,
    cropX,
    cropY,
    cropW,
    cropH,
    -cropW / 2,
    -cropH / 2,
    cropW,
    cropH
  );

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.92)
  );
  if (!blob) {
    throw new Error('Could not encode scanned image.');
  }

  const baseName = fileName.replace(/\.[^.]+$/, '') || 'scan';
  return new File([blob], `${baseName}_scanned.jpg`, { type: 'image/jpeg' });
}

async function cropBoxDataUrl(
  imageUrl: string,
  box: [number, number, number, number]
): Promise<string | undefined> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const [ymin, xmin, ymax, xmax] = box;
        const sx = Math.max(0, Math.floor((xmin / 1000) * img.naturalWidth));
        const sy = Math.max(0, Math.floor((ymin / 1000) * img.naturalHeight));
        const sw = Math.max(16, Math.ceil(((xmax - xmin) / 1000) * img.naturalWidth));
        const sh = Math.max(16, Math.ceil(((ymax - ymin) / 1000) * img.naturalHeight));
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 280 / Math.max(sw, sh));
        canvas.width = Math.max(16, Math.round(sw * scale));
        canvas.height = Math.max(16, Math.round(sh * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(undefined);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(undefined);
      }
    };
    img.onerror = () => resolve(undefined);
    img.src = imageUrl;
  });
}

export function StudioView({
  dossiers,
  initialDossierId,
  initialTab = 'ocr',
  officeSettings,
  canValidateRecords,
  draftVersions,
  onApplyOcrToDossier,
  onSaveDraftVersion,
  onToggleValidateDraft,
  onSelectDossier,
}: StudioViewProps) {
  const {
    t,
    formatMad,
    formatNumber,
    translateContractType,
    translatePartyRole,
  } = useI18n();
  const [activeTab, setActiveTab] = useState<'ocr' | 'drafting'>(initialTab);
  const [targetDossierId, setTargetDossierId] = useState<string>(
    initialDossierId || dossiers[0]?.id || ''
  );

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialDossierId) {
      setTargetDossierId(initialDossierId);
    }
  }, [initialDossierId]);

  const targetDossier = useMemo(
    () => dossiers.find((d) => d.id === targetDossierId) || dossiers[0],
    [dossiers, targetDossierId]
  );

  // ---------------- OCR SCANNER STATE ----------------
  const [ocrMode, setOcrMode] = useState<'single' | 'dual_cin'>('single');
  const [scanFile, setScanFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [frontFile, setFrontFile] = useState<File | null>(null);
  const [frontPreviewUrl, setFrontPreviewUrl] = useState<string | null>(null);
  const [backFile, setBackFile] = useState<File | null>(null);
  const [backPreviewUrl, setBackPreviewUrl] = useState<string | null>(null);
  const [showOriginalScan, setShowOriginalScan] = useState(false);

  const [isPdfFile, setIsPdfFile] = useState(false);
  const [rotateDeg, setRotateDeg] = useState(0);
  const [deskewDeg, setDeskewDeg] = useState(0);
  const [highContrast, setHighContrast] = useState(true);
  const [framePreset, setFramePreset] = useState<FramePreset>('full');
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [extraction, setExtraction] = useState<OcrExtractionPayload | null>(null);
  const [ocrExtractionId, setOcrExtractionId] = useState<string | null>(null);
  const [ocrFileHash, setOcrFileHash] = useState<string | null>(null);
  const [markOfficialOnApply, setMarkOfficialOnApply] = useState(false);
  const [applySuccessNotice, setApplySuccessNotice] = useState<string | null>(null);
  const imgPreviewRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (frontPreviewUrl) URL.revokeObjectURL(frontPreviewUrl);
    };
  }, [frontPreviewUrl]);

  useEffect(() => {
    return () => {
      if (backPreviewUrl) URL.revokeObjectURL(backPreviewUrl);
    };
  }, [backPreviewUrl]);

  const validateSelectedFile = (file: File): 'pdf' | 'image' | null => {
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!ext || !['pdf', 'jpg', 'jpeg', 'png'].includes(ext)) {
      setOcrError(t('studio.ocr.invalidFormat'));
      return null;
    }
    if (file.size > 10 * 1024 * 1024) {
      setOcrError(t('studio.ocr.fileTooLarge'));
      return null;
    }
    return ext === 'pdf' ? 'pdf' : 'image';
  };

  const handleFileSelected = (e: ChangeEvent<HTMLInputElement>) => {
    setOcrError(null);
    setApplySuccessNotice(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const kind = validateSelectedFile(file);
    if (!kind) return;

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setScanFile(file);
    setIsPdfFile(kind === 'pdf');
    setPreviewUrl(kind === 'pdf' ? null : URL.createObjectURL(file));
    setRotateDeg(0);
    setDeskewDeg(0);
    setExtraction(null);
    setOcrExtractionId(null);
    setOcrFileHash(null);
  };

  const handleDualSideSelected = (
    side: 'front' | 'back',
    e: ChangeEvent<HTMLInputElement>
  ) => {
    setOcrError(null);
    setApplySuccessNotice(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const kind = validateSelectedFile(file);
    if (!kind) return;

    if (side === 'front') {
      if (frontPreviewUrl) URL.revokeObjectURL(frontPreviewUrl);
      setFrontFile(file);
      setFrontPreviewUrl(kind === 'pdf' ? null : URL.createObjectURL(file));
    } else {
      if (backPreviewUrl) URL.revokeObjectURL(backPreviewUrl);
      setBackFile(file);
      setBackPreviewUrl(kind === 'pdf' ? null : URL.createObjectURL(file));
    }
    setExtraction(null);
    setOcrExtractionId(null);
    setOcrFileHash(null);
  };

  const handleRunOcr = async () => {
    setOcrLoading(true);
    setOcrError(null);
    setApplySuccessNotice(null);

    try {
      let res;
      if (ocrMode === 'dual_cin') {
        if (!frontFile) {
          setOcrLoading(false);
          return;
        }
        res = await runOcrExtraction(
          { frontFile, backFile: backFile || undefined },
          targetDossier?.id
        );
      } else {
        if (!scanFile) {
          setOcrLoading(false);
          return;
        }
        let uploadFile = scanFile;
        if (!isPdfFile && !showOriginalScan && imgPreviewRef.current) {
          uploadFile = await buildProcessedImageFile(
            imgPreviewRef.current,
            scanFile.name,
            rotateDeg,
            deskewDeg,
            highContrast,
            framePreset
          );
        }
        res = await runOcrExtraction(uploadFile, targetDossier?.id);
      }

      const nextExtraction: OcrExtractionPayload = { ...res.extraction };
      const resolveUrlForSide = (side: 'front' | 'back' | 'single') => {
        if (ocrMode === 'dual_cin') {
          return side === 'back' ? backPreviewUrl || frontPreviewUrl : frontPreviewUrl;
        }
        return previewUrl;
      };

      if (nextExtraction.detectedSignatures?.length) {
        nextExtraction.detectedSignatures = await Promise.all(
          nextExtraction.detectedSignatures.map(async (sig) => {
            const src = resolveUrlForSide(sig.pageOrSide);
            const croppedDataUrl = src
              ? await cropBoxDataUrl(src, sig.boundingBox)
              : undefined;
            return { ...sig, croppedDataUrl };
          })
        );
      }

      if (nextExtraction.detectedStamps?.length) {
        nextExtraction.detectedStamps = await Promise.all(
          nextExtraction.detectedStamps.map(async (st) => {
            const src = resolveUrlForSide(st.pageOrSide);
            const croppedDataUrl = src
              ? await cropBoxDataUrl(src, st.boundingBox)
              : undefined;
            return { ...st, croppedDataUrl };
          })
        );
      }

      setExtraction(nextExtraction);
      setOcrExtractionId(res.extractionId || null);
      setOcrFileHash(res.fileHash || null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'OCR extraction failed.';
      setOcrError(msg);
    } finally {
      setOcrLoading(false);
    }
  };

  const updateExtractionField = (
    key: keyof Pick<
      OcrExtractionPayload,
      | 'documentCategory'
      | 'fullName'
      | 'cinOrRc'
      | 'idIssueOrExpiryDate'
      | 'addressFromBack'
      | 'city'
      | 'birthDate'
      | 'parentNames'
      | 'titreFoncier'
      | 'conservationFonciere'
      | 'propertyAreaSqm'
      | 'propertyAddress'
      | 'amountMad'
      | 'documentDate'
      | 'summary'
    >,
    value: string
  ) => {
    setExtraction((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, [key]: value };
      if (
        updated.mergedPartyCandidate &&
        (key === 'fullName' ||
          key === 'cinOrRc' ||
          key === 'city' ||
          key === 'addressFromBack' ||
          key === 'idIssueOrExpiryDate')
      ) {
        updated.mergedPartyCandidate = {
          ...updated.mergedPartyCandidate,
          fullName: updated.fullName,
          cinOrRc: updated.cinOrRc,
          city: updated.city || updated.mergedPartyCandidate.city,
          address: updated.addressFromBack || updated.mergedPartyCandidate.address,
          expiryDate: updated.idIssueOrExpiryDate,
        };
      }
      return updated;
    });
  };

  const handleApplyOcr = async () => {
    if (!extraction || !targetDossier) return;
    setOcrError(null);
    if (ocrExtractionId) {
      try {
        await confirmOcrExtractionApi(ocrExtractionId, {
          dossierId: targetDossier.id,
          correctedFields: {
            documentCategory: extraction.documentCategory,
            fullName: extraction.fullName,
            cinOrRc: extraction.cinOrRc,
            idIssueOrExpiryDate: extraction.idIssueOrExpiryDate,
            addressFromBack: extraction.addressFromBack || '',
            city: extraction.city || '',
            titreFoncier: extraction.titreFoncier,
            conservationFonciere: extraction.conservationFonciere,
            propertyAreaSqm: extraction.propertyAreaSqm,
            propertyAddress: extraction.propertyAddress,
            amountMad: extraction.amountMad,
            documentDate: extraction.documentDate,
          },
          markOfficial: canValidateRecords && markOfficialOnApply,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not confirm OCR extraction.';
        setOcrError(msg);
        return;
      }
    }
    const appliedName =
      ocrMode === 'dual_cin'
        ? `${frontFile?.name || 'CIN_Recto.jpg'}${backFile ? ` + ${backFile.name}` : ''}`
        : scanFile?.name || 'SmartScan_OCR.jpg';
    onApplyOcrToDossier(
      targetDossier.id,
      extraction,
      appliedName,
      canValidateRecords && markOfficialOnApply
    );
    setApplySuccessNotice(
      canValidateRecords && markOfficialOnApply
        ? t('studio.ocr.appliedOfficial', { dossierId: targetDossier.id })
        : t('studio.ocr.appliedAiPending', { dossierId: targetDossier.id })
    );
  };

  // ---------------- DEED DRAFTING STUDIO STATE ----------------
  const [templateType, setTemplateType] = useState<ContractType>(
    targetDossier?.contractType || 'Real Estate Sale'
  );
  const [languageMode, setLanguageMode] = useState<
    'Bilingual FR/AR' | 'Français' | 'العربية'
  >('Bilingual FR/AR');
  const [customInstructions, setCustomInstructions] = useState('');
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);

  const [draftTitle, setDraftTitle] = useState<string>(
    `Projet d’Acte — ${targetDossier?.title || 'Nouveau Dossier'}`
  );
  const [draftPreamble, setDraftPreamble] = useState<string>(
    `Par-devant Maître ${officeSettings.notaryName}, Notaire à ${officeSettings.city}, ont comparu les parties identifiées au dossier ${targetDossier?.id || ''}.`
  );
  const [clauses, setClauses] = useState<DeedClause[]>([
    {
      id: 'cl-init-1',
      title: 'Article 1 — Comparution & Identité des Parties',
      frenchText: targetDossier
        ? targetDossier.parties
            .map((p) => `${p.role}: ${p.fullName} (CIN/RC: ${p.cinOrRc})`)
            .join(' ; ')
        : 'À compléter après vérification des CIN.',
      arabicText:
        'حضر أمام الأستاذ الموثق الأطراف المصرح بهويتهم في الملف بعد التحقق من بطاقاتهم الوطنية.',
    },
    {
      id: 'cl-init-2',
      title: 'Article 2 — Désignation & Origine de Propriété',
      frenchText: targetDossier?.propertyTitle
        ? `Bien objet du Titre Foncier ${targetDossier.propertyTitle.titreFoncier} (${targetDossier.propertyTitle.conservation}), sis à ${targetDossier.propertyTitle.address}, d’une superficie de ${targetDossier.propertyTitle.surfaceSqm} m².`
        : 'Désignation du bien ou objet social selon les pièces vérifiées.',
      arabicText:
        'يتعلق العقد بالملك المقيد بالرسم العقاري المذكور أعلاه وفق شهادة الملكية المحينة.',
    },
  ]);
  const [missingItems, setMissingItems] = useState<DeedMissingItem[]>([]);
  const [reviewChecklist, setReviewChecklist] = useState<string[]>([
    'Verify original CINs and marital status of all signatories',
    'Confirm DGI Quitus Fiscal validity date prior to execution',
    'Reconcile certified bank cheque / escrow deposit before signature',
  ]);
  const [activeVersionId, setActiveVersionId] = useState<string | null>(null);
  const [activeServerDraftId, setActiveServerDraftId] = useState<string | null>(null);
  const [draftSignatures, setDraftSignatures] = useState<ElectronicSignatureRecord[]>([]);
  const [draftStamps, setDraftStamps] = useState<OfficialStampRecord[]>([]);

  useEffect(() => {
    if (targetDossier) {
      setTemplateType(targetDossier.contractType);
      setDraftTitle(`Projet d’Acte — ${targetDossier.title}`);
      setDraftPreamble(
        `Par-devant Maître ${officeSettings.notaryName}, Notaire à ${officeSettings.city}, ont comparu les parties identifiées au dossier ${targetDossier.id}.`
      );
      setClauses([
        {
          id: `cl-init-1-${targetDossier.id}`,
          title: 'Article 1 — Comparution & Identité des Parties',
          frenchText: targetDossier.parties
            .map((p) => `${p.role}: ${p.fullName} (CIN/RC: ${p.cinOrRc})`)
            .join(' ; '),
          arabicText:
            'حضر أمام الأستاذ الموثق الأطراف المصرح بهويتهم في الملف بعد التحقق من بطاقاتهم الوطنية.',
        },
        {
          id: `cl-init-2-${targetDossier.id}`,
          title: 'Article 2 — Désignation & Origine de Propriété',
          frenchText: targetDossier.propertyTitle
            ? `Bien objet du Titre Foncier ${targetDossier.propertyTitle.titreFoncier} (${targetDossier.propertyTitle.conservation}), sis à ${targetDossier.propertyTitle.address}, d’une superficie de ${targetDossier.propertyTitle.surfaceSqm} m².`
            : 'Désignation du bien ou objet social selon les pièces vérifiées.',
          arabicText:
            'يتعلق العقد بالملك المقيد بالرسم العقاري المذكور أعلاه وفق شهادة الملكية المحينة.',
        },
      ]);
      setMissingItems([]);
      setActiveVersionId(null);
      setActiveServerDraftId(null);
      setDraftSignatures([]);
      setDraftStamps([]);
      setDraftNotice(null);
      setDraftError(null);
    }
  }, [targetDossier?.id]);

  const dossierVersions = useMemo(
    () => draftVersions.filter((v) => v.dossierId === targetDossier?.id),
    [draftVersions, targetDossier?.id]
  );

  const activeSavedVersion = useMemo(
    () => dossierVersions.find((v) => v.versionId === activeVersionId) || null,
    [dossierVersions, activeVersionId]
  );

  const handleGenerateDeedDraft = async () => {
    if (!targetDossier) return;
    setDraftLoading(true);
    setDraftError(null);
    setDraftNotice(null);

    try {
      const dossierContext = {
        id: targetDossier.id,
        title: targetDossier.title,
        contractType: templateType,
        propertyTitle: targetDossier.propertyTitle || null,
        corporateInfo: targetDossier.corporateInfo || null,
        parties: targetDossier.parties.map((p) => ({
          role: p.role,
          fullName: p.fullName,
          cinOrRc: p.cinOrRc,
          city: p.city,
        })),
        missingDocuments: targetDossier.checklist
          .filter((c) => c.status === 'Missing' || c.status === 'Expiring Soon')
          .map((c) => `${c.title} (${c.status})`),
        ocrExtracted: extraction || null,
      };

      const res = await requestDeedDraft({
        contractType: templateType,
        languageMode,
        dossierContext,
        customInstructions: customInstructions.trim() || undefined,
      });

      setDraftTitle(res.draft.title);
      setDraftPreamble(res.draft.preamble);
      setClauses(res.draft.clauses);
      setMissingItems(res.draft.missingItems);
      setReviewChecklist(res.draft.notaryReviewChecklist);
      setActiveVersionId(null);
      setActiveServerDraftId(res.draftId || null);
      setDraftNotice(t('studio.drafting.generatedNotice'));
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Could not generate deed draft.';
      setDraftError(msg);
    } finally {
      setDraftLoading(false);
    }
  };

  const handleSaveVersion = async () => {
    if (!targetDossier) return;
    setDraftError(null);
    if (activeServerDraftId) {
      try {
        await saveDeedDraftVersionApi(activeServerDraftId, {
          title: draftTitle,
          preamble: draftPreamble,
          clauses,
          missingItems,
          notaryReviewChecklist: reviewChecklist,
          note: 'Saved from Studio editor',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not save deed draft version.';
        setDraftError(msg);
        return;
      }
    }
    const nextNum = dossierVersions.length + 1;
    const versionId = `ver-${Date.now()}`;
    const newVersion: DeedDraftVersion = {
      versionId,
      versionLabel: `v1.${nextNum - 1}`,
      dossierId: targetDossier.id,
      contractType: templateType,
      languageMode,
      title: draftTitle,
      preamble: draftPreamble,
      clauses,
      missingItems,
      notaryReviewChecklist: reviewChecklist,
      createdAt: new Date().toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      }),
      validationStatus: 'AI_DRAFT_PENDING_REVIEW',
      signatures: draftSignatures,
      stamps: draftStamps,
    };
    onSaveDraftVersion(newVersion);
    setActiveVersionId(versionId);
    setDraftNotice(
      t('studio.drafting.savedVersionNotice', {
        label: newVersion.versionLabel,
        dossierId: targetDossier.id,
      })
    );
  };

  const handleLoadVersion = (ver: DeedDraftVersion) => {
    setActiveVersionId(ver.versionId);
    setDraftTitle(ver.title);
    setDraftPreamble(ver.preamble);
    setClauses(ver.clauses);
    setMissingItems(ver.missingItems);
    setReviewChecklist(ver.notaryReviewChecklist);
    setLanguageMode(ver.languageMode);
    setDraftSignatures(ver.signatures || []);
    setDraftStamps(ver.stamps || []);
  };

  const syncSignaturesAndStampsToActiveVersion = (
    nextSigs: ElectronicSignatureRecord[],
    nextStamps: OfficialStampRecord[]
  ) => {
    setDraftSignatures(nextSigs);
    setDraftStamps(nextStamps);
    if (activeSavedVersion) {
      onSaveDraftVersion({
        ...activeSavedVersion,
        signatures: nextSigs,
        stamps: nextStamps,
      });
    }
  };

  const handleAddClause = () => {
    setClauses((prev) => [
      ...prev,
      {
        id: `cl-${Date.now()}`,
        title: t('studio.drafting.newClauseDefault', {
          index: formatNumber(prev.length + 1),
        }),
        frenchText: '',
        arabicText: '',
      },
    ]);
  };

  const handleExportDraftText = () => {
    const validationHeader =
      activeSavedVersion?.validationStatus === 'NOTARY_VALIDATED'
        ? `STATUT: VALIDÉ PAR MAÎTRE ${officeSettings.notaryName}`
        : 'STATUT: PROJET ASSISTÉ PAR IA — EN ATTENTE DE VALIDATION DU NOTAIRE';

    const signatureLines = [
      ...draftSignatures.map(
        (sig) =>
          `[SIGNATURE ÉLECTRONIQUE] ${sig.signerName} (${sig.signerRole}) | ${sig.signedAt} | SHA-256: ${sig.sha256Hash}`
      ),
      ...draftStamps.map(
        (stp) =>
          `[CACHET NOTARIAL] ${stp.label} | ${stp.appliedBy} | ${stp.appliedAt}`
      ),
    ];

    const content = [
      `ROYAUME DU MAROC — ÉTUDE NOTARIALE ${officeSettings.notaryName} (${officeSettings.city})`,
      `Tél: ${officeSettings.phone}`,
      validationHeader,
      `Dossier: ${targetDossier?.id || ''} | Acte: ${templateType}`,
      '='.repeat(72),
      draftTitle,
      '',
      draftPreamble,
      '',
      ...clauses.flatMap((c) => [
        `### ${c.title}`,
        c.frenchText ? `[FR] ${c.frenchText}` : '',
        c.arabicText ? `[AR] ${c.arabicText}` : '',
        '',
      ]),
      ...(signatureLines.length > 0 ? ['='.repeat(72), ...signatureLines] : []),
    ]
      .filter((line) => line !== undefined)
      .join('\n');

    const blob = new Blob(['\uFEFF' + content], {
      type: 'text/plain;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${targetDossier?.id || 'Projet_Acte'}_Draft.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const getConfidenceTone = (conf?: 'High' | 'Medium' | 'Low') => {
    if (conf === 'High') return 'text-emerald-700';
    if (conf === 'Medium') return 'text-[#B45309]';
    return 'text-red-700';
  };

  const findFieldMeta = (fieldKey: string) =>
    extraction?.fieldConfidences.find(
      (f) => f.field.toLowerCase() === fieldKey.toLowerCase()
    );

  const findConfidence = (fieldKey: string) => findFieldMeta(fieldKey)?.confidence;

  const findSourceHint = (fieldKey: string) =>
    extraction?.sourceHints?.find(
      (h) => h.field.toLowerCase() === fieldKey.toLowerCase()
    )?.regionHint;

  const translateConfidence = (conf: 'High' | 'Medium' | 'Low') => {
    if (conf === 'High') return t('studio.ocr.confidence.high');
    if (conf === 'Medium') return t('studio.ocr.confidence.medium');
    return t('studio.ocr.confidence.low');
  };

  const canRunOcr =
    ocrMode === 'dual_cin' ? Boolean(frontFile) : Boolean(scanFile);

  return (
    <div className="space-y-6">
      {/* Header & Workspace Selector */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4 no-print">
        <div>
          <p className="text-xs font-medium text-[#475569]">
            {t('studio.eyebrow', {
              notaryName: officeSettings.notaryName,
              city: officeSettings.city,
            })}
          </p>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A] mt-0.5">
            {t('studio.title')}
          </h1>
          <p className="text-sm text-[#475569] mt-0.5">
            {t('studio.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={targetDossier?.id || ''}
            onChange={(e) => setTargetDossierId(e.target.value)}
            aria-label={t('accounting.dossierRequired')}
            className="h-9 px-3 text-xs font-medium bg-[#F8FAFC] border border-slate-200 rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0F172A] max-w-[260px]"
          >
            {dossiers.map((d) => (
              <option key={d.id} value={d.id}>
                {d.id} — {d.title}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-[#F8FAFC] border border-slate-200 rounded-lg">
            <button
              onClick={() => setActiveTab('ocr')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'ocr'
                  ? 'bg-[#0F172A] text-white'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span>{t('studio.tabOcr')}</span>
            </button>
            <button
              onClick={() => setActiveTab('drafting')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'drafting'
                  ? 'bg-[#0F172A] text-white'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{t('studio.tabDrafting')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* TAB 1: SMART SCAN OCR */}
      {activeTab === 'ocr' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Start: Capture & Edge/Crop/Deskew Preview */}
          <section className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#0F172A]">
                  {t('studio.ocr.step1Title')}
                </h2>
                <p className="text-xs text-[#475569] mt-0.5">
                  {t('studio.ocr.step1Sub')}
                </p>
              </div>
              <Crop className="w-4 h-4 text-[#B45309] shrink-0" />
            </div>

            {/* Single vs Dual CIN Mode Toggle */}
            <div className="flex items-center gap-1 p-1 bg-[#F8FAFC] border border-slate-200 rounded-lg">
              <button
                type="button"
                onClick={() => setOcrMode('single')}
                className={`flex-1 py-1.5 px-3 text-xs font-semibold rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  ocrMode === 'single'
                    ? 'bg-[#0F172A] text-white'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                <ScanLine className="w-3.5 h-3.5" />
                <span>{t('studio.ocr.modeSingle')}</span>
              </button>
              <button
                type="button"
                onClick={() => setOcrMode('dual_cin')}
                className={`flex-1 py-1.5 px-3 text-xs font-semibold rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  ocrMode === 'dual_cin'
                    ? 'bg-[#0F172A] text-white'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                <IdCard className="w-3.5 h-3.5" />
                <span>{t('studio.ocr.modeDualCin')}</span>
              </button>
            </div>

            {ocrMode === 'single' ? (
              <>
                {/* Capture & Upload Buttons */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="min-h-[44px] px-4 py-2.5 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer">
                    <Camera className="w-4 h-4 text-amber-400" />
                    <span>{t('studio.ocr.captureCamera')}</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={handleFileSelected}
                    />
                  </label>

                  <label className="min-h-[44px] px-4 py-2.5 bg-[#F8FAFC] hover:bg-slate-100 border border-slate-200 text-[#0F172A] text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer">
                    <Upload className="w-4 h-4 text-[#475569]" />
                    <span>{t('studio.ocr.uploadFile')}</span>
                    <input
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                      className="hidden"
                      onChange={handleFileSelected}
                    />
                  </label>
                </div>

                {/* Original vs Processed View Toggle */}
                {scanFile && !isPdfFile && (
                  <div className="flex items-center justify-between px-3 py-2 bg-[#F8FAFC] border border-slate-200 rounded-lg text-xs">
                    <span className="font-medium text-[#475569]">
                      {t('studio.ocr.originalPreservedLabel')}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setShowOriginalScan(false)}
                        className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                          !showOriginalScan
                            ? 'bg-[#0F172A] text-white'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {t('studio.ocr.viewProcessed')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowOriginalScan(true)}
                        className={`px-2.5 py-1 rounded text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                          showOriginalScan
                            ? 'bg-amber-700 text-white'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        <Eye className="w-3 h-3" />
                        <span>{t('studio.ocr.viewOriginal')}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Interactive Preview Frame */}
                <div className="relative bg-slate-950 rounded-xl overflow-hidden min-h-[280px] flex items-center justify-center border border-slate-800 p-4">
                  {!scanFile ? (
                    <div className="text-center space-y-2 py-10">
                      <ScanLine className="w-8 h-8 text-amber-400 mx-auto" />
                      <p className="text-xs font-medium text-slate-200">
                        {t('studio.ocr.noDocumentTitle')}
                      </p>
                      <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                        {t('studio.ocr.noDocumentSub')}
                      </p>
                    </div>
                  ) : isPdfFile ? (
                    <div className="text-center space-y-2 py-10">
                      <FileCheck2 className="w-9 h-9 text-amber-400 mx-auto" />
                      <p dir="ltr" className="text-sm font-semibold text-white">
                        {scanFile.name}
                      </p>
                      <p className="text-xs font-mono-tabular text-slate-300">
                        {t('studio.ocr.pdfReady', {
                          size: (scanFile.size / 1024).toFixed(1),
                        })}
                      </p>
                    </div>
                  ) : (
                    <div className="relative flex items-center justify-center w-full max-h-[360px] overflow-hidden">
                      <img
                        ref={imgPreviewRef}
                        src={previewUrl || ''}
                        alt="Document scan preview"
                        className="max-h-[340px] w-auto object-contain transition-transform duration-150"
                        style={
                          showOriginalScan
                            ? undefined
                            : {
                                transform: `rotate(${rotateDeg + deskewDeg}deg) scale(${
                                  framePreset === 'full'
                                    ? 1
                                    : framePreset === 'cin'
                                    ? 1.15
                                    : 1.07
                                })`,
                                filter: highContrast
                                  ? 'grayscale(100%) contrast(135%) brightness(104%)'
                                  : undefined,
                              }
                        }
                      />
                      {!showOriginalScan && (
                        <div
                          className="pointer-events-none absolute inset-4 border border-amber-400/70 rounded-lg"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  )}
                </div>

                {/* Smart Edge / Crop / Deskew Toolbar */}
                {scanFile && !isPdfFile && !showOriginalScan && (
                  <div className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-xl space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#0F172A] inline-flex items-center gap-1.5">
                        <SlidersHorizontal className="w-3.5 h-3.5 text-[#B45309]" />
                        <span>{t('studio.ocr.cropDeskewTitle')}</span>
                      </span>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setRotateDeg((r) => (r - 90) % 360)}
                          dir="ltr"
                          className="h-7 px-2 bg-white border border-slate-200 rounded-md text-[11px] font-medium text-[#0F172A] hover:border-[#0F172A] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>-90°</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setRotateDeg((r) => (r + 90) % 360)}
                          dir="ltr"
                          className="h-7 px-2 bg-white border border-slate-200 rounded-md text-[11px] font-medium text-[#0F172A] hover:border-[#0F172A] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCw className="w-3 h-3" />
                          <span>+90°</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setHighContrast((c) => !c)}
                          className={`h-7 px-2.5 border rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                            highContrast
                              ? 'bg-[#0F172A] border-[#0F172A] text-white'
                              : 'bg-white border-slate-200 text-[#0F172A]'
                          }`}
                        >
                          {t('studio.ocr.scanContrast')}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                      <div>
                        <div className="flex items-center justify-between text-[11px] text-[#475569] mb-1">
                          <span>{t('studio.ocr.fineDeskew')}</span>
                          <span
                            dir="ltr"
                            className="font-mono-tabular font-semibold text-[#0F172A]"
                          >
                            {deskewDeg > 0 ? `+${deskewDeg}°` : `${deskewDeg}°`}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-10}
                          max={10}
                          step={0.5}
                          value={deskewDeg}
                          onChange={(e) => setDeskewDeg(Number(e.target.value))}
                          className="w-full accent-[#0F172A]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-[#475569] mb-1">
                          {t('studio.ocr.framingPreset')}
                        </label>
                        <select
                          value={framePreset}
                          onChange={(e) => setFramePreset(e.target.value as FramePreset)}
                          className="w-full h-8 px-2 text-xs bg-white border border-slate-200 rounded-md text-[#0F172A]"
                        >
                          <option value="full">{t('studio.ocr.presets.full')}</option>
                          <option value="cin">{t('studio.ocr.presets.cin')}</option>
                          <option value="titre">{t('studio.ocr.presets.titre')}</option>
                        </select>
                      </div>
                    </div>
                  </div>
                )}
              </>
            ) : (
              /* Dual CIN Recto + Verso Upload & Side-by-Side Frame */
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="border border-slate-200 rounded-xl p-3 bg-[#F8FAFC] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#0F172A]">
                      {t('studio.ocr.frontSideLabel')}
                    </span>
                    <label className="px-2.5 py-1 bg-[#0F172A] hover:bg-slate-800 text-white text-[11px] font-semibold rounded-md cursor-pointer inline-flex items-center gap-1">
                      <Upload className="w-3 h-3" />
                      <span>{t('studio.ocr.uploadSide')}</span>
                      <input
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                        className="hidden"
                        onChange={(e) => handleDualSideSelected('front', e)}
                      />
                    </label>
                  </div>
                  <div className="bg-slate-950 rounded-lg h-44 flex items-center justify-center overflow-hidden p-2">
                    {frontPreviewUrl ? (
                      <img
                        src={frontPreviewUrl}
                        alt="CIN Recto"
                        className="max-h-40 w-auto object-contain"
                      />
                    ) : frontFile ? (
                      <span dir="ltr" className="text-xs text-white font-mono-tabular">
                        {frontFile.name}
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400 text-center px-3">
                        {t('studio.ocr.frontSideHint')}
                      </span>
                    )}
                  </div>
                </div>

                <div className="border border-slate-200 rounded-xl p-3 bg-[#F8FAFC] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#0F172A]">
                      {t('studio.ocr.backSideLabel')}
                    </span>
                    <label className="px-2.5 py-1 bg-white border border-slate-300 hover:border-[#0F172A] text-[#0F172A] text-[11px] font-semibold rounded-md cursor-pointer inline-flex items-center gap-1">
                      <Upload className="w-3 h-3" />
                      <span>{t('studio.ocr.uploadSide')}</span>
                      <input
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                        className="hidden"
                        onChange={(e) => handleDualSideSelected('back', e)}
                      />
                    </label>
                  </div>
                  <div className="bg-slate-950 rounded-lg h-44 flex items-center justify-center overflow-hidden p-2">
                    {backPreviewUrl ? (
                      <img
                        src={backPreviewUrl}
                        alt="CIN Verso"
                        className="max-h-40 w-auto object-contain"
                      />
                    ) : backFile ? (
                      <span dir="ltr" className="text-xs text-white font-mono-tabular">
                        {backFile.name}
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400 text-center px-3">
                        {t('studio.ocr.backSideHint')}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}

            {ocrError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-medium text-red-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{ocrError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={!canRunOcr || ocrLoading}
              onClick={handleRunOcr}
              className="w-full min-h-[44px] px-4 bg-[#0F172A] hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Sparkles className="w-4 h-4 text-amber-400" />
              <span>
                {ocrLoading ? t('studio.ocr.runningOcr') : t('studio.ocr.runOcr')}
              </span>
            </button>
          </section>

          {/* End: Structured OCR Results + Verify & Apply */}
          <section className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-[#0F172A]">
                  {t('studio.ocr.step2Title')}
                </h2>
                <p className="text-xs text-[#475569] mt-0.5">
                  {t('studio.ocr.step2Sub')}{' '}
                  <span
                    dir="ltr"
                    className="inline-block font-mono-tabular font-semibold text-[#0F172A]"
                  >
                    {targetDossier?.id}
                  </span>
                </p>
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                <span className="text-[11px] font-semibold text-[#B45309]">
                  {t('studio.ocr.aiNeedsReviewBadge')}
                </span>
                {extraction?.overallConfidencePercent !== undefined && (
                  <span
                    dir="ltr"
                    className="text-[11px] font-mono-tabular font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200"
                  >
                    {t('studio.ocr.overallConfidenceLabel', {
                      percent: formatNumber(extraction.overallConfidencePercent),
                    })}
                  </span>
                )}
              </div>
            </div>

            {applySuccessNotice && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-medium text-emerald-800 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{applySuccessNotice}</span>
                </span>
                {targetDossier && (
                  <button
                    onClick={() => onSelectDossier(targetDossier.id)}
                    className="font-semibold underline shrink-0 cursor-pointer"
                  >
                    {t('studio.ocr.openDossier')}
                  </button>
                )}
              </div>
            )}

            {!extraction ? (
              <div className="p-8 bg-[#F8FAFC] border border-slate-200 rounded-xl text-center space-y-2">
                <FileText className="w-7 h-7 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold text-[#0F172A]">
                  {t('studio.ocr.awaitingTitle')}
                </p>
                <p className="text-xs text-[#475569] max-w-sm mx-auto leading-relaxed">
                  {t('studio.ocr.awaitingSub')}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {ocrFileHash && (
                  <div className="px-3 py-2 bg-[#F8FAFC] border border-slate-200 rounded-lg flex items-center justify-between gap-2 text-[11px] text-[#475569]">
                    <span className="font-medium">
                      {t('studio.ocr.sha256Integrity')}
                    </span>
                    <span dir="ltr" className="font-mono-tabular text-[#0F172A]">
                      {ocrFileHash.slice(0, 16)}…
                    </span>
                  </div>
                )}

                {extraction.mergedPartyCandidate && (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0F172A]">
                        {t('studio.ocr.mergedCandidateTitle')}
                      </span>
                      {extraction.mergedPartyCandidate.mergedFromSides && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                          {t('studio.ocr.mergedDualBadge')}
                        </span>
                      )}
                    </div>
                    <p className="text-[#475569]">
                      {extraction.mergedPartyCandidate.fullName} ·{' '}
                      <span dir="ltr" className="font-mono-tabular font-semibold text-[#0F172A]">
                        {extraction.mergedPartyCandidate.cinOrRc}
                      </span>
                      {extraction.mergedPartyCandidate.city
                        ? ` · ${extraction.mergedPartyCandidate.city}`
                        : ''}
                    </p>
                  </div>
                )}

                {extraction.warnings.length > 0 && (
                  <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl space-y-1 text-xs text-[#0F172A]">
                    <p className="font-semibold text-[#B45309]">
                      {t('studio.ocr.warningsTitle')}
                    </p>
                    <ul className="list-disc ps-4 space-y-0.5 text-[#475569]">
                      {extraction.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {(
                    [
                      ['documentCategory', t('studio.ocr.fields.documentCategory'), false],
                      ['fullName', t('studio.ocr.fields.fullName'), false],
                      ['cinOrRc', t('studio.ocr.fields.cinOrRc'), true],
                      [
                        'idIssueOrExpiryDate',
                        t('studio.ocr.fields.idIssueOrExpiryDate'),
                        true,
                      ],
                      ['city', t('studio.ocr.fields.city'), false],
                      ['birthDate', t('studio.ocr.fields.birthDate'), true],
                      ['titreFoncier', t('studio.ocr.fields.titreFoncier'), true],
                      [
                        'conservationFonciere',
                        t('studio.ocr.fields.conservationFonciere'),
                        false,
                      ],
                      ['propertyAreaSqm', t('studio.ocr.fields.propertyAreaSqm'), true],
                      ['amountMad', t('studio.ocr.fields.amountMad'), true],
                      ['documentDate', t('studio.ocr.fields.documentDate'), true],
                    ] as const
                  ).map(([key, label, isLtr]) => {
                    const meta = findFieldMeta(key);
                    const conf = meta?.confidence;
                    const pct = meta?.confidencePercent;
                    const hint = findSourceHint(key);
                    return (
                      <div key={key}>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-semibold text-[#475569]">
                            {label}
                          </label>
                          {conf && (
                            <span
                              className={`text-[10px] font-semibold ${getConfidenceTone(
                                conf
                              )}`}
                            >
                              {translateConfidence(conf)}
                              {pct !== undefined ? ` (${formatNumber(pct)}%)` : ''}{' '}
                              {t('studio.ocr.confSuffix')}
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          dir={isLtr ? 'ltr' : undefined}
                          value={extraction[key] || ''}
                          onChange={(e) => updateExtractionField(key, e.target.value)}
                          placeholder={t('studio.ocr.notDetected')}
                          className="w-full h-8 px-2.5 text-xs bg-[#F8FAFC] border border-slate-200 rounded-lg text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#0F172A]"
                        />
                        {hint && (
                          <p className="text-[10px] text-slate-400 mt-0.5 truncate">
                            {hint}
                          </p>
                        )}
                      </div>
                    );
                  })}

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                      {t('studio.ocr.fields.addressFromBack')}
                    </label>
                    <input
                      type="text"
                      value={extraction.addressFromBack || ''}
                      onChange={(e) =>
                        updateExtractionField('addressFromBack', e.target.value)
                      }
                      placeholder={t('studio.ocr.notDetected')}
                      className="w-full h-8 px-2.5 text-xs bg-[#F8FAFC] border border-slate-200 rounded-lg text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#0F172A]"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                      {t('studio.ocr.fields.propertyAddress')}
                    </label>
                    <input
                      type="text"
                      value={extraction.propertyAddress}
                      onChange={(e) =>
                        updateExtractionField('propertyAddress', e.target.value)
                      }
                      className="w-full h-8 px-2.5 text-xs bg-[#F8FAFC] border border-slate-200 rounded-lg text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#0F172A]"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                      {t('studio.ocr.fields.summary')}
                    </label>
                    <textarea
                      rows={2}
                      value={extraction.summary}
                      onChange={(e) => updateExtractionField('summary', e.target.value)}
                      className="w-full p-2.5 text-xs bg-[#F8FAFC] border border-slate-200 rounded-lg text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#0F172A]"
                    />
                  </div>
                </div>

                {/* Extracted Signatures & Official Stamps Preview */}
                {((extraction.detectedSignatures?.length || 0) > 0 ||
                  (extraction.detectedStamps?.length || 0) > 0) && (
                  <div className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-xl space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#0F172A] inline-flex items-center gap-1.5">
                        <Stamp className="w-3.5 h-3.5 text-[#B45309]" />
                        <span>{t('studio.ocr.extractedSealsTitle')}</span>
                      </span>
                      <span className="text-[11px] font-mono-tabular text-[#475569]">
                        {formatNumber(
                          (extraction.detectedSignatures?.length || 0) +
                            (extraction.detectedStamps?.length || 0)
                        )}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {extraction.detectedSignatures?.map((sig, i) => (
                        <div
                          key={`sig-${i}`}
                          className="p-2 bg-white border border-slate-200 rounded-lg flex items-center gap-2.5"
                        >
                          {sig.croppedDataUrl && (
                            <img
                              src={sig.croppedDataUrl}
                              alt={sig.label}
                              className="w-16 h-12 object-contain border border-slate-100 rounded bg-slate-50 shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold text-[#0F172A] truncate">
                              {sig.label}
                            </p>
                            <p className="text-[10px] text-[#475569]">
                              {sig.pageOrSide} · {formatNumber(sig.confidencePercent)}%
                            </p>
                          </div>
                        </div>
                      ))}
                      {extraction.detectedStamps?.map((st, i) => (
                        <div
                          key={`stp-${i}`}
                          className="p-2 bg-white border border-slate-200 rounded-lg flex items-center gap-2.5"
                        >
                          {st.croppedDataUrl && (
                            <img
                              src={st.croppedDataUrl}
                              alt={st.label}
                              className="w-16 h-12 object-contain border border-slate-100 rounded bg-slate-50 shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold text-[#0F172A] truncate">
                              {st.label}
                            </p>
                            {st.textInStamp && (
                              <p className="text-[10px] text-[#475569] truncate">
                                {st.textInStamp}
                              </p>
                            )}
                            <p className="text-[10px] text-emerald-700 font-semibold">
                              {st.pageOrSide} · {formatNumber(st.confidencePercent)}%
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Apply & Verify Controls */}
                <div className="pt-3 border-t border-slate-200 space-y-3">
                  {canValidateRecords && (
                    <label className="flex items-center gap-2 text-xs text-[#0F172A] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={markOfficialOnApply}
                        onChange={(e) => setMarkOfficialOnApply(e.target.checked)}
                        className="rounded border-slate-300 accent-[#0F172A]"
                      />
                      <span>{t('studio.ocr.markOfficialLabel')}</span>
                    </label>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleApplyOcr}
                      className="flex-1 min-h-[42px] px-4 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      <span>
                        {t('studio.ocr.applyToDossier', {
                          dossierId: targetDossier?.id || '',
                        })}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('drafting')}
                      className="min-h-[42px] px-4 bg-[#F8FAFC] hover:bg-slate-100 border border-slate-200 text-[#0F172A] text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#B45309]" />
                      <span>{t('studio.ocr.useInDraftStudio')}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: AI-ASSISTED DEED DRAFTING STUDIO */}
      {activeTab === 'drafting' && (
        <div className="space-y-5">
          {/* Controls Bar */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 no-print">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                  {t('studio.drafting.templateLabel')}
                </label>
                <select
                  value={templateType}
                  onChange={(e) => setTemplateType(e.target.value as ContractType)}
                  className="w-full h-9 px-2.5 text-xs bg-[#F8FAFC] border border-slate-200 rounded-lg text-[#0F172A]"
                >
                  {CONTRACT_TYPES.map((ct) => (
                    <option key={ct} value={ct}>
                      {translateContractType(ct)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                  {t('studio.drafting.languageModeLabel')}
                </label>
                <select
                  value={languageMode}
                  onChange={(e) =>
                    setLanguageMode(
                      e.target.value as 'Bilingual FR/AR' | 'Français' | 'العربية'
                    )
                  }
                  className="w-full h-9 px-2.5 text-xs bg-[#F8FAFC] border border-slate-200 rounded-lg text-[#0F172A]"
                >
                  <option value="Bilingual FR/AR">
                    {t('studio.drafting.langBilingual')}
                  </option>
                  <option value="Français">{t('studio.drafting.langFrench')}</option>
                  <option value="العربية">{t('studio.drafting.langArabic')}</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                  {t('studio.drafting.specialConditionsLabel')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={customInstructions}
                    onChange={(e) => setCustomInstructions(e.target.value)}
                    placeholder={t('studio.drafting.specialConditionsPlaceholder')}
                    className="flex-1 h-9 px-3 text-xs bg-[#F8FAFC] border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-[#0F172A]"
                  />
                  <button
                    type="button"
                    disabled={draftLoading || !targetDossier}
                    onClick={handleGenerateDeedDraft}
                    className="h-9 px-4 bg-[#0F172A] hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    <span>
                      {draftLoading
                        ? t('studio.drafting.generatingBtn')
                        : t('studio.drafting.generateBtn')}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {draftError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-medium text-red-800 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{draftError}</span>
              </div>
            )}

            {draftNotice && (
              <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-xs font-medium text-[#0F172A] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#B45309] shrink-0" />
                <span>{draftNotice}</span>
              </div>
            )}
          </section>

          {/* Side-by-Side Workspace */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Start Column: Context, Diagnostics & Version History */}
            <div className="xl:col-span-4 space-y-4 no-print">
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <h2 className="text-sm font-semibold text-[#0F172A]">
                  {t('studio.drafting.verifiedVariables')}
                </h2>
                {targetDossier && (
                  <dl className="space-y-2 text-xs">
                    <div>
                      <dt className="text-[#475569]">
                        {t('studio.drafting.partiesLabel')}
                      </dt>
                      <dd className="font-medium text-[#0F172A] mt-0.5 space-y-0.5">
                        {targetDossier.parties.map((p) => (
                          <div key={p.id}>
                            {translatePartyRole(p.role)}: {p.fullName}{' '}
                            <span
                              dir="ltr"
                              className="inline-block font-mono-tabular text-[#475569]"
                            >
                              ({p.cinOrRc})
                            </span>
                          </div>
                        ))}
                      </dd>
                    </div>
                    {targetDossier.propertyTitle && (
                      <div className="pt-2 border-t border-slate-100">
                        <dt className="text-[#475569]">
                          {t('studio.drafting.tfValueLabel')}
                        </dt>
                        <dd className="font-mono-tabular font-semibold text-[#0F172A] mt-0.5">
                          <span dir="ltr" className="inline-block">
                            {targetDossier.propertyTitle.titreFoncier}
                          </span>{' '}
                          ·{' '}
                          <span dir="ltr" className="inline-block">
                            {formatMad(targetDossier.propertyTitle.declaredValueMad)}
                          </span>
                        </dd>
                      </div>
                    )}
                    {targetDossier.corporateInfo && (
                      <div className="pt-2 border-t border-slate-100">
                        <dt className="text-[#475569]">
                          {t('studio.drafting.companyCapitalLabel')}
                        </dt>
                        <dd className="font-semibold text-[#0F172A] mt-0.5">
                          {targetDossier.corporateInfo.companyName} ·{' '}
                          <span dir="ltr" className="inline-block font-mono-tabular">
                            {formatMad(targetDossier.corporateInfo.capitalMad)}
                          </span>
                        </dd>
                      </div>
                    )}
                  </dl>
                )}
              </section>

              {/* Missing Clauses / Diagnostics */}
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#0F172A]">
                    {t('studio.drafting.missingClauseAlerts')}
                  </h2>
                  <AlertTriangle className="w-4 h-4 text-[#B45309]" />
                </div>

                {missingItems.length === 0 ? (
                  <p className="text-xs text-[#475569]">
                    {t('studio.drafting.missingClauseEmpty')}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {missingItems.map((item, idx) => (
                      <div
                        key={idx}
                        className={`p-3 rounded-lg border text-xs space-y-1 ${
                          item.severity === 'critical'
                            ? 'bg-red-50/70 border-red-200 text-red-900'
                            : 'bg-amber-50/70 border-amber-200 text-[#0F172A]'
                        }`}
                      >
                        <p className="font-semibold">{item.field}</p>
                        <p className="text-[#475569] leading-relaxed">
                          {item.recommendation}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                <div className="pt-3 border-t border-slate-100 space-y-1.5">
                  <p className="text-xs font-semibold text-[#0F172A]">
                    {t('studio.drafting.notaryChecklistTitle')}
                  </p>
                  <ul className="space-y-1 text-xs text-[#475569] list-disc ps-4">
                    {reviewChecklist.map((chk, idx) => (
                      <li key={idx}>{chk}</li>
                    ))}
                  </ul>
                </div>
              </section>

              {/* Version History */}
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#0F172A] inline-flex items-center gap-1.5">
                    <History className="w-4 h-4 text-[#475569]" />
                    <span>
                      {t('studio.drafting.versionHistoryTitle', {
                        count: formatNumber(dossierVersions.length),
                      })}
                    </span>
                  </h2>
                </div>

                {dossierVersions.length === 0 ? (
                  <p className="text-xs text-[#475569]">
                    {t('studio.drafting.noSnapshots')}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {dossierVersions.map((ver) => (
                      <button
                        key={ver.versionId}
                        type="button"
                        onClick={() => handleLoadVersion(ver)}
                        className={`w-full text-start p-2.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                          activeVersionId === ver.versionId
                            ? 'border-[#0F172A] bg-[#F8FAFC]'
                            : 'border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            dir="ltr"
                            className="font-mono-tabular font-semibold text-[#0F172A]"
                          >
                            {ver.versionLabel} · {ver.languageMode}
                          </span>
                          <span
                            dir="ltr"
                            className="font-mono-tabular text-[11px] text-[#475569]"
                          >
                            {ver.createdAt}
                          </span>
                        </div>
                        <p
                          className={`text-[11px] font-medium mt-1 ${
                            ver.validationStatus === 'NOTARY_VALIDATED'
                              ? 'text-emerald-700'
                              : 'text-[#B45309]'
                          }`}
                        >
                          {ver.validationStatus === 'NOTARY_VALIDATED'
                            ? `${t('studio.drafting.statusValidatedByNotary')} (${
                                ver.validatedBy || officeSettings.notaryName
                              })`
                            : t('studio.drafting.statusPendingReview')}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* End Column: Side-by-Side Bilingual Editor & Validation */}
            <section className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
              {/* Draft Trust Status & Actions Bar */}
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-[#F8FAFC]">
                <div className="flex items-center gap-2 text-xs">
                  {activeSavedVersion?.validationStatus === 'NOTARY_VALIDATED' ? (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>
                        {t('studio.drafting.notaryValidatedBanner', {
                          label: activeSavedVersion.versionLabel,
                        })}
                      </span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#B45309]">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{t('studio.drafting.aiDraftBanner')}</span>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 no-print">
                  <button
                    type="button"
                    onClick={handleSaveVersion}
                    className="h-8 px-3 bg-white border border-slate-200 hover:border-[#0F172A] text-xs font-semibold text-[#0F172A] rounded-lg cursor-pointer"
                  >
                    {t('studio.drafting.saveVersion')}
                  </button>

                  {activeSavedVersion && canValidateRecords && (
                    <button
                      type="button"
                      onClick={async () => {
                        setDraftError(null);
                        if (activeServerDraftId) {
                          const nextStatus =
                            activeSavedVersion.validationStatus === 'NOTARY_VALIDATED'
                              ? 'UNDER_REVIEW'
                              : 'APPROVED_BY_NOTARY';
                          try {
                            await updateDeedDraftStatusApi(activeServerDraftId, nextStatus);
                          } catch (err) {
                            const msg = err instanceof Error ? err.message : 'Could not update draft validation.';
                            setDraftError(msg);
                            return;
                          }
                        }
                        onToggleValidateDraft(activeSavedVersion.versionId);
                      }}
                      className={`h-8 px-3 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        activeSavedVersion.validationStatus === 'NOTARY_VALIDATED'
                          ? 'bg-emerald-700 text-white'
                          : 'bg-[#0F172A] hover:bg-slate-800 text-white'
                      }`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>
                        {activeSavedVersion.validationStatus === 'NOTARY_VALIDATED'
                          ? t('studio.drafting.validatedBtn')
                          : t('studio.drafting.validateAsNotaryBtn')}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleExportDraftText}
                    className="h-8 px-3 bg-white border border-slate-200 hover:border-[#0F172A] text-xs font-medium text-[#0F172A] rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t('common.exportTxt')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="h-8 px-3 bg-white border border-slate-200 hover:border-[#0F172A] text-xs font-medium text-[#0F172A] rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{t('common.print')}</span>
                  </button>
                </div>
              </div>

              {/* Editable Deed Canvas */}
              <div className="p-5 sm:p-6 space-y-5">
                <div className="border-b border-slate-200 pb-4 flex items-center justify-between text-xs text-[#475569]">
                  <span>
                    {t('common.officeIdentityLine', {
                      notaryName: officeSettings.notaryName,
                      city: officeSettings.city,
                    })}
                  </span>
                  <span dir="ltr" className="font-mono-tabular">
                    {t('common.phonePrefix')} {officeSettings.phone}
                  </span>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                    {t('studio.drafting.actTitleLabel')}
                  </label>
                  <input
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    className="w-full h-10 px-3 text-sm font-semibold text-[#0F172A] bg-[#F8FAFC] border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-[#0F172A]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                    {t('studio.drafting.preambleLabel')}
                  </label>
                  <textarea
                    rows={3}
                    value={draftPreamble}
                    onChange={(e) => setDraftPreamble(e.target.value)}
                    className="w-full p-3 text-xs leading-relaxed text-[#0F172A] bg-[#F8FAFC] border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-[#0F172A]"
                  />
                </div>

                <div className="space-y-4">
                  {clauses.map((clause, idx) => (
                    <div
                      key={clause.id}
                      className="p-4 border border-slate-200 rounded-xl space-y-3 bg-[#F8FAFC]/60"
                    >
                      <input
                        type="text"
                        value={clause.title}
                        onChange={(e) =>
                          setClauses((prev) =>
                            prev.map((c, i) =>
                              i === idx ? { ...c, title: e.target.value } : c
                            )
                          )
                        }
                        className="w-full h-8 px-2.5 text-xs font-semibold text-[#0F172A] bg-white border border-slate-200 rounded-md"
                      />

                      <div
                        className={`grid gap-3 ${
                          languageMode === 'Bilingual FR/AR'
                            ? 'grid-cols-1 md:grid-cols-2'
                            : 'grid-cols-1'
                        }`}
                      >
                        {languageMode !== 'العربية' && (
                          <div dir="ltr">
                            <label className="block text-[11px] font-medium text-[#475569] mb-1 text-start">
                              {t('studio.drafting.frenchTextLabel')}
                            </label>
                            <textarea
                              rows={4}
                              value={clause.frenchText}
                              onChange={(e) =>
                                setClauses((prev) =>
                                  prev.map((c, i) =>
                                    i === idx
                                      ? { ...c, frenchText: e.target.value }
                                      : c
                                  )
                                )
                              }
                              className="w-full p-2.5 text-xs leading-relaxed text-[#0F172A] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
                            />
                          </div>
                        )}

                        {languageMode !== 'Français' && (
                          <div dir="rtl">
                            <label className="block text-[11px] font-medium text-[#475569] mb-1 text-start">
                              {t('studio.drafting.arabicTextLabel')}
                            </label>
                            <textarea
                              dir="rtl"
                              rows={4}
                              value={clause.arabicText}
                              onChange={(e) =>
                                setClauses((prev) =>
                                  prev.map((c, i) =>
                                    i === idx
                                      ? { ...c, arabicText: e.target.value }
                                      : c
                                  )
                                )
                              }
                              className="w-full p-2.5 text-xs leading-relaxed text-[#0F172A] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleAddClause}
                  className="h-9 px-3.5 bg-white border border-slate-200 hover:border-[#0F172A] text-xs font-semibold text-[#0F172A] rounded-lg inline-flex items-center gap-1.5 cursor-pointer no-print"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('studio.drafting.addClause')}</span>
                </button>

                {/* Printable Signature & Official Notary Stamp Block */}
                {(draftSignatures.length > 0 || draftStamps.length > 0) && (
                  <div className="pt-5 border-t border-slate-200 space-y-3">
                    <p className="text-xs font-semibold text-[#0F172A]">
                      {t('studio.drafting.signaturesAndStampsSection')}
                    </p>
                    <div className="flex flex-wrap items-center gap-6">
                      {draftSignatures.map((sig) => (
                        <div key={sig.id} className="space-y-1 text-xs">
                          <img
                            src={sig.dataUrl}
                            alt={sig.signerName}
                            className="h-14 w-auto object-contain border border-slate-200 rounded bg-white p-1"
                          />
                          <p className="font-semibold text-[#0F172A]">
                            {sig.signerName} ({sig.signerRole})
                          </p>
                          <p
                            dir="ltr"
                            className="text-[10px] font-mono-tabular text-emerald-700"
                          >
                            SHA-256: {sig.sha256Hash.slice(0, 12)}
                          </p>
                        </div>
                      ))}
                      {draftStamps.map((stp) => (
                        <OfficialStampVisual
                          key={stp.id}
                          stamp={stp}
                          officeSettings={officeSettings}
                        />
                      ))}
                    </div>
                  </div>
                )}

                <div className="no-print pt-2">
                  <SignatureAndStampTools
                    officeSettings={officeSettings}
                    signatures={draftSignatures}
                    stamps={draftStamps}
                    onAddSignature={(sig) =>
                      syncSignaturesAndStampsToActiveVersion(
                        [...draftSignatures, sig],
                        draftStamps
                      )
                    }
                    onRemoveSignature={(id) =>
                      syncSignaturesAndStampsToActiveVersion(
                        draftSignatures.filter((s) => s.id !== id),
                        draftStamps
                      )
                    }
                    onAddStamp={(stp) =>
                      syncSignaturesAndStampsToActiveVersion(
                        draftSignatures,
                        [...draftStamps, stp]
                      )
                    }
                    onRemoveStamp={(id) =>
                      syncSignaturesAndStampsToActiveVersion(
                        draftSignatures,
                        draftStamps.filter((s) => s.id !== id)
                      )
                    }
                  />
                </div>
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
