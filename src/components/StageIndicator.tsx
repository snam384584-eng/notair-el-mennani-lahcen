import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileEdit,
  Landmark,
  PenTool,
} from 'lucide-react';
import { DossierStage, DocumentStatus } from '../types/notary';
import { useI18n } from '../i18n/I18nContext';

export function StageText({ stage }: { stage: DossierStage }) {
  const { translateStage } = useI18n();
  const label = translateStage(stage);

  switch (stage) {
    case 'Missing Docs':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B45309] whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    case 'Drafting':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] whitespace-nowrap">
          <FileEdit className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    case 'Ready to Sign':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F172A] whitespace-nowrap">
          <PenTool className="w-3.5 h-3.5 shrink-0 text-[#B45309]" />
          <span>{label}</span>
        </span>
      );
    case 'Registration / ANCFCC':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 whitespace-nowrap">
          <Landmark className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    case 'Completed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
  }
}

export function DocStatusText({ status }: { status: DocumentStatus }) {
  const { translateDocStatus } = useI18n();
  const label = translateDocStatus(status);

  switch (status) {
    case 'Verified':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    case 'Received':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    case 'Expiring Soon':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B45309] whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    case 'Missing':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
  }
}
