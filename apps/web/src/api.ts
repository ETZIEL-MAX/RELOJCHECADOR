import type { CorrectionDto, CreateCorrectionInput, CreateLeaveInput, DecisionInput, LeaveDto, RequestStatus } from '@relochecador/shared';
import type {
  BranchDto, CreatePunchRequest, IncidentDto, LoginOutcome, LoginResponse, PayrollPreviewResponse,
  PayrollRuleSetDto, PayrollRuleSetInput, AttendanceReportDto, PeriodRangeQuery, PublicUser, PunchDto,
  CreateBranchInput, UpdateBranchInput, CreateEmployeeInput, EmployeeDto, UpdateEmployeeInput,
  CreateScheduleInput, ScheduleDto, HolidayDto, CompanyProfileDto, CompanySettingsDto, PayFrequency, MobileAccount, IssuedMobileAccount, AccessKey, IssuedAccessKey, RedeemedAccess, PayPeriodDto,
  ExternalPayrollTarget, ExportTemplate, ExportTemplateInput, UpdateCompanyProfileInput, UpdateCompanySettingsInput,
  FiscalCloseInput, FiscalConfig, FiscalTable, FiscalPreview, FiscalPreviewRequest,
  BankDestination, BankLayoutInput, BankLayout,
  AccountingLayout, AccountingLayoutInput,
  FaceChallenge, FaceEnrollment, FaceEnrollmentStatus, FaceProof,
  ClientSiteDto, CreateClientSiteInput, UpdateClientSiteInput, OptionalModulesDto, DeviceLocationMode,
  AcceptPrivacyConsentInput, PrivacyConsentDto, PunchEvidenceDto, TodayPunchesResponse,
  OfflineLocalPunch, OfflineLocalReceipt,
  RulesAcceptancesDto, RulesDto, UpdateRulesInput, ContpaqiTxtSettings, EmployeeImportRequest, EmployeeImportResult,
} from '@relochecador/shared';

export interface Device {
  id: string;
  name: string;
  locationMode: DeviceLocationMode;
  branchId: string | null;
  active: boolean;
  lastSeenAt: string | null;
}
export type PunchCredentials = { token: string } | { deviceToken: string };
export const browserSession = 'cookie';

export interface HoursDay { date: string; code: string | null; in: string | null; out: string | null; breakMinutes: number; workedMinutes: number | null }
export interface HoursSnapshot {
  days: HoursDay[]; workedMinutes: number; paidDays: number; absences: number; lates: number; effectiveAbsences: number;
  earlyLeaveMinutes: number; breakExceededMinutes: number; overtimeDoubleHours: number; overtimeTripleHours: number; holidayWorkedDays: number;
  penalties: { label: string; amount: number }[]; additions: { label: string; amount: number }[];
}
export interface HoursStatementDto { id: string; start: string; end: string; status: 'PENDING' | 'AGREED'; publishedAt: string; agreedAt: string | null; snapshot: HoursSnapshot }
export interface HoursStatusRow {
  id: string; employeeId: string; employeeName: string; employeeNumber: string; start: string; end: string;
  status: 'PENDING' | 'AGREED'; publishedAt: string; agreedAt: string | null; agreedFaceScore: number | null;
}

export interface HoursReportDay {
  date: string; code: string | null; expectedMinutes: number; in: string | null; out: string | null;
  breakMinutes: number; workedMinutes: number; missingMinutes: number;
}
export interface HoursReportRow {
  employeeId: string; number: string; name: string; expectedMinutes: number; workedMinutes: number; missingMinutes: number;
  absences: number; lates: number; earlyLeaveMinutes: number; overtimeHours: number; days: HoursReportDay[];
}
export interface HoursReport { company: string; start: string; end: string; rows: HoursReportRow[]; skipped: number }

import { setStandalone } from './offline-mode.js';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const temporaryPunchError = (error: unknown) => error instanceof ApiError
  ? error.status >= 500 || error.status === 429
  : error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError');

/** Aviso en pantalla de que algo se guardó o falló (lo muestra el componente Toasts). */
export const TOAST_EVENT = 'relo:toast';
export interface ToastDetail { kind: 'ok' | 'error'; text: string }
// Estas llamadas no son "guardar" para quien usa el panel (consultas, sesión, checadas, que ya muestran su propio resultado).
const SILENT_PATH = /^\/(auth\/|access\/|punches(\/(challenge|consent|offline-local|automatic-face|face-guide))?$|hours\/(challenge|enter)|incidents\/calculate|payroll\/fiscal\/preview|rules\/accept)/;
const toast = (detail: ToastDetail) => window.dispatchEvent(new CustomEvent<ToastDetail>(TOAST_EVENT, { detail }));
const successText = (method: string) => method === 'DELETE' ? 'Listo: se eliminó.' : method === 'POST' ? 'Listo: se guardó correctamente.' : 'Listo: los cambios se guardaron.';

async function send(path: string, { token, ...init }: RequestInit & { token?: string | null } = {}) {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('content-type', 'application/json');
  if (token && token !== browserSession) headers.set('authorization', `Bearer ${token}`);
  const method = (init.method ?? 'GET').toUpperCase();
  const announce = method !== 'GET' && !SILENT_PATH.test(path);
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, { ...init, headers });
  } catch (failure) {
    if (announce) toast({ kind: 'error', text: 'No se guardó: no hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.' });
    throw failure;
  }
  if (!res.ok) {
    const body = res.headers.get('content-type')?.includes('json') ? await res.json().catch(() => null) : null;
    const message = body?.message ?? 'No se pudo completar la solicitud';
    if (announce) toast({ kind: 'error', text: `No se guardó: ${message}` });
    throw new ApiError(res.status, message);
  }
  if (announce) toast({ kind: 'ok', text: successText(method) });
  return res;
}

async function request<T>(path: string, init?: RequestInit & { token?: string | null }): Promise<T> {
  return (await send(path, init)).json() as Promise<T>;
}

const query = (range: PeriodRangeQuery) => new URLSearchParams(range).toString();
const json = (method: string, body: object, token?: string | null) => ({ method, body: JSON.stringify(body), token });
const punchAuth = (credentials: PunchCredentials): { token?: string; headers?: HeadersInit } => 'token' in credentials
  ? { token: credentials.token } : 'deviceToken' in credentials
    ? { headers: { 'x-device-token': credentials.deviceToken } } : {};

export const api = {
  login: (email: string, password: string) =>
    request<LoginOutcome>('/auth/login', { ...json('POST', { email, password }), headers: { 'x-session-transport': 'cookie' } }),
  completeMfa: (ticket: string, code: string) =>
    request<LoginResponse>('/auth/mfa', { ...json('POST', { ticket, code }), headers: { 'x-session-transport': 'cookie' } }),
  me: (token: string, signal?: AbortSignal) => request<PublicUser>('/auth/me', { token, signal }),
  logout: (token: string) => send('/auth/logout', { method: 'POST', token }),
  changePassword: (token: string, currentPassword: string, newPassword: string) =>
    request<LoginResponse>('/auth/password', {
      ...json('POST', { currentPassword, newPassword }, token), headers: { 'x-session-transport': 'cookie' },
    }),
  punch: (input: CreatePunchRequest, credentials: PunchCredentials, signal?: AbortSignal) =>
    request<PunchDto>('/punches', { ...json('POST', input, null), ...punchAuth(credentials), signal }),
  syncOfflineLocalPunch: (input: OfflineLocalPunch, deviceToken: string, signal?: AbortSignal) =>
    request<OfflineLocalReceipt>('/punches/offline-local', { ...json('POST', input), headers: { 'x-device-token': deviceToken }, signal }),
  punchCapabilities: (signal?: AbortSignal) =>
    request<{ faceRequired: boolean; standalone?: boolean }>('/punches/capabilities', { signal, cache: 'no-store' })
      .then((capabilities) => { setStandalone(capabilities.standalone === true); return capabilities; }),
  mobilePunchOptions: (credentials: PunchCredentials, signal?: AbortSignal) =>
    request<{ fieldVisits: boolean; offlineQueue: boolean; clientSites: ClientSiteDto[] }>('/punches/mobile-options', {
      ...punchAuth(credentials), signal, cache: 'no-store',
    }),
  todayPunches: (token: string, signal?: AbortSignal) =>
    request<TodayPunchesResponse>('/punches/today', { token, signal, cache: 'no-store' }),
  privacyConsent: (token: string, signal?: AbortSignal) =>
    request<PrivacyConsentDto[]>('/punches/consent', { token, signal, cache: 'no-store' }),
  acceptPrivacyConsent: (token: string, input: AcceptPrivacyConsentInput) =>
    request<PrivacyConsentDto[]>('/punches/consent', json('POST', input, token)),
  hoursChallenge: (token: string) => request<FaceChallenge>('/hours/challenge', { method: 'POST', token }),
  hoursEnter: (token: string, faceProof: FaceProof) =>
    request<{ token: string; expiresAt: string; employeeName: string }>('/hours/enter', json('POST', { faceProof }, token)),
  hoursMine: (token: string, hoursToken: string, signal?: AbortSignal) =>
    request<HoursStatementDto[]>('/hours/mine', { token, headers: { 'x-hours-token': hoursToken }, signal, cache: 'no-store' }),
  hoursAgree: (token: string, hoursToken: string, id: string, faceProof: FaceProof) =>
    request<{ id: string; status: 'AGREED'; agreedAt: string }>(`/hours/${encodeURIComponent(id)}/agree`,
      { ...json('POST', { faceProof }, token), headers: { 'x-hours-token': hoursToken } }),
  hoursPublish: (token: string, range: PeriodRangeQuery) =>
    request<{ published: number; unchanged: number; skipped: number }>('/hours/publish', json('POST', range, token)),
  hoursReport: (token: string, range: PeriodRangeQuery, signal?: AbortSignal) =>
    request<HoursReport>(`/hours/report?${query(range)}`, { token, signal, cache: 'no-store' }),
  downloadHoursReport: (token: string, range: PeriodRangeQuery) =>
    downloadFile(token, `/hours/report.xlsx?${query(range)}`, `horas_${range.start}_${range.end}.xlsx`),
  hoursStatements: (token: string, range: PeriodRangeQuery, signal?: AbortSignal) =>
    request<HoursStatusRow[]>(`/hours/statements?${query(range)}`, { token, signal, cache: 'no-store' }),
  companyRules: (token: string, signal?: AbortSignal) => request<RulesDto | null>('/rules', { token, signal, cache: 'no-store' }),
  saveCompanyRules: (token: string, input: UpdateRulesInput) => request<RulesDto>('/rules', json('PUT', input, token)),
  acceptCompanyRules: (token: string) => request<RulesDto>('/rules/accept', { method: 'POST', token }),
  rulesAcceptances: (token: string, signal?: AbortSignal) =>
    request<RulesAcceptancesDto | null>('/rules/acceptances', { token, signal, cache: 'no-store' }),
  rulesPdf: async (token: string) => (await send('/rules/pdf', { token })).blob(),
  punchEvidence: (token: string, id: string, signal?: AbortSignal) =>
    request<PunchEvidenceDto>(`/punches/${encodeURIComponent(id)}/evidence`, { token, signal, cache: 'no-store' }),
  punchChallenge: (credentials: PunchCredentials, employeeNumber?: string, signal?: AbortSignal) =>
    request<FaceChallenge>('/punches/challenge', { ...json('POST', { employeeNumber }, null), ...punchAuth(credentials), signal }),
  faceEnrollment: (token: string, id: string, signal?: AbortSignal) =>
    request<FaceEnrollmentStatus | null>(`/employees/${encodeURIComponent(id)}/face`, { token, signal, cache: 'no-store' }),
  enrollFace: (token: string, id: string, input: FaceEnrollment) =>
    request<FaceEnrollmentStatus>(`/employees/${encodeURIComponent(id)}/face`, json('PUT', input, token)),
  revokeFace: (token: string, id: string) =>
    send(`/employees/${encodeURIComponent(id)}/face`, { method: 'DELETE', token }),
  attendance: (token: string, range: PeriodRangeQuery, signal?: AbortSignal) =>
    request<AttendanceReportDto>(`/reports/attendance?${query(range)}`, { token, signal, cache: 'no-store' }),
  downloadAttendance: (token: string, range: PeriodRangeQuery, branchId?: string) => downloadFile(token,
    `/reports/asistencia.xlsx?${query(range)}${branchId ? `&branchId=${encodeURIComponent(branchId)}` : ''}`,
    `asistencia_${range.start}_${range.end}.xlsx`),
  punches: (token: string, range: PeriodRangeQuery, signal?: AbortSignal) =>
    request<PunchDto[]>(`/punches?${query(range)}`, { token, signal }),
  review: (token: string, id: string, status: 'OK' | 'REJECTED', note: string) =>
    request<PunchDto>(`/punches/${encodeURIComponent(id)}/review`, json('PATCH', { status, note }, token)),
  approveOfflinePunches: (token: string, ids: string[], note: string) =>
    request<{ approved: number }>('/punches/offline-review', json('PATCH', { ids, note }, token)),
  incidents: (token: string, range: PeriodRangeQuery, signal?: AbortSignal) =>
    request<IncidentDto[]>(`/incidents?${query(range)}`, { token, signal }),
  calculate: (token: string, range: PeriodRangeQuery) =>
    request<{ generated: number }>('/incidents/calculate', json('POST', range, token)),
  justify: (token: string, id: string, justified: boolean, justificationNote?: string) =>
    request<IncidentDto>(`/incidents/${encodeURIComponent(id)}/justify`, json('PATCH', { justified, justificationNote }, token)),
  preview: (token: string, range: PeriodRangeQuery, frequency?: PayFrequency) =>
    request<PayrollPreviewResponse>(`/payroll/preview?${new URLSearchParams({ ...range, ...(frequency && { frequency }) })}`, { token }),
  periods: (token: string, range: PeriodRangeQuery, signal?: AbortSignal) =>
    request<PayPeriodDto[]>(`/payroll/periods?${query(range)}`, { token, signal }),
  closePeriod: (token: string, range: PeriodRangeQuery, frequency: PayFrequency, fiscal?: FiscalCloseInput) =>
    request<PayPeriodDto>('/payroll/periods/close', json('POST', { ...range, frequency, fiscal }, token)),
  fiscalTables: (token: string, signal?: AbortSignal) =>
    request<FiscalTable[]>('/payroll/fiscal/tables', { token, signal }),
  addFiscalTable: (token: string, config: FiscalConfig) =>
    request<FiscalTable>('/payroll/fiscal/tables', json('POST', config, token)),
  fiscalReference: (token: string) =>
    request<Array<Partial<FiscalConfig>>>('/payroll/fiscal/reference/2026', { token }),
  fiscalPreview: (token: string, body: FiscalPreviewRequest) =>
    request<FiscalPreview>('/payroll/fiscal/preview', json('POST', body, token)),
  bankLayout: (token: string, signal?: AbortSignal) =>
    request<BankLayout | null>('/payroll/bank-layout', { token, signal }),
  saveBankLayout: (token: string, config: BankLayoutInput) =>
    request<BankLayout>('/payroll/bank-layout', json('PUT', config, token)),
  accountingLayout: (token: string, signal?: AbortSignal) =>
    request<AccountingLayout | null>('/payroll/accounting-layout', { token, signal }),
  saveAccountingLayout: (token: string, config: AccountingLayoutInput) =>
    request<AccountingLayout>('/payroll/accounting-layout', json('PUT', config, token)),
  fiscalOutputs: (token: string, id: string, signal?: AbortSignal) => request<{
    bankLayoutName: string | null;
    employees: Array<{ employeeId: string; employeeNumber: string; employeeName: string; net: number }>;
  }>(`/payroll/periods/${encodeURIComponent(id)}/outputs`, { token, signal }),
  reopenPeriod: (token: string, id: string, reason: string) =>
    request<PayPeriodDto>(`/payroll/periods/${encodeURIComponent(id)}/reopen`, json('POST', { reason }, token)),
  rules: (token: string, signal?: AbortSignal) =>
    request<PayrollRuleSetDto>('/payroll/rules', { token, signal }),
  saveRules: (token: string, rules: PayrollRuleSetInput) =>
    request<PayrollRuleSetDto>('/payroll/rules', json('PUT', rules, token)),
  branches: (token: string, signal?: AbortSignal) => request<BranchDto[]>('/branches', { token, signal }),
  company: (token: string, signal?: AbortSignal) => request<CompanyProfileDto>('/company', { token, signal }),
  updateCompany: (token: string, input: UpdateCompanyProfileInput) =>
    request<CompanyProfileDto>('/company', json('PATCH', input, token)),
  companySettings: (token: string, signal?: AbortSignal) => request<CompanySettingsDto>('/company/settings', { token, signal }),
  saveCompanyFrequency: (token: string, defaultPayFrequency: PayFrequency) =>
    request<CompanySettingsDto>('/company/settings', json('PATCH', { defaultPayFrequency }, token)),
  saveCompanyPayrollMode: (token: string, payrollOutputMode: NonNullable<UpdateCompanySettingsInput['payrollOutputMode']>) =>
    request<CompanySettingsDto>('/company/settings', json('PATCH', { payrollOutputMode }, token)),
  saveOptionalModules: (token: string, optionalModules: Partial<OptionalModulesDto>) =>
    request<CompanySettingsDto>('/company/settings', json('PATCH', { optionalModules }, token)),
  clientSites: (token: string, signal?: AbortSignal) => request<ClientSiteDto[]>('/client-sites', { token, signal }),
  createClientSite: (token: string, input: CreateClientSiteInput) => request<ClientSiteDto>('/client-sites', json('POST', input, token)),
  updateClientSite: (token: string, id: string, input: UpdateClientSiteInput) =>
    request<ClientSiteDto>(`/client-sites/${encodeURIComponent(id)}`, json('PATCH', input, token)),
  exportTemplate: (token: string, target: ExternalPayrollTarget, signal?: AbortSignal) =>
    request<ExportTemplate | null>(`/payroll/export-templates/${target}`, { token, signal }),
  saveExportTemplate: (token: string, target: ExternalPayrollTarget, config: ExportTemplateInput, sample: string) =>
    request<ExportTemplate>(`/payroll/export-templates/${target}`, json('PUT', { config, sample }, token)),
  createBranch: (token: string, input: CreateBranchInput) => request<BranchDto>('/branches', json('POST', input, token)),
  updateBranch: (token: string, id: string, input: UpdateBranchInput) =>
    request<BranchDto>(`/branches/${encodeURIComponent(id)}`, json('PATCH', input, token)),
  downloadLog: (token: string, range: PeriodRangeQuery, format: 'json' | 'csv' | 'pdf') =>
    downloadFile(token, `/reports/bitacora.${format}?${query(range)}`, `bitacora_asistencia_${range.start}_${range.end}.${format}`),
  backups: (token: string, signal?: AbortSignal) => request<Array<{ name: string; size: number; createdAt: string }>>('/backups', { token, signal, cache: 'no-store' }),
  createBackup: (token: string) => request<{ name: string }>('/backups', { method: 'POST', token }),
  downloadBackup: (token: string, name: string) => downloadFile(token, `/backups/${encodeURIComponent(name)}`, name),
  backupKey: (token: string) => request<{ key: string }>('/backups/key', { token, cache: 'no-store' }),
  verifyIntegrity: (token: string) =>
    request<{ total: number; sealed: number; ok: boolean; brokenAtSeq: number | null; reason: string | null }>('/integrity/punches', { token, cache: 'no-store' }),
  createCorrection: (token: string, input: CreateCorrectionInput) => request<CorrectionDto>('/corrections', json('POST', input, token)),
  myCorrections: (token: string, signal?: AbortSignal) => request<CorrectionDto[]>('/corrections/mine', { token, signal, cache: 'no-store' }),
  corrections: (token: string, status?: RequestStatus, signal?: AbortSignal) =>
    request<CorrectionDto[]>(`/corrections${status ? `?status=${status}` : ''}`, { token, signal, cache: 'no-store' }),
  decideCorrection: (token: string, id: string, input: DecisionInput) =>
    request<CorrectionDto>(`/corrections/${encodeURIComponent(id)}/decision`, json('PATCH', input, token)),
  createLeave: (token: string, input: CreateLeaveInput) => request<LeaveDto>('/leaves', json('POST', input, token)),
  myLeaves: (token: string, signal?: AbortSignal) => request<LeaveDto[]>('/leaves/mine', { token, signal, cache: 'no-store' }),
  leaves: (token: string, status?: RequestStatus, signal?: AbortSignal) =>
    request<LeaveDto[]>(`/leaves${status ? `?status=${status}` : ''}`, { token, signal, cache: 'no-store' }),
  decideLeave: (token: string, id: string, input: DecisionInput) =>
    request<LeaveDto>(`/leaves/${encodeURIComponent(id)}/decision`, json('PATCH', input, token)),
  employees: (token: string, signal?: AbortSignal) => request<EmployeeDto[]>('/employees', { token, signal }),
  accessInfo: (token: string, signal?: AbortSignal) => request<{ empresa: string; publicUrl: string | null }>('/access-info', { token, signal }),
  accessKeys: (token: string, signal?: AbortSignal) => request<AccessKey[]>('/access-keys', { token, signal }),
  issueAccessKey: (token: string, target: { kind: 'EMPLOYEE'; employeeId: string; withPin?: boolean } | { kind: 'BRANCH'; branchId: string }) =>
    request<IssuedAccessKey>('/access-keys', json('POST', target, token)),
  revokeAccessKey: (token: string, id: string) => send(`/access-keys/${encodeURIComponent(id)}`, { token, method: 'DELETE' }),
  redeemAccessKey: (key: string, deviceId: string, pin?: string) =>
    request<RedeemedAccess>('/access/redeem', json('POST', { key, deviceId, ...(pin ? { pin } : {}) }, browserSession)),
  mobileAccount: (token: string, id: string, signal?: AbortSignal) =>
    request<MobileAccount | null>(`/employees/${encodeURIComponent(id)}/mobile-account`, { token, signal }),
  issueMobileAccount: (token: string, id: string, email: string, reissue: boolean) =>
    request<IssuedMobileAccount>(`/employees/${encodeURIComponent(id)}/mobile-account`, json('POST', { email, reissue }, token)),
  createEmployee: (token: string, input: CreateEmployeeInput) => request<EmployeeDto>('/employees', json('POST', input, token)),
  updateEmployee: (token: string, id: string, input: UpdateEmployeeInput) =>
    request<EmployeeDto>(`/employees/${encodeURIComponent(id)}`, json('PATCH', input, token)),
  schedules: (token: string, signal?: AbortSignal) => request<ScheduleDto[]>('/schedules', { token, signal }),
  createSchedule: (token: string, input: CreateScheduleInput) => request<ScheduleDto>('/schedules', json('POST', input, token)),
  updateSchedule: (token: string, id: string, input: CreateScheduleInput) =>
    request<ScheduleDto>(`/schedules/${encodeURIComponent(id)}`, json('PUT', input, token)),
  holidays: (token: string, signal?: AbortSignal) => request<HolidayDto[]>('/holidays', { token, signal }),
  saveHoliday: (token: string, date: string, name: string) =>
    request<HolidayDto>(`/holidays/${encodeURIComponent(date)}`, json('PUT', { name }, token)),
  deleteHoliday: (token: string, date: string) => send(`/holidays/${encodeURIComponent(date)}`, { token, method: 'DELETE' }),
  devices: (token: string, signal?: AbortSignal) => request<Device[]>('/devices', { token, signal }),
  createDevice: (token: string, name: string, locationMode: DeviceLocationMode, branchId: string | null) =>
    request<{ token: string; device: Device }>('/devices', json('POST', { name, locationMode, ...(branchId ? { branchId } : {}) }, token)),
  revokeDevice: (token: string, id: string) =>
    send(`/devices/${encodeURIComponent(id)}`, { token, method: 'DELETE' }),
  download: (token: string, report: 'checadas' | 'prenomina', range: PeriodRangeQuery) =>
    downloadFile(token, `/reports/${report}.xlsx?${query(range)}`, `${report}_${range.start}_${range.end}.xlsx`),
  downloadPeriod: (token: string, period: PayPeriodDto) => downloadFile(
    token, `/payroll/periods/${encodeURIComponent(period.id)}/prenomina.xlsx`,
    `prenomina_${period.start}_${period.end}_${period.frequency === 'WEEKLY' ? 'semanal' : 'quincenal'}.xlsx`,
  ),
  downloadExternalPeriod: (token: string, period: PayPeriodDto) => downloadFile(
    token, `/payroll/periods/${encodeURIComponent(period.id)}/movimientos.xlsx`,
    `movimientos_${period.outputMode?.toLowerCase()}_${period.start}_${period.end}.xlsx`,
  ),
  downloadFiscalPeriod: (token: string, period: PayPeriodDto) => downloadFile(
    token, `/payroll/periods/${encodeURIComponent(period.id)}/nomina.xlsx`, `nomina_${period.start}_${period.end}.xlsx`,
  ),
  downloadAccountingPeriod: (token: string, period: PayPeriodDto) => downloadFile(
    token, `/payroll/periods/${encodeURIComponent(period.id)}/poliza.xlsx`, `poliza_${period.start}_${period.end}.xlsx`,
  ),
  downloadPayslip: (token: string, period: PayPeriodDto, employeeId: string, number: string) => downloadFile(
    token, `/payroll/periods/${encodeURIComponent(period.id)}/recibos/${encodeURIComponent(employeeId)}`,
    `recibo_${number.replace(/[^a-zA-Z0-9_-]/g, '_')}_${period.end}.pdf`,
  ),
  downloadContpaqiTxt: (token: string, period: PayPeriodDto, settings: ContpaqiTxtSettings) => downloadFile(
    token, `/payroll/periods/${encodeURIComponent(period.id)}/contpaqi-reloj.txt`,
    `contpaqi_reloj_${period.start}_${period.end}.txt`, json('POST', settings, token),
  ),
  importEmployees: (token: string, body: EmployeeImportRequest) =>
    request<EmployeeImportResult>('/employees/import', json('POST', body, token)),
  downloadBankCsv: (token: string, period: PayPeriodDto, destinations: BankDestination[]) => downloadFile(
    token, `/payroll/periods/${encodeURIComponent(period.id)}/dispersion.csv`,
    `dispersion_${period.start}_${period.end}.csv`, json('POST', { destinations }, token),
  ),
};

async function downloadFile(token: string, path: string, filename: string, init: RequestInit = {}) {
  const res = await send(path, { ...init, token });
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
