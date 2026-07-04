import { pgTable, text, timestamp, integer, boolean, decimal, pgEnum, uuid } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

export const userRoleEnum = pgEnum("user_role", ["admin", "csm"]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  password: text("password").notNull(),
  role: userRoleEnum("role").default("csm").notNull(),
  points: integer("points").default(0).notNull(),
  streak: integer("streak").default(0).notNull(),
  avatar: text("avatar"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const portalUsers = pgTable("portal_users", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").references(() => accounts.id).notNull(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  password: text("password").notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const supportTickets = pgTable("support_tickets", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").references(() => accounts.id).notNull(),
  portalUserId: uuid("portal_user_id").references(() => portalUsers.id).notNull(),
  title: text("title").notNull(),
  description: text("description"),
  ticketType: text("ticket_type").default("issue").notNull(), // issue, task, feature_request
  priority: text("priority").default("Medium").notNull(),
  status: text("status").default("To Do").notNull(), // To Do, In Progress, On Hold, Completed, Need More Information
  assignedTo: uuid("assigned_to").references(() => users.id),
  tags: text("tags"),
  attachmentUrl: text("attachment_url"),
  internalNotes: text("internal_notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const supportTicketComments = pgTable("support_ticket_comments", {
  id: uuid("id").primaryKey().defaultRandom(),
  ticketId: uuid("ticket_id").references(() => supportTickets.id).notNull(),
  accountId: uuid("account_id").references(() => accounts.id).notNull(),
  authorUserId: uuid("author_user_id").references(() => users.id),
  authorPortalUserId: uuid("author_portal_user_id").references(() => portalUsers.id),
  authorRole: text("author_role").default("customer").notNull(), // customer, csa, admin
  body: text("body").notNull(),
  attachmentUrl: text("attachment_url"),
  isInternal: boolean("is_internal").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const portalQuickLinks = pgTable("portal_quick_links", {
  id: uuid("id").primaryKey().defaultRandom(),
  label: text("label").notNull(),
  url: text("url").notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const accounts = pgTable("accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  lifecycleStage: text("lifecycle_stage").default("onboarding").notNull(), // onboarding, live, churned, closed
  status: text("status").default("onboarding").notNull(), // onboarding, live, churned
  onboardingStage: text("onboarding_stage").default("kickoff pending").notNull(), // kickoff pending, kickoff completed, onboarding in progress, phase 1 live, phase 2 live
  riskStatus: text("risk_status").default("healthy").notNull(), // healthy, at risk, critical
  tier: text("tier").default("bronze").notNull(), // bronze, silver, gold, platinum
  expansionStatus: text("expansion_status").default("no opportunity").notNull(), // no opportunity, identified, pitching, negotiation, closed won, closed lost
  expansionType: text("expansion_type"), // upsell, cross-sell
  health: integer("health").default(100).notNull(), // 0-100
  arr: decimal("arr", { precision: 12, scale: 2 }).notNull(),
  mrr: decimal("mrr", { precision: 12, scale: 2 }).notNull(),
  location: text("location"),
  employees: integer("employees"),
  billingCycle: text("billing_cycle"), // monthly, quarterly, half_yearly, annually
  contractSignedDate: timestamp("contract_signed_date"),
  paymentReceivedDate: timestamp("payment_received_date"),
  subscriptionStartedOn: timestamp("subscription_started_on"),
  anticipatedGoLiveDate: timestamp("anticipated_go_live_date"),
  renewalDate: timestamp("renewal_date").notNull(),
  renewalStage: text("renewal_stage").default("Identified").notNull(), // Identified, In Negotiation, Verbal Commit, Renewed, Churned
  renewalProbability: integer("renewal_probability").default(50).notNull(), // 0-100
  forecastArr: decimal("forecast_arr", { precision: 12, scale: 2 }), // ARR expected at renewal
  agreementDocUrl: text("agreement_doc_url"),
  phSalesContact: text("ph_sales_contact"),
  modulesPurchased: text("modules_purchased"), // Comma separated or JSON
  modulesNotAdopted: text("modules_not_adopted"),
  modulesNotAdoptedReason: text("modules_not_adopted_reason"),
  notes: text("notes"),
  customData: text("custom_data").default("{}").notNull(), // JSON string for custom fields
  csmId: uuid("csm_id").references(() => users.id), // Legacy field, keeping for compatibility if needed
  churnRisk: boolean("churn_risk").default(false).notNull(),
  churnDate: timestamp("churn_date"),
  closedAt: timestamp("closed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const accountAssignments = pgTable("account_assignments", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").references(() => accounts.id).notNull(),
  csmId: uuid("csm_id").references(() => users.id).notNull(),
  roleType: text("role_type").notNull(), // primary, secondary, secondary2
  phone: text("phone"),
  assignedBy: uuid("assigned_by").references(() => users.id).notNull(),
  assignedAt: timestamp("assigned_at").defaultNow().notNull(),
  isActive: boolean("is_active").default(true).notNull(),
});

export const assignmentLogs = pgTable("assignment_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").references(() => accounts.id).notNull(),
  roleType: text("role_type").notNull(),
  previousCsmId: uuid("previous_csm_id").references(() => users.id),
  newCsmId: uuid("new_csm_id").references(() => users.id),
  changedBy: uuid("changed_by").references(() => users.id).notNull(),
  changedAt: timestamp("changed_at").defaultNow().notNull(),
});

export const accountContacts = pgTable("account_contacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").references(() => accounts.id).notNull(),
  contactType: text("contact_type").notNull(), // decision_maker, champion, billing_contact, technical_admin, end_user_lead
  personaId: uuid("persona_id"),
  name: text("name").notNull(),
  designation: text("designation"),
  email: text("email"),
  phone: text("phone"),
  updatedBy: uuid("updated_by").references(() => users.id).notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const contactAuditLogs = pgTable("contact_audit_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").references(() => accounts.id).notNull(),
  contactId: uuid("contact_id"),
  action: text("action").notNull(), // created, updated, deleted
  contactType: text("contact_type"),
  name: text("name"),
  designation: text("designation"),
  email: text("email"),
  phone: text("phone"),
  changedBy: uuid("changed_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const accountAuditLogs = pgTable("account_audit_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").references(() => accounts.id).notNull(),
  fieldName: text("field_name").notNull(),
  oldValue: text("old_value"),
  newValue: text("new_value"),
  updatedBy: uuid("updated_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const contactPersonas = pgTable("contact_personas", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  description: text("description"),
  defaultPriority: text("default_priority").default("Medium").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const playbookConfig = pgTable("playbook_config", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountTier: text("account_tier").notNull().unique(), // Bronze, Silver, Gold, Platinum
  taskPriority: text("task_priority").default("Medium").notNull(),
  notificationSeverity: text("notification_severity").default("warning").notNull(),
  slaDays: integer("sla_days").default(7).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});


export const dropdownTypes = pgTable("dropdown_types", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  module: text("module").notNull(),
  description: text("description"),
  active: boolean("active").default(true).notNull(),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const dropdownValues = pgTable("dropdown_values", {
  id: uuid("id").primaryKey().defaultRandom(),
  dropdownTypeId: uuid("dropdown_type_id").references(() => dropdownTypes.id).notNull(),
  parentId: uuid("parent_id"),
  name: text("name").notNull(),
  description: text("description"),
  sortOrder: integer("sort_order").default(0).notNull(),
  active: boolean("active").default(true).notNull(),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});


export const knowledgeBaseArticles = pgTable("knowledge_base_articles", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  content: text("content").notNull(),
  category: text("category").notNull(),
  tags: text("tags").default("[]").notNull(),
  visibility: text("visibility").default("internal").notNull(),
  status: text("status").default("draft").notNull(),
  createdBy: uuid("created_by").references(() => users.id),
  authorName: text("author_name"),
  authorOrgName: text("author_org_name"),
  authorOrgId: text("author_org_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const knowledgeBaseAttachments = pgTable("knowledge_base_attachments", {
  id: uuid("id").primaryKey().defaultRandom(),
  articleId: uuid("article_id").references(() => knowledgeBaseArticles.id),
  fileUrl: text("file_url").notNull(),
  fileName: text("file_name").notNull(),
  fileSize: integer("file_size").notNull(),
  uploadedBy: uuid("uploaded_by").references(() => users.id),
  uploadedAt: timestamp("uploaded_at").defaultNow().notNull(),
});

export const aiConfig = pgTable("ai_config", {
  id: uuid("id").primaryKey().defaultRandom(),
  provider: text("provider").default("openai").notNull(), // openai, gemini
  model: text("model").default("gpt-4o-mini").notNull(),
  apiKey: text("api_key"),
  isActive: boolean("is_active").default(false).notNull(),
  updatedBy: uuid("updated_by").references(() => users.id),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const fieldConfig = pgTable("field_config", {
  id: uuid("id").primaryKey().defaultRandom(),
  fieldKey: text("field_key").notNull().unique(),
  fieldLabel: text("field_label").notNull(),
  fieldType: text("field_type").notNull(), // text, number, date, dropdown, boolean, url
  showInTable: boolean("show_in_table").default(true).notNull(),
  showInDetail: boolean("show_in_detail").default(true).notNull(),
  isRequired: boolean("is_required").default(false).notNull(),
  isCustom: boolean("is_custom").default(false).notNull(),
  dropdownOptions: text("dropdown_options"), // JSON string array
  section: text("section").notNull(), // core, contacts, financials, notes
  sortOrder: integer("sort_order").default(0).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdBy: uuid("created_by").references(() => users.id),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const onboarding = pgTable("onboarding", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").references(() => accounts.id).notNull(),
  stage: text("stage").notNull(), // Contract Signed, Kickoff Done, etc.
  kickoffDate: timestamp("kickoff_date"),
  goLiveDate: timestamp("go_live_date"),
  targetGoLive: timestamp("target_go_live"),
  notes: text("notes"),
  completedAt: timestamp("completed_at"),
});
export const interactions = pgTable('interactions', {
  id:             uuid('id').primaryKey().defaultRandom(),
  accountId:      uuid('account_id').notNull(),
  userId:         uuid('user_id').notNull(),
  type:           text('type').notNull(),
  date:           timestamp('date').notNull(),
  summary:        text('summary').notNull(),
  nextAction:     text('next_action'),
  nextActionDate: timestamp('next_action_date'),
  createdAt:      timestamp('created_at').defaultNow(),
});

export const qbr = pgTable("qbr", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").references(() => accounts.id).notNull(),
  csmId: uuid("csm_id").references(() => users.id).notNull(),
  scheduledDate: timestamp("scheduled_date").notNull(),
  completedDate: timestamp("completed_date"),
  status: text("status").notNull(), // Scheduled, Completed, Missed
  outcome: text("outcome"),
  risks: text("risks"),
  nextSteps: text("next_steps"),
  healthBefore: integer("health_before"),
  healthAfter: integer("health_after"),
});

export const accountHealthHistory = pgTable("account_health_history", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").references(() => accounts.id).notNull(),
  health: integer("health").notNull(),
  source: text("source").notNull(), // account_create, manual_update, qbr_update, backfill
  note: text("note"),
  changedBy: uuid("changed_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const tasks = pgTable("tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").references(() => accounts.id),
  title: text("title").notNull(),
  description: text("description"),
  source: text("source").notNull(), // playbook, manual, renewal, qbr, interaction
  priority: text("priority").default("Medium").notNull(), // Low, Medium, High
  status: text("status").default("Open").notNull(), // Open, In Progress, Completed
  dueDate: timestamp("due_date"),
  assignedTo: uuid("assigned_to").references(() => users.id),
  createdBy: uuid("created_by").references(() => users.id),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").references(() => users.id).notNull(),
  accountId: uuid("account_id").references(() => accounts.id),
  title: text("title").notNull(),
  message: text("message").notNull(),
  severity: text("severity").default("info").notNull(), // info, warning, critical
  source: text("source").notNull(), // renewal, health, qbr, interaction, playbook
  isRead: boolean("is_read").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const customerFeedback = pgTable("customer_feedback", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").references(() => accounts.id).notNull(),
  csat: integer("csat"), // 1-5
  nps: integer("nps"), // -100 to 100 (0-10 input)
  feedback: text("feedback"),
  submittedBy: uuid("submitted_by").references(() => users.id),
  customData: text("custom_data").default("{}").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const salesHandoffs = pgTable("sales_handoffs", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").references(() => accounts.id),
  accountName: text("account_name").notNull(),
  handoffOwnerId: uuid("handoff_owner_id").references(() => users.id),
  dealType: text("deal_type").default("new").notNull(), // new, upsell, cross_sell
  contractValue: decimal("contract_value", { precision: 12, scale: 2 }).default("0").notNull(),
  notes: text("notes"),
  customData: text("custom_data").default("{}").notNull(),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const publicFormLinks = pgTable("public_form_links", {
  id: uuid("id").primaryKey().defaultRandom(),
  token: text("token").notNull().unique(),
  formType: text("form_type").notNull(), // sales-handoff, customer-feedback
  isActive: boolean("is_active").default(true).notNull(),
  expiresAt: timestamp("expires_at"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const churnRecords = pgTable("churn_records", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").references(() => accounts.id).notNull(),
  csmId: uuid("csm_id").references(() => users.id).notNull(),
  churnDate: timestamp("churn_date").defaultNow().notNull(),
  reason: text("reason").notNull(),
  arrLost: decimal("arr_lost", { precision: 12, scale: 2 }).notNull(),
  mrrLost: decimal("mrr_lost", { precision: 12, scale: 2 }).notNull(),
  quarter: text("quarter").notNull(),
  notes: text("notes"),
});

export const offboardingRecords = pgTable("offboarding_records", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").references(() => accounts.id).notNull(),
  churnDate: timestamp("churn_date").notNull(),
  churnType: text("churn_type").notNull(), // voluntary, involuntary
  churnReason: text("churn_reason").notNull(),
  goalAchieved: text("goal_achieved").notNull(), // yes, partial, no
  whatWorked: text("what_worked"),
  whatFailed: text("what_failed"),
  wouldReturn: boolean("would_return").default(false).notNull(),
  rootCause: text("root_cause").notNull(), // onboarding_failure, adoption_failure, support_failure, product_gap
  missedSignals: text("missed_signals"),
  arrLost: decimal("arr_lost", { precision: 12, scale: 2 }).notNull(),
  expansionLost: decimal("expansion_lost", { precision: 12, scale: 2 }).default("0").notNull(),
  contractValue: decimal("contract_value", { precision: 12, scale: 2 }).default("0").notNull(),
  featureGaps: text("feature_gaps"),
  competitorName: text("competitor_name"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const settings = pgTable("settings", {
  id: uuid("id").primaryKey().defaultRandom(),
  currencySymbol: text("currency_symbol").default("$").notNull(),
  currencyCode: text("currency_code").default("USD").notNull(),
  updatedBy: uuid("updated_by").references(() => users.id),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const badges = pgTable("badges", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").references(() => users.id).notNull(),
  type: text("type").notNull(),
  label: text("label").notNull(),
  awardedAt: timestamp("awarded_at").defaultNow().notNull(),
});

export const goals = pgTable("goals", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  description: text("description"),
  targetValue: decimal("target_value", { precision: 12, scale: 2 }).notNull(),
  currentValue: decimal("current_value", { precision: 12, scale: 2 }).default("0").notNull(),
  unit: text("unit").notNull(), // %, $, count
  dueDate: timestamp("due_date").notNull(),
  ownerId: uuid("owner_id").references(() => users.id), // Null means team goal
  isTeamGoal: boolean("is_team_goal").default(false).notNull(),
});

export const healthConfig = pgTable("health_config", {
  id: uuid("id").primaryKey().defaultRandom(),
  factorKey: text("factor_key").notNull(),
  factorLabel: text("factor_label").notNull(),
  weight: integer("weight").notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  updatedBy: uuid("updated_by").references(() => users.id),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Relations
export const usersRelations = relations(users, ({ many }) => ({
  accounts: many(accounts),
  qbrs: many(qbr),
  badges: many(badges),
  goals: many(goals),
  assignments: many(accountAssignments),
  assignmentLogs: many(assignmentLogs),
  contactsUpdated: many(accountContacts),
}));

export const accountsRelations = relations(accounts, ({ one, many }) => ({
  csm: one(users, {
    fields: [accounts.csmId],
    references: [users.id],
  }),
  onboarding: one(onboarding, {
    fields: [accounts.id],
    references: [onboarding.accountId],
  }),
  qbrs: many(qbr),
  churnRecords: many(churnRecords),
  assignments: many(accountAssignments),
  contacts: many(accountContacts),
  healthHistory: many(accountHealthHistory),
}));

export const accountAssignmentsRelations = relations(accountAssignments, ({ one }) => ({
  account: one(accounts, {
    fields: [accountAssignments.accountId],
    references: [accounts.id],
  }),
  csm: one(users, {
    fields: [accountAssignments.csmId],
    references: [users.id],
  }),
  assigner: one(users, {
    fields: [accountAssignments.assignedBy],
    references: [users.id],
  }),
}));

export const accountContactsRelations = relations(accountContacts, ({ one }) => ({
  account: one(accounts, {
    fields: [accountContacts.accountId],
    references: [accounts.id],
  }),
  updater: one(users, {
    fields: [accountContacts.updatedBy],
    references: [users.id],
  }),
}));
