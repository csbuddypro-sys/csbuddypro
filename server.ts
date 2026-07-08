import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import fs from "fs";
import cookieParser from "cookie-parser";
import { db } from './src/db';
import { users, healthConfig, accounts, qbr, accountAssignments,
  accountContacts, fieldConfig, assignmentLogs, onboarding,
  churnRecords, goals, interactions, accountHealthHistory, tasks, notifications,
  customerFeedback, salesHandoffs, publicFormLinks, contactPersonas, playbookConfig,
  portalUsers, supportTickets, portalQuickLinks, aiConfig, supportTicketComments, contactAuditLogs, accountAuditLogs,
  offboardingRecords, settings, dropdownTypes, dropdownValues, knowledgeBaseArticles, knowledgeBaseAttachments } from './src/db/schema';
import { eq, desc, and, gte, or, inArray, ilike, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { recalculateHealthScores } from "./src/services/healthService";
import { DEFAULT_STATUS_FRAMEWORK, statusValues, toStatusOptions } from "./src/platform/statusFramework";
import { MASTER_DATA_TYPES, MASTER_DATA_VALUES } from "./src/platform/masterData";

const JWT_SECRET = process.env.NEXTAUTH_SECRET || "super-secret-key";
const HOST = process.env.HOST || "0.0.0.0";

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 10000;

  app.use(express.json({ limit: '10mb' }));
  app.use(cookieParser());
  const uploadRoot = path.join(process.cwd(), 'uploads');
  const kbUploadDir = path.join(uploadRoot, 'kb');
  fs.mkdirSync(kbUploadDir, { recursive: true });
  app.use('/uploads', express.static(uploadRoot));

  try {
    await db.execute(sql`ALTER TABLE knowledge_base_articles ADD COLUMN IF NOT EXISTS author_name text`);
    await db.execute(sql`ALTER TABLE knowledge_base_articles ADD COLUMN IF NOT EXISTS author_org_name text`);
    await db.execute(sql`ALTER TABLE knowledge_base_articles ADD COLUMN IF NOT EXISTS author_org_id text`);
  } catch (err) {
    console.warn('Unable to ensure Knowledge Base author columns:', err);
  }

  app.get("/api/auth/check-empty", async (req, res) => {
    try {
      const allUsers = await db.select().from(users).limit(1);
      res.json({ isEmpty: allUsers.length === 0 });
    } catch (err) {
      res.status(500).json({ error: "Failed to check users" });
    }
  });

  // ── Auth Middleware ──────────────────────────────────────────
  const authenticate = (req: any, res: any, next: any) => {
    const token = req.cookies.session;
    if (!token) return res.status(401).json({ error: "Unauthorized" });
    try {
      const decoded: any = jwt.verify(token, JWT_SECRET);
      req.user = decoded;
      next();
    } catch (err) {
      res.status(401).json({ error: "Invalid session" });
    }
  };

  const isAdmin = (req: any, res: any, next: any) => {
    if (req.user?.role !== "admin") {
      return res.status(403).json({ error: "Forbidden: Admin access required" });
    }
    next();
  };

  const STANDARD_TIERS = ['bronze', 'silver', 'gold', 'platinum'] as const;
  const normalizeAccountTier = (rawTier: any): string => {
    const value = String(rawTier || '').trim().toLowerCase();
    if (value === 'bronze' || value === 'new') return 'bronze';
    if (value === 'silver' || value === 'renewal') return 'silver';
    if (value === 'gold' || value === 'expansion') return 'gold';
    if (value === 'platinum' || value === 'enterprise') return 'platinum';
    return 'bronze';
  };

  const getSlaDaysForTier = async (tier: string): Promise<number> => {
    const normalizedTier = normalizeAccountTier(tier);
    const [cfg] = await db.select().from(playbookConfig).where(eq(playbookConfig.accountTier, normalizedTier)).limit(1);
    if (cfg?.slaDays) return Number(cfg.slaDays);
    const defaultByTier: Record<string, number> = { bronze: 7, silver: 6, gold: 4, platinum: 2 };
    return defaultByTier[normalizedTier] || 7;
  };
  const normalizeStatus = (status: any) => String(status || '').trim().toLowerCase();
  const normalizeLifecycleStatus = (status: any) => {
    const v = String(status || '').trim().toLowerCase();
    if (['kick-off not started', 'kickoff pending', 'onboarding started', 'onboarding', 'onboarding in progress'].includes(v)) return 'onboarding';
    if (['contract signed', 'contract_signed', 'signed'].includes(v)) return 'contract signed';
    if (['live', 'active', 'phase 1 live', 'phase 2 live'].includes(v)) return 'live';
    if (['renewal', 'renewal due'].includes(v)) return 'renewal due';
    if (['churned', 'churn'].includes(v)) return 'churned';
    if (['archived', 'archive', 'deleted', 'inactive'].includes(v)) return 'archived';
    if (['closed', 'offboarded', 'offboarded_closed'].includes(v)) return 'churned';
    return v || 'onboarding';
  };
  const normalizeOnboardingStatus = (status: any) => {
    const v = normalizeStatus(status);
    if (['kickoff pending', 'kick-off not started'].includes(v)) return 'not started';
    if (['kickoff completed'].includes(v)) return 'planning';
    if (['onboarding in progress', 'phase 1 live'].includes(v)) return 'implementation';
    if (['phase 2 live'].includes(v)) return 'go live';
    return v || 'not started';
  };
  const normalizeHealthStatus = (status: any) => {
    const v = normalizeStatus(status);
    if (['warning', 'needs-attention', 'needs_attention'].includes(v)) return 'needs attention';
    if (['at-risk', 'atrisk'].includes(v)) return 'at risk';
    return v || 'healthy';
  };
  const ALLOWED_ACCOUNT_STATUSES = statusValues(DEFAULT_STATUS_FRAMEWORK.lifecycleStages);
  const ALLOWED_ONBOARDING_STAGES = statusValues(DEFAULT_STATUS_FRAMEWORK.onboardingStatuses);
  const ALLOWED_RISK_STATUSES = statusValues(DEFAULT_STATUS_FRAMEWORK.healthStatuses);
  const ALLOWED_EXPANSION_STATUSES = ['no opportunity', 'identified', 'pitching', 'negotiation', 'closed won', 'closed lost'];
  const ALLOWED_EXPANSION_TYPES = ['upsell', 'cross-sell'];
  const ALLOWED_BILLING_CYCLES = ['monthly', 'quarterly', 'half_yearly', 'annually'];
  const normalizeBillingCycle = (value: any): string | null => {
    const raw = String(value || '').trim().toLowerCase();
    if (!raw) return null;
    if (['monthly', 'month'].includes(raw)) return 'monthly';
    if (['quarterly', 'quarter'].includes(raw)) return 'quarterly';
    if (['half yearly', 'half-yearly', 'half_yearly', 'semiannual', 'semi-annual'].includes(raw)) return 'half_yearly';
    if (['annually', 'annual', 'yearly'].includes(raw)) return 'annually';
    return raw;
  };
  const isValidAccountStatus = (status: any) => ALLOWED_ACCOUNT_STATUSES.includes(normalizeLifecycleStatus(status));
  const isArchivedAccount = (account: any) => normalizeLifecycleStatus(account?.lifecycleStage || account?.status) === 'archived';
  const isChurnedAccount = (account: any) => normalizeLifecycleStatus(account?.lifecycleStage || account?.status) === 'churned';
  const isDashboardPortfolioAccount = (account: any) => !isArchivedAccount(account) && !isChurnedAccount(account);

  const normalizeAssignmentRole = (role: any) => {
    const value = String(role || '').trim().toLowerCase().replace(/[\s_-]+/g, ' ');
    if (value === 'payroll' || value === 'payroll csm' || value === 'payroll csa' || value === 'secondary csa 2' || value === 'secondary csm 2' || value === 'secondary 2') return 'secondary2';
    if (value === 'secondary2') return 'secondary2';
    if (value === 'primary' || value === 'secondary') return value;
    return value;
  };

  const assignmentRoleAliases = (role: any) => {
    const normalized = normalizeAssignmentRole(role);
    return normalized === 'secondary2' ? ['secondary2', 'payroll'] : [normalized];
  };

  const displayAssignmentRole = (role: any) => {
    const normalized = normalizeAssignmentRole(role);
    if (normalized === 'primary') return 'Primary';
    if (normalized === 'secondary') return 'Secondary';
    if (normalized === 'secondary2') return 'Secondary CSA 2';
    return String(role || '').trim();
  };


  const parseConfiguredStatusValues = (raw: any) => {
    if (!raw) return [] as string[];
    try {
      const parsed = JSON.parse(String(raw));
      if (Array.isArray(parsed)) return parsed.map((item) => normalizeStatus(item)).filter(Boolean);
    } catch {
      // Fall through to comma-separated parsing.
    }
    return String(raw).split(',').map((item) => normalizeStatus(item)).filter(Boolean);
  };

  const getAllowedStatusValues = async (fieldKey: string, defaults: string[]) => {
    const masterTypeByField: Record<string, string> = {
      lifecycleStage: 'account.lifecycle_stage',
      onboardingStage: 'account.onboarding_status',
      riskStatus: 'account.health_status',
      renewalStage: 'account.renewal_status',
    };
    const masterType = masterTypeByField[fieldKey];
    if (masterType) {
      const masterValues = await loadMasterDataValues({ typeKey: masterType, activeOnly: true });
      if (masterValues.length > 0) return masterValues.map((value: any) => normalizeStatus(value.name));
    }
    try {
      const [field] = await db.select().from(fieldConfig).where(and(
        eq(fieldConfig.fieldKey, fieldKey),
        eq(fieldConfig.section, 'accounts'),
        eq(fieldConfig.isActive, true),
      )).limit(1);
      const configured = parseConfiguredStatusValues(field?.dropdownOptions);
      return configured.length > 0 ? configured : defaults;
    } catch {
      return defaults;
    }
  };

  const uniqueByNormalizedName = <T extends { name?: any; label?: any; value?: any }>(rows: T[]) => {
    const seen = new Set<string>();
    return rows.filter((row) => {
      const key = normalizeStatus(row.name ?? row.label ?? row.value);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };


  const masterDataFallbackTypes = () => MASTER_DATA_TYPES.map((type, index) => ({
    id: `seed-${type.key}`,
    key: type.key,
    name: type.name,
    module: type.module,
    description: type.description,
    active: true,
    sortOrder: index + 1,
  }));

  const masterDataFallbackValues = (typeKey?: string) => {
    const typeSeeds = masterDataFallbackTypes();
    const valuesByName = new Map<string, any>();
    const rows = MASTER_DATA_VALUES
      .filter((value) => !typeKey || value.typeKey === typeKey)
      .map((value, index) => {
        const type = typeSeeds.find((item) => item.key === value.typeKey);
        const row = {
          id: `seed-${value.typeKey}-${value.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          dropdownTypeId: type?.id || `seed-${value.typeKey}`,
          dropdownTypeKey: value.typeKey,
          dropdownTypeName: type?.name || value.typeKey,
          parentId: null as string | null,
          parentName: value.parentName || null,
          name: value.name,
          description: value.description || '',
          sortOrder: value.sortOrder ?? index + 1,
          active: true,
        };
        valuesByName.set(`${value.typeKey}:${value.name}`, row);
        return row;
      });
    return rows.map((row) => ({
      ...row,
      parentId: row.parentName ? valuesByName.get(`${row.dropdownTypeKey.replace('subcategory', 'category').replace('section', 'subcategory')}:${row.parentName}`)?.id || null : null,
    }));
  };

  const loadMasterDataTypes = async (module?: string, activeOnly = false) => {
    try {
      const rows = await db.select().from(dropdownTypes).orderBy(dropdownTypes.module, dropdownTypes.name);
      let result = rows;
      if (module) result = result.filter((row: any) => row.module === module);
      if (activeOnly) result = result.filter((row: any) => row.active);
      return result.length ? result : masterDataFallbackTypes().filter((row) => (!module || row.module === module) && (!activeOnly || row.active));
    } catch {
      return masterDataFallbackTypes().filter((row) => (!module || row.module === module) && (!activeOnly || row.active));
    }
  };

  const loadMasterDataValues = async ({ typeKey, parentId, activeOnly = false }: { typeKey?: string; parentId?: string | null; activeOnly?: boolean } = {}) => {
    try {
      const typeRows = await db.select().from(dropdownTypes);
      const valueRows = await db.select().from(dropdownValues).orderBy(dropdownValues.sortOrder, dropdownValues.name);
      const typeMap = new Map(typeRows.map((type: any) => [type.id, type]));
      const valueMap = new Map(valueRows.map((value: any) => [value.id, value]));
      let result = valueRows.map((value: any) => {
        const type = typeMap.get(value.dropdownTypeId) as any;
        const parent = value.parentId ? valueMap.get(value.parentId) as any : null;
        return {
          ...value,
          dropdownTypeKey: type?.key,
          dropdownTypeName: type?.name,
          parentName: parent?.name || null,
        };
      });
      if (typeKey) result = result.filter((row: any) => row.dropdownTypeKey === typeKey);
      if (parentId !== undefined) result = result.filter((row: any) => (parentId ? row.parentId === parentId : !row.parentId));
      if (activeOnly) result = result.filter((row: any) => row.active);
      result = uniqueByNormalizedName(result);
      return result.length ? result : masterDataFallbackValues(typeKey).filter((row) => (parentId !== undefined ? (parentId ? row.parentId === parentId : !row.parentId) : true) && (!activeOnly || row.active));
    } catch {
      return masterDataFallbackValues(typeKey).filter((row) => (parentId !== undefined ? (parentId ? row.parentId === parentId : !row.parentId) : true) && (!activeOnly || row.active));
    }
  };

  const masterDataOptionsFor = async (typeKey: string) => {
    const values = await loadMasterDataValues({ typeKey, activeOnly: true });
    return uniqueByNormalizedName(values).map((value: any) => ({ value: normalizeStatus(value.name), label: value.name }));
  };

  const ensureChurnRecordForAccount = async (account: any, changedBy?: string, reason = 'Status set to Churned') => {
    if (!account?.id) return;
    const [existing] = await db.select({ id: churnRecords.id }).from(churnRecords).where(eq(churnRecords.accountId, account.id)).limit(1);
    if (existing) return;
    const churnedAt = new Date();
    await db.insert(churnRecords).values({
      id: crypto.randomUUID(),
      accountId: account.id,
      csmId: account.csmId || changedBy || null,
      churnDate: churnedAt,
      reason,
      arrLost: String(Number(account.arr || 0)),
      mrrLost: String(Number(account.mrr || 0)),
      quarter: computeQuarter(churnedAt),
      notes: account.notes || null,
    });
  };

  const computeQuarter = (dateValue: Date | string) => {
    const d = new Date(dateValue);
    const q = Math.floor(d.getUTCMonth() / 3) + 1;
    return `Q${q} ${d.getUTCFullYear()}`;
  };

  const calculateAccountHealth = async (accountId: string) => {
    const [account] = await db.select().from(accounts).where(eq(accounts.id, accountId)).limit(1);
    if (!account) throw new Error('Account not found');
    const lifecycle = normalizeLifecycleStatus(account.lifecycleStage || account.status);
    if (lifecycle === 'churned' || lifecycle === 'closed') {
      return { finalScore: 0, factors: [{ key: 'lifecycle', weight: 100, score: 0 }] };
    }

    const now = new Date();
    const [lastContact] = await db.select({ createdAt: interactions.createdAt })
      .from(interactions).where(eq(interactions.accountId, accountId)).orderBy(desc(interactions.createdAt)).limit(1);
    const qbrRows = await db.select().from(qbr).where(eq(qbr.accountId, accountId));
    const ticketRows = await db.select().from(supportTickets).where(eq(supportTickets.accountId, accountId));
    const feedbackRows = await db.select().from(customerFeedback).where(eq(customerFeedback.accountId, accountId)).orderBy(desc(customerFeedback.createdAt));

    const daysSinceContact = lastContact?.createdAt ? Math.ceil((now.getTime() - new Date(lastContact.createdAt).getTime()) / (1000 * 60 * 60 * 24)) : 999;
    const billingCycle = normalizeBillingCycle(account.billingCycle || 'monthly') || 'monthly';
    const contactCadenceDays = billingCycle === 'monthly' ? 30 : billingCycle === 'quarterly' ? 45 : billingCycle === 'half_yearly' ? 90 : 120;
    const lastContactScore = daysSinceContact <= Math.floor(contactCadenceDays * 0.5) ? 100
      : daysSinceContact <= contactCadenceDays ? 80
      : daysSinceContact <= Math.floor(contactCadenceDays * 1.5) ? 60 : 35;

    const completedQbrs = qbrRows.filter((r) => String(r.status || '').toLowerCase() === 'completed').length;
    const qbrCompletionScore = qbrRows.length === 0 ? 60 : Math.round((completedQbrs / qbrRows.length) * 100);

    const openTickets = ticketRows.filter((t) => !['resolved', 'closed', 'completed'].includes(String(t.status || '').toLowerCase())).length;
    const maxHealthyTicketLoad = billingCycle === 'monthly' ? 5 : billingCycle === 'quarterly' ? 4 : 3;
    const supportLoadScore = openTickets === 0 ? 100 : openTickets <= maxHealthyTicketLoad ? 80 : openTickets <= maxHealthyTicketLoad + 3 ? 60 : 35;
    const featureRequests = ticketRows.filter((t) => String(t.ticketType || '').toLowerCase() === 'feature_request').length;
    const featureScore = featureRequests <= 1 ? 90 : featureRequests <= 3 ? 75 : 55;

    const renewalDays = account.renewalDate ? Math.ceil((new Date(account.renewalDate).getTime() - now.getTime()) / (1000 * 60 * 60 * 24)) : 999;
    const renewalScore = renewalDays > 180 ? 100 : renewalDays > 90 ? 85 : renewalDays > 30 ? 65 : renewalDays > 0 ? 45 : 20;

    const latestQbr = qbrRows.sort((a, b) => new Date(b.createdAt as any).getTime() - new Date(a.createdAt as any).getTime())[0];
    const qbrOutcome = String(latestQbr?.outcome || '').toLowerCase();
    const qbrOutcomeScore = qbrOutcome.includes('positive') ? 100 : qbrOutcome.includes('negative') ? 40 : 70;

    const latestFeedback = feedbackRows[0];
    const csat = Number(latestFeedback?.csat ?? 0);
    const nps = Number(latestFeedback?.nps ?? 0);
    const csatScore = latestFeedback ? Math.round((((csat / 5) * 50) + ((nps / 10) * 50)) || 0) : 65;

    const purchased = String(account.modulesPurchased || '').split(',').map((s) => s.trim()).filter(Boolean);
    const notAdopted = String(account.modulesNotAdopted || '').split(',').map((s) => s.trim()).filter(Boolean);
    const adoptionScore = purchased.length === 0 ? 60 : Math.max(0, Math.round(((purchased.length - notAdopted.length) / purchased.length) * 100));

    const goLiveDays = account.contractSignedDate && account.anticipatedGoLiveDate
      ? Math.ceil((new Date(account.anticipatedGoLiveDate).getTime() - new Date(account.contractSignedDate).getTime()) / (1000 * 60 * 60 * 24))
      : null;
    const onboardingScore = goLiveDays === null ? 65 : goLiveDays <= 30 ? 100 : goLiveDays <= 60 ? 80 : 55;

    const factors = [
      { key: 'last_contact', weight: 15, score: lastContactScore },
      { key: 'qbr_completion', weight: 15, score: qbrCompletionScore },
      { key: 'support_load', weight: 15, score: supportLoadScore },
      { key: 'feature_requests', weight: 10, score: featureScore },
      { key: 'renewal_risk', weight: 15, score: renewalScore },
      { key: 'qbr_outcome', weight: 10, score: qbrOutcomeScore },
      { key: 'csat', weight: 10, score: csatScore },
      { key: 'onboarding', weight: 10, score: onboardingScore },
    ];
    const total = factors.reduce((sum, f) => sum + ((f.score * f.weight) / 100), 0);
    const finalScore = Math.max(0, Math.min(100, Math.round(total)));
    return { finalScore, factors };
  };

  const recomputeAndPersistHealth = async (accountId: string, source: string, changedBy?: string) => {
    const { finalScore } = await calculateAccountHealth(accountId);
    await db.update(accounts).set({ health: finalScore }).where(eq(accounts.id, accountId));
    await logHealthPoint({ accountId, health: finalScore, source, changedBy, note: `Auto health recompute from ${source}` });
    return finalScore;
  };

  async function authenticatePortal(req: any, res: any, next: any) {
    const token = req.cookies.portal_session;
    if (!token) return res.status(401).json({ error: "Unauthorized" });
    try {
      const decoded: any = jwt.verify(token, JWT_SECRET);
      if (decoded?.type !== 'portal') return res.status(401).json({ error: "Unauthorized" });
      const [account] = await db.select({ id: accounts.id, lifecycleStage: accounts.lifecycleStage, status: accounts.status, closedAt: accounts.closedAt })
        .from(accounts)
        .where(eq(accounts.id, decoded.accountId))
        .limit(1);
      if (!account || normalizeLifecycleStatus(account.lifecycleStage || account.status) === 'archived') {
        return res.status(403).json({ error: "This customer account is not active. Please contact your Customer Success team." });
      }
      req.portalUser = decoded;
      next();
    } catch (err) {
      console.error('Portal authentication failed:', err);
      return res.status(401).json({ error: "Unauthorized" });
    }
  }

  const logHealthPoint = async ({
    accountId,
    health,
    source,
    changedBy,
    note,
  }: {
    accountId: string;
    health: number;
    source: string;
    changedBy?: string | null;
    note?: string | null;
  }) => {
    await db.insert(accountHealthHistory).values({
      id: crypto.randomUUID(),
      accountId,
      health,
      source,
      changedBy: changedBy || null,
      note: note || null,
      createdAt: new Date(),
    });
  };

  const createNotification = async ({
    userId,
    accountId,
    title,
    message,
    severity,
    source,
  }: {
    userId: string;
    accountId?: string | null;
    title: string;
    message: string;
    severity: 'info' | 'warning' | 'critical';
    source: string;
  }) => {
    const existing = await db.select().from(notifications).where(and(
      eq(notifications.userId, userId),
      eq(notifications.title, title),
      eq(notifications.message, message),
    )).limit(1);
    if (existing.length > 0) {
      await db.delete(notifications).where(and(
        eq(notifications.userId, userId),
        eq(notifications.title, title),
        eq(notifications.message, message),
      ));
    }
    const [row] = await db.insert(notifications).values({
      id: crypto.randomUUID(),
      userId,
      accountId: accountId || null,
      title,
      message,
      severity,
      source,
      isRead: false,
      createdAt: new Date(),
    }).returning();
    return row;
  };

  const createTaskIfMissing = async ({
    accountId,
    title,
    description,
    source,
    priority,
    dueDate,
    assignedTo,
    createdBy,
  }: {
    accountId?: string | null;
    title: string;
    description?: string;
    source: string;
    priority: 'Low' | 'Medium' | 'High';
    dueDate?: Date | null;
    assignedTo?: string | null;
    createdBy?: string | null;
  }) => {
    const whereClause = accountId
      ? and(eq(tasks.title, title), eq(tasks.source, source), eq(tasks.status, 'Open'), eq(tasks.accountId, accountId))
      : and(eq(tasks.title, title), eq(tasks.source, source), eq(tasks.status, 'Open'));
    const existing = await db.select().from(tasks).where(whereClause).limit(1);
    if (existing.length > 0) return existing[0];
    const [row] = await db.insert(tasks).values({
      id: crypto.randomUUID(),
      accountId: accountId || null,
      title,
      description: description || null,
      source,
      priority,
      status: 'Open',
      dueDate: dueDate || null,
      assignedTo: assignedTo || null,
      createdBy: createdBy || null,
      createdAt: new Date(),
      updatedAt: new Date(),
    }).returning();
    return row;
  };

  const runAutomationSweepForUser = async (userId: string, userRole: string) => {
    const configs = await db.select().from(playbookConfig);
    const configMap = Object.fromEntries(configs.map((c: any) => [String(c.accountTier || '').toLowerCase(), c]));
    const assignedAccountIds = userRole === 'admin'
      ? []
      : (await db.select({ accountId: accountAssignments.accountId })
          .from(accountAssignments)
          .where(and(eq(accountAssignments.csmId, userId), eq(accountAssignments.isActive, true))))
          .map(r => r.accountId);

    const scopedAccounts = userRole === 'admin'
      ? await db.select().from(accounts)
      : (assignedAccountIds.length > 0
          ? await db.select().from(accounts).where(inArray(accounts.id, assignedAccountIds))
          : []);

    const now = new Date();
    const dayMs = 1000 * 60 * 60 * 24;
    const daysUntil = (date: Date) => Math.ceil((date.getTime() - now.getTime()) / dayMs);

    for (const account of scopedAccounts) {
      const renewalDate = account.renewalDate ? new Date(account.renewalDate) : null;
      const renewalInDays = renewalDate ? daysUntil(renewalDate) : null;
      const lifecycle = normalizeLifecycleStatus(account.lifecycleStage || account.status);
      if (lifecycle === 'churned' || lifecycle === 'closed') continue;
      const billingCycle = normalizeBillingCycle(account.billingCycle || 'monthly') || 'monthly';

      if (renewalDate && renewalInDays !== null && renewalInDays <= 90) {
        await createNotification({
          userId,
          accountId: account.id,
          title: 'Renewal Planning Alert',
          message: `${account.name} renews in ${Math.max(renewalInDays, 0)} day(s). Start renewal planning.`,
          severity: renewalInDays <= 30 ? 'critical' : 'warning',
          source: 'renewal',
        });
      }

      if (billingCycle === 'monthly') {
        const [lastInteraction] = await db.select({ createdAt: interactions.createdAt })
          .from(interactions)
          .where(eq(interactions.accountId, account.id))
          .orderBy(desc(interactions.createdAt))
          .limit(1);
        const gap = lastInteraction?.createdAt ? daysUntil(new Date(new Date(lastInteraction.createdAt).getTime() + (30 * dayMs))) : -1;
        if (gap < 0) {
          await createNotification({
            userId,
            accountId: account.id,
            title: 'Contact Customer',
            message: `${account.name} has not had a customer contact touchpoint in 30+ days.`,
            severity: 'warning',
            source: 'interaction',
          });
        }
      }

      if (billingCycle === 'quarterly') {
        const qbrRows = await db.select().from(qbr).where(eq(qbr.accountId, account.id));
        const hasCompletedQbr = qbrRows.some((x) => String(x.status || '').toLowerCase() === 'completed');
        if (!hasCompletedQbr) {
          await createNotification({
            userId,
            accountId: account.id,
            title: 'Schedule QBR',
            message: `${account.name} is quarterly billed and has no completed QBR.`,
            severity: 'warning',
            source: 'qbr',
          });
        }
      }

      if ((account.health || 0) < 40) {
        const tierCfg = configMap[String(account.tier || '').toLowerCase()];
        const taskPriority = (tierCfg?.taskPriority || 'High') as 'Low' | 'Medium' | 'High';
        const notificationSeverity = (tierCfg?.notificationSeverity || 'critical') as 'info' | 'warning' | 'critical';
        const slaDays = Number(tierCfg?.slaDays || 7);
        await createTaskIfMissing({
          accountId: account.id,
          title: `Playbook: Recover ${account.name} health`,
          description: 'Health < 40. Run recovery playbook: exec alignment, adoption plan, and weekly checkpoint.',
          source: 'playbook',
          priority: taskPriority,
          dueDate: new Date(now.getTime() + (slaDays * dayMs)),
          assignedTo: account.csmId || userId,
          createdBy: userId,
        });
        await createNotification({
          userId,
          accountId: account.id,
          title: 'Health Critical',
          message: `${account.name} health is ${account.health}. Recovery playbook task created.`,
          severity: notificationSeverity,
          source: 'health',
        });
      }
    }

    const interactionRows = await db.select().from(interactions);
    for (const item of interactionRows) {
      if (!item.nextActionDate) continue;
      if (daysUntil(new Date(item.nextActionDate)) >= 0) continue;
      const [acc] = await db.select({ id: accounts.id, name: accounts.name, csmId: accounts.csmId })
        .from(accounts)
        .where(eq(accounts.id, item.accountId));
      if (!acc) continue;
      if (userRole !== 'admin' && acc.csmId !== userId) continue;

      await createTaskIfMissing({
        accountId: acc.id,
        title: `Overdue follow-up for ${acc.name}`,
        description: item.nextAction || 'Follow up on overdue interaction action item.',
        source: 'interaction',
        priority: 'Medium',
        dueDate: new Date(item.nextActionDate),
        assignedTo: acc.csmId || userId,
        createdBy: userId,
      });
      await createNotification({
        userId,
        accountId: acc.id,
        title: 'Interaction Follow-up Overdue',
        message: `${acc.name} has an overdue next action from interaction log.`,
        severity: 'warning',
        source: 'interaction',
      });
    }
  };

  // ── Auth Routes ──────────────────────────────────────────────
  app.post("/api/auth/login", async (req, res) => {
    const { email, password } = req.body;
    try {
      const [user] = await db.select().from(users).where(eq(users.email, email));
      if (!user) return res.status(401).json({ error: "Invalid credentials" });
      const isPasswordValid = bcrypt.compareSync(password, user.password);
      if (!isPasswordValid) return res.status(401).json({ error: "Invalid credentials" });
      const token = jwt.sign(
        { id: user.id, email: user.email, role: user.role, name: user.name },
        JWT_SECRET,
        { expiresIn: "1d" }
      );
      res.cookie("session", token, {
        httpOnly: true,
        secure: true,
        sameSite: "none",
        maxAge: 24 * 60 * 60 * 1000,
      });
      res.json({ user: { id: user.id, email: user.email, role: user.role, name: user.name } });
    } catch (err) {
      res.status(500).json({ error: "Internal server error" });
    }
  });

  app.post("/api/auth/bootstrap-admin", async (req, res) => {
    try {
      const [existingUser] = await db.select({ id: users.id }).from(users).limit(1);
      if (existingUser) {
        return res.status(403).json({ error: "Bootstrap is only allowed before the first user is created" });
      }

      const { name, email, password } = req.body || {};
      if (!name || !email || !password) {
        return res.status(400).json({ error: "Name, email and password are required" });
      }

      const hashedPassword = await bcrypt.hash(password, 10);
      const [newUser] = await db.insert(users).values({
        id: crypto.randomUUID(),
        name,
        email,
        password: hashedPassword,
        role: "admin",
        createdAt: new Date(),
      }).returning({ id: users.id, name: users.name, email: users.email, role: users.role });

      res.status(201).json(newUser);
    } catch (err: any) {
      if (String(err?.message || "").includes("duplicate key")) {
        return res.status(409).json({ error: "Email already exists" });
      }
      console.error("Error bootstrapping admin:", err);
      res.status(500).json({ error: "Failed to create initial admin" });
    }
  });

  app.post("/api/auth/logout", (req, res) => {
    res.clearCookie("session");
    res.json({ success: true });
  });

  app.get("/api/auth/session", (req, res) => {
    const token = req.cookies.session;
    if (!token) return res.json({ session: null });
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      res.json({ session: { user: decoded } });
    } catch (err) {
      res.json({ session: null });
    }
  });

  app.get("/api/me", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const [dbUser] = await db.select().from(users).where(eq(users.id, user.id));
      if (!dbUser) return res.status(404).json({ error: "User not found" });
      res.json({ id: dbUser.id, name: dbUser.name, email: dbUser.email, role: dbUser.role });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch user" });
    }
  });

  // ── Customer Portal ───────────────────────────────────────────
  app.post("/api/portal/login", async (req, res) => {
    try {
      const { email, password } = req.body || {};
      const [user] = await db.select().from(portalUsers).where(eq(portalUsers.email, email));
      if (!user || !user.isActive) return res.status(401).json({ error: "Invalid credentials" });
      const valid = await bcrypt.compare(password || '', user.password);
      if (!valid) return res.status(401).json({ error: "Invalid credentials" });
      const token = jwt.sign({ id: user.id, accountId: user.accountId, email: user.email, name: user.name, type: 'portal' }, JWT_SECRET, { expiresIn: '7d' });
      res.cookie("portal_session", token, {
        httpOnly: true,
        secure: true,
        sameSite: "none",
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: "Failed to login" });
    }
  });

  app.post("/api/portal/logout", (req, res) => {
    res.clearCookie("portal_session");
    res.json({ success: true });
  });

  app.post("/api/portal/update-password", authenticatePortal, async (req, res) => {
    try {
      const portalUser = (req as any).portalUser;
      const { currentPassword, newPassword } = req.body || {};
      if (!currentPassword || !newPassword) return res.status(400).json({ error: "currentPassword and newPassword are required" });
      if (String(newPassword).length < 8) return res.status(400).json({ error: "New password must be at least 8 characters" });
      const [user] = await db.select().from(portalUsers).where(eq(portalUsers.id, portalUser.id)).limit(1);
      if (!user) return res.status(404).json({ error: "Portal user not found" });
      const valid = await bcrypt.compare(currentPassword, user.password);
      if (!valid) return res.status(400).json({ error: "Current password is incorrect" });
      const hashed = await bcrypt.hash(String(newPassword), 10);
      await db.update(portalUsers).set({ password: hashed }).where(eq(portalUsers.id, portalUser.id));
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: "Failed to update password" });
    }
  });

  app.get("/api/portal/me", authenticatePortal, async (req, res) => {
    try {
      const portalUser = (req as any).portalUser;
      const [account] = await db.select().from(accounts).where(eq(accounts.id, portalUser.accountId));
      const tickets = await db.select().from(supportTickets).where(eq(supportTickets.accountId, portalUser.accountId));
      const contactRows = await db.select().from(accountContacts).where(eq(accountContacts.accountId, portalUser.accountId)).orderBy(accountContacts.name);
      const qbrRows = await db.select().from(qbr).where(eq(qbr.accountId, portalUser.accountId)).orderBy(desc(qbr.scheduledDate));
      const [portalCfg] = await db.select().from(fieldConfig).where(eq(fieldConfig.fieldKey, 'portal_config')).limit(1);
      let portalConfig: any = {};
      try { portalConfig = portalCfg?.dropdownOptions ? JSON.parse(portalCfg.dropdownOptions) : {}; } catch { portalConfig = {}; }
      await migrateLegacyKnowledgeBaseArticles();
      const faqRows = await db.select().from(knowledgeBaseArticles).where(eq(knowledgeBaseArticles.status, 'published')).orderBy(desc(knowledgeBaseArticles.updatedAt));
      const feedbackRows = await db.select({ createdAt: customerFeedback.createdAt, customData: customerFeedback.customData })
        .from(customerFeedback)
        .where(eq(customerFeedback.accountId, portalUser.accountId))
        .orderBy(desc(customerFeedback.createdAt));
      const portalTasks = await db.select().from(tasks)
        .where(and(eq(tasks.accountId, portalUser.accountId), eq(tasks.status, 'Open')))
        .orderBy(desc(tasks.createdAt));
      const recentActions = await db.select().from(interactions)
        .where(eq(interactions.accountId, portalUser.accountId))
        .orderBy(desc(interactions.createdAt))
        .limit(8);
      const now = new Date();
      const quarterStart = new Date(Date.UTC(now.getUTCFullYear(), Math.floor(now.getUTCMonth() / 3) * 3, 1));
      const quarterlyFeedbackSubmitted = feedbackRows.some((f: any) => {
        const created = f.createdAt ? new Date(f.createdAt) : null;
        if (!created || created < quarterStart) return false;
        const meta = String(f.customData || '').toLowerCase();
        return meta.includes('portal_ticket') || meta.includes('portal_quarterly');
      });
      const articles = faqRows.map((r: any) => parseKnowledgeBaseArticle(r))
        .filter((article: any) => ['customer', 'both'].includes(String(article.visibility || '').toLowerCase()))
        .map((article: any) => ({ ...article, showInPortalHelp: true }));
      const lastFeedback = feedbackRows[0] || null;
      res.json({
        user: { id: portalUser.id, name: portalUser.name, email: portalUser.email },
        account: account ? {
          id: account.id,
          name: account.name,
          renewalDate: account.renewalDate,
          status: account.status,
          tier: account.tier,
          health: account.health,
        } : null,
        tickets,
        pendingTasks: portalTasks,
        recentActions,
        contacts: contactRows,
        qbrs: qbrRows,
        faqs: articles,
        knowledgeBase: articles,
        lastFeedback,
        portalConfig,
        escalationContacts: Array.isArray(portalConfig.escalationContacts) ? portalConfig.escalationContacts : [],
        quarterlyFeedbackDue: !quarterlyFeedbackSubmitted,
      });
    } catch (err) {
      res.status(500).json({ error: "Failed to load portal data" });
    }
  });

  app.get("/api/portal/tickets", authenticatePortal, async (req, res) => {
    const portalUser = (req as any).portalUser;
    const [account] = await db.select({ tier: accounts.tier }).from(accounts).where(eq(accounts.id, portalUser.accountId)).limit(1);
    const normalizedTier = normalizeAccountTier(account?.tier);
    const slaDays = await getSlaDaysForTier(normalizedTier);

    const rows = await db.select().from(supportTickets)
      .where(eq(supportTickets.accountId, portalUser.accountId))
      .orderBy(desc(supportTickets.createdAt));
    res.json(rows.map((ticket: any) => {
      const slaDueAt = new Date(new Date(ticket.createdAt).getTime() + slaDays * 24 * 60 * 60 * 1000);
      return {
        ...ticket,
        accountTier: normalizedTier,
        slaDays,
        slaDueAt,
        slaBreached: ['Resolved', 'Closed', 'Completed'].includes(ticket.status) ? false : new Date() > slaDueAt,
      };
    }));
  });

  app.get("/api/portal/tickets/:id", authenticatePortal, async (req, res) => {
    try {
      const portalUser = (req as any).portalUser;
      const [ticket] = await db.select().from(supportTickets).where(eq(supportTickets.id, req.params.id)).limit(1);
      if (!ticket || ticket.accountId !== portalUser.accountId) return res.status(404).json({ error: "Ticket not found" });
      res.json(ticket);
    } catch {
      res.status(500).json({ error: "Failed to fetch ticket" });
    }
  });

  app.patch("/api/portal/tickets/:id", authenticatePortal, async (req, res) => {
    try {
      const portalUser = (req as any).portalUser;
      const [ticket] = await db.select().from(supportTickets).where(eq(supportTickets.id, req.params.id)).limit(1);
      if (!ticket || ticket.accountId !== portalUser.accountId) return res.status(404).json({ error: "Ticket not found" });
      const { title, description, attachmentUrl } = req.body || {};
      const [updated] = await db.update(supportTickets).set({
        title: title !== undefined ? String(title).trim() : ticket.title,
        description: description !== undefined ? String(description).trim() || null : ticket.description,
        attachmentUrl: attachmentUrl !== undefined ? String(attachmentUrl || '') : ticket.attachmentUrl,
        updatedAt: new Date(),
      }).where(eq(supportTickets.id, ticket.id)).returning();
      res.json(updated);
    } catch {
      res.status(500).json({ error: "Failed to update ticket" });
    }
  });

  app.post("/api/portal/tickets", authenticatePortal, async (req, res) => {
    try {
      const portalUser = (req as any).portalUser;
      const { title, description, ticketType, priority, attachmentUrl, attachmentMeta, tags } = req.body || {};
      if (!title) return res.status(400).json({ error: "Title is required" });
      const [account] = await db.select({ tier: accounts.tier }).from(accounts).where(eq(accounts.id, portalUser.accountId)).limit(1);
      const normalizedTier = normalizeAccountTier(account?.tier);
      const slaDays = await getSlaDaysForTier(normalizedTier);
      const duplicate = await db.select({ id: supportTickets.id }).from(supportTickets).where(and(
        eq(supportTickets.accountId, portalUser.accountId),
        eq(supportTickets.title, String(title).trim()),
      )).limit(1);
      if (duplicate.length > 0) return res.status(409).json({ error: "Duplicate ticket title for this customer" });

      const [row] = await db.insert(supportTickets).values({
        id: crypto.randomUUID(),
        accountId: portalUser.accountId,
        portalUserId: portalUser.id,
        title,
        description: description || null,
        ticketType: ticketType || 'issue',
        priority: priority || 'Medium',
        status: 'To Do',
        attachmentUrl: attachmentUrl || '',
        tags: JSON.stringify({ tags: tags || '', attachmentMeta: attachmentMeta || null }),
        createdAt: new Date(),
        updatedAt: new Date(),
      }).returning();
      await db.insert(interactions).values({
        id: crypto.randomUUID(),
        accountId: portalUser.accountId,
        userId: portalUser.id,
        type: 'portal_ticket_created',
        date: new Date(),
        summary: `Portal ticket created: ${title}`,
        nextAction: null,
        createdAt: new Date(),
      });
      await recomputeAndPersistHealth(portalUser.accountId, 'ticket_created_portal', portalUser.id);
      const slaDueAt = new Date(new Date(row.createdAt).getTime() + slaDays * 24 * 60 * 60 * 1000);
      res.json({ ...row, accountTier: normalizedTier, slaDays, slaDueAt, slaBreached: false });
    } catch (err) {
      res.status(500).json({ error: "Failed to create ticket" });
    }
  });

  app.get("/api/portal/tickets/:id/comments", authenticatePortal, async (req, res) => {
    try {
      const portalUser = (req as any).portalUser;
      const [ticket] = await db.select().from(supportTickets).where(eq(supportTickets.id, req.params.id)).limit(1);
      if (!ticket || ticket.accountId !== portalUser.accountId) return res.status(404).json({ error: "Ticket not found" });
      const rows = await db.select({
        id: supportTicketComments.id,
        body: supportTicketComments.body,
        authorRole: supportTicketComments.authorRole,
        attachmentUrl: supportTicketComments.attachmentUrl,
        createdAt: supportTicketComments.createdAt,
        updatedAt: supportTicketComments.updatedAt,
        authorPortalName: portalUsers.name,
        authorUserName: users.name,
      })
      .from(supportTicketComments)
      .leftJoin(portalUsers, eq(supportTicketComments.authorPortalUserId, portalUsers.id))
      .leftJoin(users, eq(supportTicketComments.authorUserId, users.id))
      .where(and(
        eq(supportTicketComments.ticketId, req.params.id),
        eq(supportTicketComments.isInternal, false),
      ))
      .orderBy(desc(supportTicketComments.createdAt));
      res.json(rows.map((r: any) => ({ ...r, authorName: r.authorPortalName || r.authorUserName || 'User' })));
    } catch {
      res.status(500).json({ error: "Failed to fetch comments" });
    }
  });

  app.post("/api/portal/tickets/:id/comments", authenticatePortal, async (req, res) => {
    try {
      const portalUser = (req as any).portalUser;
      const { body, attachmentUrl } = req.body || {};
      if (!String(body || '').trim()) return res.status(400).json({ error: "Comment body is required" });
      const [ticket] = await db.select().from(supportTickets).where(eq(supportTickets.id, req.params.id)).limit(1);
      if (!ticket || ticket.accountId !== portalUser.accountId) return res.status(404).json({ error: "Ticket not found" });
      const [saved] = await db.insert(supportTicketComments).values({
        id: crypto.randomUUID(),
        ticketId: ticket.id,
        accountId: ticket.accountId,
        authorPortalUserId: portalUser.id,
        authorRole: 'customer',
        body: String(body).trim(),
        attachmentUrl: attachmentUrl || null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }).returning();
      res.status(201).json(saved);
    } catch {
      res.status(500).json({ error: "Failed to save comment" });
    }
  });

  app.post("/api/portal/feedback", authenticatePortal, async (req, res) => {
    try {
      const portalUser = (req as any).portalUser;
      const { ticketId, feedback, comments, csat, nps, source, category, overallExperience, communication, resolutionTime, productSatisfaction } = req.body || {};
      const structuredScores = {
        overallExperience: Number(overallExperience || csat || 5),
        communication: Number(communication || csat || 5),
        resolutionTime: Number(resolutionTime || csat || 5),
        productSatisfaction: Number(productSatisfaction || csat || 5),
      };
      const averageScore = Math.round((structuredScores.overallExperience + structuredScores.communication + structuredScores.resolutionTime + structuredScores.productSatisfaction) / 4);
      const [row] = await db.insert(customerFeedback).values({
        id: crypto.randomUUID(),
        accountId: portalUser.accountId,
        csat: csat !== undefined ? Number(csat) : averageScore,
        nps: nps !== undefined ? Number(nps) : null,
        feedback: String(comments || feedback || '').trim() || null,
        submittedBy: null,
        customData: JSON.stringify({ source: source || (ticketId ? 'portal_ticket' : 'portal_general'), category: category || null, ticketId: ticketId || null, scores: structuredScores }),
        createdAt: new Date(),
      }).returning();
      await recomputeAndPersistHealth(portalUser.accountId, 'portal_feedback', portalUser.id);
      await db.insert(interactions).values({
        id: crypto.randomUUID(),
        accountId: portalUser.accountId,
        userId: portalUser.id,
        type: ticketId ? 'portal_ticket_feedback' : 'portal_feedback',
        date: new Date(),
        summary: `${ticketId ? 'Ticket' : 'General'} feedback submitted (${averageScore}/5): ${String(comments || feedback || '').slice(0, 180)}`,
        nextAction: averageScore <= 3 ? 'Review customer feedback and follow up' : null,
        createdAt: new Date(),
      });
      const [account] = await db.select({ csmId: accounts.csmId, name: accounts.name }).from(accounts).where(eq(accounts.id, portalUser.accountId)).limit(1);
      const assignmentRows = await db.select({ csmId: accountAssignments.csmId }).from(accountAssignments).where(and(eq(accountAssignments.accountId, portalUser.accountId), eq(accountAssignments.isActive, true)));
      const notifyUserIds = Array.from(new Set([account?.csmId, ...assignmentRows.map((a) => a.csmId)].filter(Boolean)));
      for (const userId of notifyUserIds) {
        await db.insert(notifications).values({
          id: crypto.randomUUID(),
          userId,
          accountId: portalUser.accountId,
          title: 'Customer portal feedback submitted',
          message: `${portalUser.name} submitted feedback for ${account?.name || 'an account'} with an average score of ${averageScore}/5.`,
          severity: averageScore <= 3 ? 'warning' : 'info',
          source: 'portal_feedback',
          isRead: false,
          createdAt: new Date(),
        });
      }
      res.status(201).json(row);
    } catch (err) {
      console.error('Failed to submit portal feedback:', err);
      res.status(500).json({ error: "Failed to submit feedback" });
    }
  });

  // ── Internal Ticket Management (Admin + CSM) ───────────────
  app.get("/api/support-tickets", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const search = String(req.query.search || '').trim();
      const status = String(req.query.status || '').trim();
      const priority = String(req.query.priority || '').trim();
      const ticketType = String(req.query.ticketType || '').trim();
      const accountId = String(req.query.accountId || '').trim();

      let scopedAccountIds: string[] = [];
      if (user.role !== 'admin') {
        const assignedRows = await db.select({ accountId: accountAssignments.accountId })
          .from(accountAssignments)
          .where(and(eq(accountAssignments.csmId, user.id), eq(accountAssignments.isActive, true)));
        const legacyRows = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.csmId, user.id));
        scopedAccountIds = Array.from(new Set([
          ...assignedRows.map(r => r.accountId),
          ...legacyRows.map(r => r.id),
        ]));
        if (scopedAccountIds.length === 0) return res.json([]);
      }

      const whereClauses: any[] = [];
      if (user.role !== 'admin') whereClauses.push(inArray(supportTickets.accountId, scopedAccountIds));
      if (status && status !== 'all') whereClauses.push(eq(supportTickets.status, status));
      if (priority && priority !== 'all') whereClauses.push(eq(supportTickets.priority, priority));
      if (ticketType && ticketType !== 'all') whereClauses.push(eq(supportTickets.ticketType, ticketType));
      if (accountId && accountId !== 'all') whereClauses.push(eq(supportTickets.accountId, accountId));
      if (search) {
        whereClauses.push(or(
          ilike(supportTickets.title, `%${search}%`),
          ilike(supportTickets.description, `%${search}%`),
          ilike(accounts.name, `%${search}%`),
        ));
      }

      const rows = await db.select({
        id: supportTickets.id,
        accountId: supportTickets.accountId,
        accountName: accounts.name,
        accountTier: accounts.tier,
        portalUserId: supportTickets.portalUserId,
        portalUserName: portalUsers.name,
        portalUserEmail: portalUsers.email,
        title: supportTickets.title,
        description: supportTickets.description,
        ticketType: supportTickets.ticketType,
        priority: supportTickets.priority,
        status: supportTickets.status,
        assignedTo: supportTickets.assignedTo,
        assignedToName: users.name,
        tags: supportTickets.tags,
        attachmentUrl: supportTickets.attachmentUrl,
        createdAt: supportTickets.createdAt,
        updatedAt: supportTickets.updatedAt,
      })
      .from(supportTickets)
      .leftJoin(accounts, eq(supportTickets.accountId, accounts.id))
      .leftJoin(portalUsers, eq(supportTickets.portalUserId, portalUsers.id))
      .leftJoin(users, eq(supportTickets.assignedTo, users.id))
      .where(whereClauses.length > 0 ? and(...whereClauses) : undefined)
      .orderBy(desc(supportTickets.createdAt));
      const rowsWithSla = await Promise.all(rows.map(async (ticket: any) => {
        const normalizedTier = normalizeAccountTier(ticket.accountTier);
        const slaDays = await getSlaDaysForTier(normalizedTier);
        const slaDueAt = new Date(new Date(ticket.createdAt).getTime() + slaDays * 24 * 60 * 60 * 1000);
        return {
          ...ticket,
          accountTier: normalizedTier,
          slaDays,
          slaDueAt,
          slaBreached: ['Resolved', 'Closed', 'Completed'].includes(ticket.status) ? false : new Date() > slaDueAt,
        };
      }));

      res.json(rowsWithSla);
    } catch (err) {
      console.error("Error fetching support tickets:", err);
      res.status(500).json({ error: "Failed to fetch support tickets" });
    }
  });

  app.get("/api/support-tickets/:id", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const [ticket] = await db.select({
        id: supportTickets.id,
        accountId: supportTickets.accountId,
        accountName: accounts.name,
        portalUserName: portalUsers.name,
        portalUserEmail: portalUsers.email,
        title: supportTickets.title,
        description: supportTickets.description,
        ticketType: supportTickets.ticketType,
        priority: supportTickets.priority,
        status: supportTickets.status,
        assignedTo: supportTickets.assignedTo,
        assignedToName: users.name,
        tags: supportTickets.tags,
        attachmentUrl: supportTickets.attachmentUrl,
        internalNotes: supportTickets.internalNotes,
        createdAt: supportTickets.createdAt,
        updatedAt: supportTickets.updatedAt,
      }).from(supportTickets)
        .leftJoin(accounts, eq(supportTickets.accountId, accounts.id))
        .leftJoin(portalUsers, eq(supportTickets.portalUserId, portalUsers.id))
        .leftJoin(users, eq(supportTickets.assignedTo, users.id))
        .where(eq(supportTickets.id, req.params.id))
        .limit(1);
      if (!ticket) return res.status(404).json({ error: "Ticket not found" });
      if (user.role !== 'admin') {
        const canAccess = await db.select({ id: accountAssignments.id }).from(accountAssignments).where(and(
          eq(accountAssignments.accountId, ticket.accountId),
          eq(accountAssignments.csmId, user.id),
          eq(accountAssignments.isActive, true),
        )).limit(1);
        if (canAccess.length === 0) return res.status(403).json({ error: "Forbidden" });
      }
      res.json(ticket);
    } catch {
      res.status(500).json({ error: "Failed to fetch ticket" });
    }
  });

  app.patch("/api/support-tickets/:id", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const ticketId = req.params.id;
      const allowedStatuses = ['To Do', 'In Progress', 'On Hold', 'Completed', 'Need More Information', 'Open', 'Resolved', 'Closed'];
      const allowedPriorities = ['Low', 'Medium', 'High'];
      const allowedTypes = ['issue', 'task', 'feature_request'];
      const nextStatus = req.body?.status;
      const nextPriority = req.body?.priority;
      const nextTitle = req.body?.title;
      const nextDescription = req.body?.description;
      const nextType = req.body?.ticketType;
      const nextAssignedTo = req.body?.assignedTo;
      const nextTags = req.body?.tags;
      const nextAttachmentUrl = req.body?.attachmentUrl;
      const nextInternalNotes = req.body?.internalNotes;

      if (!nextStatus && !nextPriority && nextTitle === undefined && nextDescription === undefined && !nextType && nextAssignedTo === undefined && nextTags === undefined && nextAttachmentUrl === undefined && nextInternalNotes === undefined) {
        return res.status(400).json({ error: "At least one field is required" });
      }
      if (nextStatus && !allowedStatuses.includes(nextStatus)) {
        return res.status(400).json({ error: "Invalid status value" });
      }
      if (nextPriority && !allowedPriorities.includes(nextPriority)) {
        return res.status(400).json({ error: "Invalid priority value" });
      }
      if (nextType && !allowedTypes.includes(nextType)) {
        return res.status(400).json({ error: "Invalid ticket type value" });
      }

      const [existingTicket] = await db.select().from(supportTickets).where(eq(supportTickets.id, ticketId));
      if (!existingTicket) return res.status(404).json({ error: "Ticket not found" });

      if (user.role !== 'admin') {
        const scopedAssignment = await db.select({ id: accountAssignments.id })
          .from(accountAssignments)
          .where(and(
            eq(accountAssignments.accountId, existingTicket.accountId),
            eq(accountAssignments.csmId, user.id),
            eq(accountAssignments.isActive, true),
          ))
          .limit(1);
        const [legacyAccount] = await db.select({ id: accounts.id })
          .from(accounts)
          .where(and(eq(accounts.id, existingTicket.accountId), eq(accounts.csmId, user.id)))
          .limit(1);
        if (scopedAssignment.length === 0 && !legacyAccount) {
          return res.status(403).json({ error: "Forbidden" });
        }
      }

      const [updated] = await db.update(supportTickets)
        .set({
          title: nextTitle !== undefined ? String(nextTitle).trim() : existingTicket.title,
          description: nextDescription !== undefined ? String(nextDescription).trim() || null : existingTicket.description,
          ticketType: nextType || existingTicket.ticketType,
          status: nextStatus || existingTicket.status,
          priority: nextPriority || existingTicket.priority,
          assignedTo: nextAssignedTo !== undefined ? (nextAssignedTo || null) : existingTicket.assignedTo,
          tags: nextTags !== undefined ? String(nextTags || '') : existingTicket.tags,
          attachmentUrl: nextAttachmentUrl !== undefined ? String(nextAttachmentUrl || '') : existingTicket.attachmentUrl,
          internalNotes: nextInternalNotes !== undefined ? String(nextInternalNotes || '') : existingTicket.internalNotes,
          updatedAt: new Date(),
        })
        .where(eq(supportTickets.id, ticketId))
        .returning();
      await recomputeAndPersistHealth(existingTicket.accountId, 'ticket_updated', user.id);
      res.json(updated);
    } catch (err) {
      console.error("Error updating support ticket:", err);
      res.status(500).json({ error: "Failed to update support ticket" });
    }
  });

  app.get("/api/support-tickets/:id/comments", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const [ticket] = await db.select().from(supportTickets).where(eq(supportTickets.id, req.params.id)).limit(1);
      if (!ticket) return res.status(404).json({ error: "Ticket not found" });
      if (user.role !== 'admin') {
        const canAccess = await db.select({ id: accountAssignments.id }).from(accountAssignments).where(and(
          eq(accountAssignments.accountId, ticket.accountId),
          eq(accountAssignments.csmId, user.id),
          eq(accountAssignments.isActive, true),
        )).limit(1);
        if (canAccess.length === 0) return res.status(403).json({ error: "Forbidden" });
      }
      const rows = await db.select({
        id: supportTicketComments.id,
        body: supportTicketComments.body,
        authorRole: supportTicketComments.authorRole,
        attachmentUrl: supportTicketComments.attachmentUrl,
        createdAt: supportTicketComments.createdAt,
        updatedAt: supportTicketComments.updatedAt,
        authorUserName: users.name,
        authorPortalName: portalUsers.name,
      })
      .from(supportTicketComments)
      .leftJoin(users, eq(supportTicketComments.authorUserId, users.id))
      .leftJoin(portalUsers, eq(supportTicketComments.authorPortalUserId, portalUsers.id))
      .where(eq(supportTicketComments.ticketId, req.params.id))
      .orderBy(desc(supportTicketComments.createdAt));
      res.json(rows.map((r: any) => ({ ...r, authorName: r.authorUserName || r.authorPortalName || 'User' })));
    } catch (err) {
      console.error("Error fetching comments:", err);
      res.status(500).json({ error: "Failed to fetch comments" });
    }
  });

  app.post("/api/support-tickets/:id/comments", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const { body, attachmentUrl, isInternal } = req.body || {};
      if (!String(body || '').trim()) return res.status(400).json({ error: "Comment body is required" });
      const [ticket] = await db.select().from(supportTickets).where(eq(supportTickets.id, req.params.id)).limit(1);
      if (!ticket) return res.status(404).json({ error: "Ticket not found" });
      if (user.role !== 'admin') {
        const canAccess = await db.select({ id: accountAssignments.id }).from(accountAssignments).where(and(
          eq(accountAssignments.accountId, ticket.accountId),
          eq(accountAssignments.csmId, user.id),
          eq(accountAssignments.isActive, true),
        )).limit(1);
        if (canAccess.length === 0) return res.status(403).json({ error: "Forbidden" });
      }
      const authorRole = user.role === 'admin' ? 'admin' : 'csa';
      const [saved] = await db.insert(supportTicketComments).values({
        id: crypto.randomUUID(),
        ticketId: ticket.id,
        accountId: ticket.accountId,
        authorUserId: user.id,
        authorRole,
        body: String(body).trim(),
        attachmentUrl: attachmentUrl || null,
        isInternal: Boolean(isInternal),
        createdAt: new Date(),
        updatedAt: new Date(),
      }).returning();
      res.status(201).json(saved);
    } catch (err) {
      console.error("Error creating comment:", err);
      res.status(500).json({ error: "Failed to save comment" });
    }
  });

  app.patch("/api/support-tickets/:ticketId/comments/:commentId", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const { body, attachmentUrl } = req.body || {};
      if (!String(body || '').trim()) return res.status(400).json({ error: "Comment body is required" });
      const [existing] = await db.select().from(supportTicketComments).where(and(
        eq(supportTicketComments.id, req.params.commentId),
        eq(supportTicketComments.ticketId, req.params.ticketId),
      )).limit(1);
      if (!existing) return res.status(404).json({ error: "Comment not found" });
      if (user.role !== 'admin' && existing.authorUserId !== user.id) {
        return res.status(403).json({ error: "Only admins or the comment author can edit" });
      }
      await db.update(supportTicketComments).set({
        body: String(body).trim(),
        attachmentUrl: attachmentUrl !== undefined ? String(attachmentUrl || '') : existing.attachmentUrl,
        updatedAt: new Date(),
      }).where(eq(supportTicketComments.id, existing.id));
      res.json({ success: true });
    } catch (err) {
      console.error("Error updating comment:", err);
      res.status(500).json({ error: "Failed to update comment" });
    }
  });

  app.get("/api/support-ticket-options", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      let scopedAccountIds: string[] = [];
      if (user.role !== 'admin') {
        const assignedRows = await db.select({ accountId: accountAssignments.accountId })
          .from(accountAssignments)
          .where(and(eq(accountAssignments.csmId, user.id), eq(accountAssignments.isActive, true)));
        const legacyRows = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.csmId, user.id));
        scopedAccountIds = Array.from(new Set([
          ...assignedRows.map(r => r.accountId),
          ...legacyRows.map(r => r.id),
        ]));
        if (scopedAccountIds.length === 0) return res.json({ accounts: [], portalUsers: [], assignees: [] });
      }

      const ticketAccountColumns = { id: accounts.id, name: accounts.name, lifecycleStage: accounts.lifecycleStage, status: accounts.status };
      const accountRows = user.role === 'admin'
        ? await db.select(ticketAccountColumns).from(accounts).orderBy(accounts.name)
        : await db.select(ticketAccountColumns).from(accounts).where(inArray(accounts.id, scopedAccountIds)).orderBy(accounts.name);

      const portalRows = user.role === 'admin'
        ? await db.select({
            id: portalUsers.id,
            accountId: portalUsers.accountId,
            name: portalUsers.name,
            email: portalUsers.email,
            isActive: portalUsers.isActive,
          }).from(portalUsers).orderBy(portalUsers.name)
        : await db.select({
            id: portalUsers.id,
            accountId: portalUsers.accountId,
            name: portalUsers.name,
            email: portalUsers.email,
            isActive: portalUsers.isActive,
          }).from(portalUsers).where(inArray(portalUsers.accountId, scopedAccountIds)).orderBy(portalUsers.name);

      const contactRows = user.role === 'admin'
        ? await db.select({
            id: accountContacts.id,
            accountId: accountContacts.accountId,
            name: accountContacts.name,
            email: accountContacts.email,
          }).from(accountContacts).orderBy(accountContacts.name)
        : await db.select({
            id: accountContacts.id,
            accountId: accountContacts.accountId,
            name: accountContacts.name,
            email: accountContacts.email,
          }).from(accountContacts).where(inArray(accountContacts.accountId, scopedAccountIds)).orderBy(accountContacts.name);

      res.json({
        accounts: accountRows.filter((account: any) => normalizeLifecycleStatus(account.lifecycleStage || account.status) !== 'archived'),
        portalUsers: [
          ...portalRows.filter(u => u.isActive).map((u: any) => ({ ...u, source: 'portal' })),
          ...contactRows.filter((c: any) => c.email).map((c: any) => ({ ...c, source: 'contact' })),
        ],
        assignees: await db.select({ id: users.id, name: users.name, role: users.role }).from(users).where(or(eq(users.role, 'admin'), eq(users.role, 'csm'))).orderBy(users.name),
      });
    } catch (err) {
      console.error("Error fetching support ticket options:", err);
      res.status(500).json({ error: "Failed to fetch support ticket options" });
    }
  });

  app.post("/api/support-tickets", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const { accountId, portalUserId, title, description, ticketType, priority, status, assignedTo, tags, attachmentUrl, internalNotes } = req.body || {};
      if (!accountId || !portalUserId || !title) {
        return res.status(400).json({ error: "accountId, portalUserId, and title are required" });
      }

      if (user.role !== 'admin') {
        const scopedAssignment = await db.select({ id: accountAssignments.id })
          .from(accountAssignments)
          .where(and(
            eq(accountAssignments.accountId, accountId),
            eq(accountAssignments.csmId, user.id),
            eq(accountAssignments.isActive, true),
          ))
          .limit(1);
        const [legacyAccount] = await db.select({ id: accounts.id })
          .from(accounts)
          .where(and(eq(accounts.id, accountId), eq(accounts.csmId, user.id)))
          .limit(1);
        if (scopedAssignment.length === 0 && !legacyAccount) {
          return res.status(403).json({ error: "Forbidden" });
        }
      }

      let [portalUser] = await db.select({ id: portalUsers.id, accountId: portalUsers.accountId })
        .from(portalUsers)
        .where(eq(portalUsers.id, portalUserId))
        .limit(1);
      if (!portalUser) {
        const [contact] = await db.select().from(accountContacts).where(eq(accountContacts.id, portalUserId)).limit(1);
        if (contact && contact.accountId === accountId && contact.email) {
          const existingPortalUsers = await db.select({ id: portalUsers.id, accountId: portalUsers.accountId })
            .from(portalUsers)
            .where(eq(portalUsers.email, contact.email))
            .limit(1);
          if (existingPortalUsers[0]) {
            portalUser = existingPortalUsers[0];
          } else {
            const [createdPortalUser] = await db.insert(portalUsers).values({
              id: crypto.randomUUID(),
              accountId,
              name: contact.name,
              email: contact.email,
              password: await bcrypt.hash(randomBytes(16).toString('hex'), 10),
              isActive: true,
              createdBy: user.id,
              createdAt: new Date(),
            }).returning({ id: portalUsers.id, accountId: portalUsers.accountId });
            portalUser = createdPortalUser;
          }
        }
      }
      if (!portalUser) return res.status(400).json({ error: "Invalid portal user" });
      if (portalUser.accountId !== accountId) {
        return res.status(400).json({ error: "Portal user does not belong to selected account" });
      }

      const [account] = await db.select({ tier: accounts.tier }).from(accounts).where(eq(accounts.id, accountId)).limit(1);
      const normalizedTier = normalizeAccountTier(account?.tier);
      const slaDays = await getSlaDaysForTier(normalizedTier);
      const duplicate = await db.select({ id: supportTickets.id }).from(supportTickets).where(and(
        eq(supportTickets.accountId, accountId),
        eq(supportTickets.title, String(title).trim()),
      )).limit(1);
      if (duplicate.length > 0) return res.status(409).json({ error: "Duplicate ticket title for this customer" });

      const [row] = await db.insert(supportTickets).values({
        id: crypto.randomUUID(),
        accountId,
        portalUserId,
        title,
        description: description || null,
        ticketType: ticketType || 'issue',
        priority: priority || 'Medium',
        status: status || 'To Do',
        assignedTo: assignedTo || null,
        tags: tags || '',
        attachmentUrl: attachmentUrl || '',
        internalNotes: internalNotes || '',
        createdAt: new Date(),
        updatedAt: new Date(),
      }).returning();
      await recomputeAndPersistHealth(accountId, 'ticket_created', user.id);
      const slaDueAt = new Date(new Date(row.createdAt).getTime() + slaDays * 24 * 60 * 60 * 1000);
      res.json({ ...row, accountTier: normalizedTier, slaDays, slaDueAt, slaBreached: false });
    } catch (err) {
      console.error("Error creating internal support ticket:", err);
      res.status(500).json({ error: "Failed to create support ticket" });
    }
  });

  // ── Health Config Routes ─────────────────────────────────────
  app.get("/api/health-config", authenticate, async (req, res) => {
    try {
      const config = await db.select().from(healthConfig).orderBy(desc(healthConfig.updatedAt));
      const latestConfig: Record<string, any> = {};
      config.forEach((item: any) => {
        if (!latestConfig[item.factorKey]) latestConfig[item.factorKey] = item;
      });
      res.json(Object.values(latestConfig));
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch health config" });
    }
  });

  app.get("/api/admin/health-config", authenticate, isAdmin, async (req, res) => {
    try {
      const config = await db.select({
        id: healthConfig.id,
        factorKey: healthConfig.factorKey,
        factorLabel: healthConfig.factorLabel,
        weight: healthConfig.weight,
        isActive: healthConfig.isActive,
        updatedAt: healthConfig.updatedAt,
        updatedBy: healthConfig.updatedBy,
        updatedByName: users.name,
      })
      .from(healthConfig)
      .leftJoin(users, eq(healthConfig.updatedBy, users.id))
      .orderBy(desc(healthConfig.updatedAt));
      res.json(config);
    } catch (err) {
      console.error("Error fetching admin health config:", err);
      res.status(500).json({ error: "Failed to fetch health config" });
    }
  });

  app.post("/api/admin/health-config", authenticate, isAdmin, async (req, res) => {
    const newConfig = req.body;
    try {
      const timestamp = new Date();
      for (const factor of newConfig) {
        await db.insert(healthConfig).values({
          factorKey: factor.factorKey,
          factorLabel: factor.factorLabel,
          weight: factor.weight,
          isActive: factor.isActive,
          updatedBy: (req as any).user.id,
          updatedAt: timestamp,
        });
      }
      await recalculateHealthScores(newConfig);
      res.json({ success: true });
    } catch (err) {
      console.error("Error saving health config:", err);
      res.status(500).json({ error: "Failed to save health config" });
    }
  });

  // ── Field Config Routes ──────────────────────────────────────
  app.get("/api/field-config", authenticate, async (req, res) => {
    try {
      const config = await db.select().from(fieldConfig)
        .where(eq(fieldConfig.isActive, true))
        .orderBy(fieldConfig.sortOrder);
      res.json(config);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch field config" });
    }
  });


  app.get("/api/status-framework", authenticate, async (_req, res) => {
    try {
      const optionsFor = async (typeKey: string, defaults: any[]) => {
        const masterOptions = await masterDataOptionsFor(typeKey);
        return masterOptions.length > 0 ? masterOptions : defaults;
      };
      res.json({
        lifecycleStages: await optionsFor('account.lifecycle_stage', DEFAULT_STATUS_FRAMEWORK.lifecycleStages),
        healthStatuses: await optionsFor('account.health_status', DEFAULT_STATUS_FRAMEWORK.healthStatuses),
        onboardingStatuses: await optionsFor('account.onboarding_status', DEFAULT_STATUS_FRAMEWORK.onboardingStatuses),
        renewalStatuses: await optionsFor('account.renewal_status', DEFAULT_STATUS_FRAMEWORK.renewalStatuses),
      });
    } catch (err) {
      console.error('Error fetching status framework:', err);
      res.json(DEFAULT_STATUS_FRAMEWORK);
    }
  });

  app.get('/api/master-data/types', authenticate, async (req, res) => {
    try {
      const moduleName = req.query.module ? String(req.query.module) : undefined;
      const activeOnly = String(req.query.active || 'false') === 'true';
      res.json(await loadMasterDataTypes(moduleName, activeOnly));
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch master data types' });
    }
  });

  app.post('/api/master-data/types', authenticate, isAdmin, async (req, res) => {
    try {
      const { key, name, module, description, active } = req.body || {};
      if (!key || !name || !module) return res.status(400).json({ error: 'key, name and module are required' });
      const [row] = await db.insert(dropdownTypes).values({
        id: crypto.randomUUID(),
        key: String(key).trim(),
        name: String(name).trim(),
        module: String(module).trim(),
        description: description ? String(description).trim() : null,
        active: active !== false,
        createdBy: (req as any).user.id,
        createdAt: new Date(),
        updatedAt: new Date(),
      }).returning();
      res.status(201).json(row);
    } catch (err) {
      console.error('Error creating master data type:', err);
      res.status(500).json({ error: 'Failed to create master data type' });
    }
  });


  app.post('/api/master-data/seed', authenticate, isAdmin, async (req, res) => {
    try {
      const typeByKey = new Map<string, any>();
      for (const seed of MASTER_DATA_TYPES) {
        const [existing] = await db.select().from(dropdownTypes).where(eq(dropdownTypes.key, seed.key)).limit(1);
        if (existing) {
          typeByKey.set(seed.key, existing);
          continue;
        }
        const [created] = await db.insert(dropdownTypes).values({
          id: crypto.randomUUID(),
          key: seed.key,
          name: seed.name,
          module: seed.module,
          description: seed.description,
          active: true,
          createdBy: (req as any).user.id,
          createdAt: new Date(),
          updatedAt: new Date(),
        }).returning();
        typeByKey.set(seed.key, created);
      }

      const createdValues: any[] = [];
      for (const seed of MASTER_DATA_VALUES) {
        const type = typeByKey.get(seed.typeKey);
        if (!type) continue;
        const parentTypeKey = seed.typeKey.replace('subcategory', 'category').replace('section', 'subcategory');
        let parentId: string | null = null;
        if (seed.parentName) {
          const parentType = typeByKey.get(parentTypeKey);
          if (parentType) {
            const [parent] = await db.select().from(dropdownValues).where(and(
              eq(dropdownValues.dropdownTypeId, parentType.id),
              eq(dropdownValues.name, seed.parentName),
            )).limit(1);
            parentId = parent?.id || null;
          }
        }
        const [existing] = await db.select().from(dropdownValues).where(and(
          eq(dropdownValues.dropdownTypeId, type.id),
          eq(dropdownValues.name, seed.name),
        )).limit(1);
        if (existing) continue;
        const [created] = await db.insert(dropdownValues).values({
          id: crypto.randomUUID(),
          dropdownTypeId: type.id,
          parentId,
          name: seed.name,
          description: seed.description || null,
          sortOrder: seed.sortOrder || 0,
          active: true,
          createdBy: (req as any).user.id,
          createdAt: new Date(),
          updatedAt: new Date(),
        }).returning();
        createdValues.push(created);
      }
      res.json({ success: true, types: typeByKey.size, valuesCreated: createdValues.length });
    } catch (err) {
      console.error('Error seeding master data:', err);
      res.status(500).json({ error: 'Failed to seed master data. Ensure dropdown_types/dropdown_values tables exist.' });
    }
  });

  app.get('/api/master-data/values', authenticate, async (req, res) => {
    try {
      res.json(await loadMasterDataValues({
        typeKey: req.query.typeKey ? String(req.query.typeKey) : undefined,
        parentId: req.query.parentId !== undefined ? String(req.query.parentId || '') || null : undefined,
        activeOnly: String(req.query.active || 'false') === 'true',
      }));
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch master data values' });
    }
  });

  app.post('/api/master-data/values', authenticate, isAdmin, async (req, res) => {
    try {
      const { typeKey, dropdownTypeId, parentId, name, description, sortOrder, active } = req.body || {};
      if (!name || (!typeKey && !dropdownTypeId)) return res.status(400).json({ error: 'name and typeKey/dropdownTypeId are required' });
      let resolvedTypeId = dropdownTypeId;
      if (!resolvedTypeId) {
        const requestedTypeKey = String(typeKey);
        let [type] = await db.select().from(dropdownTypes).where(eq(dropdownTypes.key, requestedTypeKey)).limit(1);
        if (!type) {
          const seedType = MASTER_DATA_TYPES.find((seed) => seed.key === requestedTypeKey);
          if (!seedType) return res.status(400).json({ error: 'Unknown dropdown type. Create the dropdown type first or seed defaults.' });
          [type] = await db.insert(dropdownTypes).values({
            id: crypto.randomUUID(),
            key: seedType.key,
            name: seedType.name,
            module: seedType.module,
            description: seedType.description,
            active: true,
            createdBy: (req as any).user.id,
            createdAt: new Date(),
            updatedAt: new Date(),
          }).returning();
        }
        resolvedTypeId = type.id;
      }
      const normalizedName = String(name).trim();
      const existingValues = await db.select().from(dropdownValues).where(eq(dropdownValues.dropdownTypeId, resolvedTypeId));
      const duplicate = existingValues.find((value: any) =>
        normalizeStatus(value.name) === normalizeStatus(normalizedName) &&
        String(value.parentId || '') === String(parentId || '')
      );
      if (duplicate) {
        return res.status(409).json({ error: `"${normalizedName}" already exists for this dropdown type.`, existing: duplicate });
      }
      const [row] = await db.insert(dropdownValues).values({
        id: crypto.randomUUID(),
        dropdownTypeId: resolvedTypeId,
        parentId: parentId || null,
        name: normalizedName,
        description: description ? String(description).trim() : null,
        sortOrder: Number(sortOrder || 0),
        active: active !== false,
        createdBy: (req as any).user.id,
        createdAt: new Date(),
        updatedAt: new Date(),
      }).returning();
      res.status(201).json(row);
    } catch (err) {
      console.error('Error creating master data value:', err);
      res.status(500).json({ error: 'Failed to create master data value' });
    }
  });

  app.put('/api/master-data/values/:id', authenticate, isAdmin, async (req, res) => {
    try {
      const { parentId, name, description, sortOrder, active } = req.body || {};
      const patch: any = { updatedAt: new Date() };
      if (parentId !== undefined) patch.parentId = parentId || null;
      if (name !== undefined) {
        const normalizedName = String(name).trim();
        if (!normalizedName) return res.status(400).json({ error: 'Dropdown value name cannot be blank.' });
        const [current] = await db.select().from(dropdownValues).where(eq(dropdownValues.id, req.params.id)).limit(1);
        if (!current) return res.status(404).json({ error: 'Master data value not found' });
        const siblings = await db.select().from(dropdownValues).where(eq(dropdownValues.dropdownTypeId, current.dropdownTypeId));
        const duplicate = siblings.find((value: any) => value.id !== req.params.id && normalizeStatus(value.name) === normalizeStatus(normalizedName) && String(value.parentId || '') === String(parentId !== undefined ? parentId || '' : current.parentId || ''));
        if (duplicate) return res.status(409).json({ error: `"${normalizedName}" already exists for this dropdown type.`, existing: duplicate });
        patch.name = normalizedName;
      }
      if (description !== undefined) patch.description = String(description || '').trim();
      if (sortOrder !== undefined) patch.sortOrder = Number(sortOrder);
      if (active !== undefined) patch.active = Boolean(active);
      const [row] = await db.update(dropdownValues).set(patch).where(eq(dropdownValues.id, req.params.id)).returning();
      if (!row) return res.status(404).json({ error: 'Master data value not found' });
      res.json(row);
    } catch (err) {
      console.error('Error updating master data value:', err);
      res.status(500).json({ error: 'Failed to update master data value' });
    }
  });

  app.delete('/api/master-data/values/:id', authenticate, isAdmin, async (req, res) => {
    try {
      const [row] = await db.update(dropdownValues).set({ active: false, updatedAt: new Date() }).where(eq(dropdownValues.id, req.params.id)).returning();
      if (!row) return res.status(404).json({ error: 'Master data value not found' });
      res.json({ success: true });
    } catch (err) {
      console.error('Error deleting master data value:', err);
      res.status(500).json({ error: 'Failed to delete master data value' });
    }
  });

  const readCurrencySettings = async () => {
    const [cfg] = await db.select().from(settings).orderBy(desc(settings.updatedAt)).limit(1);
    if (!cfg) return { currencyCode: 'USD', currencySymbol: '$' };
    return {
      currencyCode: String(cfg.currencyCode || 'USD').toUpperCase(),
      currencySymbol: String(cfg.currencySymbol || '$'),
    };
  };

  const formatCurrencyCompact = (value: number, currencyCode: string, maximumFractionDigits = 1) =>
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currencyCode,
      notation: 'compact',
      maximumFractionDigits,
    }).format(Number(value || 0));

  const DEFAULT_BRANDING = {
    companyName: 'CSBuddyPro',
    logoUrl: '/csbuddypro.svg',
  };

  const readBrandingSettings = async () => {
    const [row] = await db.select().from(fieldConfig).where(and(
      eq(fieldConfig.fieldKey, 'platform_branding'),
      eq(fieldConfig.section, 'platform_config')
    )).limit(1);
    if (!row?.dropdownOptions) return DEFAULT_BRANDING;
    try {
      return { ...DEFAULT_BRANDING, ...JSON.parse(row.dropdownOptions) };
    } catch {
      return DEFAULT_BRANDING;
    }
  };



  const DEFAULT_INTEGRATIONS_CONFIG = {
    slack: { enabled: false, workspaceName: '', defaultChannel: '', botTokenConfigured: false, webhookUrlConfigured: false },
    gmail: { enabled: false, fromEmail: '', appPasswordConfigured: false },
    outlook: { enabled: false, fromEmail: '', appPasswordConfigured: false, calendarEnabled: false },
    notifications: { qbrDue: true, renewalDue: true, ticketCreated: true, ticketEscalation: true, healthScoreDrop: true, customerFeedback: true },
    routing: { primaryCsm: true, secondaryCsa: true, secondaryCsa2: true, manager: false, fallbackEmail: '', channelSelection: 'both' },
  };

  const encryptSecret = (value: string) => {
    if (!value) return '';
    const iv = randomBytes(12);
    const key = createHash('sha256').update(JWT_SECRET).digest();
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return `${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${encrypted.toString('hex')}`;
  };

  const decryptSecret = (value?: string) => {
    if (!value) return '';
    try {
      const [ivHex, tagHex, encryptedHex] = value.split(':');
      const key = createHash('sha256').update(JWT_SECRET).digest();
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
      decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
      return Buffer.concat([decipher.update(Buffer.from(encryptedHex, 'hex')), decipher.final()]).toString('utf8');
    } catch {
      return '';
    }
  };

  const mergeIntegrationsConfig = (data: any = {}) => ({
    ...DEFAULT_INTEGRATIONS_CONFIG,
    ...data,
    slack: { ...DEFAULT_INTEGRATIONS_CONFIG.slack, ...(data.slack || {}) },
    gmail: { ...DEFAULT_INTEGRATIONS_CONFIG.gmail, ...(data.gmail || {}) },
    outlook: { ...DEFAULT_INTEGRATIONS_CONFIG.outlook, ...(data.outlook || {}) },
    notifications: { ...DEFAULT_INTEGRATIONS_CONFIG.notifications, ...(data.notifications || {}) },
    routing: { ...DEFAULT_INTEGRATIONS_CONFIG.routing, ...(data.routing || {}) },
  });

  const sanitizeIntegrationsConfig = (data: any = {}) => {
    const merged = mergeIntegrationsConfig(data);
    return {
      ...merged,
      slack: { ...merged.slack, webhookUrlEncrypted: undefined, webhookUrl: undefined, webhookUrlConfigured: Boolean(merged.slack.webhookUrlConfigured || merged.slack.webhookUrlEncrypted), botTokenConfigured: Boolean(merged.slack.botTokenConfigured || merged.slack.webhookUrlConfigured || merged.slack.webhookUrlEncrypted) },
      gmail: { ...merged.gmail, appPasswordEncrypted: undefined, appPassword: undefined, appPasswordConfigured: Boolean(merged.gmail.appPasswordConfigured || merged.gmail.appPasswordEncrypted) },
      outlook: { ...merged.outlook, appPasswordEncrypted: undefined, appPassword: undefined, appPasswordConfigured: Boolean(merged.outlook.appPasswordConfigured || merged.outlook.appPasswordEncrypted) },
    };
  };

  const readJsonFieldConfig = async (fieldKey: string, section: string, fallback: any) => {
    const [row] = await db.select().from(fieldConfig).where(and(eq(fieldConfig.fieldKey, fieldKey), eq(fieldConfig.section, section))).limit(1);
    if (!row?.dropdownOptions) return fallback;
    try { return { ...fallback, ...JSON.parse(row.dropdownOptions) }; } catch { return fallback; }
  };

  const upsertJsonFieldConfig = async ({ fieldKey, fieldLabel, section, payload, createdBy }: { fieldKey: string; fieldLabel: string; section: string; payload: any; createdBy?: string | null }) => {
    const [existing] = await db.select().from(fieldConfig).where(and(eq(fieldConfig.fieldKey, fieldKey), eq(fieldConfig.section, section))).limit(1);
    const values = {
      fieldLabel,
      fieldType: 'json',
      showInTable: false,
      showInDetail: false,
      isRequired: false,
      isCustom: false,
      dropdownOptions: JSON.stringify(payload),
      section,
      sortOrder: Date.now(),
      isActive: true,
      updatedAt: new Date(),
    };
    if (existing) {
      await db.update(fieldConfig).set(values).where(eq(fieldConfig.id, existing.id));
      return { ...existing, ...values };
    }
    const [row] = await db.insert(fieldConfig).values({ id: crypto.randomUUID(), fieldKey, ...values, createdBy: createdBy || null }).returning();
    return row;
  };

  const loadNotificationPreferences = async (userId: string) => readJsonFieldConfig(`notification_preferences_${userId}`, 'notification_preferences', {
    slackEnabled: true,
    emailEnabled: true,
  });

  const loadIntegrationsConfig = async () => mergeIntegrationsConfig(await readJsonFieldConfig('integrations_hub_config', 'platform_config', DEFAULT_INTEGRATIONS_CONFIG));

  const getAccountNotificationRecipients = async (accountId: string) => {
    const rows = await db.select({
      assignmentId: accountAssignments.id,
      roleType: accountAssignments.roleType,
      userId: users.id,
      name: users.name,
      email: users.email,
    })
      .from(accountAssignments)
      .innerJoin(users, eq(accountAssignments.csmId, users.id))
      .where(and(eq(accountAssignments.accountId, accountId), eq(accountAssignments.isActive, true)));
    const allowedRoles = new Set(['primary', 'secondary', 'secondary2']);
    const seen = new Set<string>();
    return rows.filter((row: any) => {
      const role = normalizeAssignmentRole(row.roleType);
      if (!allowedRoles.has(role) || seen.has(row.userId)) return false;
      seen.add(row.userId);
      return true;
    }).map((row: any) => ({ ...row, roleType: normalizeAssignmentRole(row.roleType) }));
  };

  const recordExternalNotificationAttempt = async (payload: any) => {
    await upsertJsonFieldConfig({
      fieldKey: `integration_notification_${Date.now()}_${randomBytes(3).toString('hex')}`,
      fieldLabel: `${payload.channel} notification: ${payload.eventType}`,
      section: 'integration_notifications',
      payload: { ...payload, createdAt: new Date().toISOString() },
      createdBy: null,
    });
  };

  const dispatchAccountEventNotification = async ({ accountId, eventType, title, message, severity = 'info', source = 'account_event' }: { accountId: string; eventType: string; title: string; message: string; severity?: 'info' | 'warning' | 'critical'; source?: string }) => {
    const [account] = await db.select({ id: accounts.id, name: accounts.name }).from(accounts).where(eq(accounts.id, accountId)).limit(1);
    if (!account) throw new Error('Account not found');
    const integrations = await loadIntegrationsConfig();
    const eventToggleKey: Record<string, string> = {
      qbr_due: 'qbrDue',
      renewal_due: 'renewalDue',
      ticket_created: 'ticketCreated',
      ticket_escalated: 'ticketEscalation',
      health_score_drop: 'healthScoreDrop',
      customer_feedback_submitted: 'customerFeedback',
    };
    const toggleKey = eventToggleKey[eventType];
    if (toggleKey && integrations.notifications?.[toggleKey] === false) {
      return { account, recipients: [], deliveries: [], skipped: true };
    }
    const routeAllows = (roleType: string) => {
      if (roleType === 'primary') return integrations.routing?.primaryCsm !== false;
      if (roleType === 'secondary') return integrations.routing?.secondaryCsa !== false;
      if (roleType === 'secondary2') return integrations.routing?.secondaryCsa2 !== false;
      return false;
    };
    const recipients = (await getAccountNotificationRecipients(accountId)).filter((recipient: any) => routeAllows(recipient.roleType));
    const deliveries: any[] = [];
    for (const recipient of recipients) {
      const preferences = await loadNotificationPreferences(recipient.userId);
      const contextualMessage = `${message} Account: ${account.name}.`;
      await createNotification({ userId: recipient.userId, accountId, title, message: contextualMessage, severity, source });
      if (integrations.slack?.enabled && preferences.slackEnabled && integrations.routing?.channelSelection !== 'email') {
        const payload = { channel: 'slack', eventType, accountId, accountName: account.name, recipientUserId: recipient.userId, recipientName: recipient.name, target: integrations.slack.defaultChannel || 'dm', message: contextualMessage };
        await recordExternalNotificationAttempt(payload);
        deliveries.push(payload);
      }
      if (integrations.gmail?.enabled && preferences.emailEnabled && integrations.routing?.channelSelection !== 'slack') {
        const payload = { channel: 'gmail', eventType, accountId, accountName: account.name, recipientUserId: recipient.userId, recipientEmail: recipient.email, subject: title, message: contextualMessage };
        await recordExternalNotificationAttempt(payload);
        deliveries.push(payload);
      }
    }
    return { account, recipients, deliveries };
  };

  app.get('/api/admin/integrations', authenticate, isAdmin, async (_req, res) => {
    try { res.json(sanitizeIntegrationsConfig(await loadIntegrationsConfig())); } catch { res.status(500).json({ error: 'Failed to load integrations' }); }
  });

  app.put('/api/admin/integrations', authenticate, isAdmin, async (req, res) => {
    try {
      const body = req.body || {};
      const existing = await loadIntegrationsConfig();
      const payload = mergeIntegrationsConfig({
        slack: {
          enabled: Boolean(body.slack?.enabled),
          workspaceName: String(body.slack?.workspaceName || '').trim(),
          defaultChannel: String(body.slack?.defaultChannel || '').trim(),
          webhookUrlEncrypted: body.slack?.webhookUrl ? encryptSecret(String(body.slack.webhookUrl).trim()) : existing.slack?.webhookUrlEncrypted,
          webhookUrlConfigured: Boolean(body.slack?.webhookUrl || existing.slack?.webhookUrlEncrypted || body.slack?.webhookUrlConfigured),
          botTokenConfigured: Boolean(body.slack?.webhookUrl || existing.slack?.webhookUrlEncrypted || body.slack?.botTokenConfigured),
        },
        gmail: {
          enabled: Boolean(body.gmail?.enabled),
          fromEmail: String(body.gmail?.fromEmail || '').trim(),
          appPasswordEncrypted: body.gmail?.appPassword ? encryptSecret(String(body.gmail.appPassword).trim()) : existing.gmail?.appPasswordEncrypted,
          appPasswordConfigured: Boolean(body.gmail?.appPassword || existing.gmail?.appPasswordEncrypted || body.gmail?.appPasswordConfigured),
        },
        outlook: {
          enabled: Boolean(body.outlook?.enabled),
          fromEmail: String(body.outlook?.fromEmail || '').trim(),
          appPasswordEncrypted: body.outlook?.appPassword ? encryptSecret(String(body.outlook.appPassword).trim()) : existing.outlook?.appPasswordEncrypted,
          appPasswordConfigured: Boolean(body.outlook?.appPassword || existing.outlook?.appPasswordEncrypted || body.outlook?.appPasswordConfigured),
          calendarEnabled: Boolean(body.outlook?.calendarEnabled),
        },
        notifications: {
          qbrDue: body.notifications?.qbrDue !== false,
          renewalDue: body.notifications?.renewalDue !== false,
          ticketCreated: body.notifications?.ticketCreated !== false,
          ticketEscalation: body.notifications?.ticketEscalation !== false,
          healthScoreDrop: body.notifications?.healthScoreDrop !== false,
          customerFeedback: body.notifications?.customerFeedback !== false,
        },
        routing: {
          primaryCsm: body.routing?.primaryCsm !== false,
          secondaryCsa: body.routing?.secondaryCsa !== false,
          secondaryCsa2: body.routing?.secondaryCsa2 !== false,
          manager: Boolean(body.routing?.manager),
          fallbackEmail: String(body.routing?.fallbackEmail || '').trim(),
          channelSelection: ['slack', 'email', 'both'].includes(body.routing?.channelSelection) ? body.routing.channelSelection : 'both',
        },
        updatedAt: new Date().toISOString(),
      });
      await upsertJsonFieldConfig({ fieldKey: 'integrations_hub_config', fieldLabel: 'Integrations Hub Configuration', section: 'platform_config', payload, createdBy: (req as any).user?.id });
      res.json(sanitizeIntegrationsConfig(payload));
    } catch (err) {
      console.error('Error saving integrations:', err);
      res.status(500).json({ error: 'Failed to save integrations' });
    }
  });



  app.get('/api/admin/integrations/logs', authenticate, isAdmin, async (_req, res) => {
    try {
      const rows = await db.select().from(fieldConfig).where(eq(fieldConfig.section, 'integration_notifications')).orderBy(desc(fieldConfig.updatedAt)).limit(50);
      res.json(rows.map((row: any) => {
        try { return { id: row.id, ...JSON.parse(row.dropdownOptions || '{}') }; } catch { return { id: row.id, channel: row.fieldLabel, createdAt: row.updatedAt }; }
      }));
    } catch (err) {
      res.status(500).json({ error: 'Failed to load integration logs' });
    }
  });

  app.post('/api/admin/integrations/test', authenticate, isAdmin, async (req, res) => {
    try {
      const channel = String(req.body?.channel || '').toLowerCase();
      const to = String(req.body?.to || '').trim();
      const config = await loadIntegrationsConfig();
      if (!['slack', 'gmail', 'outlook'].includes(channel)) return res.status(400).json({ error: 'Unsupported integration channel' });
      let status: 'sent' | 'simulated' | 'failed' = 'simulated';
      let message = 'Test notification recorded. Configure production credentials to send externally.';
      if (channel === 'slack') {
        const webhookUrl = decryptSecret(config.slack?.webhookUrlEncrypted);
        if (!config.slack?.enabled) return res.status(400).json({ error: 'Slack integration is disabled' });
        if (!webhookUrl) return res.status(400).json({ error: 'Invalid credentials or connection failed' });
        if (webhookUrl) {
          const response = await fetch(webhookUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: `QBR due for Acme Corp in 3 days`, channel: config.slack.defaultChannel || undefined }) });
          status = response.ok ? 'sent' : 'failed';
          message = response.ok ? 'Slack test message sent.' : `Slack test failed with ${response.status}.`;
        }
      }
      if (channel === 'gmail' && !config.gmail?.enabled) return res.status(400).json({ error: 'Gmail integration is disabled' });
      if (channel === 'outlook' && !config.outlook?.enabled) return res.status(400).json({ error: 'Outlook integration is disabled' });
      if (channel === 'gmail' && !config.gmail?.appPasswordConfigured) return res.status(400).json({ error: 'Invalid credentials or connection failed' });
      if (channel === 'outlook' && !config.outlook?.appPasswordConfigured) return res.status(400).json({ error: 'Invalid credentials or connection failed' });
      if (channel === 'gmail' && config.gmail?.appPasswordConfigured) { status = 'simulated'; message = `Gmail SMTP test queued for ${to || config.routing?.fallbackEmail || config.gmail.fromEmail || 'configured recipient'}.`; }
      if (channel === 'outlook' && config.outlook?.appPasswordConfigured) { status = 'simulated'; message = `Outlook SMTP test queued for ${to || config.routing?.fallbackEmail || config.outlook.fromEmail || 'configured recipient'}.`; }
      await recordExternalNotificationAttempt({ channel, eventType: 'test_message', status, target: to || config.routing?.fallbackEmail || config[channel]?.defaultChannel || config[channel]?.fromEmail || 'configured destination', message, error: status === 'failed' ? message : '', createdBy: (req as any).user?.id });
      res.json({ success: status !== 'failed', status, message });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to send test notification' });
    }
  });

  app.get('/api/notification-preferences', authenticate, async (req, res) => {
    try { res.json(await loadNotificationPreferences((req as any).user.id)); } catch { res.status(500).json({ error: 'Failed to load notification preferences' }); }
  });

  app.put('/api/notification-preferences', authenticate, async (req, res) => {
    try {
      const payload = { slackEnabled: req.body?.slackEnabled !== false, emailEnabled: req.body?.emailEnabled !== false, updatedAt: new Date().toISOString() };
      await upsertJsonFieldConfig({ fieldKey: `notification_preferences_${(req as any).user.id}`, fieldLabel: `Notification Preferences: ${(req as any).user.email}`, section: 'notification_preferences', payload, createdBy: (req as any).user.id });
      res.json(payload);
    } catch {
      res.status(500).json({ error: 'Failed to save notification preferences' });
    }
  });

  app.post('/api/notifications/account-event', authenticate, async (req, res) => {
    try {
      const { accountId, eventType } = req.body || {};
      if (!accountId || !eventType) return res.status(400).json({ error: 'accountId and eventType are required' });
      const titles: Record<string, string> = {
        qbr_due: 'QBR Reminder',
        renewal_due: 'Renewal Reminder',
        ticket_created: 'Ticket Created',
        ticket_escalated: 'Ticket Escalated',
        health_score_drop: 'Health Score Drop',
        customer_feedback_submitted: 'Customer Feedback Submitted',
        churn_risk_triggered: 'Churn Risk Triggered',
      };
      const title = String(req.body.title || titles[eventType] || 'Account Notification');
      const message = String(req.body.message || `${title} for this account.`);
      const severity = (req.body.severity === 'critical' || req.body.severity === 'warning' || req.body.severity === 'info') ? req.body.severity : 'info';
      const result = await dispatchAccountEventNotification({ accountId, eventType, title, message, severity, source: eventType });
      res.json({ success: true, skipped: Boolean((result as any).skipped), recipientCount: result.recipients.length, deliveries: result.deliveries });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to dispatch account notification' });
    }
  });

  app.get("/api/branding", async (_req, res) => {
    try {
      res.json(await readBrandingSettings());
    } catch {
      res.json(DEFAULT_BRANDING);
    }
  });

  app.patch("/api/admin/branding", authenticate, isAdmin, async (req, res) => {
    try {
      const companyName = String(req.body?.companyName || DEFAULT_BRANDING.companyName).trim() || DEFAULT_BRANDING.companyName;
      const logoUrl = String(req.body?.logoUrl || DEFAULT_BRANDING.logoUrl).trim() || DEFAULT_BRANDING.logoUrl;
      if (logoUrl.startsWith('data:')) {
        if (!/^data:image\/(png|jpe?g|svg\+xml);base64,/i.test(logoUrl)) return res.status(400).json({ error: 'Invalid format. Upload PNG, JPG, or SVG.' });
        if (Buffer.byteLength(logoUrl, 'utf8') > 1_500_000) return res.status(400).json({ error: 'File size too large. Recommended logo size is 500 x 500 px and under 1 MB.' });
      } else if (logoUrl && !/^https?:\/\//i.test(logoUrl) && !logoUrl.startsWith('/')) {
        return res.status(400).json({ error: 'Invalid logo URL.' });
      }
      const payload = { companyName, logoUrl, updatedAt: new Date().toISOString() };
      const [existing] = await db.select().from(fieldConfig).where(and(
        eq(fieldConfig.fieldKey, 'platform_branding'),
        eq(fieldConfig.section, 'platform_config')
      )).limit(1);
      if (existing) {
        await db.update(fieldConfig).set({
          fieldLabel: 'Platform Branding',
          dropdownOptions: JSON.stringify(payload),
          isActive: true,
          updatedAt: new Date(),
        }).where(eq(fieldConfig.id, existing.id));
      } else {
        await db.insert(fieldConfig).values({
          id: crypto.randomUUID(),
          fieldKey: 'platform_branding',
          fieldLabel: 'Platform Branding',
          fieldType: 'json',
          showInTable: false,
          showInDetail: false,
          isRequired: false,
          isCustom: false,
          dropdownOptions: JSON.stringify(payload),
          section: 'platform_config',
          sortOrder: 0,
          isActive: true,
          createdBy: (req as any).user.id,
          updatedAt: new Date(),
        });
      }
      res.json(payload);
    } catch (err) {
      console.error('Error saving branding:', err);
      res.status(500).json({ error: 'Upload failed. Please retry.' });
    }
  });

  app.get("/api/settings", authenticate, async (_req, res) => {
    try {
      res.json(await readCurrencySettings());
    } catch {
      res.status(500).json({ error: "Failed to fetch settings" });
    }
  });

  app.patch("/api/settings", authenticate, isAdmin, async (req, res) => {
    try {
      const code = String(req.body?.currencyCode || '').toUpperCase();
      const symbol = String(req.body?.currencySymbol || '').trim();
      const allowed = ['USD', 'EUR', 'GBP', 'INR', 'AED', 'CAD', 'AUD', 'SGD'];
      if (!allowed.includes(code)) return res.status(400).json({ error: 'Unsupported currency code' });
      const resolvedSymbol = symbol || ({ USD: '$', EUR: '€', GBP: '£', INR: '₹', AED: 'د.إ', CAD: 'C$', AUD: 'A$', SGD: 'S$' } as any)[code] || '$';

      const [existing] = await db.select().from(settings).orderBy(desc(settings.updatedAt)).limit(1);
      if (existing) {
        await db.update(settings).set({
          currencyCode: code,
          currencySymbol: resolvedSymbol,
          updatedBy: (req as any).user.id,
          updatedAt: new Date(),
        }).where(eq(settings.id, existing.id));
      } else {
        await db.insert(settings).values({
          id: crypto.randomUUID(),
          currencyCode: code,
          currencySymbol: resolvedSymbol,
          updatedBy: (req as any).user.id,
          updatedAt: new Date(),
        });
      }
      res.json({ success: true, currencyCode: code, currencySymbol: resolvedSymbol });
    } catch {
      res.status(500).json({ error: "Failed to save settings" });
    }
  });

  app.get("/api/currency-config", authenticate, async (_req, res) => {
    try {
      const cfg = await readCurrencySettings();
      res.json({ currencyCode: cfg.currencyCode });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch currency config" });
    }
  });

  app.get("/api/admin/currency-config", authenticate, isAdmin, async (_req, res) => {
    try {
      const cfg = await readCurrencySettings();
      res.json({ currencyCode: cfg.currencyCode, currencySymbol: cfg.currencySymbol });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch currency config" });
    }
  });

  app.patch("/api/admin/currency-config", authenticate, isAdmin, async (req, res) => {
    try {
      const code = String(req.body?.currencyCode || '').toUpperCase();
      const symbol = String(req.body?.currencySymbol || '').trim();
      const allowed = ['USD', 'EUR', 'GBP', 'INR', 'AED', 'CAD', 'AUD', 'SGD'];
      if (!allowed.includes(code)) return res.status(400).json({ error: 'Unsupported currency code' });
      const resolvedSymbol = symbol || ({ USD: '$', EUR: '€', GBP: '£', INR: '₹', AED: 'د.إ', CAD: 'C$', AUD: 'A$', SGD: 'S$' } as any)[code] || '$';

      const [existing] = await db.select().from(settings).orderBy(desc(settings.updatedAt)).limit(1);
      if (existing) {
        await db.update(settings).set({
          currencyCode: code,
          currencySymbol: resolvedSymbol,
          updatedBy: (req as any).user.id,
          updatedAt: new Date(),
        }).where(eq(settings.id, existing.id));
      } else {
        await db.insert(settings).values({
          id: crypto.randomUUID(),
          currencyCode: code,
          currencySymbol: resolvedSymbol,
          updatedBy: (req as any).user.id,
          updatedAt: new Date(),
        });
      }
      res.json({ success: true, currencyCode: code, currencySymbol: resolvedSymbol });
    } catch (err) {
      res.status(500).json({ error: "Failed to save currency config" });
    }
  });

  app.get("/api/admin/field-config", authenticate, isAdmin, async (req, res) => {
    try {
      const invalidSystemFields = [
        'knowledge_base_config',
        'gamification_config',
      ];
      for (const fieldKey of invalidSystemFields) {
        await db.update(fieldConfig).set({ isActive: false, showInTable: false, showInDetail: false, updatedAt: new Date() }).where(eq(fieldConfig.fieldKey, fieldKey));
      }
      const config = await db.select().from(fieldConfig).orderBy(fieldConfig.sortOrder);
      res.json(config.filter((field: any) => !invalidSystemFields.includes(field.fieldKey) && !['knowledge_base_config', 'knowledge_base', 'gamification', 'gamification_events', 'platform_config', 'portal', 'api_management'].includes(field.section)));
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch field config" });
    }
  });

  app.patch("/api/admin/field-config", authenticate, isAdmin, async (req, res) => {
    const { fields } = req.body;
    try {
      for (const field of fields) {
        if (field.id) {
          await db.update(fieldConfig).set({
            fieldLabel:      field.fieldLabel,
            showInTable:     field.showInTable,
            showInDetail:    field.showInDetail,
            isRequired:      field.isRequired,
            sortOrder:       field.sortOrder,
            isActive:        field.isActive,
            dropdownOptions: field.dropdownOptions,
            section:         field.section,
            updatedAt:       new Date(),
          }).where(eq(fieldConfig.id, field.id));
        } else {
          await db.insert(fieldConfig).values({
            ...field,
            id:        crypto.randomUUID(),
            createdBy: (req as any).user.id,
            updatedAt: new Date(),
          });
        }
      }
      res.json({ success: true });
    } catch (err) {
      console.error("Error saving field config:", err);
      res.status(500).json({ error: "Failed to save field config" });
    }
  });

  app.delete("/api/admin/field-config/:id", authenticate, isAdmin, async (req, res) => {
    try {
      const [field] = await db.select().from(fieldConfig).where(eq(fieldConfig.id, req.params.id));
      if (!field) return res.status(404).json({ error: "Field not found" });
      if (!field.isCustom) return res.status(403).json({ error: "Cannot delete standard fields" });
      await db.delete(fieldConfig).where(eq(fieldConfig.id, req.params.id));
      res.json({ success: true });
    } catch (err) {
      console.error("Error deleting field config:", err);
      res.status(500).json({ error: "Failed to delete field" });
    }
  });

  // ── Interaction Routes ───────────────────────────────────────
  app.get("/api/accounts/:id/interactions", authenticate, async (req, res) => {
    try {
      const rows = await db.select({
        id:             interactions.id,
        accountId:      interactions.accountId,
        userId:         interactions.userId,
        userName:       users.name,
        type:           interactions.type,
        date:           interactions.date,
        summary:        interactions.summary,
        nextAction:     interactions.nextAction,
        nextActionDate: interactions.nextActionDate,
        createdAt:      interactions.createdAt,
      })
      .from(interactions)
      .leftJoin(users, eq(interactions.userId, users.id))
      .where(eq(interactions.accountId, req.params.id))
      .orderBy(desc(interactions.date));
      res.json(rows);
    } catch (err) {
      console.error("Error fetching interactions:", err);
      res.status(500).json({ error: "Failed to fetch interactions" });
    }
  });

  // ✅ UPDATED: Secondary CSM can also log interactions
  app.post("/api/accounts/:id/interactions", authenticate, async (req, res) => {
    const { type, date, summary, nextAction, nextActionDate, createTask, taskAssignedTo } = req.body;
    if (!type || !date || !summary)
      return res.status(400).json({ error: "type, date and summary are required" });
    try {
      const user = (req as any).user;

      if (user.role !== 'admin') {
        const assignment = await db.select()
          .from(accountAssignments)
          .where(and(
            eq(accountAssignments.accountId, req.params.id),
            eq(accountAssignments.csmId, user.id),
            eq(accountAssignments.isActive, true)
          ));
        if (assignment.length === 0) {
          return res.status(403).json({ error: "Forbidden: You are not assigned to this account" });
        }
      }

      const [row] = await db.insert(interactions).values({
        accountId:      req.params.id,
        userId:         (req as any).user.id,
        type,
        date:           new Date(date),
        summary,
        nextAction:     nextAction  || null,
        nextActionDate: nextActionDate ? new Date(nextActionDate) : null,
        createdAt:      new Date(),
      }).returning();

      if (createTask && nextAction && nextActionDate) {
        let assigneeId = user.id;
        if (taskAssignedTo) {
          if (user.role === 'admin') {
            const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.id, taskAssignedTo)).limit(1);
            if (exists) assigneeId = taskAssignedTo;
          } else {
            const [allowed] = await db.select({ id: accountAssignments.id }).from(accountAssignments).where(and(
              eq(accountAssignments.accountId, req.params.id),
              eq(accountAssignments.csmId, taskAssignedTo),
              eq(accountAssignments.isActive, true)
            )).limit(1);
            if (allowed) assigneeId = taskAssignedTo;
          }
        }

        await db.insert(tasks).values({
          id: crypto.randomUUID(),
          accountId: req.params.id,
          title: `Follow-up: ${String(nextAction).slice(0, 120)}`,
          description: `Auto-created from interaction note: ${summary}`,
          source: 'interaction',
          priority: 'Medium',
          status: 'Open',
          dueDate: new Date(nextActionDate),
          assignedTo: assigneeId,
          createdBy: user.id,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }

      res.json(row);
    } catch (err) {
      console.error("Error creating interaction:", err);
      res.status(500).json({ error: "Failed to log interaction" });
    }
  });

  app.delete("/api/accounts/:id/interactions/:intId", authenticate, async (req, res) => {
    try {
      const [row] = await db.select().from(interactions).where(eq(interactions.id, req.params.intId));
      if (!row) return res.status(404).json({ error: "Interaction not found" });
      if (row.userId !== (req as any).user.id && (req as any).user.role !== 'admin')
        return res.status(403).json({ error: "Forbidden" });
      await db.delete(interactions).where(eq(interactions.id, req.params.intId));
      res.json({ success: true });
    } catch (err) {
      console.error("Error deleting interaction:", err);
      res.status(500).json({ error: "Failed to delete interaction" });
    }
  });

  // ── Account Routes ───────────────────────────────────────────
  app.get("/api/accounts", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const accountListColumns = {
        id: accounts.id, name: accounts.name, lifecycleStage: accounts.lifecycleStage, status: accounts.status, onboardingStage: accounts.onboardingStage, riskStatus: accounts.riskStatus,
        tier: accounts.tier, expansionStatus: accounts.expansionStatus, expansionType: accounts.expansionType, health: accounts.health, arr: accounts.arr,
        mrr: accounts.mrr, employees: accounts.employees, location: accounts.location, billingCycle: accounts.billingCycle,
        modulesPurchased: accounts.modulesPurchased, renewalDate: accounts.renewalDate,
        renewalStage: accounts.renewalStage, renewalProbability: accounts.renewalProbability, forecastArr: accounts.forecastArr,
        csmId: accounts.csmId, csmName: users.name, churnRisk: accounts.churnRisk,
        notes: accounts.notes, customData: accounts.customData, closedAt: accounts.closedAt, createdAt: accounts.createdAt,
      };

      let results: any[] = [];
      if (user.role === 'admin') {
        results = await db.select(accountListColumns)
          .from(accounts)
          .leftJoin(users, eq(accounts.csmId, users.id))
          .orderBy(desc(accounts.createdAt));
      } else {
        const assignedRows = await db.select({
          ...accountListColumns,
          csmRole: accountAssignments.roleType,
        })
        .from(accounts)
        .innerJoin(accountAssignments, and(
          eq(accountAssignments.accountId, accounts.id),
          eq(accountAssignments.csmId, user.id),
          eq(accountAssignments.isActive, true)
        ))
        .leftJoin(users, eq(accounts.csmId, users.id))
        .orderBy(desc(accounts.createdAt));

        const legacyRows = await db.select(accountListColumns)
          .from(accounts)
          .leftJoin(users, eq(accounts.csmId, users.id))
          .where(eq(accounts.csmId, user.id))
          .orderBy(desc(accounts.createdAt));

        const merged = new Map<string, any>();
        for (const row of legacyRows) {
          merged.set(row.id, { ...row, csmRole: 'primary' });
        }
        for (const row of assignedRows) {
          merged.set(row.id, row);
        }
        results = Array.from(merged.values()).sort((a, b) => {
          return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
        });
      }

      const { tier, status, renewWithinDays, healthLt, archived } = req.query as Record<string, string | undefined>;
      const now = new Date();
      const filtered = results.filter((acc: any) => {
        const lifecycle = normalizeLifecycleStatus(acc.lifecycleStage || acc.status);
        if (archived === 'true') {
          if (lifecycle !== 'archived') return false;
        } else if (lifecycle === 'archived') {
          return false;
        }
        if (tier && acc.tier !== tier) return false;
        if (status && lifecycle !== normalizeLifecycleStatus(status)) return false;
        if (healthLt && Number(acc.health ?? 0) >= Number(healthLt)) return false;
        if (renewWithinDays) {
          const renewal = acc.renewalDate ? new Date(acc.renewalDate) : null;
          if (!renewal) return false;
          const diff = Math.ceil((renewal.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
          if (diff > Number(renewWithinDays)) return false;
        }
        return true;
      });
      const standardized = filtered.map((acc: any) => ({
        ...acc,
        lifecycleStage: normalizeLifecycleStatus(acc.lifecycleStage || acc.status),
        status: normalizeLifecycleStatus(acc.lifecycleStage || acc.status),
        onboardingStage: normalizeOnboardingStatus(acc.onboardingStage || (normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'onboarding' ? 'not started' : 'completed')),
        riskStatus: normalizeHealthStatus(acc.riskStatus || (normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'churned' ? 'critical' : 'healthy')),
        tier: normalizeAccountTier(acc.tier),
        expansionStatus: normalizeStatus(acc.expansionStatus || 'no opportunity'),
        expansionType: acc.expansionType ? normalizeStatus(acc.expansionType) : '',
      }));
      res.json(standardized);
    } catch (err) {
      console.error("Error fetching accounts:", err);
      res.status(500).json({ error: "Failed to fetch accounts" });
    }
  });

  app.post("/api/accounts", authenticate, isAdmin, async (req, res) => {
    const data = { ...req.body };
    data.tier = normalizeAccountTier(data.tier);
    data.lifecycleStage = normalizeLifecycleStatus(data.lifecycleStage || data.status || "onboarding");
    data.status = data.lifecycleStage;
    data.onboardingStage = normalizeOnboardingStatus(data.onboardingStage || "not started");
    data.riskStatus = normalizeHealthStatus(data.riskStatus || (data.lifecycleStage === "churned" ? "critical" : "healthy"));
    data.expansionStatus = normalizeStatus(data.expansionStatus || "no opportunity");
    data.expansionType = data.expansionType ? normalizeStatus(data.expansionType) : null;
    data.billingCycle = normalizeBillingCycle(data.billingCycle);

    const allowedLifecycleStages = await getAllowedStatusValues('lifecycleStage', ALLOWED_ACCOUNT_STATUSES);
    const allowedOnboardingStatuses = await getAllowedStatusValues('onboardingStage', ALLOWED_ONBOARDING_STAGES);
    const allowedHealthStatuses = await getAllowedStatusValues('riskStatus', ALLOWED_RISK_STATUSES);
    if (!allowedLifecycleStages.includes(data.lifecycleStage)) {
      return res.status(400).json({ error: `Invalid lifecycleStage. Allowed: ${allowedLifecycleStages.join(", ")}` });
    }
    if (!allowedOnboardingStatuses.includes(data.onboardingStage)) {
      return res.status(400).json({ error: `Invalid onboardingStage. Allowed: ${allowedOnboardingStatuses.join(", ")}` });
    }
    if (!allowedHealthStatuses.includes(data.riskStatus)) {
      return res.status(400).json({ error: `Invalid riskStatus. Allowed: ${allowedHealthStatuses.join(", ")}` });
    }
    if (!ALLOWED_EXPANSION_STATUSES.includes(data.expansionStatus)) {
      return res.status(400).json({ error: `Invalid expansionStatus. Allowed: ${ALLOWED_EXPANSION_STATUSES.join(", ")}` });
    }
    if (data.expansionType && !ALLOWED_EXPANSION_TYPES.includes(data.expansionType)) {
      return res.status(400).json({ error: `Invalid expansionType. Allowed: ${ALLOWED_EXPANSION_TYPES.join(", ")}` });
    }
    if (data.billingCycle && !ALLOWED_BILLING_CYCLES.includes(data.billingCycle)) {
      return res.status(400).json({ error: `Invalid billingCycle. Allowed: ${ALLOWED_BILLING_CYCLES.join(", ")}` });
    }

    try {
      const dateFields = ['contractSignedDate', 'paymentReceivedDate', 'subscriptionStartedOn', 'anticipatedGoLiveDate', 'renewalDate'];
      dateFields.forEach((field) => {
        if (data[field] === '') data[field] = null;
        if (typeof data[field] === 'string' && data[field]) {
          const dt = new Date(data[field]);
          data[field] = Number.isNaN(dt.getTime()) ? null : dt;
        }
      });
      if (!data.csmId) data.csmId = null;
      if (data.customData && typeof data.customData !== 'string') data.customData = JSON.stringify(data.customData);
      ['arr', 'mrr', 'forecastArr'].forEach((field) => { if (data[field] === '' || data[field] === undefined || data[field] === null) data[field] = '0'; });
      ['employees', 'renewalProbability'].forEach((field) => { if (data[field] === '') data[field] = null; });

      const [newAccount] = await db
        .insert(accounts)
        .values({
          id: crypto.randomUUID(),
          ...data,
          churnDate: data.lifecycleStage === 'churned' ? new Date() : data.churnDate || null,
          churnRisk: data.lifecycleStage === 'churned' ? true : Boolean(data.churnRisk),
          createdAt: new Date(),
        })
        .returning();

      if (newAccount.lifecycleStage === 'churned') {
        await ensureChurnRecordForAccount(newAccount, (req as any).user?.id);
      }

      await logHealthPoint({
        accountId: newAccount.id,
        health: Number(newAccount.health ?? 100),
        source: "account_create",
        changedBy: (req as any).user?.id,
        note: "Initial health baseline",
      });

      return res.json(newAccount);
    } catch (err) {
      console.error("Error creating account:", err);
      return res.status(500).json({ error: "Failed to create account" });
    }
  });

  app.get("/api/accounts/sample-csv", authenticate, isAdmin, async (req, res) => {
    try {
      const customFields = await db.select({
        fieldKey: fieldConfig.fieldKey,
        fieldLabel: fieldConfig.fieldLabel,
      })
      .from(fieldConfig)
      .where(and(
        eq(fieldConfig.isActive, true),
        eq(fieldConfig.isCustom, true),
        eq(fieldConfig.section, 'accounts')
      ))
      .orderBy(fieldConfig.sortOrder);

      const headers = [
        "ID (Optional for update)",
        "Organization Name", "Lifecycle Stage", "Health Status", "Onboarding Status", "Category", "ARR", "MRR",
        "Location", "Total Employees", "Billing Cycle",
        "Contract Signed Date", "Payment Received Date",
        "Subscription Started On", "Anticipated Go Live Date",
        "Subscription Renewal On", "Agreement Doc URL", "PH Sales Contact",
        "Modules Purchased", "Modules Not Adopted", "Modules Not Adopted Reason", "Notes",
        "Primary CSM Email", "Secondary CSM Email", "Secondary CSA 2 Email",
        "Decision Maker Name", "Decision Maker Email", "Decision Maker Phone", "Decision Maker Designation",
        "Champion Name", "Champion Email", "Champion Phone", "Champion Designation",
        "Billing Contact Name", "Billing Contact Email", "Billing Contact Phone", "Billing Contact Designation",
        "Technical Admin Name", "Technical Admin Email", "Technical Admin Phone", "Technical Admin Designation",
        ...customFields.map((f) => `Custom: ${f.fieldLabel}`),
      ];
      const sampleRow = [
        "", "Acme Corp", "live", "healthy", "completed", "Gold", "120000", "10000",
        "Mumbai, India", "500", "Yearly",
        "2025-01-15", "2025-01-20", "2025-02-01", "2025-03-01",
        "2026-01-31", "https://drive.google.com/sample", "John Sales",
        "Payroll,Attendance,Leave", "Leave", "Training pending", "Key account",
        "csm@yourcompany.com", "", "",
        "Raj Kumar", "raj@acme.com", "+91-9999999999", "VP Operations",
        "Asha Shah", "asha@acme.com", "+91-9888888888", "Program Manager",
        "Nina Dsouza", "nina@acme.com", "+91-9777777777", "Controller",
        "Dev Menon", "dev@acme.com", "+91-9666666666", "IT Administrator",
        ...customFields.map(() => ""),
      ];
      const csvEscape = (value: any) => {
        const text = value === undefined || value === null ? '' : String(value);
        return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
      };
      const csvContent = [headers.map(csvEscape).join(','), sampleRow.map(csvEscape).join(',')].join('\n');
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename=accounts_template.csv');
      res.send(csvContent);
    } catch (err) {
      res.status(500).json({ error: "Failed to generate sample CSV" });
    }
  });

  app.post("/api/accounts/bulk-upload", authenticate, isAdmin, async (req, res) => {
    const { data } = req.body;
    const allUsers = await db.select().from(users);
    const customFields = await db.select({
      fieldKey: fieldConfig.fieldKey,
      fieldLabel: fieldConfig.fieldLabel,
    })
    .from(fieldConfig)
    .where(and(
      eq(fieldConfig.isActive, true),
      eq(fieldConfig.isCustom, true),
      eq(fieldConfig.section, 'accounts')
    ));
    const results = { created: 0, updated: 0, errors: [] as string[], failedRows: [] as any[] };
    const isValidUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
    const parseDateOrNull = (raw: any, fieldLabel: string) => {
      if (raw === undefined || raw === null || String(raw).trim() === '') return null;

      // Support Excel serial dates (e.g. 45291)
      if (/^\d+(\.\d+)?$/.test(String(raw).trim())) {
        const serial = Number(raw);
        if (Number.isFinite(serial) && serial > 0) {
          const excelEpoch = new Date(Date.UTC(1899, 11, 30));
          const asDate = new Date(excelEpoch.getTime() + Math.round(serial) * 24 * 60 * 60 * 1000);
          if (!Number.isNaN(asDate.getTime())) return asDate;
        }
      }

      const text = String(raw).trim();
      const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (iso) {
        const parsedIso = new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])));
        if (!Number.isNaN(parsedIso.getTime())) return parsedIso;
      }
      const slash = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (slash) {
        const first = Number(slash[1]);
        const second = Number(slash[2]);
        const year = Number(slash[3]);
        const day = first > 12 ? first : second > 12 ? second : second;
        const month = first > 12 ? second : second > 12 ? first : first;
        const parsedSlash = new Date(Date.UTC(year, month - 1, day));
        if (!Number.isNaN(parsedSlash.getTime()) && parsedSlash.getUTCFullYear() === year && parsedSlash.getUTCMonth() === month - 1 && parsedSlash.getUTCDate() === day) return parsedSlash;
      }
      const parsed = new Date(text);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error(`Invalid date in "${fieldLabel}": "${raw}". Use YYYY-MM-DD, DD/MM/YYYY, or MM/DD/YYYY.`);
      }
      return parsed;
    };

    try {
      for (const row of data) {
        try {
          if (Array.isArray((row as any).__parsed_extra) && (row as any).__parsed_extra.length > 0) {
            throw new Error('CSV structure mismatch. Please use the latest template.');
          }
          Object.keys(row).forEach((key) => {
            if (typeof row[key] === 'string') row[key] = row[key].replace(/\t+/g, ' ').trim();
          });
          const orgName = row['Organization Name'];
          if (!orgName) {
            results.errors.push('Row skipped: Missing Organization Name');
            results.failedRows.push({ ...row, __error: 'Missing Organization Name' });
            continue;
          }

          const customData: Record<string, any> = {};
          for (const f of customFields) {
            const column = `Custom: ${f.fieldLabel}`;
            const raw = row[column];
            if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
              customData[f.fieldKey] = raw;
            }
          }

          const normalizedLifecycle = normalizeLifecycleStatus(row['Lifecycle Stage'] || row['Status'] || 'onboarding');
          const legacyStatus = normalizeStatus(row['Status'] || '');
          const accountData: any = {
            name:                    orgName,
            lifecycleStage:          normalizedLifecycle,
            status:                  normalizedLifecycle,
            onboardingStage:         normalizeOnboardingStatus(row['Onboarding Status'] || row['Onboarding Stage'] || (normalizedLifecycle === 'onboarding' ? 'not started' : 'completed')),
            riskStatus:              normalizeHealthStatus(row['Health Status'] || row['Risk Status'] || (legacyStatus === 'at risk' ? 'at risk' : (normalizedLifecycle === 'churned' ? 'critical' : 'healthy'))),
            tier:                    normalizeAccountTier(row['Category'] || 'Bronze'),
            expansionStatus:         normalizeStatus(row['Expansion Status'] || 'no opportunity'),
            expansionType:           row['Expansion Type'] ? normalizeStatus(row['Expansion Type']) : null,
            arr:                     row['ARR']                       || '0',
            mrr:                     row['MRR']                       || '0',
            location:                row['Location']                  || null,
            employees:               row['Total Employees']           ? Number(row['Total Employees']) : null,
            billingCycle:            normalizeBillingCycle(row['Billing Cycle']),
            contractSignedDate:      parseDateOrNull(row['Contract Signed Date'], 'Contract Signed Date'),
            paymentReceivedDate:     parseDateOrNull(row['Payment Received Date'], 'Payment Received Date'),
            subscriptionStartedOn:   parseDateOrNull(row['Subscription Started On'], 'Subscription Started On'),
            anticipatedGoLiveDate:   parseDateOrNull(row['Anticipated Go Live Date'], 'Anticipated Go Live Date'),
            renewalDate:             parseDateOrNull(row['Subscription Renewal On'], 'Subscription Renewal On') || new Date(Date.now() + 365*24*60*60*1000),
            agreementDocUrl:         row['Agreement Doc URL']         || null,
            phSalesContact:          row['PH Sales Contact']          || null,
            modulesPurchased:        row['Modules Purchased']         || null,
            modulesNotAdopted:       row['Modules Not Adopted']       || null,
            modulesNotAdoptedReason: row['Modules Not Adopted Reason']|| null,
            notes:                   row['Notes']                     || null,
            customData:              JSON.stringify(customData),
            churnRisk:               false,
          };
          if (!isValidAccountStatus(accountData.status)) {
            throw new Error(`Invalid lifecycle stage "${row['Lifecycle Stage'] || row['Status']}"`);
          }
          if (accountData.billingCycle && !ALLOWED_BILLING_CYCLES.includes(accountData.billingCycle)) throw new Error(`Invalid billing cycle "${row['Billing Cycle']}"`);
          if (!ALLOWED_ONBOARDING_STAGES.includes(accountData.onboardingStage)) throw new Error(`Invalid onboarding status "${row['Onboarding Status'] || row['Onboarding Stage']}"`);
          if (!ALLOWED_RISK_STATUSES.includes(accountData.riskStatus)) throw new Error(`Invalid risk status "${accountData.riskStatus}"`);
          if (!ALLOWED_EXPANSION_STATUSES.includes(accountData.expansionStatus)) throw new Error(`Invalid expansion status "${row['Expansion Status']}"`);
          if (accountData.expansionType && !ALLOWED_EXPANSION_TYPES.includes(accountData.expansionType)) throw new Error(`Invalid expansion type "${row['Expansion Type']}"`);

          const primaryCsmEmail = row['Primary CSM Email'];
          if (primaryCsmEmail) {
            const found = allUsers.find(u => u.email.toLowerCase() === primaryCsmEmail.toLowerCase());
            if (found) {
              accountData.csmId = found.id;
            } else {
              results.errors.push(`CSM not found for email "${primaryCsmEmail}" on "${orgName}"`);
              results.failedRows.push({ ...row, __error: `Primary CSM email "${primaryCsmEmail}" not found in system` });
              continue;
            }
          }

          const existingId = row['ID (Optional for update)'];
          let accountId: string;

          if (existingId) {
            if (!isValidUuid(String(existingId))) {
              throw new Error(`Invalid ID (Optional for update) UUID: "${existingId}"`);
            }
            await db.update(accounts).set(accountData).where(eq(accounts.id, existingId));
            accountId = existingId;
            results.updated++;
          } else {
            const [existing] = await db.select().from(accounts).where(eq(accounts.name, orgName));
            if (existing) {
              await db.update(accounts).set(accountData).where(eq(accounts.id, existing.id));
              accountId = existing.id;
              results.updated++;
            } else {
              accountId = crypto.randomUUID();
              await db.insert(accounts).values({ id: accountId, ...accountData, createdAt: new Date() });
              results.created++;
            }
          }

          const csmRoles = [
            { col: 'Primary CSM Email',   role: 'primary' },
            { col: 'Secondary CSM Email', role: 'secondary' },
            { col: 'Secondary CSA 2 Email', role: 'secondary2' },
          ];
          for (const { col, role } of csmRoles) {
            const email = row[col];
            if (!email) continue;
            const csm = allUsers.find(u => u.email.toLowerCase() === email.toLowerCase());
            if (!csm) continue;
            await db.update(accountAssignments)
              .set({ isActive: false })
              .where(and(eq(accountAssignments.accountId, accountId), inArray(accountAssignments.roleType, assignmentRoleAliases(role))));
            await db.insert(accountAssignments).values({
              id: crypto.randomUUID(), accountId, csmId: csm.id, roleType: normalizeAssignmentRole(role),
              assignedBy: (req as any).user.id, assignedAt: new Date(), isActive: true,
            });
          }

          const contactDefs = [
            { prefix: 'Decision Maker', type: 'decision_maker' },
            { prefix: 'Champion', type: 'champion' },
            { prefix: 'Billing Contact', type: 'billing_contact' },
            { prefix: 'Technical Admin', type: 'technical_admin' },
          ];
          for (const { prefix, type } of contactDefs) {
            const name = row[`${prefix} Name`];
            if (!name) continue;
            const contactData = {
              name,
              email:       row[`${prefix} Email`]       || null,
              phone:       row[`${prefix} Phone`]        || null,
              designation: row[`${prefix} Designation`]  || null,
              updatedBy:   (req as any).user.id,
              updatedAt:   new Date(),
            };
            const [existingContact] = await db.select().from(accountContacts)
              .where(and(eq(accountContacts.accountId, accountId), eq(accountContacts.contactType, type)));
            if (existingContact) {
              await db.update(accountContacts).set(contactData).where(eq(accountContacts.id, existingContact.id));
            } else {
              await db.insert(accountContacts).values({
                id: crypto.randomUUID(), accountId, contactType: type, ...contactData,
              });
            }
          }

        } catch (rowErr: any) {
          const errMsg = rowErr.message || 'Unknown error';
          results.errors.push(`Error on "${row['Organization Name'] || 'unknown'}": ${errMsg}`);
          results.failedRows.push({ ...row, __error: errMsg });
        }
      }
      res.json(results);
    } catch (err) {
      console.error("Bulk upload error:", err);
      res.status(500).json({ error: "Failed to process bulk upload" });
    }
  });

  app.get("/api/accounts/:id", authenticate, async (req, res) => {
    try {
      const [account] = await db.select({
        id: accounts.id, name: accounts.name, lifecycleStage: accounts.lifecycleStage, status: accounts.status, onboardingStage: accounts.onboardingStage, riskStatus: accounts.riskStatus,
        tier: accounts.tier, expansionStatus: accounts.expansionStatus, expansionType: accounts.expansionType, health: accounts.health, arr: accounts.arr,
        mrr: accounts.mrr, employees: accounts.employees, location: accounts.location,
        modulesPurchased: accounts.modulesPurchased,
        billingCycle: accounts.billingCycle,
        contractSignedDate: accounts.contractSignedDate,
        paymentReceivedDate: accounts.paymentReceivedDate,
        subscriptionStartedOn: accounts.subscriptionStartedOn,
        anticipatedGoLiveDate: accounts.anticipatedGoLiveDate,
        renewalDate: accounts.renewalDate,
        renewalStage: accounts.renewalStage,
        renewalProbability: accounts.renewalProbability,
        forecastArr: accounts.forecastArr,
        agreementDocUrl: accounts.agreementDocUrl,
        phSalesContact: accounts.phSalesContact,
        modulesNotAdopted: accounts.modulesNotAdopted,
        modulesNotAdoptedReason: accounts.modulesNotAdoptedReason,
        csmId: accounts.csmId, csmName: users.name, churnRisk: accounts.churnRisk,
        notes: accounts.notes, customData: accounts.customData, createdAt: accounts.createdAt,
      })
      .from(accounts)
      .leftJoin(users, eq(accounts.csmId, users.id))
      .where(eq(accounts.id, req.params.id));

      if (!account) return res.status(404).json({ error: "Account not found" });
      res.json({
        ...account,
        lifecycleStage: normalizeLifecycleStatus(account.lifecycleStage || account.status),
        status: normalizeLifecycleStatus(account.lifecycleStage || account.status),
        onboardingStage: normalizeStatus(account.onboardingStage || (normalizeLifecycleStatus(account.lifecycleStage || account.status) === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
        riskStatus: normalizeHealthStatus(account.riskStatus || (normalizeLifecycleStatus(account.lifecycleStage || account.status) === 'churned' ? 'critical' : 'healthy')),
        tier: normalizeAccountTier(account.tier),
        expansionStatus: normalizeStatus(account.expansionStatus || 'no opportunity'),
        expansionType: account.expansionType ? normalizeStatus(account.expansionType) : '',
      });
    } catch (err) {
      console.error("Error fetching account:", err);
      res.status(500).json({ error: "Failed to fetch account" });
    }
  });

  app.get("/api/accounts/:id/full-export", authenticate, async (req, res) => {
    try {
      const accountId = req.params.id;
      const [account] = await db.select().from(accounts).where(eq(accounts.id, accountId)).limit(1);
      if (!account) return res.status(404).json({ error: "Account not found" });
      const contacts = await db.select().from(accountContacts).where(eq(accountContacts.accountId, accountId));
      const assignments = await db.select().from(accountAssignments).where(eq(accountAssignments.accountId, accountId));
      const healthHistory = await db.select().from(accountHealthHistory).where(eq(accountHealthHistory.accountId, accountId));
      const activity = await db.select().from(assignmentLogs).where(eq(assignmentLogs.accountId, accountId));
      const accountAudits = await db.select().from(accountAuditLogs).where(eq(accountAuditLogs.accountId, accountId));
      const contactAudits = await db.select().from(contactAuditLogs).where(eq(contactAuditLogs.accountId, accountId));

      const rows: Record<string, any>[] = [];
      rows.push({ section: 'account', ...account });
      contacts.forEach((c) => rows.push({ section: 'contact', ...c }));
      assignments.forEach((a) => rows.push({ section: 'assignment', ...a }));
      healthHistory.forEach((h) => rows.push({ section: 'health_history', ...h }));
      activity.forEach((a) => rows.push({ section: 'activity', ...a }));
      accountAudits.forEach((a) => rows.push({ section: 'account_audit', ...a }));
      contactAudits.forEach((a) => rows.push({ section: 'contact_audit', ...a }));
      res.json(rows);
    } catch (err) {
      console.error("Error exporting full account:", err);
      res.status(500).json({ error: "Failed to export account backup" });
    }
  });

  app.get("/api/accounts/:id/health-history", authenticate, async (req, res) => {
    try {
      const rows = await db.select({
        id: accountHealthHistory.id,
        health: accountHealthHistory.health,
        source: accountHealthHistory.source,
        note: accountHealthHistory.note,
        createdAt: accountHealthHistory.createdAt,
        changedByName: users.name,
      })
      .from(accountHealthHistory)
      .leftJoin(users, eq(accountHealthHistory.changedBy, users.id))
      .where(eq(accountHealthHistory.accountId, req.params.id))
      .orderBy(accountHealthHistory.createdAt);

      if (rows.length === 0) {
        const [account] = await db.select({
          id: accounts.id,
          health: accounts.health,
          createdAt: accounts.createdAt,
        }).from(accounts).where(eq(accounts.id, req.params.id));
        if (!account) return res.status(404).json({ error: "Account not found" });
        await logHealthPoint({
          accountId: account.id,
          health: Number(account.health ?? 100),
          source: 'backfill',
          note: 'Auto-created baseline from current account health',
        });
        return res.json([{
          id: `backfill-${account.id}`,
          health: Number(account.health ?? 100),
          source: 'backfill',
          note: 'Auto-created baseline from current account health',
          createdAt: account.createdAt,
          changedByName: null,
        }]);
      }

      res.json(rows);
    } catch (err) {
      console.error("Error fetching health history:", err);
      res.status(500).json({ error: "Failed to fetch health history" });
    }
  });

  // Secondary CSA cannot edit; Primary and Secondary CSA 2 can edit.
  app.patch("/api/accounts/:id", authenticate, async (req, res) => {
    const accountId = req.params.id;
    const updates = req.body;
    try {
      const user = (req as any).user;
      const [existingAccount] = await db.select().from(accounts).where(eq(accounts.id, accountId));
      if (!existingAccount) return res.status(404).json({ error: "Account not found" });

      if (user.role !== 'admin') {
        const assignments = await db.select()
          .from(accountAssignments)
          .where(and(
            eq(accountAssignments.accountId, accountId),
            eq(accountAssignments.csmId, user.id),
            eq(accountAssignments.isActive, true)
          ));

        if (assignments.length === 0) {
          return res.status(403).json({ error: "Forbidden: You are not assigned to this account" });
        }

        // ✅ Secondary CSM cannot edit account info
        const myRole = assignments[0].roleType?.toLowerCase();
        if (myRole === 'secondary') {
          return res.status(403).json({ error: "Forbidden: Secondary CSMs cannot edit account information" });
        }
      }

      const allowedFields = [
        'name', 'lifecycleStage', 'status', 'onboardingStage', 'riskStatus', 'tier', 'expansionStatus', 'expansionType', 'arr', 'mrr', 'employees',
        'location', 'modulesPurchased', 'modulesNotAdopted', 'modulesNotAdoptedReason',
        'billingCycle', 'contractSignedDate', 'paymentReceivedDate',
        'subscriptionStartedOn', 'anticipatedGoLiveDate',
        'renewalDate', 'renewalStage', 'renewalProbability', 'forecastArr', 'agreementDocUrl', 'phSalesContact',
        'csmId', 'churnRisk', 'notes', 'customData',
      ];

      const updateData: any = {};
      allowedFields.forEach(field => {
        if (updates[field] !== undefined) updateData[field] = updates[field];
      });

      if (updateData.tier !== undefined) {
        updateData.tier = normalizeAccountTier(updateData.tier);
      }
      if (updateData.lifecycleStage !== undefined || updateData.status !== undefined) {
        const normalizedLifecycle = normalizeLifecycleStatus(updateData.status ?? updateData.lifecycleStage);
        updateData.lifecycleStage = normalizedLifecycle;
        updateData.status = normalizedLifecycle;
        const allowedLifecycleStages = await getAllowedStatusValues('lifecycleStage', ALLOWED_ACCOUNT_STATUSES);
        if (!allowedLifecycleStages.includes(normalizedLifecycle)) {
          return res.status(400).json({ error: `Invalid lifecycleStage. Allowed: ${allowedLifecycleStages.join(', ')}` });
        }
      }
      if (updateData.onboardingStage !== undefined) {
        updateData.onboardingStage = normalizeOnboardingStatus(updateData.onboardingStage);
        const allowedOnboardingStatuses = await getAllowedStatusValues('onboardingStage', ALLOWED_ONBOARDING_STAGES);
        if (!allowedOnboardingStatuses.includes(updateData.onboardingStage)) return res.status(400).json({ error: `Invalid onboardingStage. Allowed: ${allowedOnboardingStatuses.join(', ')}` });
      }
      if (updateData.riskStatus !== undefined) {
        updateData.riskStatus = normalizeHealthStatus(updateData.riskStatus);
        const allowedHealthStatuses = await getAllowedStatusValues('riskStatus', ALLOWED_RISK_STATUSES);
        if (!allowedHealthStatuses.includes(updateData.riskStatus)) return res.status(400).json({ error: `Invalid riskStatus. Allowed: ${allowedHealthStatuses.join(', ')}` });
      }
      if (updateData.expansionStatus !== undefined) {
        updateData.expansionStatus = normalizeStatus(updateData.expansionStatus);
        if (!ALLOWED_EXPANSION_STATUSES.includes(updateData.expansionStatus)) return res.status(400).json({ error: `Invalid expansionStatus. Allowed: ${ALLOWED_EXPANSION_STATUSES.join(', ')}` });
      }
      if (updateData.expansionType !== undefined) {
        updateData.expansionType = updateData.expansionType ? normalizeStatus(updateData.expansionType) : null;
        if (updateData.expansionType && !ALLOWED_EXPANSION_TYPES.includes(updateData.expansionType)) return res.status(400).json({ error: `Invalid expansionType. Allowed: ${ALLOWED_EXPANSION_TYPES.join(', ')}` });
      }
      if (updateData.billingCycle !== undefined) {
        updateData.billingCycle = normalizeBillingCycle(updateData.billingCycle);
        if (updateData.billingCycle && !ALLOWED_BILLING_CYCLES.includes(updateData.billingCycle)) {
          return res.status(400).json({ error: `Invalid billingCycle. Allowed: ${ALLOWED_BILLING_CYCLES.join(', ')}` });
        }
      }

      if (updateData.customData && typeof updateData.customData !== 'string') {
        updateData.customData = JSON.stringify(updateData.customData);
      }

      const dateFields = ['contractSignedDate', 'paymentReceivedDate', 'subscriptionStartedOn', 'anticipatedGoLiveDate', 'renewalDate'];
      dateFields.forEach((field) => {
        if (updateData[field] === '') updateData[field] = null;
        if (typeof updateData[field] === 'string' && updateData[field]) {
          const dt = new Date(updateData[field]);
          updateData[field] = Number.isNaN(dt.getTime()) ? null : dt;
        }
      });

      ['arr', 'mrr', 'forecastArr'].forEach((field) => {
        if (updateData[field] === '') updateData[field] = '0';
      });
      ['employees', 'renewalProbability', 'health'].forEach((field) => {
        if (updateData[field] === '') updateData[field] = null;
      });
      if (updateData.csmId === '') updateData.csmId = null;
      const nextLifecycle = updateData.lifecycleStage || existingAccount.lifecycleStage || existingAccount.status;
      if (normalizeLifecycleStatus(nextLifecycle) === 'churned') {
        updateData.churnRisk = true;
        updateData.churnDate = updateData.churnDate || existingAccount.churnDate || new Date();
      }

      const changedFields = Object.keys(updateData).filter((field) => {
        const oldVal = (existingAccount as any)[field];
        const newVal = updateData[field];
        return String(oldVal ?? '') !== String(newVal ?? '');
      });

      await db.update(accounts).set(updateData).where(eq(accounts.id, accountId));
      if (normalizeLifecycleStatus(updateData.lifecycleStage || existingAccount.lifecycleStage || existingAccount.status) === 'churned') {
        await ensureChurnRecordForAccount({ ...existingAccount, ...updateData, id: accountId }, user?.id);
      }
      for (const fieldName of changedFields) {
        await db.insert(accountAuditLogs).values({
          id: crypto.randomUUID(),
          accountId,
          fieldName,
          oldValue: String((existingAccount as any)[fieldName] ?? ''),
          newValue: String(updateData[fieldName] ?? ''),
          updatedBy: user?.id || null,
          createdAt: new Date(),
        });
      }

      if (updateData.onboardingStage !== undefined || updateData.anticipatedGoLiveDate !== undefined) {
        const [existingOnboarding] = await db.select().from(onboarding).where(eq(onboarding.accountId, accountId)).limit(1);
        const onboardingPatch: any = {
          stage: updateData.onboardingStage ?? existingOnboarding?.stage ?? 'not started',
        };
        if (updateData.anticipatedGoLiveDate !== undefined) onboardingPatch.targetGoLive = updateData.anticipatedGoLiveDate;
        if (existingOnboarding) {
          await db.update(onboarding).set(onboardingPatch).where(eq(onboarding.id, existingOnboarding.id));
        } else if (updateData.onboardingStage !== undefined) {
          await db.insert(onboarding).values({
            id: crypto.randomUUID(),
            accountId,
            stage: updateData.onboardingStage,
            targetGoLive: updateData.anticipatedGoLiveDate || null,
          });
        }
      }

      const nextHealth = await recomputeAndPersistHealth(accountId, 'account_update', user?.id);
      if (nextHealth < 40) {
        await createTaskIfMissing({
          accountId,
          title: `Playbook: Recover ${existingAccount.name} health`,
          description: 'Health dropped below 40. Execute escalation + adoption recovery workflow.',
          source: 'playbook',
          priority: 'High',
          dueDate: new Date(Date.now() + (7 * 24 * 60 * 60 * 1000)),
          assignedTo: existingAccount.csmId || user?.id,
          createdBy: user?.id,
        });
      }
      res.json({ success: true });
    } catch (err) {
      console.error("Error updating account:", err);
      res.status(500).json({ error: "Failed to update account", reason: (err as any)?.message || 'Unknown server error' });
    }
  });

  app.delete("/api/accounts/:id", authenticate, isAdmin, async (req, res) => {
    try {
      const accountId = req.params.id;
      const user = (req as any).user;
      const [existingAccount] = await db.select().from(accounts).where(eq(accounts.id, accountId)).limit(1);
      if (!existingAccount) return res.status(404).json({ error: "Account not found" });
      await db.update(accounts).set({
        lifecycleStage: 'archived',
        status: 'archived',
        closedAt: existingAccount.closedAt || new Date(),
        churnRisk: false,
      }).where(eq(accounts.id, accountId));
      await db.update(portalUsers).set({ isActive: false }).where(eq(portalUsers.accountId, accountId));
      await db.insert(accountAuditLogs).values({
        id: crypto.randomUUID(),
        accountId,
        fieldName: 'archive',
        oldValue: normalizeLifecycleStatus(existingAccount.lifecycleStage || existingAccount.status),
        newValue: 'archived',
        updatedBy: user?.id || null,
        createdAt: new Date(),
      });
      res.json({ success: true, archived: true, message: 'Account archived and removed from active account lists.' });
    } catch (err) {
      console.error("Error archiving account:", err);
      res.status(500).json({ error: "Failed to archive account" });
    }
  });

  app.post("/api/accounts/:id/restore", authenticate, isAdmin, async (req, res) => {
    try {
      const accountId = req.params.id;
      const user = (req as any).user;
      const [existingAccount] = await db.select().from(accounts).where(eq(accounts.id, accountId)).limit(1);
      if (!existingAccount) return res.status(404).json({ error: "Account not found" });
      if (!isArchivedAccount(existingAccount)) return res.status(400).json({ error: "Only archived accounts can be restored" });
      await db.update(accounts).set({
        lifecycleStage: 'live',
        status: 'live',
        closedAt: null,
      }).where(eq(accounts.id, accountId));
      await db.update(portalUsers).set({ isActive: true }).where(eq(portalUsers.accountId, accountId));
      await db.insert(accountAuditLogs).values({
        id: crypto.randomUUID(),
        accountId,
        fieldName: 'restore',
        oldValue: 'archived',
        newValue: 'live',
        updatedBy: user?.id || null,
        createdAt: new Date(),
      });
      res.json({ success: true, restored: true });
    } catch (err) {
      console.error("Error restoring account:", err);
      res.status(500).json({ error: "Failed to restore account" });
    }
  });

  app.get("/api/accounts/:id/health-breakdown", authenticate, async (req, res) => {
    try {
      const [account] = await db.select().from(accounts).where(eq(accounts.id, req.params.id));
      if (!account) return res.status(404).json({ error: "Account not found" });

      const config = await db.select().from(healthConfig).orderBy(desc(healthConfig.updatedAt));
      const latestConfig: Record<string, any> = {};
      config.forEach((item: any) => {
        if (!latestConfig[item.factorKey]) latestConfig[item.factorKey] = item;
      });
      let activeFactors = Object.values(latestConfig).filter(f => f.isActive);
      if (activeFactors.length === 0) {
        activeFactors = [
          { factorKey: 'qbr_completion', factorLabel: 'QBR Completion', weight: 25, isActive: true },
          { factorKey: 'module_adoption', factorLabel: 'Module Adoption', weight: 25, isActive: true },
          { factorKey: 'renewal_proximity', factorLabel: 'Renewal Proximity', weight: 20, isActive: true },
          { factorKey: 'support_volume', factorLabel: 'Support Volume', weight: 15, isActive: true },
          { factorKey: 'nps_sentiment', factorLabel: 'NPS Sentiment', weight: 15, isActive: true },
        ];
      }

      const breakdown = await Promise.all(activeFactors.map(async (factor: any) => {
        let score = 70;
        switch (factor.factorKey) {
          case 'qbr_completion': {
            const sixMonthsAgo = new Date();
            sixMonthsAgo.setDate(sixMonthsAgo.getDate() - 180);
            const qbrsList = await db.select().from(qbr).where(and(eq(qbr.accountId, account.id), gte(qbr.scheduledDate, sixMonthsAgo)));
            if (qbrsList.length > 0) {
              const completed = qbrsList.filter(q => q.status === 'Completed').length;
              score = Math.round((completed / qbrsList.length) * 100);
            }
            break;
          }
          case 'module_adoption': {
            const modulesList = account.modulesPurchased ? account.modulesPurchased.split(',').filter(Boolean) : [];
            score = Math.min(100, Math.round((modulesList.length / 5) * 100));
            break;
          }
          case 'renewal_proximity': {
            const daysToRenewal = Math.ceil((new Date(account.renewalDate).getTime() - new Date().getTime()) / (1000 * 3600 * 24));
            score = daysToRenewal > 180 ? 100 : daysToRenewal > 90 ? 80 : daysToRenewal > 30 ? 60 : 30;
            break;
          }
          case 'last_login': {
            const [lastInteraction] = await db.select({ createdAt: interactions.createdAt })
              .from(interactions)
              .where(eq(interactions.accountId, account.id))
              .orderBy(desc(interactions.createdAt))
              .limit(1);
            if (!lastInteraction?.createdAt) score = 40;
            else {
              const days = Math.ceil((new Date().getTime() - new Date(lastInteraction.createdAt).getTime()) / (1000 * 60 * 60 * 24));
              score = days <= 7 ? 100 : days <= 30 ? 85 : days <= 60 ? 65 : 40;
            }
            break;
          }
          case 'support_volume': {
            const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
            const ticketRows = await db.select()
              .from(supportTickets)
              .where(and(eq(supportTickets.accountId, account.id), gte(supportTickets.createdAt, thirtyDaysAgo)));
            const openCount = ticketRows.filter(t => !['Resolved', 'Closed'].includes(String(t.status))).length;
            score = openCount === 0 ? 100 : openCount <= 2 ? 85 : openCount <= 5 ? 65 : 35;
            break;
          }
          case 'nps_sentiment': {
            const [latestFeedback] = await db.select({ nps: customerFeedback.nps })
              .from(customerFeedback)
              .where(eq(customerFeedback.accountId, account.id))
              .orderBy(desc(customerFeedback.createdAt))
              .limit(1);
            if (latestFeedback?.nps === null || latestFeedback?.nps === undefined) score = 65;
            else {
              const nps = Number(latestFeedback.nps);
              score = nps >= 9 ? 100 : nps >= 7 ? 80 : nps >= 5 ? 55 : 30;
            }
            break;
          }
        }
        return { ...factor, score };
      }));

      res.json(breakdown);
    } catch (err) {
      console.error("Error fetching health breakdown:", err);
      res.status(500).json({ error: "Failed to fetch health breakdown" });
    }
  });

  app.get("/api/accounts/:id/health-score", authenticate, async (req, res) => {
    try {
      const { finalScore, factors } = await calculateAccountHealth(req.params.id);
      res.json({ accountId: req.params.id, healthScore: finalScore, factors });
    } catch {
      res.status(404).json({ error: "Account not found" });
    }
  });

  app.get("/api/accounts/:id/assignments", authenticate, async (req, res) => {
    try {
      const result = await db.select({
        id: accountAssignments.id,
        roleType: accountAssignments.roleType,
        csmId: accountAssignments.csmId,
        csmName: users.name,
        csmEmail: users.email,
        phone: accountAssignments.phone,
      })
      .from(accountAssignments)
      .leftJoin(users, eq(accountAssignments.csmId, users.id))
      .where(and(eq(accountAssignments.accountId, req.params.id), eq(accountAssignments.isActive, true)));
      res.json(result.map((row: any) => ({ ...row, roleType: normalizeAssignmentRole(row.roleType), roleLabel: displayAssignmentRole(row.roleType) })));
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch assignments" });
    }
  });

  app.patch("/api/accounts/:id/assignments", authenticate, async (req, res) => {
    const { roleType, csmId, phone } = req.body;
    const normalizedRoleType = normalizeAssignmentRole(roleType);
    const accountId = req.params.id;
    try {
      const [existing] = await db.select()
        .from(accountAssignments)
        .where(and(
          eq(accountAssignments.accountId, accountId),
          inArray(accountAssignments.roleType, assignmentRoleAliases(normalizedRoleType)),
          eq(accountAssignments.isActive, true)
        ));

      if (existing) {
        if (existing.csmId === csmId && existing.phone === phone) {
          return res.json({ success: true, message: "No changes needed" });
        }
        await db.update(accountAssignments).set({ isActive: false }).where(eq(accountAssignments.id, existing.id));
        await db.insert(assignmentLogs).values({
          accountId, roleType: normalizedRoleType,
          previousCsmId: existing.csmId,
          newCsmId: csmId,
          changedBy: (req as any).user.id,
          changedAt: new Date(),
        });
      } else {
        await db.insert(assignmentLogs).values({
          accountId, roleType: normalizedRoleType,
          previousCsmId: null,
          newCsmId: csmId,
          changedBy: (req as any).user.id,
          changedAt: new Date(),
        });
      }

      await db.insert(accountAssignments).values({
        accountId, csmId, roleType: normalizedRoleType, phone,
        assignedBy: (req as any).user.id,
        assignedAt: new Date(),
        isActive: true,
      });
      res.json({ success: true });
    } catch (err) {
      console.error("Error saving assignment:", err);
      res.status(500).json({ error: "Failed to save assignment" });
    }
  });

  app.get("/api/accounts/:id/activity", authenticate, async (req, res) => {
    try {
      const logs = await db.select()
        .from(assignmentLogs)
        .where(eq(assignmentLogs.accountId, req.params.id))
        .orderBy(desc(assignmentLogs.changedAt));
      const contactLogs = await db.select().from(contactAuditLogs)
        .where(eq(contactAuditLogs.accountId, req.params.id))
        .orderBy(desc(contactAuditLogs.createdAt));
      const accountLogs = await db.select().from(accountAuditLogs)
        .where(eq(accountAuditLogs.accountId, req.params.id))
        .orderBy(desc(accountAuditLogs.createdAt));
      const ticketLogs = await db.select({
        id: supportTickets.id,
        title: supportTickets.title,
        status: supportTickets.status,
        priority: supportTickets.priority,
        createdAt: supportTickets.createdAt,
        updatedAt: supportTickets.updatedAt,
      }).from(supportTickets).where(eq(supportTickets.accountId, req.params.id)).orderBy(desc(supportTickets.updatedAt));

      const userIds = new Set<string>();
      logs.forEach(l => {
        if (l.newCsmId)      userIds.add(l.newCsmId);
        if (l.previousCsmId) userIds.add(l.previousCsmId);
        if (l.changedBy)     userIds.add(l.changedBy);
      });
      contactLogs.forEach((l) => {
        if (l.changedBy) userIds.add(l.changedBy);
      });
      accountLogs.forEach((l) => {
        if (l.updatedBy) userIds.add(l.updatedBy);
      });

      const userList = userIds.size > 0
        ? await db.select().from(users).where(inArray(users.id, Array.from(userIds)))
        : [];
      const userMap = Object.fromEntries(userList.map(u => [u.id, u.name]));

      const formattedLogs = logs.map(log => ({
        id:         log.id,
        type:       'assignment',
        roleType:   log.roleType,
        prevCsm:    log.previousCsmId ? userMap[log.previousCsmId] : 'None',
        newCsm:     log.newCsmId      ? userMap[log.newCsmId]      : 'None',
        changedBy:  userMap[log.changedBy] || 'System',
        timestamp:  log.changedAt,
        adminName:  userMap[log.changedBy] || 'System',
        csmName:    log.newCsmId      ? userMap[log.newCsmId]      : 'None',
        createdAt:  log.changedAt,
      }));
      const formattedContactLogs = contactLogs.map((log) => ({
        id: log.id,
        type: 'contact',
        action: log.action,
        contactType: log.contactType,
        details: `${log.name || 'Contact'} (${log.contactType || 'unknown'})`,
        changedBy: userMap[log.changedBy || ''] || 'System',
        timestamp: log.createdAt,
        createdAt: log.createdAt,
      }));
      const formattedAccountLogs = accountLogs.map((log) => ({
        id: log.id,
        type: 'account',
        action: 'updated',
        fieldName: log.fieldName,
        details: `${log.fieldName}: ${log.oldValue || '-'} → ${log.newValue || '-'}`,
        changedBy: userMap[log.updatedBy || ''] || 'System',
        timestamp: log.createdAt,
        createdAt: log.createdAt,
      }));
      const formattedTicketLogs = ticketLogs.map((log) => ({
        id: `ticket-${log.id}`,
        type: 'ticket',
        action: 'updated',
        details: `Ticket "${log.title}" status ${log.status}, priority ${log.priority}`,
        changedBy: 'System',
        timestamp: log.updatedAt,
        createdAt: log.updatedAt,
      }));
      res.json([...formattedLogs, ...formattedContactLogs, ...formattedAccountLogs, ...formattedTicketLogs].sort((a, b) => (
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      )));
    } catch (err) {
      console.error("Error fetching activity:", err);
      res.status(500).json({ error: "Failed to fetch activity feed" });
    }
  });

  app.get("/api/accounts/:id/contacts", authenticate, async (req, res) => {
    try {
      const result = await db.select().from(accountContacts).where(eq(accountContacts.accountId, req.params.id));
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch contacts" });
    }
  });

  app.patch("/api/accounts/:id/contacts", authenticate, async (req, res) => {
    const { contactId, contactType, name, designation, email, phone, personaId } = req.body;
    const accountId = req.params.id;
    try {
      const [existing] = contactId
        ? await db.select().from(accountContacts)
            .where(and(eq(accountContacts.accountId, accountId), eq(accountContacts.id, contactId)))
        : await db.select().from(accountContacts)
            .where(and(eq(accountContacts.accountId, accountId), eq(accountContacts.contactType, contactType)));

      if (existing) {
        await db.update(accountContacts).set({
          name:        name        ?? existing.name,
          designation: designation ?? existing.designation,
          email:       email       ?? existing.email,
          phone:       phone       ?? existing.phone,
          personaId:   personaId   ?? existing.personaId,
          updatedBy: (req as any).user.id,
          updatedAt: new Date(),
        }).where(eq(accountContacts.id, existing.id));
        await db.insert(contactAuditLogs).values({
          id: crypto.randomUUID(),
          accountId,
          contactId: existing.id,
          action: 'updated',
          contactType: existing.contactType,
          name: name ?? existing.name,
          designation: designation ?? existing.designation,
          email: email ?? existing.email,
          phone: phone ?? existing.phone,
          changedBy: (req as any).user.id,
          createdAt: new Date(),
        });
      } else {
        if (!name) return res.status(400).json({ error: "Name is required for new contacts" });
        const [created] = await db.insert(accountContacts).values({
          accountId, contactType, name, designation, email, phone, personaId: personaId || null,
          updatedBy: (req as any).user.id,
          updatedAt: new Date(),
        }).returning({ id: accountContacts.id, contactType: accountContacts.contactType });
        await db.insert(contactAuditLogs).values({
          id: crypto.randomUUID(),
          accountId,
          contactId: created.id,
          action: 'created',
          contactType: created.contactType,
          name,
          designation: designation || null,
          email: email || null,
          phone: phone || null,
          changedBy: (req as any).user.id,
          createdAt: new Date(),
        });
      }
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: "Failed to save contact" });
    }
  });

  app.delete("/api/accounts/:accountId/contacts/:contactId", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const { accountId, contactId } = req.params;

      if (user.role !== 'admin') {
        const assigned = await db.select({ id: accountAssignments.id })
          .from(accountAssignments)
          .where(and(
            eq(accountAssignments.accountId, accountId),
            eq(accountAssignments.csmId, user.id),
            eq(accountAssignments.isActive, true)
          ))
          .limit(1);
        if (assigned.length === 0) return res.status(403).json({ error: "Forbidden" });
      }

      const [existing] = await db.select().from(accountContacts).where(and(
        eq(accountContacts.id, contactId),
        eq(accountContacts.accountId, accountId)
      )).limit(1);
      if (!existing) return res.status(404).json({ error: "Contact not found" });

      await db.delete(accountContacts).where(and(
        eq(accountContacts.id, contactId),
        eq(accountContacts.accountId, accountId)
      ));
      await db.insert(contactAuditLogs).values({
        id: crypto.randomUUID(),
        accountId,
        contactId: existing.id,
        action: 'deleted',
        contactType: existing.contactType,
        name: existing.name,
        designation: existing.designation,
        email: existing.email,
        phone: existing.phone,
        changedBy: user.id,
        createdAt: new Date(),
      });
      res.json({ success: true });
    } catch (err) {
      console.error("Error deleting contact:", err);
      res.status(500).json({ error: "Failed to delete contact" });
    }
  });

  app.get("/api/contacts", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const baseQuery = db.select({
        id: accountContacts.id,
        accountId: accountContacts.accountId,
        accountName: accounts.name,
        contactType: accountContacts.contactType,
        personaId: accountContacts.personaId,
        personaName: contactPersonas.name,
        name: accountContacts.name,
        designation: accountContacts.designation,
        email: accountContacts.email,
        phone: accountContacts.phone,
        updatedAt: accountContacts.updatedAt,
      })
      .from(accountContacts)
      .leftJoin(accounts, eq(accountContacts.accountId, accounts.id))
      .leftJoin(contactPersonas, eq(accountContacts.personaId, contactPersonas.id));

      const rows = user.role === 'admin'
        ? await baseQuery.orderBy(desc(accountContacts.updatedAt))
        : await (async () => {
            const assignedRows = await db.select({ accountId: accountAssignments.accountId })
              .from(accountAssignments)
              .where(and(eq(accountAssignments.csmId, user.id), eq(accountAssignments.isActive, true)));
            const assignedAccountIds = assignedRows.map((r) => r.accountId);

            const visibilityFilter = assignedAccountIds.length > 0
              ? or(eq(accounts.csmId, user.id), inArray(accounts.id, assignedAccountIds))
              : eq(accounts.csmId, user.id);

            return baseQuery
              .where(visibilityFilter)
              .orderBy(desc(accountContacts.updatedAt));
          })();
      res.json(rows);
    } catch (err) {
      console.error("Error fetching contacts:", err);
      res.status(500).json({ error: "Failed to fetch contacts" });
    }
  });

  app.post("/api/contacts", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const { accountId, name, email, phone, designation, personaId, contactType } = req.body || {};
      if (!accountId || !name || !contactType) return res.status(400).json({ error: "accountId, name, and contactType are required" });

      const [targetAccount] = await db.select().from(accounts).where(eq(accounts.id, accountId)).limit(1);
      if (!targetAccount) return res.status(404).json({ error: "Account not found" });

      if (user.role !== 'admin') {
        const assigned = await db.select({ id: accountAssignments.id })
          .from(accountAssignments)
          .where(and(eq(accountAssignments.accountId, accountId), eq(accountAssignments.csmId, user.id), eq(accountAssignments.isActive, true)))
          .limit(1);
        if (assigned.length === 0) return res.status(403).json({ error: "Forbidden" });
      }

      const [created] = await db.insert(accountContacts).values({
        id: crypto.randomUUID(),
        accountId,
        contactType: String(contactType).toLowerCase(),
        name,
        designation: designation || null,
        email: email || null,
        phone: phone || null,
        personaId: personaId || null,
        updatedBy: user.id,
        updatedAt: new Date(),
      }).returning();

      res.json(created);
    } catch {
      res.status(500).json({ error: "Failed to create contact" });
    }
  });

  app.get("/api/contacts/:id", authenticate, async (req, res) => {
    try {
      const [row] = await db.select({
        id: accountContacts.id,
        accountId: accountContacts.accountId,
        accountName: accounts.name,
        contactType: accountContacts.contactType,
        personaId: accountContacts.personaId,
        personaName: contactPersonas.name,
        name: accountContacts.name,
        designation: accountContacts.designation,
        email: accountContacts.email,
        phone: accountContacts.phone,
        updatedAt: accountContacts.updatedAt,
      }).from(accountContacts)
        .leftJoin(accounts, eq(accountContacts.accountId, accounts.id))
        .leftJoin(contactPersonas, eq(accountContacts.personaId, contactPersonas.id))
        .where(eq(accountContacts.id, req.params.id))
        .limit(1);
      if (!row) return res.status(404).json({ error: "Contact not found" });
      res.json(row);
    } catch {
      res.status(500).json({ error: "Failed to fetch contact" });
    }
  });

  app.patch("/api/contacts/:id", authenticate, async (req, res) => {
    try {
      const { name, email, phone, designation, personaId, accountId, contactType } = req.body || {};
      const [existing] = await db.select().from(accountContacts).where(eq(accountContacts.id, req.params.id)).limit(1);
      if (!existing) return res.status(404).json({ error: "Contact not found" });
      await db.update(accountContacts).set({
        name: name ?? existing.name,
        email: email ?? existing.email,
        phone: phone ?? existing.phone,
        designation: designation ?? existing.designation,
        personaId: personaId ?? existing.personaId,
        accountId: accountId ?? existing.accountId,
        contactType: contactType ?? existing.contactType,
        updatedBy: (req as any).user.id,
        updatedAt: new Date(),
      }).where(eq(accountContacts.id, req.params.id));
      await db.insert(contactAuditLogs).values({
        id: crypto.randomUUID(),
        accountId: accountId ?? existing.accountId,
        contactId: existing.id,
        action: 'updated',
        contactType: contactType ?? existing.contactType,
        name: name ?? existing.name,
        designation: designation ?? existing.designation,
        email: email ?? existing.email,
        phone: phone ?? existing.phone,
        changedBy: (req as any).user.id,
        createdAt: new Date(),
      });
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: "Failed to update contact" });
    }
  });

  app.get("/api/contacts/sample-csv", authenticate, async (_req, res) => {
    const headers = ['Account Name', 'Contact Role', 'Name', 'Designation', 'Email', 'Phone'];
    const sampleRow = ['Acme Corp', 'decision_maker', 'Raj Kumar', 'VP Operations', 'raj@acme.com', '+91-9999999999'];
    const csvContent = [headers.join(','), sampleRow.join(',')].join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename=contacts_template.csv');
    res.send(csvContent);
  });

  app.post("/api/contacts/bulk-upload", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const rows: any[] = Array.isArray(req.body?.data) ? req.body.data : [];
      let created = 0;
      let updated = 0;

      for (const row of rows) {
        const accountName = row['Account Name'];
        const name = row['Name'];
        const contactType = (row['Contact Role'] || '').toLowerCase();
        if (!accountName || !name || !contactType) continue;

        const [account] = await db.select().from(accounts).where(eq(accounts.name, accountName));
        if (!account) continue;
        if (user.role !== 'admin' && account.csmId !== user.id) continue;

        const payload = {
          name,
          designation: row['Designation'] || null,
          email: row['Email'] || null,
          phone: row['Phone'] || null,
          updatedBy: user.id,
          updatedAt: new Date(),
        };

        const [existing] = await db.select().from(accountContacts).where(and(
          eq(accountContacts.accountId, account.id),
          eq(accountContacts.contactType, contactType),
          eq(accountContacts.name, name),
        ));

        if (existing) {
          await db.update(accountContacts).set(payload).where(eq(accountContacts.id, existing.id));
          updated++;
        } else {
          await db.insert(accountContacts).values({
            id: crypto.randomUUID(),
            accountId: account.id,
            contactType,
            ...payload,
          });
          created++;
        }
      }

      res.json({ created, updated });
    } catch (err) {
      console.error("Error bulk uploading contacts:", err);
      res.status(500).json({ error: "Failed to import contacts" });
    }
  });

  app.get("/api/contact-personas", authenticate, async (_req, res) => {
    try {
      const rows = await db.select().from(contactPersonas).orderBy(contactPersonas.name);
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch personas" });
    }
  });

  app.post("/api/contact-personas", authenticate, isAdmin, async (req, res) => {
    try {
      const { name, description, defaultPriority } = req.body;
      const [row] = await db.insert(contactPersonas).values({
        id: crypto.randomUUID(),
        name,
        description: description || null,
        defaultPriority: defaultPriority || 'Medium',
        createdAt: new Date(),
      }).returning();
      res.json(row);
    } catch (err) {
      res.status(500).json({ error: "Failed to create persona" });
    }
  });

  app.get("/api/playbook-config", authenticate, async (_req, res) => {
    try {
      const rows = await db.select().from(playbookConfig).orderBy(playbookConfig.accountTier);
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch playbook config" });
    }
  });

  app.post("/api/playbook-config", authenticate, isAdmin, async (req, res) => {
    try {
      const { configs } = req.body;
      const allowedTiers = [...STANDARD_TIERS];
      const allowedTaskPriority = ['Low', 'Medium', 'High'];
      const allowedSeverity = ['info', 'warning', 'critical'];

      for (const cfg of configs || []) {
        if (!allowedTiers.includes(cfg.accountTier)) {
          return res.status(400).json({ error: `Invalid tier: ${cfg.accountTier}` });
        }
        if (!allowedTaskPriority.includes(cfg.taskPriority)) {
          return res.status(400).json({ error: `Invalid task priority for ${cfg.accountTier}` });
        }
        if (!allowedSeverity.includes(cfg.notificationSeverity)) {
          return res.status(400).json({ error: `Invalid notification severity for ${cfg.accountTier}` });
        }
        const safeSlaDays = Math.min(30, Math.max(1, Number(cfg.slaDays || 7)));

        const existing = await db.select().from(playbookConfig).where(eq(playbookConfig.accountTier, cfg.accountTier)).limit(1);
        if (existing.length > 0) {
          await db.update(playbookConfig).set({
            taskPriority: cfg.taskPriority,
            notificationSeverity: cfg.notificationSeverity,
            slaDays: safeSlaDays,
            updatedAt: new Date(),
          }).where(eq(playbookConfig.id, existing[0].id));
        } else {
          await db.insert(playbookConfig).values({
            id: crypto.randomUUID(),
            accountTier: cfg.accountTier,
            taskPriority: cfg.taskPriority || 'Medium',
            notificationSeverity: cfg.notificationSeverity || 'warning',
            slaDays: safeSlaDays,
            createdAt: new Date(),
            updatedAt: new Date(),
          });
        }
      }
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: "Failed to save playbook config" });
    }
  });

  app.get("/api/forms/config/:formType", authenticate, async (req, res) => {
    try {
      const sectionMap: Record<string, string> = {
        'sales-handoff': 'form_sales_handoff',
        'customer-feedback': 'form_customer_feedback',
        'onboarding-feedback': 'form_onboarding_feedback',
        'support-feedback': 'form_support_feedback',
        'relationship-feedback': 'form_relationship_feedback',
      };
      const section = sectionMap[req.params.formType] || 'form_customer_feedback';
      const fields = await db.select().from(fieldConfig)
        .where(and(eq(fieldConfig.isActive, true), eq(fieldConfig.section, section)))
        .orderBy(fieldConfig.sortOrder);
      res.json(fields);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch form config" });
    }
  });

  app.post("/api/forms/share", authenticate, async (req, res) => {
    try {
      const { formType, expiresInDays } = req.body;
      if (!['sales-handoff', 'customer-feedback', 'onboarding-feedback', 'support-feedback', 'relationship-feedback'].includes(formType)) {
        return res.status(400).json({ error: "Invalid form type" });
      }
      const token = crypto.randomUUID();
      const expiresAt = expiresInDays ? new Date(Date.now() + Number(expiresInDays) * 24 * 60 * 60 * 1000) : null;
      const [row] = await db.insert(publicFormLinks).values({
        id: crypto.randomUUID(),
        token,
        formType,
        isActive: true,
        expiresAt,
        createdBy: (req as any).user.id,
        createdAt: new Date(),
      }).returning();
      res.json({
        token: row.token,
        formType: row.formType,
        url: `/public/forms/${row.token}`,
        expiresAt: row.expiresAt,
      });
    } catch (err) {
      console.error("Error creating share link:", err);
      res.status(500).json({ error: "Failed to create share link" });
    }
  });

  app.get("/api/public/forms/:token/config", async (req, res) => {
    try {
      const [link] = await db.select().from(publicFormLinks).where(eq(publicFormLinks.token, req.params.token));
      if (!link || !link.isActive) return res.status(404).json({ error: "Form link not found" });
      if (link.expiresAt && new Date(link.expiresAt) < new Date()) return res.status(410).json({ error: "Form link expired" });
      const sectionMap: Record<string, string> = {
        'sales-handoff': 'form_sales_handoff',
        'customer-feedback': 'form_customer_feedback',
        'onboarding-feedback': 'form_onboarding_feedback',
        'support-feedback': 'form_support_feedback',
        'relationship-feedback': 'form_relationship_feedback',
      };
      const section = sectionMap[link.formType] || 'form_customer_feedback';
      const fields = await db.select().from(fieldConfig)
        .where(and(eq(fieldConfig.isActive, true), eq(fieldConfig.section, section)))
        .orderBy(fieldConfig.sortOrder);
      res.json({ formType: link.formType, fields });
    } catch (err) {
      res.status(500).json({ error: "Failed to load public form" });
    }
  });

  app.post("/api/public/forms/:token/submit", async (req, res) => {
    try {
      const [link] = await db.select().from(publicFormLinks).where(eq(publicFormLinks.token, req.params.token));
      if (!link || !link.isActive) return res.status(404).json({ error: "Form link not found" });
      if (link.expiresAt && new Date(link.expiresAt) < new Date()) return res.status(410).json({ error: "Form link expired" });

      if (['customer-feedback', 'onboarding-feedback', 'support-feedback', 'relationship-feedback'].includes(link.formType)) {
        const { accountId, csat, nps, feedback, customData } = req.body;
        if (!accountId) {
          return res.status(400).json({ error: "accountId is required for customer feedback" });
        }
        const [account] = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, accountId)).limit(1);
        if (!account) {
          return res.status(400).json({ error: "Invalid accountId" });
        }
        await db.insert(customerFeedback).values({
          id: crypto.randomUUID(),
          accountId,
          csat: csat ? Number(csat) : null,
          nps: nps ? Number(nps) : null,
          feedback: feedback || null,
          customData: JSON.stringify({ ...(customData || {}), formType: link.formType, ...req.body }),
          submittedBy: null,
          createdAt: new Date(),
        });
      } else {
        const {
          accountName, status, tier, arr, mrr, location, employees, billingCycle,
          contractSignedDate, paymentReceivedDate, subscriptionStartedOn, anticipatedGoLiveDate,
          renewalDate, agreementDocUrl, phSalesContact, modulesPurchased, modulesNotAdopted, modulesNotAdoptedReason,
          csmId, notes, dealType, customData,
        } = req.body;
        let accountId = req.body.accountId;
        if (accountId) {
          const [account] = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, accountId)).limit(1);
          if (!account) {
            return res.status(400).json({ error: "Invalid accountId" });
          }
        }
        if (!accountId) {
          if (!accountName) {
            return res.status(400).json({ error: "accountName is required when accountId is not provided" });
          }
          const [newAccount] = await db.insert(accounts).values({
            id: crypto.randomUUID(),
            name: accountName,
            status: normalizeLifecycleStatus(status || 'onboarding'),
            onboardingStage: normalizeStatus('kickoff pending'),
            riskStatus: 'healthy',
            tier: normalizeAccountTier(tier || 'Gold'),
            expansionStatus: 'no opportunity',
            arr: String(arr || 0),
            mrr: String(mrr || 0),
            location: location || null,
            employees: employees ? Number(employees) : null,
            billingCycle: billingCycle || null,
            contractSignedDate: contractSignedDate ? new Date(contractSignedDate) : null,
            paymentReceivedDate: paymentReceivedDate ? new Date(paymentReceivedDate) : null,
            subscriptionStartedOn: subscriptionStartedOn ? new Date(subscriptionStartedOn) : null,
            anticipatedGoLiveDate: anticipatedGoLiveDate ? new Date(anticipatedGoLiveDate) : null,
            renewalDate: renewalDate ? new Date(renewalDate) : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
            agreementDocUrl: agreementDocUrl || null,
            phSalesContact: phSalesContact || null,
            modulesPurchased: modulesPurchased || null,
            modulesNotAdopted: modulesNotAdopted || null,
            modulesNotAdoptedReason: modulesNotAdoptedReason || null,
            csmId: csmId || null,
            customData: JSON.stringify(customData || {}),
            createdAt: new Date(),
          }).returning();
          accountId = newAccount.id;
        }
        await db.insert(salesHandoffs).values({
          id: crypto.randomUUID(),
          accountId,
          accountName,
          handoffOwnerId: csmId || null,
          dealType: dealType || 'new',
          contractValue: String(arr || 0),
          notes: notes || null,
          customData: JSON.stringify(customData || {}),
          createdBy: null,
          createdAt: new Date(),
        });
      }

      res.json({ success: true });
    } catch (err) {
      console.error("Error submitting public form:", err);
      res.status(500).json({ error: "Failed to submit form" });
    }
  });

  app.post("/api/forms/customer-feedback", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const { accountId, csat, nps, feedback, customData } = req.body;
      const [row] = await db.insert(customerFeedback).values({
        id: crypto.randomUUID(),
        accountId,
        csat: csat ? Number(csat) : null,
        nps: nps ? Number(nps) : null,
        feedback: feedback || null,
        customData: JSON.stringify(customData || {}),
        submittedBy: user.id,
        createdAt: new Date(),
      }).returning();

      await recomputeAndPersistHealth(accountId, 'feedback_update', user.id);
      res.json(row);
    } catch (err) {
      console.error("Error saving customer feedback:", err);
      res.status(500).json({ error: "Failed to save customer feedback" });
    }
  });

  const embedKnowledgeBaseImages = (content: string, attachments: any[] = []) => {
    let nextContent = String(content || '');
    for (const attachment of attachments || []) {
      const fileUrl = String(attachment?.fileUrl || '');
      if (!fileUrl || nextContent.includes(fileUrl)) continue;
      const fileName = String(attachment?.fileName || 'Knowledge Base image').replace(/"/g, '&quot;');
      nextContent += `\n<p><img src="${fileUrl}" alt="${fileName}" style="max-width:100%;height:auto;border-radius:8px;" /></p>`;
    }
    return nextContent;
  };

  const parseKnowledgeBaseArticle = (row: any, attachments: any[] = [], orgName = DEFAULT_BRANDING.companyName) => {
    const tags = safeParseJson(row.tags, []);
    return {
      id: row.id,
      title: row.title,
      question: row.title,
      summary: String(row.content || '').replace(/<[^>]*>/g, ' ').slice(0, 220),
      content: embedKnowledgeBaseImages(row.content, attachments),
      answer: embedKnowledgeBaseImages(row.content, attachments),
      category: row.category || 'General',
        tags: Array.isArray(tags) ? tags : [],
      status: row.status || 'draft',
      visibility: row.visibility || 'internal',
      roleVisibility: ['admin', 'csm'],
      authorId: row.createdBy || null,
      authorName: row.authorName || orgName,
      authorOrgName: row.authorOrgName || orgName,
      authorOrgId: row.authorOrgId || null,
      version: 1,
      versionHistory: [],
      views: 0,
      attachments: attachments.map((item) => ({
        id: item.id,
        articleId: item.articleId,
        fileUrl: item.fileUrl,
        fileName: item.fileName,
        fileSize: item.fileSize,
        uploadedBy: item.uploadedBy,
        uploadedAt: item.uploadedAt,
      })),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  };

  const parseLegacyKnowledgeBaseRow = (row: any) => {
    const meta = safeParseJson(row.dropdownOptions, null);
    if (meta && typeof meta === 'object' && (meta.title || meta.content || meta.answer)) {
      return {
        title: String(meta.title || meta.question || row.fieldLabel || 'Untitled Article').trim(),
        content: String(meta.content || meta.answer || '').trim(),
        category: String(meta.category || 'General').trim(),
        tags: Array.isArray(meta.tags) ? meta.tags.map(String) : [],
        visibility: ['internal', 'customer', 'both', 'public'].includes(String(meta.visibility || '').toLowerCase()) ? (meta.visibility === 'public' ? 'both' : meta.visibility) : 'internal',
        status: ['draft', 'published'].includes(String(meta.status || '').toLowerCase()) ? String(meta.status).toLowerCase() : (row.isActive ? 'published' : 'draft'),
        createdBy: row.createdBy || null,
        authorName: meta.authorName || null,
        authorOrgName: meta.authorOrgName || null,
        authorOrgId: meta.authorOrgId || null,
        createdAt: row.updatedAt || new Date(),
        updatedAt: row.updatedAt || new Date(),
      };
    }
    return {
      title: row.fieldLabel || 'Untitled Article',
      content: String(row.dropdownOptions || ''),
      category: 'General',
      tags: [],
      visibility: 'internal',
      status: row.isActive ? 'published' : 'draft',
      createdBy: row.createdBy || null,
      authorName: null,
      authorOrgName: null,
      authorOrgId: null,
      createdAt: row.updatedAt || new Date(),
      updatedAt: row.updatedAt || new Date(),
    };
  };

  const migrateLegacyKnowledgeBaseArticles = async () => {
    const existing = await db.select().from(knowledgeBaseArticles).limit(1);
    if (existing.length > 0) return;
    const legacyRows = await db.select().from(fieldConfig).where(eq(fieldConfig.section, 'knowledge_base')).orderBy(fieldConfig.sortOrder);
    for (const row of legacyRows) {
      const legacy = parseLegacyKnowledgeBaseRow(row);
      if (!legacy.title || !legacy.content) continue;
      await db.insert(knowledgeBaseArticles).values({
        id: crypto.randomUUID(),
        title: legacy.title,
        content: legacy.content,
        category: legacy.category,
        tags: JSON.stringify(legacy.tags || []),
        visibility: legacy.visibility,
        status: legacy.status,
        createdBy: legacy.createdBy,
        authorName: legacy.authorName,
        authorOrgName: legacy.authorOrgName,
        authorOrgId: legacy.authorOrgId,
        createdAt: legacy.createdAt,
        updatedAt: legacy.updatedAt,
      });
    }
  };

  const buildKnowledgeBasePayload = (body: any) => {
    const title = String(body.title || body.question || '').trim();
    const content = String(body.content || body.answer || '').trim();
    const tags = Array.isArray(body.tags)
      ? body.tags.map((tag: any) => String(tag).trim()).filter(Boolean)
      : String(body.tags || '').split(',').map((tag) => tag.trim()).filter(Boolean);
    const status = String(body.status || 'draft').toLowerCase();
    const visibility = String(body.visibility || 'internal').toLowerCase();
    return {
      title,
      content,
      category: String(body.category || 'General').trim(),
      tags: Array.from(new Set(tags.map((tag) => tag.trim()).filter(Boolean))),
      status: status === 'published' ? 'published' : 'draft',
      visibility: ['internal', 'customer', 'both'].includes(visibility) ? visibility : 'internal',
    };
  };

  const defaultKnowledgeBaseConfig = {
    categories: ['Product', 'Customer Success', 'Integrations', 'Administration'],
    tags: ['Onboarding', 'Renewal', 'Churn Prevention', 'Integration', 'Reporting'],
  };

  const normalizeConfigList = (items: any[]) => {
    const seen = new Set<string>();
    return (items || []).map((item) => String(item || '').trim()).filter((item) => {
      const key = item.toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };

  const sanitizeKnowledgeBaseConfig = (input: any = {}) => ({
    categories: normalizeConfigList(input.categories || []),
    tags: normalizeConfigList(input.tags || []),
  });

  const loadKnowledgeBaseConfig = async () => {
    const [row] = await db.select().from(fieldConfig).where(eq(fieldConfig.fieldKey, 'knowledge_base_config')).limit(1);
    const saved = row?.dropdownOptions ? safeParseJson(row.dropdownOptions, {}) : {};
    return sanitizeKnowledgeBaseConfig({
      categories: [...defaultKnowledgeBaseConfig.categories, ...(saved.categories || [])],
      tags: [...defaultKnowledgeBaseConfig.tags, ...(saved.tags || [])],
    });
  };

  app.get('/api/knowledge-base/config', authenticate, async (_req, res) => {
    try {
      res.json(await loadKnowledgeBaseConfig());
    } catch (err) {
      console.error('Error loading knowledge base config:', err);
      res.status(500).json({ error: 'Failed to load Knowledge Base configuration' });
    }
  });

  app.put('/api/knowledge-base/config', authenticate, isAdmin, async (req, res) => {
    try {
      const payload = sanitizeKnowledgeBaseConfig(req.body || {});
      const [existing] = await db.select().from(fieldConfig).where(eq(fieldConfig.fieldKey, 'knowledge_base_config')).limit(1);
      if (existing) {
        await db.update(fieldConfig).set({ dropdownOptions: JSON.stringify(payload), updatedAt: new Date() }).where(eq(fieldConfig.id, existing.id));
      } else {
        await db.insert(fieldConfig).values({
          id: crypto.randomUUID(),
          fieldKey: 'knowledge_base_config',
          fieldLabel: 'Knowledge Base Configuration',
          fieldType: 'json',
          showInTable: false,
          showInDetail: false,
          isRequired: false,
          isCustom: true,
          dropdownOptions: JSON.stringify(payload),
          section: 'knowledge_base_config',
          sortOrder: 0,
          isActive: true,
          createdBy: (req as any).user.id,
          updatedAt: new Date(),
        });
      }
      res.json(payload);
    } catch (err) {
      console.error('Error saving knowledge base config:', err);
      res.status(500).json({ error: 'Failed to save Knowledge Base configuration' });
    }
  });

  const validateKnowledgeBaseConfig = async (payload: any) => {
    const normalized = (value: any) => normalizeStatus(value);
    const config = await loadKnowledgeBaseConfig();
    const exists = (items: string[], value: any) => {
      const raw = String(value || '').trim();
      if (!raw) return true;
      return items.some((item) => normalized(item) === normalized(raw));
    };
    const invalid: string[] = [];
    if (!exists(config.categories, payload.category)) invalid.push('category');
    for (const tag of payload.tags || []) {
      if (!exists(config.tags, tag)) invalid.push(`tag: ${tag}`);
    }
    return invalid;
  };

  const loadKnowledgeBaseAttachments = async (articleIds: string[]) => {
    if (articleIds.length === 0) return new Map<string, any[]>();
    const rows = await db.select().from(knowledgeBaseAttachments).where(inArray(knowledgeBaseAttachments.articleId, articleIds as any));
    return rows.reduce((map, row) => {
      const key = String(row.articleId || '');
      map.set(key, [...(map.get(key) || []), row]);
      return map;
    }, new Map<string, any[]>());
  };

  app.get("/api/knowledge-base", authenticate, async (req, res) => {
    try {
      await migrateLegacyKnowledgeBaseArticles();
      const query = String(req.query.q || '').trim().toLowerCase();
      const category = String(req.query.category || '').trim();
      const tag = String(req.query.tag || '').trim().toLowerCase();
      const status = String(req.query.status || '').trim().toLowerCase();
      const rows = await db.select().from(knowledgeBaseArticles).orderBy(desc(knowledgeBaseArticles.updatedAt));
      const attachmentMap = await loadKnowledgeBaseAttachments(rows.map((row) => String(row.id)));
      const branding = await readBrandingSettings();
      let articles = rows.map((row) => parseKnowledgeBaseArticle(row, attachmentMap.get(String(row.id)) || [], branding.companyName));
      if (category && category !== 'all') articles = articles.filter((article) => article.category === category);
      if (tag && tag !== 'all') articles = articles.filter((article) => article.tags.map((t: string) => t.toLowerCase()).includes(tag));
      if (status && status !== 'all') articles = articles.filter((article) => article.status === status);
      if (query) {
        articles = articles.filter((article) => `${article.title} ${article.category} ${article.tags.join(' ')}`.toLowerCase().includes(query));
      }
      res.json(articles);
    } catch (err) {
      console.error('Error fetching knowledge base:', err);
      res.status(500).json({ error: "Failed to fetch knowledge base" });
    }
  });

  app.get('/api/knowledge-base/meta', authenticate, async (_req, res) => {
    try {
      await migrateLegacyKnowledgeBaseArticles();
      const rows = await db.select().from(knowledgeBaseArticles).orderBy(desc(knowledgeBaseArticles.updatedAt));
      const uniqueNames = (items: string[]) => {
        const seen = new Set<string>();
        return items.filter((item) => {
          const key = normalizeStatus(item);
          if (!key || seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      };
      const config = await loadKnowledgeBaseConfig();
      const branding = await readBrandingSettings();
      const articles = rows.map((row) => parseKnowledgeBaseArticle(row, [], branding.companyName));
      const categories = uniqueNames([...(config.categories || []), ...articles.map((article) => article.category).filter(Boolean)]);
      const tags = uniqueNames([...(config.tags || []), ...articles.flatMap((article) => article.tags || [])]);
      res.json({ categories, tags });
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch knowledge base metadata' });
    }
  });

  app.get('/api/knowledge-base/suggest', authenticate, async (req, res) => {
    try {
      await migrateLegacyKnowledgeBaseArticles();
      const query = String(req.query.q || '').trim().toLowerCase();
      if (!query) return res.json([]);
      const rows = await db.select().from(knowledgeBaseArticles).orderBy(desc(knowledgeBaseArticles.updatedAt));
      const branding = await readBrandingSettings();
      const suggestions = rows.map((row) => parseKnowledgeBaseArticle(row, [], branding.companyName))
        .filter((article) => `${article.title} ${article.tags.join(' ')}`.toLowerCase().includes(query))
        .slice(0, 8)
        .map((article) => ({ id: article.id, title: article.title, category: article.category, tags: article.tags }));
      res.json(suggestions);
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch suggestions' });
    }
  });

  app.post('/api/knowledge-base/attachments', authenticate, isAdmin, async (req, res) => {
    try {
      const { articleId, fileName, fileSize, mimeType, dataUrl } = req.body || {};
      const size = Number(fileSize || 0);
      if (!fileName || !dataUrl) return res.status(400).json({ error: 'Upload failed, please retry' });
      if (size > 5 * 1024 * 1024) return res.status(400).json({ error: 'File exceeds 5MB limit' });
      const allowed = ['image/png', 'image/jpg', 'image/jpeg', 'image/webp'];
      if (!allowed.includes(String(mimeType || '').toLowerCase())) return res.status(400).json({ error: 'Unsupported file type' });
      const match = String(dataUrl).match(/^data:(image\/(?:png|jpe?g|webp));base64,(.+)$/i);
      if (!match) return res.status(400).json({ error: 'Unsupported file type' });
      const ext = match[1].split('/')[1].replace('jpeg', 'jpg');
      const safeName = `${Date.now()}_${randomBytes(6).toString('hex')}.${ext}`;
      const target = path.join(kbUploadDir, safeName);
      fs.writeFileSync(target, Buffer.from(match[2], 'base64'));
      const fileUrl = `/uploads/kb/${safeName}`;
      let attachment = {
        id: crypto.randomUUID(),
        articleId: articleId || null,
        fileUrl,
        fileName: String(fileName),
        fileSize: size,
        uploadedBy: (req as any).user.id,
        uploadedAt: new Date(),
      };
      const [row] = await db.insert(knowledgeBaseAttachments).values(attachment).returning();
      res.status(201).json(row);
    } catch (err) {
      console.error('Error uploading KB attachment:', err);
      res.status(500).json({ error: 'Upload failed, please retry' });
    }
  });

  app.delete('/api/knowledge-base/attachments/:id', authenticate, isAdmin, async (req, res) => {
    try {
      const [row] = await db.select().from(knowledgeBaseAttachments).where(eq(knowledgeBaseAttachments.id, req.params.id)).limit(1);
      if (!row) return res.status(404).json({ error: 'Attachment not found' });
      await db.delete(knowledgeBaseAttachments).where(eq(knowledgeBaseAttachments.id, req.params.id));
      if (row.fileUrl?.startsWith('/uploads/kb/')) {
        const target = path.join(uploadRoot, row.fileUrl.replace('/uploads/', ''));
        if (fs.existsSync(target)) fs.unlinkSync(target);
      }
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: 'Upload failed, please retry' });
    }
  });


  app.get('/api/knowledge-base/:id', async (req, res) => {
    try {
      await migrateLegacyKnowledgeBaseArticles();
      const [row] = await db.select().from(knowledgeBaseArticles).where(eq(knowledgeBaseArticles.id, req.params.id)).limit(1);
      if (!row) return res.status(404).json({ error: 'Article not found' });
      const attachments = await loadKnowledgeBaseAttachments([String(row.id)]);
      const branding = await readBrandingSettings();
      const article = parseKnowledgeBaseArticle(row, attachments.get(String(row.id)) || [], branding.companyName);

      let canViewInternal = false;
      const sessionToken = req.cookies?.session;
      if (sessionToken) {
        try {
          jwt.verify(sessionToken, JWT_SECRET);
          canViewInternal = true;
        } catch {}
      }

      if (!canViewInternal) {
        const portalToken = req.cookies?.portal_session;
        if (portalToken) {
          try {
            const decoded: any = jwt.verify(portalToken, JWT_SECRET);
            if (decoded?.type !== 'portal') throw new Error('Invalid portal token');
          } catch {
            return res.status(401).json({ error: 'Unauthorized' });
          }
        }
        const customerVisible = ['customer', 'both'].includes(String(article.visibility || '').toLowerCase()) && String(article.status || '').toLowerCase() === 'published';
        if (!customerVisible) return res.status(404).json({ error: 'Article not found' });
      }

      res.json(article);
    } catch (err) {
      console.error('Error fetching knowledge article:', err);
      res.status(500).json({ error: 'Failed to fetch article' });
    }
  });

  app.post("/api/knowledge-base", authenticate, isAdmin, async (req, res) => {
    try {
      const payload = buildKnowledgeBasePayload(req.body || {});
      if (!payload.title || !payload.content) return res.status(400).json({ error: "title and content are required" });
      const invalidConfig = await validateKnowledgeBaseConfig(payload);
      if (invalidConfig.length > 0) return res.status(400).json({
        error: 'Invalid category or tag configuration. Please check Data Configuration.',
        invalid: invalidConfig,
      });
      const branding = await readBrandingSettings();
      const authorName = String((req as any).user?.name || (req as any).user?.email || branding.companyName).trim() || branding.companyName;
      const [row] = await db.insert(knowledgeBaseArticles).values({
        id: crypto.randomUUID(),
        title: payload.title,
        content: payload.content,
        category: payload.category,
        tags: JSON.stringify(payload.tags),
        visibility: payload.visibility,
        status: payload.status,
        createdBy: (req as any).user.id,
        authorName,
        authorOrgName: branding.companyName,
        authorOrgId: null,
        updatedAt: new Date(),
      }).returning();
      if (Array.isArray(req.body?.attachmentIds) && req.body.attachmentIds.length > 0) {
        await db.update(knowledgeBaseAttachments).set({ articleId: row.id }).where(inArray(knowledgeBaseAttachments.id, req.body.attachmentIds));
      }
      const attachments = await loadKnowledgeBaseAttachments([String(row.id)]);
      const articleAttachments = attachments.get(String(row.id)) || [];
      const contentWithImages = embedKnowledgeBaseImages(row.content, articleAttachments);
      if (contentWithImages !== row.content) {
        await db.update(knowledgeBaseArticles).set({ content: contentWithImages, updatedAt: new Date() }).where(eq(knowledgeBaseArticles.id, row.id));
        row.content = contentWithImages;
      }
      res.status(201).json(parseKnowledgeBaseArticle(row, articleAttachments, branding.companyName));
    } catch (err) {
      console.error('Error creating knowledge article:', err);
      res.status(500).json({ error: "Failed to create article", reason: (err as any)?.message || 'Unknown server error' });
    }
  });

  app.patch('/api/knowledge-base/:id', authenticate, isAdmin, async (req, res) => {
    try {
      const [existing] = await db.select().from(knowledgeBaseArticles).where(eq(knowledgeBaseArticles.id, req.params.id)).limit(1);
      if (!existing) return res.status(404).json({ error: 'Article not found' });
      const payload = buildKnowledgeBasePayload(req.body || {});
      const invalidConfig = await validateKnowledgeBaseConfig(payload);
      if (invalidConfig.length > 0) return res.status(400).json({
        error: 'Invalid category or tag configuration. Please check Data Configuration.',
        invalid: invalidConfig,
      });
      await db.update(knowledgeBaseArticles).set({
        title: payload.title,
        content: payload.content,
        category: payload.category,
        tags: JSON.stringify(payload.tags),
        visibility: payload.visibility,
        status: payload.status,
        updatedAt: new Date(),
      }).where(eq(knowledgeBaseArticles.id, req.params.id));
      if (Array.isArray(req.body?.attachmentIds) && req.body.attachmentIds.length > 0) {
        await db.update(knowledgeBaseAttachments).set({ articleId: req.params.id }).where(inArray(knowledgeBaseAttachments.id, req.body.attachmentIds));
      }
      const [updated] = await db.select().from(knowledgeBaseArticles).where(eq(knowledgeBaseArticles.id, req.params.id)).limit(1);
      const attachments = await loadKnowledgeBaseAttachments([String(req.params.id)]);
      const articleAttachments = attachments.get(String(req.params.id)) || [];
      const contentWithImages = embedKnowledgeBaseImages(updated.content, articleAttachments);
      if (contentWithImages !== updated.content) {
        await db.update(knowledgeBaseArticles).set({ content: contentWithImages, updatedAt: new Date() }).where(eq(knowledgeBaseArticles.id, req.params.id));
        updated.content = contentWithImages;
      }
      const branding = await readBrandingSettings();
      res.json(parseKnowledgeBaseArticle(updated, articleAttachments, branding.companyName));
    } catch (err) {
      console.error('Error updating knowledge article:', err);
      res.status(500).json({ error: 'Failed to update article' });
    }
  });

  // ── API Management Module Routes ─────────────────────────────
  const hashApiKey = (key: string) => createHash('sha256').update(key).digest('hex');
  const createRawApiKey = () => `csb_live_${randomBytes(24).toString('hex')}`;
  const safeParseJson = (raw: any, fallback: any = {}) => {
    try { return JSON.parse(String(raw || '')); } catch { return fallback; }
  };
  const serializeApiKey = (row: any) => {
    const meta = safeParseJson(row.dropdownOptions, {});
    return {
      id: row.id,
      name: row.fieldLabel,
      prefix: meta.prefix,
      accountId: meta.accountId || null,
      accountName: meta.accountName || null,
      permissions: Array.isArray(meta.permissions) ? meta.permissions : [],
      status: row.isActive && meta.status !== 'revoked' ? 'active' : 'revoked',
      usageCount: Number(meta.usageCount || 0),
      lastUsedAt: meta.lastUsedAt || null,
      createdAt: meta.createdAt || row.updatedAt,
      updatedAt: meta.updatedAt || row.updatedAt,
      revokedAt: meta.revokedAt || null,
      requests: Array.isArray(meta.requests) ? meta.requests.slice(-25).reverse() : [],
    };
  };
  const writeApiKeyRow = async (row: any, meta: any) => {
    await db.update(fieldConfig).set({
      fieldLabel: row.fieldLabel,
      fieldType: meta.status === 'revoked' ? 'revoked' : 'active',
      dropdownOptions: JSON.stringify(meta),
      isActive: meta.status !== 'revoked',
      updatedAt: new Date(),
    }).where(eq(fieldConfig.id, row.id));
  };

  app.get('/api/api-keys', authenticate, isAdmin, async (_req, res) => {
    try {
      const rows = await db.select().from(fieldConfig)
        .where(eq(fieldConfig.section, 'api_management'))
        .orderBy(desc(fieldConfig.updatedAt));
      res.json(rows.map(serializeApiKey));
    } catch (err) {
      console.error('Error fetching API keys:', err);
      res.status(500).json({ error: 'Failed to fetch API keys' });
    }
  });

  app.post('/api/api-keys', authenticate, isAdmin, async (req, res) => {
    try {
      const { name, accountId, permissions } = req.body || {};
      if (!String(name || '').trim()) return res.status(400).json({ error: 'API key name is required' });
      const [account] = accountId ? await db.select({ id: accounts.id, name: accounts.name }).from(accounts).where(eq(accounts.id, accountId)).limit(1) : [];
      if (accountId && !account) return res.status(400).json({ error: 'Invalid accountId' });
      const rawKey = createRawApiKey();
      const now = new Date().toISOString();
      const meta = {
        prefix: rawKey.slice(0, 18),
        keyHash: hashApiKey(rawKey),
        accountId: account?.id || null,
        accountName: account?.name || null,
        permissions: Array.isArray(permissions) ? permissions : ['accounts:read'],
        status: 'active',
        usageCount: 0,
        lastUsedAt: null,
        requests: [],
        createdAt: now,
        updatedAt: now,
        createdBy: (req as any).user.id,
      };
      const [row] = await db.insert(fieldConfig).values({
        id: crypto.randomUUID(),
        fieldKey: `api_key_${Date.now()}_${randomBytes(4).toString('hex')}`,
        fieldLabel: String(name).trim(),
        fieldType: 'active',
        showInTable: false,
        showInDetail: false,
        isRequired: false,
        isCustom: true,
        dropdownOptions: JSON.stringify(meta),
        section: 'api_management',
        sortOrder: Date.now(),
        isActive: true,
        createdBy: (req as any).user.id,
        updatedAt: new Date(),
      }).returning();
      res.status(201).json({ ...serializeApiKey(row), key: rawKey });
    } catch (err) {
      console.error('Error creating API key:', err);
      res.status(500).json({ error: 'Failed to create API key' });
    }
  });

  app.post('/api/api-keys/:id/regenerate', authenticate, isAdmin, async (req, res) => {
    try {
      const [row] = await db.select().from(fieldConfig).where(and(eq(fieldConfig.id, req.params.id), eq(fieldConfig.section, 'api_management'))).limit(1);
      if (!row) return res.status(404).json({ error: 'API key not found' });
      const rawKey = createRawApiKey();
      const meta = safeParseJson(row.dropdownOptions, {});
      const nextMeta = {
        ...meta,
        prefix: rawKey.slice(0, 18),
        keyHash: hashApiKey(rawKey),
        status: 'active',
        revokedAt: null,
        updatedAt: new Date().toISOString(),
        regeneratedBy: (req as any).user.id,
      };
      await writeApiKeyRow(row, nextMeta);
      res.json({ ...serializeApiKey({ ...row, dropdownOptions: JSON.stringify(nextMeta), isActive: true }), key: rawKey });
    } catch (err) {
      console.error('Error regenerating API key:', err);
      res.status(500).json({ error: 'Failed to regenerate API key' });
    }
  });

  app.delete('/api/api-keys/:id', authenticate, isAdmin, async (req, res) => {
    try {
      const [row] = await db.select().from(fieldConfig).where(and(eq(fieldConfig.id, req.params.id), eq(fieldConfig.section, 'api_management'))).limit(1);
      if (!row) return res.status(404).json({ error: 'API key not found' });
      const meta = safeParseJson(row.dropdownOptions, {});
      const nextMeta = { ...meta, status: 'revoked', revokedAt: new Date().toISOString(), updatedAt: new Date().toISOString(), revokedBy: (req as any).user.id };
      await writeApiKeyRow(row, nextMeta);
      res.json({ success: true });
    } catch (err) {
      console.error('Error revoking API key:', err);
      res.status(500).json({ error: 'Failed to revoke API key' });
    }
  });

  const authenticateApiKey = async (req: any, res: any, next: any) => {
    const raw = String(req.header('x-api-key') || req.header('authorization')?.replace(/^Bearer\s+/i, '') || '').trim();
    if (!raw) return res.status(401).json({ error: 'API key required' });
    const keyHash = hashApiKey(raw);
    const rows = await db.select().from(fieldConfig).where(and(eq(fieldConfig.section, 'api_management'), eq(fieldConfig.isActive, true)));
    const row = rows.find((item: any) => safeParseJson(item.dropdownOptions, {}).keyHash === keyHash);
    if (!row) return res.status(401).json({ error: 'Invalid or revoked API key' });
    const meta = safeParseJson(row.dropdownOptions, {});
    req.apiKey = { row, meta };
    next();
  };
  const requireApiPermission = (permission: string) => (req: any, res: any, next: any) => {
    const permissions = req.apiKey?.meta?.permissions || [];
    if (!permissions.includes(permission)) return res.status(403).json({ error: `Missing API permission: ${permission}` });
    next();
  };
  const recordApiRequest = async (req: any, statusCode: number) => {
    const row = req.apiKey?.row;
    if (!row) return;
    const meta = safeParseJson(row.dropdownOptions, {});
    const requestLog = {
      id: crypto.randomUUID(),
      method: req.method,
      path: req.originalUrl,
      statusCode,
      accountScope: meta.accountId || null,
      timestamp: new Date().toISOString(),
    };
    const nextMeta = {
      ...meta,
      usageCount: Number(meta.usageCount || 0) + 1,
      lastUsedAt: requestLog.timestamp,
      requests: [...(Array.isArray(meta.requests) ? meta.requests : []), requestLog].slice(-100),
      updatedAt: requestLog.timestamp,
    };
    await writeApiKeyRow(row, nextMeta);
  };

  app.get('/api/public/accounts', authenticateApiKey, requireApiPermission('accounts:read'), async (req: any, res) => {
    try {
      const meta = req.apiKey.meta;
      const rows = meta.accountId
        ? await db.select().from(accounts).where(eq(accounts.id, meta.accountId))
        : await db.select().from(accounts).orderBy(desc(accounts.createdAt));
      await recordApiRequest(req, 200);
      res.json(rows);
    } catch (err) {
      await recordApiRequest(req, 500);
      res.status(500).json({ error: 'Failed to fetch public API accounts' });
    }
  });

  app.get('/api/public/accounts/:id', authenticateApiKey, requireApiPermission('accounts:read'), async (req: any, res) => {
    try {
      const meta = req.apiKey.meta;
      if (meta.accountId && meta.accountId !== req.params.id) {
        await recordApiRequest(req, 403);
        return res.status(403).json({ error: 'API key is scoped to a different account' });
      }
      const [account] = await db.select().from(accounts).where(eq(accounts.id, req.params.id)).limit(1);
      if (!account) {
        await recordApiRequest(req, 404);
        return res.status(404).json({ error: 'Account not found' });
      }
      await recordApiRequest(req, 200);
      res.json(account);
    } catch (err) {
      await recordApiRequest(req, 500);
      res.status(500).json({ error: 'Failed to fetch public API account' });
    }
  });

  app.post("/api/forms/sales-handoff", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const {
        accountName, status, tier, arr, mrr, location, employees, billingCycle,
        contractSignedDate, paymentReceivedDate, subscriptionStartedOn, anticipatedGoLiveDate,
        renewalDate, agreementDocUrl, phSalesContact, modulesPurchased, modulesNotAdopted, modulesNotAdoptedReason,
        csmId, suggestedCsmId, notes, dealType, customData,
      } = req.body;

      // Backward compatibility:
      // - `csmId` may still be sent by older clients.
      // - `suggestedCsmId` is the new field and is only used as a recommendation for handoff metadata.
      const recommendedCsmId = suggestedCsmId || csmId || null;

      let accountId = req.body.accountId;
      if (!accountId) {
        const [newAccount] = await db.insert(accounts).values({
          id: crypto.randomUUID(),
          name: accountName,
          status: status || 'Kickoff Pending',
          tier: normalizeAccountTier(tier || 'Gold'),
          arr: String(arr || 0),
          mrr: String(mrr || 0),
          location: location || null,
          employees: employees ? Number(employees) : null,
          billingCycle: billingCycle || null,
          contractSignedDate: contractSignedDate ? new Date(contractSignedDate) : null,
          paymentReceivedDate: paymentReceivedDate ? new Date(paymentReceivedDate) : null,
          subscriptionStartedOn: subscriptionStartedOn ? new Date(subscriptionStartedOn) : null,
          anticipatedGoLiveDate: anticipatedGoLiveDate ? new Date(anticipatedGoLiveDate) : null,
          renewalDate: renewalDate ? new Date(renewalDate) : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
          agreementDocUrl: agreementDocUrl || null,
          phSalesContact: phSalesContact || null,
          modulesPurchased: modulesPurchased || null,
          modulesNotAdopted: modulesNotAdopted || null,
          modulesNotAdoptedReason: modulesNotAdoptedReason || null,
          // Sales handoff should not directly assign the account owner.
          csmId: null,
          customData: JSON.stringify(customData || {}),
          createdAt: new Date(),
        }).returning();
        accountId = newAccount.id;
        await logHealthPoint({ accountId, health: Number(newAccount.health ?? 100), source: 'account_create', changedBy: user.id });
      }

      await db.insert(salesHandoffs).values({
        id: crypto.randomUUID(),
        accountId,
        accountName,
        handoffOwnerId: recommendedCsmId,
        dealType: dealType || 'new',
        contractValue: String(arr || 0),
        notes: notes || null,
        customData: JSON.stringify(customData || {}),
        createdBy: user.id,
        createdAt: new Date(),
      });

      const existingOnboarding = await db.select().from(onboarding).where(eq(onboarding.accountId, accountId)).limit(1);
      if (existingOnboarding.length === 0) {
        await db.insert(onboarding).values({
          id: crypto.randomUUID(),
          accountId,
          stage: 'Contract Signed',
          notes: `Auto-created from Sales Handoff. ${notes || ''}`.trim(),
        });
      }

      res.json({ success: true, accountId });
    } catch (err) {
      console.error("Error in sales handoff:", err);
      res.status(500).json({ error: "Failed to submit sales handoff" });
    }
  });

  app.get("/api/forms/submissions/sales-handoff", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const scopedAccountIds = user.role === 'admin'
        ? null
        : (await db.select({ accountId: accountAssignments.accountId })
            .from(accountAssignments)
            .where(and(eq(accountAssignments.csmId, user.id), eq(accountAssignments.isActive, true))))
            .map(r => r.accountId);

      const rows = user.role === 'admin'
        ? await db.select({
            id: salesHandoffs.id,
            accountId: salesHandoffs.accountId,
            accountName: salesHandoffs.accountName,
            dealType: salesHandoffs.dealType,
            contractValue: salesHandoffs.contractValue,
            notes: salesHandoffs.notes,
            createdAt: salesHandoffs.createdAt,
            createdByName: users.name,
          }).from(salesHandoffs).leftJoin(users, eq(salesHandoffs.createdBy, users.id)).orderBy(desc(salesHandoffs.createdAt))
        : (scopedAccountIds && scopedAccountIds.length > 0
            ? await db.select({
                id: salesHandoffs.id,
                accountId: salesHandoffs.accountId,
                accountName: salesHandoffs.accountName,
                dealType: salesHandoffs.dealType,
                contractValue: salesHandoffs.contractValue,
                notes: salesHandoffs.notes,
                createdAt: salesHandoffs.createdAt,
                createdByName: users.name,
              }).from(salesHandoffs)
                .leftJoin(users, eq(salesHandoffs.createdBy, users.id))
                .where(inArray(salesHandoffs.accountId, scopedAccountIds))
                .orderBy(desc(salesHandoffs.createdAt))
            : []);

      res.json(rows);
    } catch {
      res.status(500).json({ error: "Failed to fetch sales handoff submissions" });
    }
  });

  app.get("/api/forms/submissions/customer-feedback", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const scopedAccountIds = user.role === 'admin'
        ? null
        : (await db.select({ accountId: accountAssignments.accountId })
            .from(accountAssignments)
            .where(and(eq(accountAssignments.csmId, user.id), eq(accountAssignments.isActive, true))))
            .map(r => r.accountId);

      const rows = user.role === 'admin'
        ? await db.select({
            id: customerFeedback.id,
            accountId: customerFeedback.accountId,
            accountName: accounts.name,
            csat: customerFeedback.csat,
            nps: customerFeedback.nps,
            feedback: customerFeedback.feedback,
            createdAt: customerFeedback.createdAt,
            submittedByName: users.name,
          })
          .from(customerFeedback)
          .leftJoin(accounts, eq(customerFeedback.accountId, accounts.id))
          .leftJoin(users, eq(customerFeedback.submittedBy, users.id))
          .orderBy(desc(customerFeedback.createdAt))
        : (scopedAccountIds && scopedAccountIds.length > 0
            ? await db.select({
                id: customerFeedback.id,
                accountId: customerFeedback.accountId,
                accountName: accounts.name,
                csat: customerFeedback.csat,
                nps: customerFeedback.nps,
                feedback: customerFeedback.feedback,
                createdAt: customerFeedback.createdAt,
                submittedByName: users.name,
              })
              .from(customerFeedback)
              .leftJoin(accounts, eq(customerFeedback.accountId, accounts.id))
              .leftJoin(users, eq(customerFeedback.submittedBy, users.id))
              .where(inArray(customerFeedback.accountId, scopedAccountIds))
              .orderBy(desc(customerFeedback.createdAt))
            : []);

      res.json(rows);
    } catch {
      res.status(500).json({ error: "Failed to fetch customer feedback submissions" });
    }
  });

  app.get("/api/forms/submissions/stage-feedback/:formType", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const formType = req.params.formType;
      const valid = ['onboarding-feedback', 'support-feedback', 'relationship-feedback'];
      if (!valid.includes(formType)) return res.status(400).json({ error: "Invalid form type" });

      const scopedAccountIds = user.role === 'admin'
        ? null
        : (await db.select({ accountId: accountAssignments.accountId })
            .from(accountAssignments)
            .where(and(eq(accountAssignments.csmId, user.id), eq(accountAssignments.isActive, true))))
            .map(r => r.accountId);

      const rows = user.role === 'admin'
        ? await db.select({
            id: customerFeedback.id,
            accountId: customerFeedback.accountId,
            accountName: accounts.name,
            csat: customerFeedback.csat,
            nps: customerFeedback.nps,
            feedback: customerFeedback.feedback,
            customData: customerFeedback.customData,
            createdAt: customerFeedback.createdAt,
          })
          .from(customerFeedback)
          .leftJoin(accounts, eq(customerFeedback.accountId, accounts.id))
          .where(ilike(customerFeedback.customData, `%"formType":"${formType}"%`))
          .orderBy(desc(customerFeedback.createdAt))
        : (scopedAccountIds && scopedAccountIds.length > 0
            ? await db.select({
                id: customerFeedback.id,
                accountId: customerFeedback.accountId,
                accountName: accounts.name,
                csat: customerFeedback.csat,
                nps: customerFeedback.nps,
                feedback: customerFeedback.feedback,
                customData: customerFeedback.customData,
                createdAt: customerFeedback.createdAt,
              })
              .from(customerFeedback)
              .leftJoin(accounts, eq(customerFeedback.accountId, accounts.id))
              .where(and(
                inArray(customerFeedback.accountId, scopedAccountIds),
                ilike(customerFeedback.customData, `%"formType":"${formType}"%`)
              ))
              .orderBy(desc(customerFeedback.createdAt))
            : []);

      res.json(rows);
    } catch {
      res.status(500).json({ error: "Failed to fetch stage feedback submissions" });
    }
  });

  app.post("/api/accounts/:id/lifecycle-event", authenticate, async (req, res) => {
    try {
      const { eventType, arrImpact, notes } = req.body; // upsell, cross_sell, churn, onboarding_complete
      const accountId = req.params.id;
      const [account] = await db.select().from(accounts).where(eq(accounts.id, accountId));
      if (!account) return res.status(404).json({ error: "Account not found" });

      if (eventType === 'upsell' || eventType === 'cross_sell') {
        const newArr = Number(account.arr || 0) + Number(arrImpact || 0);
        await db.update(accounts).set({ arr: String(newArr), mrr: String(newArr / 12) }).where(eq(accounts.id, accountId));
      }
      if (eventType === 'onboarding_complete') {
        await db.update(accounts).set({ lifecycleStage: 'live', status: 'live' }).where(eq(accounts.id, accountId));
      }
      if (eventType === 'churn') {
        await db.update(accounts).set({ lifecycleStage: 'churned', status: 'churned', churnRisk: true, churnDate: new Date() }).where(eq(accounts.id, accountId));
        await db.insert(churnRecords).values({
          id: crypto.randomUUID(),
          accountId,
          csmId: (req as any).user.id,
          churnDate: new Date(),
          reason: notes || 'Lifecycle churn event',
          arrLost: String(Number(account.arr || 0)),
          mrrLost: String(Number(account.mrr || 0)),
          quarter: `Q${Math.floor((new Date().getMonth() + 3) / 3)}-${new Date().getFullYear()}`,
          notes: notes || null,
        });
      }

      res.json({ success: true });
    } catch (err) {
      console.error("Error handling lifecycle event:", err);
      res.status(500).json({ error: "Failed to process lifecycle event" });
    }
  });

  app.get("/api/accounts/:id/onboarding", authenticate, async (req, res) => {
    try {
      const record = await db.select().from(onboarding).where(eq(onboarding.accountId, req.params.id));
      res.json(record[0] ?? null);
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch onboarding' });
    }
  });

  app.post("/api/accounts/:id/onboarding", authenticate, async (req, res) => {
    const accountId = req.params.id;
    const { stage, kickoffDate, goLiveDate, targetGoLive, notes } = req.body;
    try {
      const existing = await db.select().from(onboarding).where(eq(onboarding.accountId, accountId));
      let result;
      if (existing.length) {
        result = await db.update(onboarding).set({
          stage,
          kickoffDate:  kickoffDate  ? new Date(kickoffDate)  : null,
          goLiveDate:   goLiveDate   ? new Date(goLiveDate)   : null,
          targetGoLive: targetGoLive ? new Date(targetGoLive) : null,
          notes:        notes || null,
          completedAt:  stage === 'Go Live Done' ? new Date() : null,
        }).where(eq(onboarding.accountId, accountId)).returning();
      } else {
        result = await db.insert(onboarding).values({
          id: crypto.randomUUID(), accountId, stage,
          kickoffDate:  kickoffDate  ? new Date(kickoffDate)  : null,
          goLiveDate:   goLiveDate   ? new Date(goLiveDate)   : null,
          targetGoLive: targetGoLive ? new Date(targetGoLive) : null,
          notes:        notes || null,
          completedAt:  stage === 'Go Live Done' ? new Date() : null,
        }).returning();
      }
      const stageToStatus: Record<string, string> = {
        'Contract Signed':        'Kickoff Pending',
        'Kickoff Done':           'Kickoff Done',
        'Onboarding in Progress': 'Onboarding in Progress',
        'Go-Live Pending':        'Go-Live Pending',
        'Go Live Done':           'Live',
      };
      if (stageToStatus[stage]) {
        const next = normalizeLifecycleStatus(stageToStatus[stage]);
        await db.update(accounts).set({ lifecycleStage: next, status: next }).where(eq(accounts.id, accountId));
      }
      res.json(result[0]);
    } catch (err) {
      console.error('Error saving onboarding', err);
      res.status(500).json({ error: 'Failed to save onboarding' });
    }
  });

  app.get("/api/tasks", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const { priority, accountId, status } = req.query as Record<string, string | undefined>;
      await runAutomationSweepForUser(user.id, user.role);

      const rows = user.role === 'admin'
        ? await db.select({
            id: tasks.id,
            accountId: tasks.accountId,
            accountName: accounts.name,
            title: tasks.title,
            description: tasks.description,
            source: tasks.source,
            priority: tasks.priority,
            status: tasks.status,
            dueDate: tasks.dueDate,
            assignedTo: tasks.assignedTo,
            assignedToName: users.name,
            createdAt: tasks.createdAt,
            completedAt: tasks.completedAt,
          })
          .from(tasks)
          .leftJoin(accounts, eq(tasks.accountId, accounts.id))
          .leftJoin(users, eq(tasks.assignedTo, users.id))
          .orderBy(desc(tasks.createdAt))
        : await db.select({
            id: tasks.id,
            accountId: tasks.accountId,
            accountName: accounts.name,
            title: tasks.title,
            description: tasks.description,
            source: tasks.source,
            priority: tasks.priority,
            status: tasks.status,
            dueDate: tasks.dueDate,
            assignedTo: tasks.assignedTo,
            assignedToName: users.name,
            createdAt: tasks.createdAt,
            completedAt: tasks.completedAt,
          })
          .from(tasks)
          .leftJoin(accounts, eq(tasks.accountId, accounts.id))
          .leftJoin(users, eq(tasks.assignedTo, users.id))
          .where(or(eq(tasks.assignedTo, user.id), eq(accounts.csmId, user.id)))
          .orderBy(desc(tasks.createdAt));

      const filtered = rows.filter((task: any) => {
        if (priority && task.priority !== priority) return false;
        if (accountId && task.accountId !== accountId) return false;
        if (status && task.status !== status) return false;
        return true;
      });
      res.json(filtered);
    } catch (err) {
      console.error("Error fetching tasks:", err);
      res.status(500).json({ error: "Failed to fetch tasks" });
    }
  });

  app.post("/api/tasks", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const { accountId, title, description, priority, dueDate, assignedTo } = req.body;
      const [row] = await db.insert(tasks).values({
        id: crypto.randomUUID(),
        accountId: accountId || null,
        title,
        description: description || null,
        source: 'manual',
        priority: priority || 'Medium',
        status: 'Open',
        dueDate: dueDate ? new Date(dueDate) : null,
        assignedTo: assignedTo || user.id,
        createdBy: user.id,
        createdAt: new Date(),
        updatedAt: new Date(),
      }).returning();
      res.json(row);
    } catch (err) {
      console.error("Error creating task:", err);
      res.status(500).json({ error: "Failed to create task" });
    }
  });

  app.patch("/api/tasks/:id", authenticate, async (req, res) => {
    try {
      const { status, priority, dueDate } = req.body;
      const updateData: any = { updatedAt: new Date() };
      if (status) updateData.status = status;
      if (priority) updateData.priority = priority;
      if (dueDate !== undefined) updateData.dueDate = dueDate ? new Date(dueDate) : null;
      if (status === 'Completed') updateData.completedAt = new Date();
      await db.update(tasks).set(updateData).where(eq(tasks.id, req.params.id));
      res.json({ success: true });
    } catch (err) {
      console.error("Error updating task:", err);
      res.status(500).json({ error: "Failed to update task" });
    }
  });

  app.post("/api/tasks/:id/archive", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const [task] = await db.select().from(tasks).where(eq(tasks.id, req.params.id)).limit(1);
      if (!task) return res.status(404).json({ error: "Task not found" });
      if (task.status !== 'Completed') {
        return res.status(400).json({ error: "Only completed tasks can be archived" });
      }

      if (user.role !== 'admin') {
        const canAccess = task.assignedTo === user.id || task.createdBy === user.id;
        if (!canAccess) return res.status(403).json({ error: "Forbidden" });
      }

      await db.update(tasks)
        .set({ status: 'Archived', updatedAt: new Date() })
        .where(eq(tasks.id, req.params.id));
      res.json({ success: true });
    } catch (err) {
      console.error("Error archiving task:", err);
      res.status(500).json({ error: "Failed to archive task" });
    }
  });

  app.get("/api/notifications", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      await runAutomationSweepForUser(user.id, user.role);
      const rows = await db.select({
        id: notifications.id,
        accountId: notifications.accountId,
        accountName: accounts.name,
        title: notifications.title,
        message: notifications.message,
        severity: notifications.severity,
        source: notifications.source,
        isRead: notifications.isRead,
        createdAt: notifications.createdAt,
      })
      .from(notifications)
      .leftJoin(accounts, eq(notifications.accountId, accounts.id))
      .where(eq(notifications.userId, user.id))
      .orderBy(desc(notifications.createdAt));
      res.json(rows);
    } catch (err) {
      console.error("Error fetching notifications:", err);
      res.status(500).json({ error: "Failed to fetch notifications" });
    }
  });

  app.patch("/api/notifications/:id/read", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      await db.update(notifications)
        .set({ isRead: true })
        .where(and(
          eq(notifications.id, req.params.id),
          eq(notifications.userId, user.id),
        ));
      res.json({ success: true });
    } catch (err) {
      console.error("Error marking notification as read:", err);
      res.status(500).json({ error: "Failed to update notification" });
    }
  });

  app.delete("/api/notifications/:id", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const deleted = await db.delete(notifications)
        .where(and(
          eq(notifications.id, req.params.id),
          eq(notifications.userId, user.id),
        ))
        .returning({ id: notifications.id });
      if (deleted.length === 0) {
        return res.status(404).json({ error: "Notification not found" });
      }
      res.json({ success: true });
    } catch (err) {
      console.error("Error deleting notification:", err);
      res.status(500).json({ error: "Failed to delete notification" });
    }
  });

  // ── Admin Routes ─────────────────────────────────────────────
  app.get("/api/admin/portal-config", authenticate, isAdmin, async (_req, res) => {
    try {
      const [cfg] = await db.select().from(fieldConfig).where(eq(fieldConfig.fieldKey, 'portal_config')).limit(1);
      if (!cfg?.dropdownOptions) return res.json({});
      res.json(JSON.parse(cfg.dropdownOptions));
    } catch (err) {
      console.error('Error fetching portal config:', err);
      res.status(500).json({ error: "Failed to fetch portal configuration" });
    }
  });

  app.post("/api/admin/portal-config", authenticate, isAdmin, async (req, res) => {
    try {
      const payload = req.body || {};
      const data = JSON.stringify(payload);
      const [existing] = await db.select().from(fieldConfig).where(eq(fieldConfig.fieldKey, 'portal_config')).limit(1);
      if (existing) {
        await db.update(fieldConfig).set({
          dropdownOptions: data,
          updatedAt: new Date(),
        }).where(eq(fieldConfig.id, existing.id));
      } else {
        await db.insert(fieldConfig).values({
          id: crypto.randomUUID(),
          fieldKey: 'portal_config',
          fieldLabel: 'Customer Portal Configuration',
          fieldType: 'json',
          showInTable: false,
          showInDetail: false,
          isRequired: false,
          isCustom: true,
          dropdownOptions: data,
          section: 'portal',
          sortOrder: 0,
          isActive: true,
          createdBy: (req as any).user.id,
          updatedAt: new Date(),
        });
      }
      res.json({ success: true, ...payload });
    } catch (err) {
      console.error('Error saving portal config:', err);
      res.status(500).json({ error: "Failed to save portal configuration" });
    }
  });

  app.get("/api/admin/portal-users", authenticate, isAdmin, async (_req, res) => {
    try {
      const rows = await db.select({
        id: portalUsers.id,
        name: portalUsers.name,
        email: portalUsers.email,
        isActive: portalUsers.isActive,
        accountId: portalUsers.accountId,
        accountName: accounts.name,
        createdAt: portalUsers.createdAt,
      })
      .from(portalUsers)
      .leftJoin(accounts, eq(portalUsers.accountId, accounts.id))
      .orderBy(desc(portalUsers.createdAt));
      res.json(rows);
    } catch {
      res.status(500).json({ error: "Failed to fetch portal users" });
    }
  });

  app.post("/api/admin/portal-users", authenticate, isAdmin, async (req, res) => {
    try {
      const { accountId, name, email, password } = req.body || {};
      if (!accountId || !name || !email || !password) {
        return res.status(400).json({ error: "accountId, name, email, password are required" });
      }
      const hashed = await bcrypt.hash(password, 10);
      const [row] = await db.insert(portalUsers).values({
        id: crypto.randomUUID(),
        accountId,
        name,
        email,
        password: hashed,
        isActive: true,
        createdBy: (req as any).user.id,
        createdAt: new Date(),
      }).returning({ id: portalUsers.id, name: portalUsers.name, email: portalUsers.email });
      res.json(row);
    } catch (err: any) {
      if (String(err?.message || '').includes('duplicate key')) return res.status(409).json({ error: "Email already exists" });
      res.status(500).json({ error: "Failed to create portal user" });
    }
  });

  app.get("/api/admin/portal-quick-links", authenticate, isAdmin, async (_req, res) => {
    const rows = await db.select().from(portalQuickLinks).orderBy(desc(portalQuickLinks.createdAt));
    res.json(rows);
  });

  app.post("/api/admin/portal-quick-links", authenticate, isAdmin, async (req, res) => {
    const { label, url, isActive } = req.body || {};
    if (!label || !url) return res.status(400).json({ error: "label and url are required" });
    const [row] = await db.insert(portalQuickLinks).values({
      id: crypto.randomUUID(),
      label,
      url,
      isActive: isActive !== false,
      createdBy: (req as any).user.id,
      createdAt: new Date(),
    }).returning();
    res.json(row);
  });

  app.get("/api/admin/ai-config", authenticate, isAdmin, async (_req, res) => {
    try {
      const [cfg] = await db.select().from(aiConfig).orderBy(desc(aiConfig.updatedAt)).limit(1);
      if (!cfg) return res.json({ provider: 'openai', model: 'gpt-4o-mini', apiKey: '', isActive: false });
      res.json({
        provider: cfg.provider,
        model: cfg.model,
        apiKey: cfg.apiKey || '',
        isActive: cfg.isActive,
      });
    } catch {
      res.status(500).json({ error: "Failed to fetch AI config" });
    }
  });

  app.post("/api/admin/ai-config", authenticate, isAdmin, async (req, res) => {
    try {
      const user = (req as any).user;
      const { provider, model, apiKey, isActive } = req.body || {};
      const [saved] = await db.insert(aiConfig).values({
        id: crypto.randomUUID(),
        provider: provider || 'openai',
        model: model || 'gpt-4o-mini',
        apiKey: apiKey || '',
        isActive: Boolean(isActive && apiKey),
        updatedBy: user.id,
        updatedAt: new Date(),
      }).returning();
      res.json({
        provider: saved.provider,
        model: saved.model,
        apiKey: saved.apiKey || '',
        isActive: saved.isActive,
      });
    } catch {
      res.status(500).json({ error: "Failed to save AI config" });
    }
  });

  app.get("/api/ai/prioritization", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const [cfg] = await db.select().from(aiConfig).orderBy(desc(aiConfig.updatedAt)).limit(1);

      const assignedAccountIds = user.role === 'admin'
        ? []
        : (await db.select({ accountId: accountAssignments.accountId })
            .from(accountAssignments)
            .where(and(eq(accountAssignments.csmId, user.id), eq(accountAssignments.isActive, true))))
            .map(r => r.accountId);

      const scopedAccounts = user.role === 'admin'
        ? await db.select().from(accounts)
        : (assignedAccountIds.length > 0
            ? await db.select().from(accounts).where(inArray(accounts.id, assignedAccountIds))
            : []);

      const feedbackRows = scopedAccounts.length === 0
        ? []
        : await db.select().from(customerFeedback).where(inArray(customerFeedback.accountId, scopedAccounts.map(a => a.id)));
      const interactionRows = scopedAccounts.length === 0
        ? []
        : await db.select().from(interactions).where(inArray(interactions.accountId, scopedAccounts.map(a => a.id)));
      const taskRows = scopedAccounts.length === 0
        ? []
        : await db.select().from(tasks).where(inArray(tasks.accountId, scopedAccounts.map(a => a.id)));

      const latestNpsByAccount = new Map<string, number>();
      for (const f of feedbackRows) {
        if (f.nps === null || f.nps === undefined) continue;
        if (latestNpsByAccount.get(f.accountId) === undefined) latestNpsByAccount.set(f.accountId, Number(f.nps));
      }

      const latestInteractionByAccount = new Map<string, string>();
      for (const i of interactionRows) {
        if (!latestInteractionByAccount.get(i.accountId)) {
          latestInteractionByAccount.set(i.accountId, `${i.type || 'interaction'}: ${i.summary || i.nextAction || ''}`.trim());
        }
      }

      const pendingTaskByAccount = new Map<string, string[]>();
      for (const t of taskRows) {
        if (!t.accountId) continue;
        if (t.status === 'Completed' || t.status === 'Archived') continue;
        const list = pendingTaskByAccount.get(t.accountId) || [];
        if (!list.includes(t.title)) list.push(t.title);
        pendingTaskByAccount.set(t.accountId, list);
      }

      const now = new Date();
      const dayMs = 1000 * 60 * 60 * 24;
      const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
      const baseCandidates = scopedAccounts.map((a) => {
        const renewalDays = a.renewalDate ? Math.ceil((new Date(a.renewalDate).getTime() - now.getTime()) / dayMs) : null;
        const nps = latestNpsByAccount.get(a.id);
        const interactionText = (latestInteractionByAccount.get(a.id) || '').toLowerCase();
        const notesText = String(a.notes || '').toLowerCase();
        let score = 0;
        score += Math.max(0, 100 - Number(a.health || 0));
        if (a.churnRisk) score += 25;
        if (renewalDays !== null && renewalDays <= 60) score += 20;
        if (nps !== undefined && nps <= 6) score += 20;

        const churnProbability = clamp(
          (100 - Number(a.health || 0))
          + (a.churnRisk ? 22 : 0)
          + (renewalDays !== null && renewalDays <= 45 ? 14 : 0)
          + (nps !== undefined && nps <= 6 ? 18 : 0)
          + (/cancel|issue|escalat|delay|risk|complaint/.test(interactionText + ' ' + notesText) ? 12 : 0)
        );
        const upsellProbability = clamp(
          (Number(a.health || 0) * 0.55)
          + (nps !== undefined && nps >= 8 ? 18 : 0)
          + (/expansion|upsell|budget|add module|headcount growth/.test(interactionText + ' ' + notesText) ? 20 : 0)
          - (a.churnRisk ? 15 : 0)
        );
        const crossSellProbability = clamp(
          (Number(a.health || 0) * 0.45)
          + ((a.modulesNotAdopted || '').trim() ? 15 : 0)
          + (/feature request|integration|workflow|module/.test(interactionText + ' ' + notesText) ? 18 : 0)
          - (nps !== undefined && nps <= 6 ? 8 : 0)
        );

        const topSignal = [
          { k: 'churn', v: churnProbability },
          { k: 'upsell', v: upsellProbability },
          { k: 'cross_sell', v: crossSellProbability },
        ].sort((x, y) => y.v - x.v)[0].k;

        return {
          accountId: a.id,
          accountName: a.name,
          health: Number(a.health || 0),
          arr: Number(a.arr || 0),
          renewalInDays: renewalDays,
          nps: nps ?? null,
          notes: String(a.notes || ''),
          latestInteraction: latestInteractionByAccount.get(a.id) || '',
          pendingTasks: pendingTaskByAccount.get(a.id) || [],
          accountSummary: `Health ${Number(a.health || 0)}, Tier ${a.tier}, Renewal ${renewalDays ?? 'N/A'} days, Pending tasks ${pendingTaskByAccount.get(a.id)?.length || 0}.`,
          heuristicScore: score,
          churnProbability,
          upsellProbability,
          crossSellProbability,
          topSignal,
          nextActionItems: [
            churnProbability >= 70 ? 'Schedule risk review with primary stakeholders within 48 hours.' : null,
            upsellProbability >= 70 ? 'Prepare expansion proposal with adoption and ROI metrics.' : null,
            crossSellProbability >= 70 ? 'Run module-gap workshop and propose cross-sell bundle.' : null,
            (renewalDays !== null && renewalDays <= 45) ? 'Start renewal plan now; align decision makers and procurement timeline.' : null,
            Number(a.health || 0) < 60 ? 'Prioritize low-scoring health factors and assign owners for remediation.' : null,
          ].filter(Boolean),
        };
      }).sort((a, b) => b.heuristicScore - a.heuristicScore);

      const aiEnabled = Boolean(cfg?.isActive && cfg?.apiKey);
      if (!aiEnabled) {
        return res.json({
          aiEnabled: false,
          provider: cfg?.provider || null,
          items: baseCandidates.slice(0, 10).map((x) => ({
            ...x,
            predictionReason: 'Heuristic prediction based on health, churn risk, renewal timeline, NPS, and call/note signals.',
          })),
        });
      }

      // Optional AI call. If it fails, we preserve heuristic output.
      let items = baseCandidates.slice(0, 10).map((x) => ({
        ...x,
        predictionReason: 'AI enabled; heuristic fallback used.',
      }));
      if (cfg.provider === 'openai') {
        try {
          const prompt = `For each account return churnProbability, upsellProbability, crossSellProbability (0-100) and predictionReason. Return JSON object with key items: [{accountId,churnProbability,upsellProbability,crossSellProbability,predictionReason}]. Data: ${JSON.stringify(baseCandidates.slice(0, 15))}`;
          const response = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${cfg.apiKey}`,
            },
            body: JSON.stringify({
              model: cfg.model || 'gpt-4o-mini',
              messages: [{ role: 'user', content: prompt }],
              temperature: 0.2,
              response_format: { type: 'json_object' },
            }),
          });
          const json: any = await response.json();
          const content = json?.choices?.[0]?.message?.content;
          const parsed = content ? JSON.parse(content) : null;
          const ranked: Array<{ accountId: string; churnProbability?: number; upsellProbability?: number; crossSellProbability?: number; predictionReason?: string }> = parsed?.items || [];
          const rankedMap = new Map(ranked.map((r) => [r.accountId, r]));
          items = baseCandidates.slice(0, 10).map((x) => ({
            ...x,
            churnProbability: rankedMap.get(x.accountId)?.churnProbability ?? x.churnProbability,
            upsellProbability: rankedMap.get(x.accountId)?.upsellProbability ?? x.upsellProbability,
            crossSellProbability: rankedMap.get(x.accountId)?.crossSellProbability ?? x.crossSellProbability,
            predictionReason: rankedMap.get(x.accountId)?.predictionReason || x.notes || 'AI reason unavailable.',
          }));
        } catch {
          // noop, fallback already prepared
        }
      }

      res.json({ aiEnabled: true, provider: cfg.provider, items });
    } catch {
      res.status(500).json({ error: "Failed to generate AI prioritization" });
    }
  });

  app.get("/api/admin/stats", authenticate, isAdmin, async (req, res) => {
    try {
      const allAccountRows = await db.select().from(accounts);
      const allAccounts    = allAccountRows.filter((account) => !isArchivedAccount(account));
      const portfolioAccounts = allAccounts.filter(isDashboardPortfolioAccount);
      const currencySettings = await readCurrencySettings();
      const allUsers       = await db.select().from(users).where(eq(users.role, 'csm'));
      const allAssignments = await db.select().from(accountAssignments).where(eq(accountAssignments.isActive, true));
      const allTickets = await db.select().from(supportTickets);

      const totalArr   = portfolioAccounts.reduce((sum, acc) => sum + Number(acc.arr || 0), 0);
      const avgHealth  = portfolioAccounts.length > 0
        ? Math.round(portfolioAccounts.reduce((sum, acc) => sum + (acc.health || 0), 0) / portfolioAccounts.length)
        : 0;
      const churnRiskArr = portfolioAccounts
        .filter(acc => (acc.health || 0) < 50)
        .reduce((sum, acc) => sum + Number(acc.arr || 0), 0);

      const csmPerformance = await Promise.all(allUsers.map(async (user) => {
        const userAssignments = allAssignments.filter(a => a.csmId === user.id);
        const userAccountIds  = userAssignments.map(a => a.accountId);
        const userAccounts    = allAccounts.filter(acc => userAccountIds.includes(acc.id));
        const userPortfolioAccounts = userAccounts.filter(isDashboardPortfolioAccount);
        const userArr         = userPortfolioAccounts.reduce((sum, acc) => sum + Number(acc.arr || 0), 0);
        const userChurnedArr  = userAccounts
          .filter((acc: any) => normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'churned')
          .reduce((sum, acc) => sum + Number(acc.arr || 0), 0);
        const userNrr = userArr > 0 ? Number((((userArr - userChurnedArr) / userArr) * 100).toFixed(2)) : 100;
        const userAvgHealth   = userPortfolioAccounts.length > 0
          ? Math.round(userPortfolioAccounts.reduce((sum, acc) => sum + (acc.health || 0), 0) / userPortfolioAccounts.length)
          : 0;
        return { name: user.name, accounts: userPortfolioAccounts.length, arr: formatCurrencyCompact(userArr, currencySettings.currencyCode), health: userAvgHealth, nrr: userNrr };
      }));

      const healthData = [
        { name: 'Advocacy', value: portfolioAccounts.filter(a => (a.health || 0) >= 90).length, color: '#8b5cf6' },
        { name: 'Green', value: portfolioAccounts.filter(a => (a.health || 0) >= 70 && (a.health || 0) < 90).length, color: '#10b981' },
        { name: 'Amber', value: portfolioAccounts.filter(a => (a.health || 0) >= 40 && (a.health || 0) < 70).length, color: '#f59e0b' },
        { name: 'Red',   value: portfolioAccounts.filter(a => (a.health || 0) < 40).length,  color: '#f43f5e' },
      ];

      const atRisk = portfolioAccounts
        .filter(a => (a.health || 0) < 60)
        .sort((a, b) => (a.health || 0) - (b.health || 0))
        .slice(0, 5)
        .map(a => ({
          name: a.name, arr: formatCurrencyCompact(Number(a.arr || 0), currencySettings.currencyCode, 0),
          health: a.health, reason: (a.health || 0) < 40 ? 'Critical Health' : 'Low Adoption',
        }));

      const activeAccounts = portfolioAccounts.filter((acc) => normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'live').length;
      const onboardingAccounts = portfolioAccounts.filter((acc) => normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'onboarding').length;
      const churnedAccounts = allAccounts.filter((acc) => normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'churned');
      const closedAccounts = allAccounts.filter((acc) => normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'closed').length;
      const totalChurnedArr = churnedAccounts.reduce((s: number, acc: any) => s + Number(acc.arr || 0), 0);
      const nrr = totalArr > 0
        ? Math.round(((totalArr) / (totalArr + totalChurnedArr)) * 110)
        : 100;
      const grr = totalArr > 0 ? Number((((totalArr - totalChurnedArr) / totalArr) * 100).toFixed(2)) : 100;
      const logoRetention = allAccounts.length > 0 ? Number((((allAccounts.length - churnedAccounts.length) / allAccounts.length) * 100).toFixed(2)) : 100;
      const goLiveDurations = allAccounts
        .filter((a: any) => a.contractSignedDate && a.anticipatedGoLiveDate)
        .map((a: any) => Math.ceil((new Date(a.anticipatedGoLiveDate).getTime() - new Date(a.contractSignedDate).getTime()) / (1000 * 60 * 60 * 24)))
        .filter((x: number) => Number.isFinite(x) && x >= 0);
      const avgGoLiveDays = goLiveDurations.length ? Math.round(goLiveDurations.reduce((a, b) => a + b, 0) / goLiveDurations.length) : null;
      const avgTTFV = avgGoLiveDays;
      const moduleAdoption = allAccounts.map((a: any) => {
        const purchased = String(a.modulesPurchased || '').split(',').map((s: string) => s.trim()).filter(Boolean).length;
        const notAdopted = String(a.modulesNotAdopted || '').split(',').map((s: string) => s.trim()).filter(Boolean).length;
        if (!purchased) return null;
        return Math.max(0, Math.min(100, Math.round(((purchased - notAdopted) / purchased) * 100)));
      }).filter((v: any) => v !== null);
      const avgModuleAdoption = moduleAdoption.length ? Math.round(moduleAdoption.reduce((a: number, b: number) => a + b, 0) / moduleAdoption.length) : null;

      res.json({
        totalAccounts: portfolioAccounts.length,
        activeAccounts,
        onboardingAccounts,
        churnedAccounts: churnedAccounts.length,
        closedAccounts,
        totalCsms: allUsers.length,
        totalArr: formatCurrencyCompact(totalArr, currencySettings.currencyCode),
        activeCsms: allUsers.length,
        avgHealth: `${avgHealth}%`,
        churnRisk: formatCurrencyCompact(churnRiskArr, currencySettings.currencyCode, 0),
        ticketMetrics: {
          total: allTickets.length,
          open: allTickets.filter((t: any) => !['resolved', 'closed', 'completed'].includes(String(t.status || '').toLowerCase())).length,
        },
        csmPerformance, healthData, nrr, atRisk,
        grr, logoRetention, avgGoLiveDays, avgTTFV, avgModuleAdoption,
        growthData: [
          { month: 'Jan', arr: (totalArr * 0.8  / 1000000).toFixed(1) },
          { month: 'Feb', arr: (totalArr * 0.85 / 1000000).toFixed(1) },
          { month: 'Mar', arr: (totalArr * 0.9  / 1000000).toFixed(1) },
          { month: 'Apr', arr: (totalArr        / 1000000).toFixed(1) },
        ],
      });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch admin stats" });
    }
  });

  app.get("/api/stats", authenticate, async (req, res) => {
    try {
      const userId   = (req as any).user.id;
      const userRole = (req as any).user.role;
      let myAccounts;
      let myQbrs;
      let myTickets;
      if (userRole === 'admin') {
        myAccounts = (await db.select().from(accounts)).filter((account) => !isArchivedAccount(account));
        myQbrs = await db.select().from(qbr);
        myTickets = await db.select().from(supportTickets);
      } else {
        const myAssignments = await db.select({ accountId: accountAssignments.accountId })
          .from(accountAssignments)
          .where(and(eq(accountAssignments.csmId, userId), eq(accountAssignments.isActive, true)));
        const myAccountIds = myAssignments.map(a => a.accountId);
        myAccounts = myAccountIds.length === 0 ? [] : (await db.select().from(accounts).where(inArray(accounts.id, myAccountIds))).filter((account) => !isArchivedAccount(account));
        myQbrs = myAccountIds.length === 0 ? [] : await db.select().from(qbr).where(inArray(qbr.accountId, myAccountIds));
        myTickets = myAccountIds.length === 0 ? [] : await db.select().from(supportTickets).where(inArray(supportTickets.accountId, myAccountIds));
      }

      await runAutomationSweepForUser(userId, userRole);
      const automatedTasks = (userRole === 'admin'
        ? await db.select({
            id: tasks.id,
            title: tasks.title,
            description: tasks.description,
            source: tasks.source,
            priority: tasks.priority,
            status: tasks.status,
            dueDate: tasks.dueDate,
            accountName: accounts.name,
          })
          .from(tasks)
          .leftJoin(accounts, eq(tasks.accountId, accounts.id))
          .where(eq(tasks.status, 'Open'))
          .orderBy(desc(tasks.createdAt))
        : await db.select({
            id: tasks.id,
            title: tasks.title,
            description: tasks.description,
            source: tasks.source,
            priority: tasks.priority,
            status: tasks.status,
            dueDate: tasks.dueDate,
            accountName: accounts.name,
          })
          .from(tasks)
          .leftJoin(accounts, eq(tasks.accountId, accounts.id))
          .where(and(eq(tasks.status, 'Open'), or(eq(tasks.assignedTo, userId), eq(accounts.csmId, userId))))
          .orderBy(desc(tasks.createdAt))
      ).slice(0, 12);

      const userNotifications = await db.select({
        id: notifications.id,
        title: notifications.title,
        message: notifications.message,
        severity: notifications.severity,
        isRead: notifications.isRead,
        accountName: accounts.name,
        createdAt: notifications.createdAt,
      })
      .from(notifications)
      .leftJoin(accounts, eq(notifications.accountId, accounts.id))
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt));

      const unreadNotifications = userNotifications.filter(n => !n.isRead).slice(0, 12);

      const portfolioAccounts = myAccounts.filter(isDashboardPortfolioAccount);
      const currencySettings = await readCurrencySettings();
      const totalArr  = portfolioAccounts.reduce((sum, acc) => sum + Number(acc.arr || 0), 0);
      const avgHealth = portfolioAccounts.length > 0
        ? Math.round(portfolioAccounts.reduce((sum, acc) => sum + (acc.health || 0), 0) / portfolioAccounts.length)
        : 0;
      const healthData = [
        { name: 'Advocacy', value: portfolioAccounts.filter(a => (a.health || 0) >= 90).length, color: '#8b5cf6' },
        { name: 'Green', value: portfolioAccounts.filter(a => (a.health || 0) >= 70 && (a.health || 0) < 90).length, color: '#10b981' },
        { name: 'Amber', value: portfolioAccounts.filter(a => (a.health || 0) >= 40 && (a.health || 0) < 70).length, color: '#f59e0b' },
        { name: 'Red',   value: portfolioAccounts.filter(a => (a.health || 0) < 40).length,  color: '#f43f5e' },
      ];
      const atRisk = portfolioAccounts
        .filter(a => (a.health || 0) < 60)
        .sort((a, b) => (a.health || 0) - (b.health || 0))
        .slice(0, 5)
        .map(a => ({
          name: a.name, arr: formatCurrencyCompact(Number(a.arr || 0), currencySettings.currencyCode, 0),
          health: a.health, reason: (a.health || 0) < 40 ? 'Critical Health' : 'Low Adoption',
        }));

      const scopedAccountIds = myAccounts.map(a => a.id);
      const scopedChurn = scopedAccountIds.length === 0
        ? []
        : await db.select({
            churnDate: churnRecords.churnDate,
          })
          .from(churnRecords)
          .where(inArray(churnRecords.accountId, scopedAccountIds));

      const quarterBuckets: Record<string, number> = {};
      for (const item of scopedChurn) {
        if (!item.churnDate) continue;
        const d = new Date(item.churnDate);
        const q = Math.floor(d.getUTCMonth() / 3) + 1;
        const key = `${d.getUTCFullYear()}-Q${q}`;
        quarterBuckets[key] = (quarterBuckets[key] || 0) + 1;
      }
      const parseQuarter = (key: string) => {
        const [yearStr, quarterStr] = key.split('-Q');
        return { year: Number(yearStr), quarter: Number(quarterStr) };
      };
      const churnTrend = Object.entries(quarterBuckets)
        .sort(([a], [b]) => {
          const pa = parseQuarter(a);
          const pb = parseQuarter(b);
          if (pa.year !== pb.year) return pa.year - pb.year;
          return pa.quarter - pb.quarter;
        })
        .slice(-6)
        .map(([key, count]) => {
          const parsed = parseQuarter(key);
          return { quarter: `Q${parsed.quarter} ${parsed.year}`, churn: count };
        });

      res.json({
        totalAccounts: portfolioAccounts.length,
        totalArr: formatCurrencyCompact(totalArr, currencySettings.currencyCode),
        avgHealth: `${avgHealth}%`,
        healthData,
        atRisk,
        churnTrend,
        automatedTasks,
        notifications: unreadNotifications,
        ticketMetrics: {
          total: myTickets.length,
          open: myTickets.filter((t: any) => !['resolved', 'closed', 'completed'].includes(String(t.status || '').toLowerCase())).length,
        },
      });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch stats" });
    }
  });

  app.get("/api/dashboard", authenticate, async (req, res) => {
    try {
      const userId = (req as any).user.id;
      const userRole = (req as any).user.role;
      let scopedAccounts: any[] = [];

      if (userRole === 'admin') {
        scopedAccounts = (await db.select().from(accounts)).filter((account) => !isArchivedAccount(account));
      } else {
        const myAssignments = await db.select({ accountId: accountAssignments.accountId })
          .from(accountAssignments)
          .where(and(eq(accountAssignments.csmId, userId), eq(accountAssignments.isActive, true)));
        const myAccountIds = myAssignments.map((a) => a.accountId);
        scopedAccounts = myAccountIds.length === 0 ? [] : (await db.select().from(accounts).where(inArray(accounts.id, myAccountIds))).filter((account) => !isArchivedAccount(account));
      }

      const portfolioAccounts = scopedAccounts.filter(isDashboardPortfolioAccount);
      const totalAccounts = portfolioAccounts.length;
      const activeAccounts = portfolioAccounts.filter((a) => normalizeLifecycleStatus(a.lifecycleStage || a.status) === 'live').length;
      const onboardingAccounts = portfolioAccounts.filter((a) => normalizeLifecycleStatus(a.lifecycleStage || a.status) === 'onboarding').length;
      const churnedAccounts = scopedAccounts.filter((a) => normalizeLifecycleStatus(a.lifecycleStage || a.status) === 'churned').length;
      const closedAccounts = scopedAccounts.filter((a) => normalizeLifecycleStatus(a.lifecycleStage || a.status) === 'closed').length;
      const atRiskAccounts = portfolioAccounts.filter((a) => Number(a.health || 0) < 60).length;
      const quarterBuckets: Record<string, number> = {};
      scopedAccounts
        .filter((a) => normalizeLifecycleStatus(a.lifecycleStage || a.status) === 'churned')
        .forEach((a) => {
          const quarter = computeQuarter(a.churnDate || a.createdAt || new Date());
          quarterBuckets[quarter] = (quarterBuckets[quarter] || 0) + 1;
        });
      const churnTrend = Object.entries(quarterBuckets)
        .map(([quarter, churned]) => ({ quarter, churned }))
        .sort((a, b) => {
          const [aq, ay] = a.quarter.split(' ');
          const [bq, by] = b.quarter.split(' ');
          const aYear = Number(ay), bYear = Number(by);
          if (aYear !== bYear) return aYear - bYear;
          return Number(aq.replace('Q', '')) - Number(bq.replace('Q', ''));
        });
      res.json({ totalAccounts, activeAccounts, onboardingAccounts, churnedAccounts, closedAccounts, atRiskAccounts, churnTrend });
    } catch {
      res.status(500).json({ error: "Failed to fetch dashboard counts" });
    }
  });

  app.get("/api/admin/revenue-metrics", authenticate, isAdmin, async (_req, res) => {
    try {
      const allAccounts = await db.select().from(accounts);
      const active = allAccounts.filter((a) => normalizeStatus(a.status) !== 'churned');
      const churned = allAccounts.filter((a) => normalizeStatus(a.status) === 'churned');
      const startingRevenue = allAccounts.reduce((s, a) => s + Number(a.arr || 0), 0);
      const churnRevenue = churned.reduce((s, a) => s + Number(a.arr || 0), 0);
      const expansionRevenue = 0;
      const arr = active.reduce((s, a) => s + Number(a.arr || 0), 0);
      const nrr = startingRevenue > 0 ? Number((((startingRevenue + expansionRevenue - churnRevenue) / startingRevenue) * 100).toFixed(2)) : 100;
      const grr = startingRevenue > 0 ? Number((((startingRevenue - churnRevenue) / startingRevenue) * 100).toFixed(2)) : 100;
      const acv = active.length > 0 ? Number((arr / active.length).toFixed(2)) : 0;
      const churnRate = allAccounts.length > 0 ? Number(((churned.length / allAccounts.length) * 100).toFixed(2)) : 0;
      res.json({ arr, nrr, grr, acv, totalAccounts: allAccounts.length, churnRate });
    } catch {
      res.status(500).json({ error: "Failed to fetch revenue metrics" });
    }
  });

  app.get("/api/csm/metrics", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const assignedRows = user.role === 'admin'
        ? await db.select({ id: accounts.id, arr: accounts.arr, status: accounts.status }).from(accounts)
        : await db.select({ id: accounts.id, arr: accounts.arr, status: accounts.status })
          .from(accounts)
          .leftJoin(accountAssignments, eq(accountAssignments.accountId, accounts.id))
          .where(and(eq(accountAssignments.csmId, user.id), eq(accountAssignments.isActive, true)));
      const myAccounts = assignedRows.length;
      const churned = assignedRows.filter((a) => normalizeStatus(a.status) === 'churned');
      const active = assignedRows.filter((a) => normalizeStatus(a.status) !== 'churned');
      const myARR = active.reduce((s, a) => s + Number(a.arr || 0), 0);
      const starting = assignedRows.reduce((s, a) => s + Number(a.arr || 0), 0);
      const churnRevenue = churned.reduce((s, a) => s + Number(a.arr || 0), 0);
      const myNRR = starting > 0 ? Number((((starting - churnRevenue) / starting) * 100).toFixed(2)) : 100;
      const myChurnRate = myAccounts > 0 ? Number(((churned.length / myAccounts) * 100).toFixed(2)) : 0;
      res.json({ myARR, myAccounts, myChurnRate, myNRR });
    } catch {
      res.status(500).json({ error: "Failed to fetch CSM metrics" });
    }
  });

  app.get("/api/csm-users", authenticate, async (req, res) => {
    try {
      const csmUsers = await db.select({
        id: users.id, name: users.name, email: users.email, role: users.role,
      }).from(users).where(eq(users.role, 'csm'));
      res.json(csmUsers);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch CSM users" });
    }
  });

  app.get("/api/admin/users", authenticate, isAdmin, async (req, res) => {
    try {
      const allUsers = await db.select({
        id: users.id, name: users.name, email: users.email,
        role: users.role, createdAt: users.createdAt,
      }).from(users).orderBy(desc(users.createdAt));
      res.json(allUsers);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch users" });
    }
  });

  app.post("/api/admin/users", authenticate, isAdmin, async (req, res) => {
    const { name, email, password, role } = req.body;
    try {
      const hashedPassword = bcrypt.hashSync(password, 10);
      const [newUser] = await db.insert(users).values({
        id: crypto.randomUUID(),
        name, email, role,
        password: hashedPassword,
        createdAt: new Date(),
      }).returning();
      res.json({ id: newUser.id, name: newUser.name, email: newUser.email, role: newUser.role });
    } catch (err: any) {
      if (err.code === '23505') return res.status(400).json({ error: "Email already exists" });
      res.status(500).json({ error: "Failed to create user" });
    }
  });

  app.patch("/api/admin/users/:id", authenticate, isAdmin, async (req, res) => {
    const { name, email, role, password } = req.body;
    try {
      const updateData: any = { name, email, role };
      if (password) updateData.password = bcrypt.hashSync(password, 10);
      await db.update(users).set(updateData).where(eq(users.id, req.params.id));
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: "Failed to update user" });
    }
  });

  app.delete("/api/admin/users/:id", authenticate, isAdmin, async (req, res) => {
    try {
      await db.delete(users).where(eq(users.id, req.params.id));
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: "Failed to delete user" });
    }
  });

  const DEFAULT_GAMIFICATION_CONFIG = {
    enabled: true,
    qbrCompletedBeforeDue: 10,
    qbrCompletedOnDue: 8,
    qbrCompletedWithinThreeDays: 5,
    qbrCompletedAfterThreeDays: 2,
    qbrMonthlyCoverageBonus: 20,
    healthImproved: 15,
    healthDropped: -10,
    ticketResolvedWithinSla: 3,
    ticketEscalated: -2,
    renewalSaved: 25,
    customerChurned: -20,
  };

  const readGamificationConfig = async () => {
    const [row] = await db.select().from(fieldConfig).where(and(
      eq(fieldConfig.fieldKey, 'gamification_config'),
      eq(fieldConfig.section, 'gamification')
    )).limit(1);
    if (!row?.dropdownOptions) return DEFAULT_GAMIFICATION_CONFIG;
    try { return { ...DEFAULT_GAMIFICATION_CONFIG, ...JSON.parse(row.dropdownOptions) }; }
    catch { return DEFAULT_GAMIFICATION_CONFIG; }
  };

  const periodStartDate = (period: any) => {
    const now = new Date();
    const key = String(period || 'monthly').toLowerCase();
    if (key === 'weekly') {
      const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      start.setUTCDate(start.getUTCDate() - 6);
      return start;
    }
    if (key === 'quarterly') return new Date(Date.UTC(now.getUTCFullYear(), Math.floor(now.getUTCMonth() / 3) * 3, 1));
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  };

  const normalizeDateOnly = (date: any) => new Date(Date.UTC(new Date(date).getUTCFullYear(), new Date(date).getUTCMonth(), new Date(date).getUTCDate()));

  const calculateQbrPoints = (scheduledDate: any, completedDate: any, config: any) => {
    const scheduled = normalizeDateOnly(scheduledDate);
    const completed = normalizeDateOnly(completedDate || new Date());
    const delayDays = Math.floor((completed.getTime() - scheduled.getTime()) / (24 * 60 * 60 * 1000));
    if (delayDays < 0) return Number(config.qbrCompletedBeforeDue ?? 10);
    if (delayDays === 0) return Number(config.qbrCompletedOnDue ?? 8);
    if (delayDays <= 3) return Number(config.qbrCompletedWithinThreeDays ?? 5);
    return Number(config.qbrCompletedAfterThreeDays ?? 2);
  };

  const createGamificationEvent = async ({ fieldKey, userId, actionType, category, points, accountId, sourceId, summary, metadata = {} }: any) => {
    if (!userId || !actionType || !fieldKey) return null;
    const config = await readGamificationConfig();
    if (!config.enabled) return null;
    const existing = await db.select({ id: fieldConfig.id }).from(fieldConfig).where(and(
      eq(fieldConfig.fieldKey, fieldKey),
      eq(fieldConfig.section, 'gamification_events')
    )).limit(1);
    if (existing.length > 0) return null;
    const payload = { userId, actionType, category, points: Number(points || 0), accountId: accountId || null, sourceId: sourceId || null, summary, metadata, createdAt: new Date().toISOString() };
    const [row] = await db.insert(fieldConfig).values({
      id: crypto.randomUUID(),
      fieldKey,
      fieldLabel: summary || actionType,
      fieldType: 'text',
      showInTable: false,
      showInDetail: false,
      isRequired: false,
      isCustom: false,
      dropdownOptions: JSON.stringify(payload),
      section: 'gamification_events',
      sortOrder: Date.now(),
      isActive: true,
      createdBy: userId,
      updatedAt: new Date(),
    }).returning();
    if (points !== 0) {
      await db.insert(notifications).values({
        id: crypto.randomUUID(),
        userId,
        title: points > 0 ? 'Points earned' : 'Points updated',
        message: `${summary || actionType}: ${points > 0 ? '+' : ''}${points} pts`,
        severity: points > 0 ? 'info' : 'warning',
        isRead: false,
        accountId: accountId || null,
        source: 'gamification',
        createdAt: new Date(),
      }).catch(() => undefined);
    }
    return row;
  };

  const maybeAwardMonthlyQbrCoverageBonus = async (userId: string, completedDate: Date, config: any) => {
    const monthStart = new Date(Date.UTC(completedDate.getUTCFullYear(), completedDate.getUTCMonth(), 1));
    const monthEnd = new Date(Date.UTC(completedDate.getUTCFullYear(), completedDate.getUTCMonth() + 1, 1));
    const monthKey = `${completedDate.getUTCFullYear()}_${String(completedDate.getUTCMonth() + 1).padStart(2, '0')}`;
    const assigned = await db.select({ accountId: accountAssignments.accountId }).from(accountAssignments).where(and(eq(accountAssignments.csmId, userId), eq(accountAssignments.isActive, true)));
    const assignedIds = assigned.map((x) => x.accountId);
    if (assignedIds.length === 0) return;
    const monthlyQbrs = await db.select().from(qbr).where(and(gte(qbr.scheduledDate, monthStart), inArray(qbr.accountId, assignedIds)));
    const completedAccountIds = new Set(monthlyQbrs.filter((row: any) => String(row.status || '').toLowerCase() === 'completed' && row.completedDate && new Date(row.completedDate) < monthEnd).map((row: any) => row.accountId));
    if (completedAccountIds.size !== assignedIds.length) return;
    await createGamificationEvent({
      fieldKey: `gamification_qbr_monthly_coverage_${userId}_${monthKey}`,
      userId,
      actionType: 'qbr_monthly_coverage_bonus',
      category: 'qbr',
      points: Number(config.qbrMonthlyCoverageBonus ?? 20),
      summary: '100% monthly QBR coverage achieved',
      metadata: { monthKey, assignedAccounts: assignedIds.length },
    });
  };

  const awardQbrCompletionPoints = async (qbrRow: any, userId: string) => {
    if (!qbrRow || String(qbrRow.status || '').toLowerCase() !== 'completed') return;
    const config = await readGamificationConfig();
    if (!config.enabled) return;
    const completedDate = qbrRow.completedDate ? new Date(qbrRow.completedDate) : new Date();
    const points = calculateQbrPoints(qbrRow.scheduledDate, completedDate, config);
    await createGamificationEvent({
      fieldKey: `gamification_qbr_completed_${qbrRow.id}`,
      userId: qbrRow.csmId || userId,
      actionType: 'qbr_completed',
      category: 'qbr',
      points,
      accountId: qbrRow.accountId,
      sourceId: qbrRow.id,
      summary: 'QBR completed',
      metadata: { scheduledDate: qbrRow.scheduledDate, completedDate, status: qbrRow.status },
    });
    await maybeAwardMonthlyQbrCoverageBonus(qbrRow.csmId || userId, completedDate, config);
  };

  const loadGamificationEvents = async (period = 'monthly') => {
    const rows = await db.select().from(fieldConfig).where(and(eq(fieldConfig.section, 'gamification_events'), eq(fieldConfig.isActive, true))).orderBy(desc(fieldConfig.updatedAt));
    const start = periodStartDate(period);
    return rows.map((row: any) => {
      try { return { id: row.id, ...JSON.parse(row.dropdownOptions || '{}') }; } catch { return null; }
    }).filter((event: any) => event?.userId && new Date(event.createdAt || 0) >= start);
  };

  app.get("/api/qbr", authenticate, async (req, res) => {
    try {
      const userId   = (req as any).user.id;
      const userRole = (req as any).user.role;
      let rows;
      if (userRole === 'admin') {
        rows = await db.select({
          id: qbr.id, accountId: qbr.accountId, accountName: accounts.name,
          csmId: qbr.csmId, csmName: users.name,
          scheduledDate: qbr.scheduledDate, completedDate: qbr.completedDate,
          status: qbr.status, outcome: qbr.outcome, risks: qbr.risks,
          nextSteps: qbr.nextSteps, healthBefore: qbr.healthBefore, healthAfter: qbr.healthAfter,
        })
        .from(qbr)
        .leftJoin(accounts, eq(qbr.accountId, accounts.id))
        .leftJoin(users, eq(qbr.csmId, users.id))
        .orderBy(desc(qbr.scheduledDate));
      } else {
        rows = await db.select({
          id: qbr.id, accountId: qbr.accountId, accountName: accounts.name,
          csmId: qbr.csmId, csmName: users.name,
          scheduledDate: qbr.scheduledDate, completedDate: qbr.completedDate,
          status: qbr.status, outcome: qbr.outcome, risks: qbr.risks,
          nextSteps: qbr.nextSteps, healthBefore: qbr.healthBefore, healthAfter: qbr.healthAfter,
        })
        .from(qbr)
        .leftJoin(accounts, eq(qbr.accountId, accounts.id))
        .leftJoin(users, eq(qbr.csmId, users.id))
        .where(eq(qbr.csmId, userId))
        .orderBy(desc(qbr.scheduledDate));
      }
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch QBRs" });
    }
  });

  app.post("/api/qbr", authenticate, async (req, res) => {
    const { accountId, scheduledDate, status, outcome, risks, nextSteps, healthBefore, healthAfter, completedDate } = req.body;
    try {
      const [row] = await db.insert(qbr).values({
        id: crypto.randomUUID(),
        accountId, csmId: (req as any).user.id,
        scheduledDate: new Date(scheduledDate),
        completedDate: completedDate ? new Date(completedDate) : null,
        status, outcome, risks, nextSteps, healthBefore, healthAfter,
      }).returning();
      if (status === 'Completed') {
        await recomputeAndPersistHealth(accountId, 'qbr_update', (req as any).user?.id);
        await awardQbrCompletionPoints(row, (req as any).user?.id);
      }
      res.json(row);
    } catch (err) {
      res.status(500).json({ error: "Failed to create QBR" });
    }
  });

  app.patch("/api/qbr/:id", authenticate, async (req, res) => {
    const { status, outcome, risks, nextSteps, healthBefore, healthAfter, completedDate, scheduledDate } = req.body;
    try {
      const [existingQbr] = await db.select().from(qbr).where(eq(qbr.id, req.params.id));
      if (!existingQbr) return res.status(404).json({ error: "QBR not found" });

      const [updatedQbr] = await db.update(qbr).set({
        status, outcome, risks, nextSteps, healthBefore, healthAfter,
        completedDate: completedDate ? new Date(completedDate) : null,
        scheduledDate: scheduledDate ? new Date(scheduledDate) : undefined,
      }).where(eq(qbr.id, req.params.id)).returning();

      if (status === 'Completed') {
        await recomputeAndPersistHealth(existingQbr.accountId, 'qbr_update', (req as any).user?.id);
        await awardQbrCompletionPoints(updatedQbr || existingQbr, (req as any).user?.id);
      }
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: "Failed to update QBR" });
    }
  });

  app.get("/api/goals", authenticate, async (req, res) => {
    try {
      const userId   = (req as any).user.id;
      const userRole = (req as any).user.role;
      let rows;
      if (userRole === 'admin') {
        rows = await db.select().from(goals).orderBy(desc(goals.dueDate));
      } else {
        rows = await db.select().from(goals)
          .where(or(eq(goals.ownerId, userId), eq(goals.isTeamGoal, true)))
          .orderBy(desc(goals.dueDate));
      }
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch goals" });
    }
  });

  app.post("/api/goals", authenticate, isAdmin, async (req, res) => {
    const { title, description, targetValue, unit, dueDate, ownerId, isTeamGoal } = req.body;
    try {
      const [row] = await db.insert(goals).values({
        id: crypto.randomUUID(),
        title, description,
        targetValue: String(targetValue),
        currentValue: "0",
        unit, dueDate: new Date(dueDate),
        ownerId: ownerId || null,
        isTeamGoal: isTeamGoal || false,
      }).returning();
      res.json(row);
    } catch (err) {
      res.status(500).json({ error: "Failed to create goal" });
    }
  });

  app.patch("/api/goals/:id", authenticate, async (req, res) => {
    const { currentValue } = req.body;
    try {
      await db.update(goals).set({ currentValue: String(currentValue) }).where(eq(goals.id, req.params.id));
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: "Failed to update goal" });
    }
  });

  app.get("/api/churn-records", authenticate, async (req, res) => {
    try {
      const userId   = (req as any).user.id;
      const userRole = (req as any).user.role;
      const records = userRole === 'admin'
        ? await db.select({
            id: accounts.id,
            accountId: accounts.id,
            accountName: accounts.name,
            csmId: accounts.csmId,
            csmName: users.name,
            churnDate: accounts.createdAt,
            arrLost: accounts.arr,
            mrrLost: accounts.mrr,
            notes: accounts.notes,
            lifecycleStage: accounts.lifecycleStage,
            status: accounts.status,
          }).from(accounts).leftJoin(users, eq(accounts.csmId, users.id)).orderBy(desc(accounts.createdAt))
        : await db.select({
            id: accounts.id,
            accountId: accounts.id,
            accountName: accounts.name,
            csmId: accounts.csmId,
            csmName: users.name,
            churnDate: accounts.createdAt,
            arrLost: accounts.arr,
            mrrLost: accounts.mrr,
            notes: accounts.notes,
            lifecycleStage: accounts.lifecycleStage,
            status: accounts.status,
          }).from(accounts).leftJoin(users, eq(accounts.csmId, users.id)).where(eq(accounts.csmId, userId)).orderBy(desc(accounts.createdAt));

      const rows = records
        .filter((r: any) => normalizeLifecycleStatus((r as any).lifecycleStage || r.status) === 'churned')
        .map((r: any) => ({
          id: r.id,
          accountId: r.accountId,
          accountName: r.accountName,
          csmId: r.csmId,
          csmName: r.csmName,
          churnDate: r.churnDate,
          reason: 'Status set to Churned',
          arrLost: String(r.arrLost || 0),
          mrrLost: String(r.mrrLost || 0),
          quarter: '',
          notes: r.notes || '',
        }));
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch churn records" });
    }
  });

  app.get("/api/churn", authenticate, async (req, res) => {
    try {
      const rows = await db.select({
        accountId: accounts.id,
        accountName: accounts.name,
        lifecycleStage: accounts.lifecycleStage,
        churnDate: accounts.churnDate,
        arr: accounts.arr,
        csmId: accounts.csmId,
        csmName: users.name,
      })
      .from(accounts)
      .leftJoin(users, eq(accounts.csmId, users.id))
      .where(eq(accounts.lifecycleStage, 'churned'))
      .orderBy(desc(accounts.churnDate));

      const offboarding = rows.length === 0 ? [] : await db.select({
        accountId: offboardingRecords.accountId,
      }).from(offboardingRecords).where(inArray(offboardingRecords.accountId, rows.map((r) => r.accountId)));
      const completed = new Set(offboarding.map((r) => r.accountId));
      res.json(rows.map((r) => ({ ...r, offboardingCompleted: completed.has(r.accountId) })));
    } catch {
      res.status(500).json({ error: "Failed to fetch churn accounts" });
    }
  });

  app.post("/api/offboarding", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const {
        accountId, churnDate, churnType, churnReason, goalAchieved,
        whatWorked, whatFailed, wouldReturn, rootCause, missedSignals,
        arrLost, expansionLost, contractValue, featureGaps, competitorName,
      } = req.body || {};
      if (!accountId || !churnReason || !rootCause || arrLost === undefined || arrLost === null) {
        return res.status(400).json({ error: "accountId, churn_reason, root_cause and arr_lost are required" });
      }
      const [account] = await db.select().from(accounts).where(eq(accounts.id, accountId)).limit(1);
      if (!account) return res.status(404).json({ error: "Account not found" });
      const stage = normalizeLifecycleStatus(account.lifecycleStage || account.status);
      if (stage !== 'churned') return res.status(400).json({ error: "Offboarding can only be completed for churned accounts" });

      const [row] = await db.insert(offboardingRecords).values({
        id: crypto.randomUUID(),
        accountId,
        churnDate: churnDate ? new Date(churnDate) : (account.churnDate ? new Date(account.churnDate) : new Date()),
        churnType: normalizeStatus(churnType || 'voluntary'),
        churnReason: normalizeStatus(churnReason),
        goalAchieved: normalizeStatus(goalAchieved || 'partial'),
        whatWorked: whatWorked || null,
        whatFailed: whatFailed || null,
        wouldReturn: Boolean(wouldReturn),
        rootCause: normalizeStatus(rootCause),
        missedSignals: missedSignals || null,
        arrLost: String(Number(arrLost || 0)),
        expansionLost: String(Number(expansionLost || 0)),
        contractValue: String(Number(contractValue || account.arr || 0)),
        featureGaps: featureGaps || null,
        competitorName: competitorName || null,
        createdBy: user?.id || null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }).returning();

      await db.update(accounts).set({
        lifecycleStage: 'closed',
        status: 'closed',
        closedAt: new Date(),
      }).where(eq(accounts.id, accountId));

      res.status(201).json(row);
    } catch (err) {
      console.error("Failed to complete offboarding", err);
      res.status(500).json({ error: "Failed to complete offboarding" });
    }
  });

  app.get("/api/offboarding", authenticate, async (_req, res) => {
    try {
      const rows = await db.select({
        id: offboardingRecords.id,
        accountId: offboardingRecords.accountId,
        accountName: accounts.name,
        churnReason: offboardingRecords.churnReason,
        rootCause: offboardingRecords.rootCause,
        arrLost: offboardingRecords.arrLost,
        createdAt: offboardingRecords.createdAt,
      }).from(offboardingRecords)
        .leftJoin(accounts, eq(offboardingRecords.accountId, accounts.id))
        .orderBy(desc(offboardingRecords.createdAt));
      res.json(rows);
    } catch {
      res.status(500).json({ error: "Failed to fetch offboarding records" });
    }
  });

  app.post("/api/churn-records", authenticate, isAdmin, async (req, res) => {
    const { accountId, reason, notes } = req.body;
    try {
      if (!accountId) return res.status(400).json({ error: "accountId is required" });
      const [existing] = await db.select().from(accounts).where(eq(accounts.id, accountId)).limit(1);
      if (!existing) return res.status(404).json({ error: "Account not found" });
      await db.update(accounts).set({
        lifecycleStage: 'churned',
        status: 'churned',
        churnDate: new Date(),
        notes: notes || reason || existing.notes,
      }).where(eq(accounts.id, accountId));
      await ensureChurnRecordForAccount({ ...existing, lifecycleStage: 'churned', status: 'churned', notes: notes || reason || existing.notes }, (req as any).user?.id, reason || 'Manually marked churned');
      res.json({ success: true, accountId });
    } catch (err) {
      res.status(500).json({ error: "Failed to create churn record" });
    }
  });

  app.get('/api/admin/gamification-config', authenticate, isAdmin, async (_req, res) => {
    try {
      res.json(await readGamificationConfig());
    } catch {
      res.status(500).json({ error: 'Failed to load gamification config' });
    }
  });

  app.patch('/api/admin/gamification-config', authenticate, isAdmin, async (req, res) => {
    try {
      const nextConfig = { ...DEFAULT_GAMIFICATION_CONFIG, ...(req.body || {}) };
      const [existing] = await db.select().from(fieldConfig).where(and(eq(fieldConfig.fieldKey, 'gamification_config'), eq(fieldConfig.section, 'gamification'))).limit(1);
      if (existing) {
        await db.update(fieldConfig).set({ dropdownOptions: JSON.stringify(nextConfig), updatedAt: new Date() }).where(eq(fieldConfig.id, existing.id));
      } else {
        await db.insert(fieldConfig).values({
          id: crypto.randomUUID(),
          fieldKey: 'gamification_config',
          fieldLabel: 'Gamification Settings',
          fieldType: 'text',
          showInTable: false,
          showInDetail: false,
          isRequired: false,
          isCustom: false,
          dropdownOptions: JSON.stringify(nextConfig),
          section: 'gamification',
          sortOrder: 0,
          isActive: true,
          createdBy: (req as any).user.id,
          updatedAt: new Date(),
        });
      }
      res.json(nextConfig);
    } catch (err) {
      res.status(500).json({ error: 'Failed to save gamification config' });
    }
  });

  app.get('/api/leaderboard', authenticate, async (req, res) => {
    try {
      const period = String(req.query.period || 'monthly');
      const allUsers = await db.select().from(users).where(eq(users.role, 'csm'));
      const allAssignments = await db.select().from(accountAssignments).where(eq(accountAssignments.isActive, true));
      const allAccounts = (await db.select().from(accounts)).filter((account) => !isArchivedAccount(account));
      const allQbrs = await db.select().from(qbr);
      const events = await loadGamificationEvents(period);
      const currencySettings = await readCurrencySettings();

      const leaderboard = allUsers.map((user) => {
        const userAssignments = allAssignments.filter((a) => a.csmId === user.id);
        const userAccountIds = userAssignments.map((a) => a.accountId);
        const userAccounts = allAccounts.filter((acc) => userAccountIds.includes(acc.id) && isDashboardPortfolioAccount(acc));
        const userQbrs = allQbrs.filter((item) => item.csmId === user.id && String(item.status || '').toLowerCase() === 'completed');
        const userEvents = events.filter((event: any) => event.userId === user.id);
        const pointsByCategory = (category: string) => userEvents.filter((event: any) => event.category === category).reduce((sum: number, event: any) => sum + Number(event.points || 0), 0);
        const qbrPoints = pointsByCategory('qbr');
        const healthPoints = pointsByCategory('health');
        const ticketPoints = pointsByCategory('ticket');
        const churnPoints = pointsByCategory('churn');
        const totalPoints = userEvents.reduce((sum: number, event: any) => sum + Number(event.points || 0), 0);
        const avgHealth = userAccounts.length > 0 ? Math.round(userAccounts.reduce((sum, acc) => sum + (acc.health || 0), 0) / userAccounts.length) : 0;
        const totalArr = userAccounts.reduce((sum, acc) => sum + Number(acc.arr || 0), 0);
        const churnCount = allAccounts.filter((acc) => userAccountIds.includes(acc.id) && isChurnedAccount(acc)).length;
        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          accountCount: userAccounts.length,
          accounts: userAccounts.length,
          totalArr: formatCurrencyCompact(totalArr, currencySettings.currencyCode),
          arr: formatCurrencyCompact(totalArr, currencySettings.currencyCode),
          avgHealth,
          qbrCompleted: userQbrs.length,
          qbrsCompleted: userQbrs.length,
          churnCount,
          totalPoints,
          points: totalPoints,
          score: totalPoints,
          qbrPoints,
          healthPoints,
          ticketPoints,
          churnPoints,
          recentEvents: userEvents.slice(0, 5),
        };
      }).sort((a, b) => b.totalPoints - a.totalPoints).map((row, index) => ({ ...row, rank: index + 1 }));

      res.json(leaderboard);
    } catch (err) {
      console.error('Failed to fetch leaderboard:', err);
      res.status(500).json({ error: 'Failed to fetch leaderboard' });
    }
  });

  app.get('/api/gamification/me', authenticate, async (req, res) => {
    try {
      const period = String(req.query.period || 'monthly');
      const leaderboardRes: any[] = [];
      const events = await loadGamificationEvents(period);
      const userId = (req as any).user.id;
      const userEvents = events.filter((event: any) => event.userId === userId);
      const totalPoints = userEvents.reduce((sum: number, event: any) => sum + Number(event.points || 0), 0);
      res.json({
        userId,
        totalPoints,
        qbrPoints: userEvents.filter((e: any) => e.category === 'qbr').reduce((s: number, e: any) => s + Number(e.points || 0), 0),
        healthPoints: userEvents.filter((e: any) => e.category === 'health').reduce((s: number, e: any) => s + Number(e.points || 0), 0),
        ticketPoints: userEvents.filter((e: any) => e.category === 'ticket').reduce((s: number, e: any) => s + Number(e.points || 0), 0),
        recentEvents: userEvents.slice(0, 10),
        leaderboard: leaderboardRes,
      });
    } catch {
      res.status(500).json({ error: 'Failed to fetch gamification profile' });
    }
  });

  // ── Vite / Static ────────────────────────────────────────────
  const isRenderRuntime =
    process.env.RENDER === 'true' ||
    Boolean(process.env.RENDER_SERVICE_ID) ||
    process.cwd().includes('/opt/render/project');
  const isDev = process.env.NODE_ENV === 'development' && !isRenderRuntime;
  const distPath = path.join(process.cwd(), 'dist');
  const hasBuiltClient = fs.existsSync(path.join(distPath, 'index.html'));

  if (!isDev) {
    if (!hasBuiltClient) {
      console.error("Production runtime detected but dist/index.html is missing. Run `npm run build` before starting the server.");
      app.get('*', (_req, res) => {
        res.status(500).send('Server misconfigured: build artifacts are missing.');
      });
    } else {
      app.use(express.static(path.join(process.cwd(), 'dist')));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(process.cwd(), 'dist', 'index.html'));
      });
    }
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`Server running on http://${HOST}:${PORT}`);
  });

  // Improve resilience on platforms with intermittent connection resets/timeouts.
  server.keepAliveTimeout = 120_000;
  server.headersTimeout = 125_000;
}

startServer();
