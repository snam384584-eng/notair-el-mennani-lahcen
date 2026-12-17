import { FormEvent, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  DatabaseBackup,
  ExternalLink,
  Globe,
  MapPin,
  Phone,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import {
  BackupMetadataItem,
  fetchBackupsList,
  restoreBackupApi,
  saveOfficeSettings,
  triggerDatabaseBackup,
} from '../lib/apiClient';
import { useI18n } from '../i18n/I18nContext';
import { Locale } from '../i18n/types';
import { OfficeSettings } from '../types/notary';

export type StaffRbacRole = 'NOTARY' | 'CLERC' | 'ACCOUNTANT' | 'ADMIN';

interface AuditRow {
  id: string;
  userId: string;
  userEmail?: string;
  action: string;
  entityType: string;
  entityId: string;
  ipAddress: string;
  timestamp?: { toDate?: () => Date } | string;
}

interface StaffUserRow {
  id: string;
  uid: string;
  fullName: string;
  email: string;
  role: StaffRbacRole;
  isActive: boolean;
}

interface GovernanceViewProps {
  isAuthenticated: boolean;
  currentRole: StaffRbacRole;
  officeSettings: OfficeSettings;
  onUpdateOfficeSettings: (next: OfficeSettings) => void;
  onSignIn: () => void;
  onRestoreComplete?: () => Promise<void> | void;
}

function isValidHttpsUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function GovernanceView({
  isAuthenticated,
  currentRole,
  officeSettings,
  onUpdateOfficeSettings,
  onSignIn,
  onRestoreComplete,
}: GovernanceViewProps) {
  const { t, locale, setLocale, formatNumber, formatDate } = useI18n();
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [staffUsers, setStaffUsers] = useState<StaffUserRow[]>([]);
  const [backups, setBackups] = useState<BackupMetadataItem[]>([]);
  const [restoreConfirmFile, setRestoreConfirmFile] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [loading, setLoading] = useState(false);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [notaryName, setNotaryName] = useState(officeSettings.notaryName);
  const [city, setCity] = useState(officeSettings.city);
  const [phone, setPhone] = useState(officeSettings.phone);
  const [mapsUrl, setMapsUrl] = useState(officeSettings.mapsUrl);
  const [defaultLanguage, setDefaultLanguage] = useState<Locale>(
    officeSettings.defaultLanguage || locale
  );
  const [savingOffice, setSavingOffice] = useState(false);
  const [officeSavedMsg, setOfficeSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    setNotaryName(officeSettings.notaryName);
    setCity(officeSettings.city);
    setPhone(officeSettings.phone);
    setMapsUrl(officeSettings.mapsUrl);
    if (officeSettings.defaultLanguage) {
      setDefaultLanguage(officeSettings.defaultLanguage);
    }
  }, [officeSettings]);

  const canManageGovernance =
    isAuthenticated && (currentRole === 'NOTARY' || currentRole === 'ADMIN');

  const translateStaffRole = (role: StaffRbacRole) => {
    switch (role) {
      case 'NOTARY':
        return t('roles.notary');
      case 'CLERC':
        return t('roles.clerc');
      case 'ACCOUNTANT':
        return t('roles.accountant');
      case 'ADMIN':
        return t('roles.admin');
    }
  };

  const loadGovernanceData = async () => {
    if (!canManageGovernance) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const logsQ = query(
        collection(db, 'audit_logs'),
        orderBy('timestamp', 'desc'),
        limit(40)
      );
      const usersQ = query(collection(db, 'users'), limit(50));
      const [logsSnap, usersSnap, backupsRes] = await Promise.all([
        getDocs(logsQ).catch((e) =>
          handleFirestoreError(e, OperationType.LIST, 'audit_logs')
        ),
        getDocs(usersQ).catch((e) =>
          handleFirestoreError(e, OperationType.LIST, 'users')
        ),
        fetchBackupsList().catch(() => ({ backups: [] as BackupMetadataItem[] })),
      ]);

      setAuditLogs(
        logsSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AuditRow, 'id'>),
        }))
      );
      setStaffUsers(
        usersSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<StaffUserRow, 'id'>),
        }))
      );
      setBackups(backupsRes.backups || []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to load governance data.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadGovernanceData();
  }, [canManageGovernance]);

  const handleSaveOfficeProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManageGovernance) return;
    setErrorMsg(null);
    setOfficeSavedMsg(null);

    if (!isValidHttpsUrl(mapsUrl)) {
      setErrorMsg('Google Maps URL must start with https://.');
      return;
    }

    setSavingOffice(true);
    try {
      const res = await saveOfficeSettings({
        notaryName: notaryName.trim(),
        city: city.trim(),
        phone: phone.trim(),
        mapsUrl: mapsUrl.trim(),
        defaultLanguage,
      });
      onUpdateOfficeSettings({ ...res.officeSettings, defaultLanguage });
      setLocale(defaultLanguage);
      setOfficeSavedMsg(t('governance.savedNotice'));
      setTimeout(() => setOfficeSavedMsg(null), 4000);
      loadGovernanceData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to save office profile.'
      );
    } finally {
      setSavingOffice(false);
    }
  };

  const handleRoleChange = async (uid: string, nextRole: StaffRbacRole) => {
    setErrorMsg(null);
    try {
      const target = staffUsers.find((u) => u.uid === uid);
      if (!target) return;
      await updateDoc(doc(db, 'users', uid), {
        role: nextRole,
        updatedAt: serverTimestamp(),
      }).catch((e) =>
        handleFirestoreError(e, OperationType.UPDATE, `users/${uid}`)
      );
      setStaffUsers((prev) =>
        prev.map((u) => (u.uid === uid ? { ...u, role: nextRole } : u))
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to update staff role.'
      );
    }
  };

  const handleRunBackup = async () => {
    setErrorMsg(null);
    try {
      const res = await triggerDatabaseBackup();
      setBackupMessage(
        `${res.backup.fileName} (SHA-256: ${res.backup.sha256.slice(0, 12)}...)`
      );
      loadGovernanceData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Backup failed.');
    }
  };

  const handleConfirmRestoreBackup = async () => {
    if (!restoreConfirmFile) return;
    setRestoring(true);
    setErrorMsg(null);
    try {
      const res = await restoreBackupApi(restoreConfirmFile);
      if (res.officeSettings) {
        onUpdateOfficeSettings(res.officeSettings);
      }
      if (onRestoreComplete) {
        await onRestoreComplete();
      }
      setBackupMessage(
        t('governance.restoreSuccessNotice', {
          fileName: restoreConfirmFile,
          count: formatNumber(res.restoredCounts?.dossiers ?? res.counts?.dossiers ?? 0),
        })
      );
      setRestoreConfirmFile(null);
      loadGovernanceData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Backup restore failed.');
    } finally {
      setRestoring(false);
    }
  };

  const safePreviewMapsUrl = isValidHttpsUrl(officeSettings.mapsUrl)
    ? officeSettings.mapsUrl
    : '#';

  const officeProfileCard = (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Building2 className="w-4 h-4 text-[#0F172A] shrink-0" />
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              {t('governance.profileTitle')}
            </h2>
            <p className="text-xs text-[#475569]">
              {t('governance.profileSub')}
            </p>
          </div>
        </div>
        <span className="text-[11px] font-mono-tabular font-medium text-[#475569]">
          {canManageGovernance
            ? t('governance.editableBadge')
            : t('governance.readOnlyBadge')}
        </span>
      </div>

      <form onSubmit={handleSaveOfficeProfile} className="p-5 space-y-4">
        {officeSavedMsg && (
          <div className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-medium text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{officeSavedMsg}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
              {t('governance.notaryNameLabel')}
            </label>
            <input
              type="text"
              required
              disabled={!canManageGovernance}
              value={notaryName}
              onChange={(e) => setNotaryName(e.target.value)}
              className="w-full h-9 px-3 text-sm bg-white disabled:bg-[#F8FAFC] border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
              {t('governance.cityLabel')}
            </label>
            <input
              type="text"
              required
              disabled={!canManageGovernance}
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full h-9 px-3 text-sm bg-white disabled:bg-[#F8FAFC] border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
              {t('governance.phoneLabel')}
            </label>
            <div className="relative">
              <Phone className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-2.5 pointer-events-none" />
              <input
                type="text"
                dir="ltr"
                required
                disabled={!canManageGovernance}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full h-9 ps-8 pe-3 text-sm font-mono-tabular bg-white disabled:bg-[#F8FAFC] border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
              {t('governance.mapsUrlLabel')}
            </label>
            <div className="relative">
              <MapPin className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-2.5 pointer-events-none" />
              <input
                type="url"
                dir="ltr"
                required
                disabled={!canManageGovernance}
                value={mapsUrl}
                onChange={(e) => setMapsUrl(e.target.value)}
                className="w-full h-9 ps-8 pe-3 text-sm font-mono-tabular bg-white disabled:bg-[#F8FAFC] border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
              />
            </div>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
              {t('governance.defaultLanguageLabel')}
            </label>
            <div className="relative max-w-xs">
              <Globe className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-2.5 pointer-events-none" />
              <select
                disabled={!canManageGovernance}
                value={defaultLanguage}
                onChange={(e) => setDefaultLanguage(e.target.value as Locale)}
                className="w-full h-9 ps-8 pe-3 text-sm bg-white disabled:bg-[#F8FAFC] border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F172A]"
              >
                <option value="ar">العربية (RTL)</option>
                <option value="fr">Français (LTR)</option>
                <option value="en">English (LTR)</option>
              </select>
            </div>
          </div>
        </div>

        <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-4 text-xs text-[#475569]">
            <a
              href={`tel:${officeSettings.phone}`}
              dir="ltr"
              className="inline-flex items-center gap-1.5 text-[#0F172A] hover:text-[#B45309] font-medium"
            >
              <Phone className="w-3.5 h-3.5" />
              <span className="font-mono-tabular">{officeSettings.phone}</span>
            </a>
            <a
              href={safePreviewMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-[#0F172A] hover:text-[#B45309] font-medium"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>{t('governance.openMapsPin')}</span>
            </a>
          </div>

          {canManageGovernance && (
            <button
              type="submit"
              disabled={savingOffice}
              className="h-9 px-4 bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {savingOffice ? t('common.saving') : t('governance.saveProfile')}
              </span>
            </button>
          )}
        </div>
      </form>
    </section>
  );

  if (!isAuthenticated) {
    return (
      <div className="space-y-6">
        {officeProfileCard}
        <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-xl mx-auto text-center space-y-4">
          <ShieldCheck className="w-8 h-8 text-[#0F172A] mx-auto" />
          <h1 className="text-lg font-semibold text-[#0F172A]">
            {t('governance.signInRequiredTitle')}
          </h1>
          <p className="text-xs text-[#475569] leading-relaxed">
            {t('governance.signInRequiredSub')}
          </p>
          <button
            onClick={onSignIn}
            className="px-4 py-2.5 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
          >
            {t('common.signInGoogle')}
          </button>
        </div>
      </div>
    );
  }

  if (!canManageGovernance) {
    return (
      <div className="space-y-6">
        {officeProfileCard}
        <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-xl mx-auto text-center space-y-3">
          <ShieldAlert className="w-8 h-8 text-[#B45309] mx-auto" />
          <h1 className="text-lg font-semibold text-[#0F172A]">
            {t('governance.clearanceRequiredTitle')}
          </h1>
          <p className="text-xs text-[#475569]">
            {t('governance.clearanceRequiredSub', {
              role: translateStaffRole(currentRole),
            })}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A]">
            {t('governance.title')}
          </h1>
          <p className="text-sm text-[#475569] mt-0.5">
            {t('governance.subtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={loadGovernanceData}
            className="h-9 px-3 bg-white border border-slate-200 hover:border-[#0F172A] text-xs font-medium text-[#0F172A] rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('common.refresh')}</span>
          </button>
          <button
            onClick={handleRunBackup}
            className="h-9 px-3.5 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <DatabaseBackup className="w-3.5 h-3.5 text-amber-400" />
            <span>{t('governance.runSnapshot')}</span>
          </button>
        </div>
      </div>

      {backupMessage && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-medium text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span dir="ltr" className="font-mono-tabular">
            {backupMessage}
          </span>
        </div>
      )}

      {errorMsg && (
        <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-xs font-medium text-red-800">
          {errorMsg}
        </div>
      )}

      {officeProfileCard}

      {/* Staff RBAC Directory */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#0F172A]">
            {t('governance.rbacHeading', { count: formatNumber(staffUsers.length) })}
          </h2>
          <span className="text-xs text-[#475569]">
            {t('roles.notary')} · {t('roles.clerc')} · {t('roles.accountant')} ·{' '}
            {t('roles.admin')}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-start border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                <th className="py-2.5 px-5">{t('governance.colStaffMember')}</th>
                <th className="py-2.5 px-4">{t('governance.colEmail')}</th>
                <th className="py-2.5 px-4">{t('governance.colStatus')}</th>
                <th className="py-2.5 px-5 text-end">{t('governance.colRole')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {staffUsers.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="py-6 px-5 text-center text-xs text-[#475569]"
                  >
                    {t('governance.noAdditionalStaff')}
                  </td>
                </tr>
              ) : (
                staffUsers.map((u) => (
                  <tr key={u.uid} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 px-5 font-medium text-[#0F172A]">
                      {u.fullName}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono-tabular text-[#475569]">
                      <span dir="ltr" className="inline-block">
                        {u.email}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span
                        className={
                          u.isActive
                            ? 'text-emerald-700 font-medium'
                            : 'text-red-700'
                        }
                      >
                        {u.isActive
                          ? t('governance.statusActive')
                          : t('governance.statusDisabled')}
                      </span>
                    </td>
                    <td className="py-3 px-5 text-end">
                      <select
                        value={u.role}
                        onChange={(e) =>
                          handleRoleChange(u.uid, e.target.value as StaffRbacRole)
                        }
                        className="h-8 px-2.5 text-xs font-medium bg-white border border-slate-200 rounded-md text-[#0F172A]"
                      >
                        <option value="NOTARY">{t('roles.notary')}</option>
                        <option value="CLERC">{t('roles.clerc')}</option>
                        <option value="ACCOUNTANT">{t('roles.accountant')}</option>
                        <option value="ADMIN">{t('roles.admin')}</option>
                      </select>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Encrypted Backups & Restore */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#0F172A] inline-flex items-center gap-2">
            <DatabaseBackup className="w-4 h-4 text-[#B45309]" />
            <span>
              {t('governance.backupsHeading', {
                count: formatNumber(backups.length),
              })}
            </span>
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-start border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                <th className="py-2.5 px-5 text-start">{t('governance.colBackupFile')}</th>
                <th className="py-2.5 px-4 text-start">{t('governance.colBackupCreated')}</th>
                <th className="py-2.5 px-4 text-start">{t('governance.colBackupSize')}</th>
                <th className="py-2.5 px-4 text-start">{t('governance.colBackupSha')}</th>
                <th className="py-2.5 px-5 text-end">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {backups.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="py-6 px-5 text-center text-[#475569]"
                  >
                    {t('governance.backupsEmpty')}
                  </td>
                </tr>
              ) : (
                backups.map((b) => (
                  <tr key={b.fileName} className="hover:bg-[#F8FAFC]">
                    <td className="py-2.5 px-5 font-mono-tabular font-semibold text-[#0F172A]">
                      <span dir="ltr" className="inline-block">
                        {b.fileName}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-[#475569]">
                      <span dir="ltr" className="inline-block">
                        {formatDate(b.createdAt, true)}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-[#475569]">
                      <span dir="ltr" className="inline-block">
                        {formatNumber(Math.max(1, Math.round(b.sizeBytes / 1024)))} KB
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-[#475569]">
                      <span dir="ltr" className="inline-block">
                        {b.sha256.slice(0, 12)}…
                      </span>
                    </td>
                    <td className="py-2.5 px-5 text-end">
                      <button
                        type="button"
                        onClick={() => setRestoreConfirmFile(b.fileName)}
                        className="px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] border border-slate-200 hover:border-[#B45309] hover:text-[#B45309] rounded-md inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{t('governance.restoreBtn')}</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Immutable Audit Logs */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#0F172A]">
            {t('governance.auditHeading', {
              count: formatNumber(auditLogs.length),
            })}
          </h2>
          <span className="text-xs text-[#475569]">
            {t('governance.auditBadge')}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-start border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                <th className="py-2.5 px-5">{t('governance.colTimestamp')}</th>
                <th className="py-2.5 px-4">{t('governance.colActor')}</th>
                <th className="py-2.5 px-4">{t('governance.colAction')}</th>
                <th className="py-2.5 px-4">{t('governance.colEntity')}</th>
                <th className="py-2.5 px-5 text-end">{t('governance.colIp')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {auditLogs.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="py-8 px-5 text-center text-[#475569]"
                  >
                    {t('governance.noAuditEvents')}
                  </td>
                </tr>
              ) : (
                auditLogs.map((log) => {
                  const ts =
                    typeof log.timestamp === 'string'
                      ? formatDate(log.timestamp, true)
                      : log.timestamp?.toDate
                      ? formatDate(log.timestamp.toDate(), true)
                      : t('common.pending');
                  return (
                    <tr key={log.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-5 font-mono-tabular text-[#475569] whitespace-nowrap">
                        <span dir="ltr" className="inline-block">
                          {ts}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-[#0F172A] font-medium">
                        {log.userEmail || log.userId}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular font-semibold text-[#0F172A]">
                        <span dir="ltr" className="inline-block">
                          {log.action}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-[#475569]">
                        <span dir="ltr" className="inline-block">
                          {log.entityType} · {log.entityId}
                        </span>
                      </td>
                      <td className="py-2.5 px-5 text-end font-mono-tabular text-[#475569]">
                        <span dir="ltr" className="inline-block">
                          {log.ipAddress}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Restore Backup Confirmation Modal */}
      {restoreConfirmFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/45 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F172A] inline-flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#B45309]" />
                <span>{t('governance.restoreModalTitle')}</span>
              </h3>
              <button
                type="button"
                onClick={() => setRestoreConfirmFile(null)}
                className="p-1 text-slate-400 hover:text-[#0F172A]"
                aria-label={t('common.close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <p className="text-[#475569] leading-relaxed">
                {t('governance.restoreModalBody', {
                  fileName: restoreConfirmFile,
                })}
              </p>
            </div>
            <div className="px-5 py-3.5 bg-[#F8FAFC] border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={restoring}
                onClick={() => setRestoreConfirmFile(null)}
                className="px-3.5 py-2 text-xs font-medium text-[#475569] border border-slate-200 rounded-lg cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={handleConfirmRestoreBackup}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#B45309] hover:bg-amber-800 disabled:opacity-60 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>
                  {restoring
                    ? t('governance.restoringBtn')
                    : t('governance.restoreConfirmBtn')}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
