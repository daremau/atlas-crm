export const API_PREFIX = "/api/v1" as const;

export { ROLES } from "./roles.js";
export type { Role } from "./roles.js";

export { ERROR_CODES, ERROR_CODE_VALUES, problemType } from "./errors.js";
export type { ErrorCode } from "./errors.js";
export { problemDetailsSchema } from "./problem-details.js";
export type { ProblemDetails } from "./problem-details.js";
export { meResponseSchema, organizationMembershipSchema } from "./me.js";
export type { MeResponse, OrganizationMembership } from "./me.js";
export {
  createOrganizationRequestSchema,
  organizationNameSchema,
  organizationPageSchema,
  organizationSchema,
  organizationSlugSchema,
} from "./organization.js";
export type { CreateOrganizationRequest, Organization } from "./organization.js";
export { MAX_PAGE_SIZE, DEFAULT_PAGE_SIZE, pageQuerySchema, pageSchema } from "./pagination.js";
export type { Page, PageQuery } from "./pagination.js";
export {
  CAPABILITIES,
  ROLE_CAPABILITIES,
  assignableRoles,
  can,
  canManageMember,
  canWriteOwned,
  capabilitiesFor,
  hasCapability,
  rolesWith,
} from "./authz.js";
export type { Capability } from "./authz.js";
export { memberPageSchema, memberSchema, updateMemberRoleRequestSchema } from "./member.js";
export type { Member, UpdateMemberRoleRequest } from "./member.js";
export {
  INVITATION_TOKEN_LENGTH,
  acceptInvitationResponseSchema,
  createInvitationRequestSchema,
  createInvitationResponseSchema,
  invitationPageSchema,
  invitationPreviewSchema,
  invitationSchema,
  invitationTokenRequestSchema,
} from "./invitation.js";
export type {
  AcceptInvitationResponse,
  CreateInvitationRequest,
  CreateInvitationResponse,
  Invitation,
  InvitationPreview,
  InvitationTokenRequest,
} from "./invitation.js";
export {
  COMPANY_ARCHIVED_FILTERS,
  COMPANY_SORTS,
  SORT_DIRECTIONS,
  archiveCompanyRequestSchema,
  companyListQuerySchema,
  companyPageSchema,
  companySchema,
  createCompanyRequestSchema,
  defaultDirection,
  normalizeDomain,
  updateCompanyRequestSchema,
} from "./company.js";
export type {
  ArchiveCompanyRequest,
  Company,
  CompanyListQuery,
  CompanySort,
  CreateCompanyRequest,
  SortDirection,
  UpdateCompanyRequest,
} from "./company.js";
export {
  CONTACT_ARCHIVED_FILTERS,
  CONTACT_SORTS,
  archiveContactRequestSchema,
  contactListQuerySchema,
  contactPageSchema,
  contactSchema,
  createContactRequestSchema,
  updateContactRequestSchema,
} from "./contact.js";
export type {
  ArchiveContactRequest,
  Contact,
  ContactListQuery,
  ContactSort,
  CreateContactRequest,
  UpdateContactRequest,
} from "./contact.js";
export {
  IMPORT_EXTENSION,
  IMPORT_JOB_TYPE,
  IMPORT_MAX_FILE_BYTES,
  IMPORT_MIME_TYPES,
  IMPORT_STATUSES,
  importContactRowSchema,
  importJobPageSchema,
  importJobPayloadSchema,
  importJobSchema,
  importListQuerySchema,
  importRejectReportSchema,
  importStatusSchema,
  normalizeImportedPhone,
} from "./import.js";
export {
  AUTOMATION_ACTION_TYPES,
  AUTOMATION_ASSIGNEES,
  AUTOMATION_CONDITION_FIELDS,
  AUTOMATION_EXECUTION_STATUSES,
  AUTOMATION_TRIGGER_TYPES,
  AUTOMATION_VALUE_OPERATORS,
  automationActionSchema,
  automationActionsSchema,
  automationConditionSchema,
  automationConditionsSchema,
  automationExecutionSchema,
  automationExecutionStatusSchema,
  automationListQuerySchema,
  automationRulePageSchema,
  automationRuleSchema,
  automationStageConditionSchema,
  automationTriggerTypeSchema,
  automationValueConditionSchema,
  automationVersionRequestSchema,
  createAutomationRuleRequestSchema,
  updateAutomationRuleRequestSchema,
} from "./automation.js";
export type {
  AutomationAction,
  AutomationCondition,
  AutomationExecution,
  AutomationRule,
  AutomationRulePage,
  AutomationListQuery,
  AutomationVersionRequest,
  CreateAutomationRuleRequest,
  UpdateAutomationRuleRequest,
} from "./automation.js";
export type {
  ImportContactRow,
  ImportJob,
  ImportJobPage,
  ImportJobPayload,
  ImportListQuery,
  ImportRejectReport,
  ImportStatus,
} from "./import.js";
export {
  STAGE_TYPES,
  pipelinePageSchema,
  pipelineSchema,
  pipelineStageSchema,
} from "./pipeline.js";
export type { Pipeline, PipelineStage, StageType } from "./pipeline.js";
export {
  DEAL_ARCHIVED_FILTERS,
  DEAL_SORTS,
  DEAL_STATUSES,
  archiveDealRequestSchema,
  createDealRequestSchema,
  dealListQuerySchema,
  dealPageSchema,
  dealSchema,
  defaultDealDirection,
  moveDealRequestSchema,
  updateDealRequestSchema,
} from "./deal.js";
export type {
  ArchiveDealRequest,
  CreateDealRequest,
  Deal,
  DealListQuery,
  DealSort,
  DealStatus,
  MoveDealRequest,
  UpdateDealRequest,
} from "./deal.js";
export {
  CURRENCY_MESSAGE,
  DEFAULT_CURRENCY,
  MONEY_MESSAGE,
  MONEY_PATTERN,
  compareMoney,
  currencySchema,
  moneyAmountResponseSchema,
  moneyAmountSchema,
  normalizeMoney,
} from "./money.js";
export {
  GLOBAL_SEARCH_DEFAULT_LIMIT,
  GLOBAL_SEARCH_MAX_LIMIT,
  GLOBAL_SEARCH_MAX_QUERY,
  globalSearchCompanySchema,
  globalSearchContactSchema,
  globalSearchDealSchema,
  globalSearchQuerySchema,
  globalSearchResponseSchema,
} from "./search.js";
export type {
  GlobalSearchCompany,
  GlobalSearchContact,
  GlobalSearchDeal,
  GlobalSearchQuery,
  GlobalSearchResponse,
} from "./search.js";
export {
  dashboardDealSchema,
  dashboardRevenueMonthSchema,
  dashboardSchema,
  dashboardStageSchema,
  dashboardTaskSchema,
} from "./dashboard.js";
export type {
  Dashboard,
  DashboardDeal,
  DashboardRevenueMonth,
  DashboardStage,
  DashboardTask,
} from "./dashboard.js";
export {
  auditEventSchema,
  auditListQuerySchema,
  auditPageSchema,
  AUDIT_ENTITY_TYPES,
} from "./audit.js";
export type { AuditEntityType, AuditEvent, AuditListQuery, AuditPage } from "./audit.js";
export { jobEnvelopeSchema, QUEUE_NAMES, outboxRowToEnvelope } from "./job.js";
export type { JobEnvelope, OutboxRow, QueueName } from "./job.js";
export { DOMAIN_EVENT_TYPES, dealStageChangedEventSchema } from "./events.js";
export type { DealStageChangedEvent, DomainEventType } from "./events.js";
export {
  ACTIVITY_TYPES,
  OCCURRED_AT_FUTURE_TOLERANCE_MS,
  USER_ACTIVITY_TYPES,
  activityListQuerySchema,
  activityMetadataSchema,
  activityPageSchema,
  activitySchema,
  activityTypeSchema,
  createActivityRequestSchema,
  stageChangedMetadataSchema,
  taskCompletedMetadataSchema,
  userActivityTypeSchema,
} from "./activity.js";
export type {
  Activity,
  ActivityListQuery,
  ActivityMetadata,
  ActivityType,
  CreateActivityRequest,
  UserActivityType,
} from "./activity.js";
export {
  TASK_ARCHIVED_FILTERS,
  TASK_PRIORITIES,
  TASK_SORTS,
  TASK_STATUSES,
  TASK_STATUS_FILTERS,
  createTaskRequestSchema,
  defaultTaskDirection,
  taskListQuerySchema,
  taskPageSchema,
  taskPrioritySchema,
  taskSchema,
  taskStatusSchema,
  taskVersionRequestSchema,
  updateTaskRequestSchema,
} from "./task.js";
export type {
  CreateTaskRequest,
  Task,
  TaskListQuery,
  TaskPriority,
  TaskSort,
  TaskStatus,
  TaskStatusFilter,
  TaskVersionRequest,
  UpdateTaskRequest,
} from "./task.js";
