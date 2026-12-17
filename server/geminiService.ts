import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { scrubObjectDeep, scrubSecretsFromText } from './aiSecurity.ts';
import type { OfficeProfile } from './officeSettings.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets to enable AI scanning, deed drafting, and Copilot responses.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface OcrDetectedAsset {
  label: string;
  pageOrSide: 'front' | 'back' | 'single';
  confidencePercent: number;
  boundingBox: [number, number, number, number];
  textInStamp?: string;
}

export interface OcrExtractionResult {
  documentCategory: string;
  fullName: string;
  cinOrRc: string;
  idIssueOrExpiryDate: string;
  addressFromBack?: string;
  city?: string;
  birthDate?: string;
  parentNames?: string;
  titreFoncier: string;
  conservationFonciere: string;
  propertyAreaSqm: string;
  propertyAddress: string;
  amountMad: string;
  documentDate: string;
  summary: string;
  overallConfidencePercent: number;
  mergedPartyCandidate?: {
    fullName: string;
    cinOrRc: string;
    city: string;
    address?: string;
    expiryDate?: string;
    mergedFromSides: boolean;
  };
  detectedSignatures: OcrDetectedAsset[];
  detectedStamps: OcrDetectedAsset[];
  fieldConfidences: Array<{
    field: string;
    value: string;
    confidence: 'High' | 'Medium' | 'Low';
    confidencePercent: number;
  }>;
  sourceHints: Array<{
    field: string;
    regionHint: string;
  }>;
  warnings: string[];
}

export interface OcrInputPart {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  side: 'front' | 'back' | 'single';
}

function clampBoxCoord(val: unknown, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(1000, Math.round(num)));
}

function normalizePercent(val: unknown, level?: 'High' | 'Medium' | 'Low'): number {
  const num = Number(val);
  if (Number.isFinite(num) && num >= 0 && num <= 100) {
    return Math.round(num);
  }
  if (level === 'High') return 94;
  if (level === 'Low') return 55;
  return 78;
}

export async function extractDocumentOcrMulti(
  files: OcrInputPart[]
): Promise<OcrExtractionResult> {
  const ai = getGeminiClient();
  const safeNames = files
    .map((f) => `[${f.side.toUpperCase()}] ${scrubSecretsFromText(f.fileName).slice(0, 120)}`)
    .join(', ');

  const isDual = files.length > 1;
  const prompt = [
    `Analyze the uploaded Moroccan notarial document(s): ${safeNames}.`,
    isDual
      ? 'This is a TWO-SIDED scan (front/recto and back/verso — typically a Moroccan CIN national ID card). Extract front-side fields (fullName, cinOrRc, idIssueOrExpiryDate, birthDate) AND back-side fields (addressFromBack, city, parentNames, back CIN number cross-check) and merge them cleanly into ONE unified mergedPartyCandidate with mergedFromSides=true.'
      : 'Extract structured legal, identity, property, or financial fields. If it is an ID card, extract addressFromBack/city/birthDate if visible.',
    'Leave any field as an empty string "" if it is not present in the document. Never invent missing values.',
    'For numeric values like propertyAreaSqm or amountMad, return plain digits only (e.g. "240" or "3200000").',
    'For EVERY populated field, include fieldConfidences with BOTH confidence ("High"|"Medium"|"Low") AND numeric confidencePercent (0-100), plus overallConfidencePercent (0-100).',
    'Detect ALL visible handwritten signatures (detectedSignatures) and official rubber/ink/embossed stamps or seals (detectedStamps). For each, return pageOrSide ("front"|"back"|"single"), label, numeric confidencePercent (0-100), boundingBox as [ymin, xmin, ymax, xmax] normalized from 0 to 1000, and textInStamp for stamps if legible.',
    'Also provide sourceHints indicating where each field was read and warnings for glare, blur, cutoff edges, or expired IDs.',
  ].join('\n');

  const contentParts: Array<
    | { inlineData: { mimeType: string; data: string } }
    | { text: string }
  > = [];
  for (const file of files) {
    contentParts.push({
      text: `Document Side: ${file.side} (${scrubSecretsFromText(file.fileName).slice(0, 100)})`,
    });
    contentParts.push({
      inlineData: {
        mimeType: file.mimeType,
        data: file.buffer.toString('base64'),
      },
    });
  }
  contentParts.push({ text: prompt });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts: contentParts },
    config: {
      systemInstruction:
        'You are a precision OCR & forensic visual-seal inspection engine for a Moroccan Notary Office (Étude Notariale). Extract only facts, signatures, and stamps visibly supported by the uploaded images/PDFs in French, Arabic, or bilingual format.',
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          documentCategory: { type: Type.STRING },
          fullName: { type: Type.STRING },
          cinOrRc: { type: Type.STRING },
          idIssueOrExpiryDate: { type: Type.STRING },
          addressFromBack: { type: Type.STRING },
          city: { type: Type.STRING },
          birthDate: { type: Type.STRING },
          parentNames: { type: Type.STRING },
          titreFoncier: { type: Type.STRING },
          conservationFonciere: { type: Type.STRING },
          propertyAreaSqm: { type: Type.STRING },
          propertyAddress: { type: Type.STRING },
          amountMad: { type: Type.STRING },
          documentDate: { type: Type.STRING },
          summary: { type: Type.STRING },
          overallConfidencePercent: { type: Type.NUMBER },
          mergedPartyCandidate: {
            type: Type.OBJECT,
            properties: {
              fullName: { type: Type.STRING },
              cinOrRc: { type: Type.STRING },
              city: { type: Type.STRING },
              address: { type: Type.STRING },
              expiryDate: { type: Type.STRING },
              mergedFromSides: { type: Type.BOOLEAN },
            },
          },
          detectedSignatures: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                label: { type: Type.STRING },
                pageOrSide: { type: Type.STRING },
                confidencePercent: { type: Type.NUMBER },
                boundingBox: {
                  type: Type.ARRAY,
                  items: { type: Type.NUMBER },
                },
              },
            },
          },
          detectedStamps: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                label: { type: Type.STRING },
                pageOrSide: { type: Type.STRING },
                confidencePercent: { type: Type.NUMBER },
                textInStamp: { type: Type.STRING },
                boundingBox: {
                  type: Type.ARRAY,
                  items: { type: Type.NUMBER },
                },
              },
            },
          },
          fieldConfidences: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                field: { type: Type.STRING },
                value: { type: Type.STRING },
                confidence: { type: Type.STRING },
                confidencePercent: { type: Type.NUMBER },
              },
            },
          },
          sourceHints: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                field: { type: Type.STRING },
                regionHint: { type: Type.STRING },
              },
            },
          },
          warnings: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
      },
    },
  });

  const raw = (response.text ?? '{}').trim();
  const parsed = JSON.parse(raw) as Partial<OcrExtractionResult>;

  const fieldConfidences = Array.isArray(parsed.fieldConfidences)
    ? parsed.fieldConfidences.map((fc) => {
        const level: 'High' | 'Medium' | 'Low' =
          fc.confidence === 'High' || fc.confidence === 'Medium' || fc.confidence === 'Low'
            ? fc.confidence
            : 'Medium';
        return {
          field: String(fc.field || ''),
          value: String(fc.value || ''),
          confidence: level,
          confidencePercent: normalizePercent(fc.confidencePercent, level),
        };
      })
    : [];

  const computedOverall =
    typeof parsed.overallConfidencePercent === 'number' &&
    Number.isFinite(parsed.overallConfidencePercent)
      ? Math.max(0, Math.min(100, Math.round(parsed.overallConfidencePercent)))
      : fieldConfidences.length > 0
      ? Math.round(
          fieldConfidences.reduce((s, f) => s + f.confidencePercent, 0) /
            fieldConfidences.length
        )
      : 82;

  const normalizeSide = (s: unknown): 'front' | 'back' | 'single' =>
    s === 'front' || s === 'back' || s === 'single' ? s : isDual ? 'front' : 'single';

  const normalizeBox = (box: unknown): [number, number, number, number] => {
    const arr = Array.isArray(box) ? box : [];
    const ymin = clampBoxCoord(arr[0], 100);
    const xmin = clampBoxCoord(arr[1], 100);
    const ymax = Math.max(ymin + 20, clampBoxCoord(arr[2], 300));
    const xmax = Math.max(xmin + 20, clampBoxCoord(arr[3], 400));
    return [ymin, xmin, Math.min(1000, ymax), Math.min(1000, xmax)];
  };

  const detectedSignatures: OcrDetectedAsset[] = Array.isArray(parsed.detectedSignatures)
    ? parsed.detectedSignatures.map((sig, i) => ({
        label: String(sig.label || `Signature ${i + 1}`),
        pageOrSide: normalizeSide(sig.pageOrSide),
        confidencePercent: normalizePercent(sig.confidencePercent, 'Medium'),
        boundingBox: normalizeBox(sig.boundingBox),
      }))
    : [];

  const detectedStamps: OcrDetectedAsset[] = Array.isArray(parsed.detectedStamps)
    ? parsed.detectedStamps.map((st, i) => ({
        label: String(st.label || `Official Stamp ${i + 1}`),
        pageOrSide: normalizeSide(st.pageOrSide),
        confidencePercent: normalizePercent(st.confidencePercent, 'Medium'),
        boundingBox: normalizeBox(st.boundingBox),
        textInStamp: st.textInStamp ? String(st.textInStamp) : undefined,
      }))
    : [];

  const fullName = parsed.fullName || parsed.mergedPartyCandidate?.fullName || '';
  const cinOrRc = parsed.cinOrRc || parsed.mergedPartyCandidate?.cinOrRc || '';
  const city = parsed.city || parsed.mergedPartyCandidate?.city || '';
  const addressFromBack = parsed.addressFromBack || parsed.mergedPartyCandidate?.address || '';

  return {
    documentCategory:
      parsed.documentCategory || (isDual ? 'CIN Nationale (Recto + Verso)' : 'General Notarial Document'),
    fullName,
    cinOrRc,
    idIssueOrExpiryDate: parsed.idIssueOrExpiryDate || '',
    ...(addressFromBack ? { addressFromBack } : {}),
    ...(city ? { city } : {}),
    ...(parsed.birthDate ? { birthDate: String(parsed.birthDate) } : {}),
    ...(parsed.parentNames ? { parentNames: String(parsed.parentNames) } : {}),
    titreFoncier: parsed.titreFoncier || '',
    conservationFonciere: parsed.conservationFonciere || '',
    propertyAreaSqm: parsed.propertyAreaSqm || '',
    propertyAddress: parsed.propertyAddress || '',
    amountMad: parsed.amountMad || '',
    documentDate: parsed.documentDate || '',
    summary:
      parsed.summary ||
      (isDual
        ? 'Dual Recto/Verso extraction completed. Review merged identity and seals before applying.'
        : 'Extraction completed. Review fields before applying.'),
    overallConfidencePercent: computedOverall,
    mergedPartyCandidate:
      fullName || cinOrRc
        ? {
            fullName: parsed.mergedPartyCandidate?.fullName || fullName,
            cinOrRc: parsed.mergedPartyCandidate?.cinOrRc || cinOrRc,
            city: parsed.mergedPartyCandidate?.city || city,
            address: parsed.mergedPartyCandidate?.address || addressFromBack,
            expiryDate: parsed.mergedPartyCandidate?.expiryDate || parsed.idIssueOrExpiryDate || '',
            mergedFromSides: isDual || Boolean(parsed.mergedPartyCandidate?.mergedFromSides),
          }
        : undefined,
    detectedSignatures,
    detectedStamps,
    fieldConfidences,
    sourceHints: Array.isArray(parsed.sourceHints)
      ? parsed.sourceHints.map((sh) => ({
          field: String(sh.field || ''),
          regionHint: String(sh.regionHint || ''),
        }))
      : [],
    warnings: Array.isArray(parsed.warnings) ? parsed.warnings.map(String) : [],
  };
}

export async function extractDocumentOcr(
  buffer: Buffer,
  mimeType: string,
  fileName: string
): Promise<OcrExtractionResult> {
  return extractDocumentOcrMulti([{ buffer, mimeType, fileName, side: 'single' }]);
}

export interface DeedDraftClause {
  id: string;
  title: string;
  frenchText: string;
  arabicText: string;
}

export interface DeedDraftMissingItem {
  severity: 'critical' | 'warning';
  field: string;
  recommendation: string;
}

export interface DeedDraftResponse {
  title: string;
  preamble: string;
  clauses: DeedDraftClause[];
  missingItems: DeedDraftMissingItem[];
  notaryReviewChecklist: string[];
}

export async function generateNotarialDeedDraft(params: {
  contractType: string;
  languageMode: 'Bilingual FR/AR' | 'Français' | 'العربية';
  dossierContext: Record<string, unknown>;
  customInstructions?: string;
  officeSettings: OfficeProfile;
}): Promise<DeedDraftResponse> {
  const ai = getGeminiClient();
  const safeContext = scrubObjectDeep(params.dossierContext);
  const safeInstructions = params.customInstructions
    ? scrubSecretsFromText(params.customInstructions).slice(0, 1000)
    : '';

  const prompt = [
    `Draft a structured Moroccan notarial deed outline for contract type: "${params.contractType}".`,
    `Preferred language mode: ${params.languageMode}.`,
    `Notary Office: Maître ${params.officeSettings.notaryName}, Ville: ${params.officeSettings.city}, Tél: ${params.officeSettings.phone}.`,
    `Dossier Data (JSON): ${JSON.stringify(safeContext)}`,
    safeInstructions ? `Additional Notary Instructions: ${safeInstructions}` : '',
    'Requirements:',
    '- Generate 5 to 6 essential legal clauses (Comparution des Parties, Objet & Désignation, Prix / Montant & Paiement, Déclarations Fiscales & Origine de Propriété, Frais & Élection de Domicile, Lecture & Clôture).',
    '- For each clause, provide clear formal French text and formal Arabic legal text (or concise equivalent in the requested language).',
    '- Where any mandatory party CIN, Titre Foncier, Quitus, or bank reference is missing from the Dossier Data, insert an explicit "[À COMPLÉTER / غير مكتمل]" placeholder in the clause AND report it inside missingItems.',
    '- Include a concise notaryReviewChecklist of statutory checks under Moroccan Law 32-09.',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction:
        'You are an AI legal drafting assistant for a Moroccan Notary Office (Loi 32-09). Produce rigorous, formal, AI-assisted deed drafts clearly intended for final Notary review and validation.',
      thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          preamble: { type: Type.STRING },
          clauses: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                title: { type: Type.STRING },
                frenchText: { type: Type.STRING },
                arabicText: { type: Type.STRING },
              },
            },
          },
          missingItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                severity: { type: Type.STRING },
                field: { type: Type.STRING },
                recommendation: { type: Type.STRING },
              },
            },
          },
          notaryReviewChecklist: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
      },
    },
  });

  const raw = (response.text ?? '{}').trim();
  const parsed = JSON.parse(raw) as Partial<DeedDraftResponse>;
  return {
    title: parsed.title || `${params.contractType} — AI Draft`,
    preamble: parsed.preamble || '',
    clauses: Array.isArray(parsed.clauses)
      ? parsed.clauses.map((c, idx) => ({
          id: String(c.id || `clause-${idx + 1}`),
          title: String(c.title || `Clause ${idx + 1}`),
          frenchText: String(c.frenchText || ''),
          arabicText: String(c.arabicText || ''),
        }))
      : [],
    missingItems: Array.isArray(parsed.missingItems)
      ? parsed.missingItems.map((m) => ({
          severity: m.severity === 'critical' ? 'critical' : 'warning',
          field: String(m.field || 'Unspecified field'),
          recommendation: String(m.recommendation || 'Verify prior to signature.'),
        }))
      : [],
    notaryReviewChecklist: Array.isArray(parsed.notaryReviewChecklist)
      ? parsed.notaryReviewChecklist.map(String)
      : [],
  };
}

export interface CopilotChatResponse {
  reply: string;
  citedDossierIds: string[];
  citedDocumentIds: string[];
}

export async function runNotaryCopilotChat(params: {
  mode: 'STAFF' | 'CLIENT_SAFE';
  message: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  contextSummary: Record<string, unknown>;
  officeSettings: OfficeProfile;
}): Promise<CopilotChatResponse> {
  const ai = getGeminiClient();
  const safeContext = scrubObjectDeep(params.contextSummary);
  const safeMessage = scrubSecretsFromText(params.message).slice(0, 2000);

  const systemInstruction =
    params.mode === 'CLIENT_SAFE'
      ? [
          `You are the Client-Safe Virtual Receptionist for Étude Notariale ${params.officeSettings.notaryName} in ${params.officeSettings.city}.`,
          `Office Phone: ${params.officeSettings.phone}. Working Hours: ${params.officeSettings.workingHours}. Google Maps Directions: ${params.officeSettings.mapsUrl}.`,
          'STRICT PRIVACY RULES:',
          '- Only share high-level milestone progress, pending client document uploads, upcoming appointment details, and general Moroccan notarial guidance.',
          '- NEVER reveal internal office notes, staff discussions, fee ledgers, or confidential third-party details.',
          '- Respond warmly, concisely, and accurately in the language of the user (French, Arabic, or English).',
          '- Return citedDossierIds and citedDocumentIds strictly from the provided Public Client Context when referenced (or empty arrays).',
          `Public Client Context: ${JSON.stringify(safeContext)}`,
        ].join('\n')
      : [
          `You are the AI Copilot for Étude Notariale ${params.officeSettings.notaryName} (${params.officeSettings.city}, Tél: ${params.officeSettings.phone}, Horaires: ${params.officeSettings.workingHours}).`,
          'Assist the Notary, Clercs, and Comptable with dossier readiness, ANCFCC / DGI procedure steps, client-funds vs. office-fees accounting summaries, and drafting follow-up notes.',
          'Always remind or note when legal/tax interpretations require final Notary or Expert-Comptable verification.',
          'Respond concisely with structured bullet points or draft text ready to copy.',
          'List any specific dossier IDs (e.g. DOS-2026-0412) and document names/IDs referenced in your answer inside citedDossierIds and citedDocumentIds.',
          `Active Workspace Context: ${JSON.stringify(safeContext)}`,
        ].join('\n');

  const conversationContents = [
    ...params.history.slice(-8).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: scrubSecretsFromText(m.content).slice(0, 2000) }],
    })),
    {
      role: 'user',
      parts: [{ text: safeMessage }],
    },
  ];

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: conversationContents,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reply: { type: Type.STRING },
          citedDossierIds: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          citedDocumentIds: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
      },
    },
  });

  const raw = (response.text ?? '{}').trim();
  const parsed = JSON.parse(raw) as Partial<CopilotChatResponse>;
  const reply = typeof parsed.reply === 'string' ? parsed.reply.trim() : '';
  if (!reply) {
    throw new Error('The AI assistant returned an empty response.');
  }
  return {
    reply,
    citedDossierIds: Array.isArray(parsed.citedDossierIds)
      ? parsed.citedDossierIds.map(String).slice(0, 20)
      : [],
    citedDocumentIds: Array.isArray(parsed.citedDocumentIds)
      ? parsed.citedDocumentIds.map(String).slice(0, 20)
      : [],
  };
}
