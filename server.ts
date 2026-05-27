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
  offboardingRecords, settings } from './src/db/schema';
import { eq, desc, and, gte, or, inArray, ilike } from "drizzle-orm";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { recalculateHealthScores } from "./src/services/healthService";

const JWT_SECRET = process.env.NEXTAUTH_SECRET || "super-secret-key";
const HOST = process.env.HOST || "0.0.0.0";

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 10000;

  app.use(express.json());
  app.use(cookieParser());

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
    if (['live', 'active', 'phase 1 live', 'phase 2 live'].includes(v)) return 'live';
    if (['churned', 'churn'].includes(v)) return 'churned';
    if (['closed', 'offboarded', 'offboarded_closed'].includes(v)) return 'closed';
    return v || 'onboarding';
  };
  const ALLOWED_ACCOUNT_STATUSES = ['onboarding', 'live', 'churned', 'closed'];
  const ALLOWED_ONBOARDING_STAGES = ['kickoff pending', 'kickoff completed', 'onboarding in progress', 'phase 1 live', 'phase 2 live'];
  const ALLOWED_RISK_STATUSES = ['healthy', 'at risk', 'critical'];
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
  const isValidAccountStatus = (status: any) => ALLOWED_ACCOUNT_STATUSES.includes(normalizeStatus(status));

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

  function authenticatePortal(req: any, res: any, next: any) {
    const token = req.cookies.portal_session;
    if (!token) return res.status(401).json({ error: "Unauthorized" });
    try {
      const decoded: any = jwt.verify(token, JWT_SECRET);
      if (decoded?.type !== 'portal') return res.status(401).json({ error: "Unauthorized" });
      req.portalUser = decoded;
      next();
    } catch {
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
      const links = await db.select().from(portalQuickLinks).where(eq(portalQuickLinks.isActive, true));
      const faqRows = await db.select().from(fieldConfig).where(and(eq(fieldConfig.section, 'knowledge_base'), eq(fieldConfig.isActive, true))).orderBy(fieldConfig.sortOrder);
      const feedbackRows = await db.select({ createdAt: customerFeedback.createdAt, customData: customerFeedback.customData })
        .from(customerFeedback)
        .where(eq(customerFeedback.accountId, portalUser.accountId))
        .orderBy(desc(customerFeedback.createdAt));
      const now = new Date();
      const quarterStart = new Date(Date.UTC(now.getUTCFullYear(), Math.floor(now.getUTCMonth() / 3) * 3, 1));
      const quarterlyFeedbackSubmitted = feedbackRows.some((f: any) => {
        const created = f.createdAt ? new Date(f.createdAt) : null;
        if (!created || created < quarterStart) return false;
        const meta = String(f.customData || '').toLowerCase();
        return meta.includes('portal_ticket') || meta.includes('portal_quarterly');
      });
      const faqs = faqRows.map((r: any) => ({
        id: r.id,
        question: r.fieldLabel,
        answer: String(r.dropdownOptions || ''),
        showInPortalHelp: String(r.fieldType || '').toLowerCase() === 'true',
      })).filter((x: any) => x.showInPortalHelp);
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
        quickLinks: links,
        faqs,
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
      const { title, description, ticketType, priority, attachmentUrl, tags } = req.body || {};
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
        tags: tags || '',
        createdAt: new Date(),
        updatedAt: new Date(),
      }).returning();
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
      const { ticketId, feedback, csat, nps, source } = req.body || {};
      const [row] = await db.insert(customerFeedback).values({
        id: crypto.randomUUID(),
        accountId: portalUser.accountId,
        csat: csat !== undefined ? Number(csat) : null,
        nps: nps !== undefined ? Number(nps) : null,
        feedback: String(feedback || '').trim() || null,
        submittedBy: null,
        customData: JSON.stringify({ source: source || 'portal_ticket', ticketId: ticketId || null }),
        createdAt: new Date(),
      }).returning();
      res.status(201).json(row);
    } catch {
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

      const accountRows = user.role === 'admin'
        ? await db.select({ id: accounts.id, name: accounts.name }).from(accounts).orderBy(accounts.name)
        : await db.select({ id: accounts.id, name: accounts.name }).from(accounts).where(inArray(accounts.id, scopedAccountIds)).orderBy(accounts.name);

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

      res.json({
        accounts: accountRows,
        portalUsers: portalRows.filter(u => u.isActive),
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

      const [portalUser] = await db.select({ id: portalUsers.id, accountId: portalUsers.accountId })
        .from(portalUsers)
        .where(eq(portalUsers.id, portalUserId))
        .limit(1);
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
      const links = await db.select().from(portalQuickLinks).where(eq(portalQuickLinks.isActive, true));
      const faqRows = await db.select().from(fieldConfig).where(and(eq(fieldConfig.section, 'knowledge_base'), eq(fieldConfig.isActive, true))).orderBy(fieldConfig.sortOrder);
      const feedbackRows = await db.select({ createdAt: customerFeedback.createdAt, customData: customerFeedback.customData })
        .from(customerFeedback)
        .where(eq(customerFeedback.accountId, portalUser.accountId))
        .orderBy(desc(customerFeedback.createdAt));
      const now = new Date();
      const quarterStart = new Date(Date.UTC(now.getUTCFullYear(), Math.floor(now.getUTCMonth() / 3) * 3, 1));
      const quarterlyFeedbackSubmitted = feedbackRows.some((f: any) => {
        const created = f.createdAt ? new Date(f.createdAt) : null;
        if (!created || created < quarterStart) return false;
        const meta = String(f.customData || '').toLowerCase();
        return meta.includes('portal_ticket') || meta.includes('portal_quarterly');
      });
      const faqs = faqRows.map((r: any) => ({
        id: r.id,
        question: r.fieldLabel,
        answer: String(r.dropdownOptions || ''),
        showInPortalHelp: String(r.fieldType || '').toLowerCase() === 'true',
      })).filter((x: any) => x.showInPortalHelp);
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
        quickLinks: links,
        faqs,
        quarterlyFeedbackDue: !quarterlyFeedbackSubmitted,
      });
    } catch (err) {
      res.status(500).json({ error: "Failed to load portal data" });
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
      const { title, description, ticketType, priority, attachmentUrl, tags } = req.body || {};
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
        tags: tags || '',
        createdAt: new Date(),
        updatedAt: new Date(),
      }).returning();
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

  // ✅ UPDATED: Secondary CSM can also log interactions
  app.post("/api/accounts/:id/interactions", authenticate, async (req, res) => {
    const { type, date, summary, nextAction, nextActionDate, createTask, taskAssignedTo } = req.body;
    if (!type || !date || !summary)
      return res.status(400).json({ error: "type, date and summary are required" });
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
      let query;
      if (user.role === 'admin') {
        query = db.select({
          id: accounts.id, name: accounts.name, lifecycleStage: accounts.lifecycleStage, status: accounts.status, onboardingStage: accounts.onboardingStage, riskStatus: accounts.riskStatus,
          tier: accounts.tier, expansionStatus: accounts.expansionStatus, expansionType: accounts.expansionType, health: accounts.health, arr: accounts.arr,
          mrr: accounts.mrr, employees: accounts.employees, location: accounts.location, billingCycle: accounts.billingCycle,
          modulesPurchased: accounts.modulesPurchased, renewalDate: accounts.renewalDate,
          renewalStage: accounts.renewalStage, renewalProbability: accounts.renewalProbability, forecastArr: accounts.forecastArr,
          csmId: accounts.csmId, csmName: users.name, churnRisk: accounts.churnRisk,
          notes: accounts.notes, customData: accounts.customData, createdAt: accounts.createdAt,
        })
        .from(accounts)
        .leftJoin(users, eq(accounts.csmId, users.id))
        .orderBy(desc(accounts.createdAt));
      } else {
        // ✅ Returns csmRole so frontend can filter My Accounts vs All Assigned
        query = db.select({
          id: accounts.id, name: accounts.name, lifecycleStage: accounts.lifecycleStage, status: accounts.status, onboardingStage: accounts.onboardingStage, riskStatus: accounts.riskStatus,
          tier: accounts.tier, expansionStatus: accounts.expansionStatus, expansionType: accounts.expansionType, health: accounts.health, arr: accounts.arr,
          mrr: accounts.mrr, employees: accounts.employees, location: accounts.location, billingCycle: accounts.billingCycle,
          modulesPurchased: accounts.modulesPurchased, renewalDate: accounts.renewalDate,
          renewalStage: accounts.renewalStage, renewalProbability: accounts.renewalProbability, forecastArr: accounts.forecastArr,
          csmId: accounts.csmId, csmName: users.name, churnRisk: accounts.churnRisk,
          notes: accounts.notes, customData: accounts.customData, createdAt: accounts.createdAt,
          csmRole: accountAssignments.roleType,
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
      const results = await query;
      const { tier, status, renewWithinDays, healthLt } = req.query as Record<string, string | undefined>;
      const now = new Date();
      const filtered = results.filter((acc: any) => {
        if (tier && acc.tier !== tier) return false;
        if (status && normalizeLifecycleStatus(acc.lifecycleStage || acc.status) !== normalizeLifecycleStatus(status)) return false;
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
        onboardingStage: normalizeStatus(acc.onboardingStage || (normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
        riskStatus: normalizeStatus(acc.riskStatus || (normalizeStatus(acc.lifecycleStage || acc.status) === 'at risk' ? 'at risk' : normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'churned' ? 'critical' : 'healthy')),
        tier: normalizeAccountTier(acc.tier),
        expansionStatus: normalizeStatus(acc.expansionStatus || 'no opportunity'),
        expansionType: acc.expansionType ? normalizeStatus(acc.expansionType) : '',
      }));
      res.json(standardized);
    } catch (err) {
      console.error("Error fetching comments:", err);
      res.status(500).json({ error: "Failed to fetch comments" });
    }
  });

  app.post("/api/accounts", authenticate, isAdmin, async (req, res) => {
    const data = { ...req.body };
    data.tier = normalizeAccountTier(data.tier);
    data.lifecycleStage = normalizeLifecycleStatus(data.lifecycleStage || data.status || "onboarding");
    data.status = data.lifecycleStage;
    data.onboardingStage = normalizeStatus(data.onboardingStage || "kickoff pending");
    data.riskStatus = normalizeStatus(data.riskStatus || (data.lifecycleStage === "churned" ? "critical" : "healthy"));
    data.expansionStatus = normalizeStatus(data.expansionStatus || "no opportunity");
    data.expansionType = data.expansionType ? normalizeStatus(data.expansionType) : null;
    data.billingCycle = normalizeBillingCycle(data.billingCycle);

    if (!isValidAccountStatus(data.lifecycleStage)) {
      return res.status(400).json({ error: `Invalid lifecycleStage. Allowed: ${ALLOWED_ACCOUNT_STATUSES.join(", ")}` });
    }
    if (!ALLOWED_ONBOARDING_STAGES.includes(data.onboardingStage)) {
      return res.status(400).json({ error: `Invalid onboardingStage. Allowed: ${ALLOWED_ONBOARDING_STAGES.join(", ")}` });
    }
    if (!ALLOWED_RISK_STATUSES.includes(data.riskStatus)) {
      return res.status(400).json({ error: `Invalid riskStatus. Allowed: ${ALLOWED_RISK_STATUSES.join(", ")}` });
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
      const [newAccount] = await db
        .insert(accounts)
        .values({
          id: crypto.randomUUID(),
          ...data,
          createdAt: new Date(),
        })
        .returning();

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

  app.patch("/api/support-tickets/:ticketId/comments/:commentId", authenticate, async (req, res) => {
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
        "Organization Name", "Status", "Category", "ARR", "MRR",
        "Location", "Total Employees", "Billing Cycle",
        "Contract Signed Date", "Payment Received Date",
        "Subscription Started On", "Anticipated Go Live Date",
        "Subscription Renewal On", "Agreement Doc URL", "PH Sales Contact",
        "Modules Purchased", "Modules Not Adopted", "Modules Not Adopted Reason", "Notes",
        "Primary CSM Email", "Secondary CSM Email", "Payroll CSM Email",
        "Decision Maker Name", "Decision Maker Email", "Decision Maker Phone", "Decision Maker Designation",
        "Champion Name", "Champion Email", "Champion Phone", "Champion Designation",
        "Billing Contact Name", "Billing Contact Email", "Billing Contact Phone", "Billing Contact Designation",
        "Technical Admin Name", "Technical Admin Email", "Technical Admin Phone", "Technical Admin Designation",
        ...customFields.map((f) => `Custom: ${f.fieldLabel}`),
      ];
      const sampleRow = [
        "", "Acme Corp", "active", "Gold", "120000", "10000",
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
      const csvContent = [headers.join(','), sampleRow.join(',')].join('\n');
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename=accounts_template.csv');
      res.send(csvContent);
    } catch (err) {
      console.error("Error updating comment:", err);
      res.status(500).json({ error: "Failed to update comment" });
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

      const parsed = new Date(raw);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error(`Invalid date in "${fieldLabel}": "${raw}"`);
      }
      return parsed;
    };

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

      res.json({
        accounts: accountRows,
        portalUsers: portalRows.filter(u => u.isActive),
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

          const customData: Record<string, any> = {};
          for (const f of customFields) {
            const column = `Custom: ${f.fieldLabel}`;
            const raw = row[column];
            if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
              customData[f.fieldKey] = raw;
            }
          }

          const normalizedLifecycle = normalizeLifecycleStatus(row['Status'] || 'onboarding');
          const legacyStatus = normalizeStatus(row['Status'] || '');
          const accountData: any = {
            name:                    orgName,
            lifecycleStage:          normalizedLifecycle,
            status:                  normalizedLifecycle,
            onboardingStage:         normalizeStatus(row['Onboarding Stage'] || (normalizedLifecycle === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
            riskStatus:              legacyStatus === 'at risk' ? 'at risk' : (normalizedLifecycle === 'churned' ? 'critical' : 'healthy'),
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
            throw new Error(`Invalid status value "${row['Status']}"`);
          }
          if (accountData.billingCycle && !ALLOWED_BILLING_CYCLES.includes(accountData.billingCycle)) throw new Error(`Invalid billing cycle "${row['Billing Cycle']}"`);
          if (!ALLOWED_ONBOARDING_STAGES.includes(accountData.onboardingStage)) throw new Error(`Invalid onboarding stage "${row['Onboarding Stage']}"`);
          if (!ALLOWED_RISK_STATUSES.includes(accountData.riskStatus)) throw new Error(`Invalid risk status "${accountData.riskStatus}"`);
          if (!ALLOWED_EXPANSION_STATUSES.includes(accountData.expansionStatus)) throw new Error(`Invalid expansion status "${row['Expansion Status']}"`);
          if (accountData.expansionType && !ALLOWED_EXPANSION_TYPES.includes(accountData.expansionType)) throw new Error(`Invalid expansion type "${row['Expansion Type']}"`);

      const [portalUser] = await db.select({ id: portalUsers.id, accountId: portalUsers.accountId })
        .from(portalUsers)
        .where(eq(portalUsers.id, portalUserId))
        .limit(1);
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

          if (existingId) {
            if (!isValidUuid(String(existingId))) {
              throw new Error(`Invalid ID (Optional for update) UUID: "${existingId}"`);
            }
            await db.update(accounts).set(accountData).where(eq(accounts.id, existingId));
            accountId = existingId;
            results.updated++;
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
      let query;
      if (user.role === 'admin') {
        query = db.select({
          id: accounts.id, name: accounts.name, lifecycleStage: accounts.lifecycleStage, status: accounts.status, onboardingStage: accounts.onboardingStage, riskStatus: accounts.riskStatus,
          tier: accounts.tier, expansionStatus: accounts.expansionStatus, expansionType: accounts.expansionType, health: accounts.health, arr: accounts.arr,
          mrr: accounts.mrr, employees: accounts.employees, location: accounts.location, billingCycle: accounts.billingCycle,
          modulesPurchased: accounts.modulesPurchased, renewalDate: accounts.renewalDate,
          renewalStage: accounts.renewalStage, renewalProbability: accounts.renewalProbability, forecastArr: accounts.forecastArr,
          csmId: accounts.csmId, csmName: users.name, churnRisk: accounts.churnRisk,
          notes: accounts.notes, customData: accounts.customData, createdAt: accounts.createdAt,
        })
        .from(accounts)
        .leftJoin(users, eq(accounts.csmId, users.id))
        .orderBy(desc(accounts.createdAt));
      } else {
        // ✅ Returns csmRole so frontend can filter My Accounts vs All Assigned
        query = db.select({
          id: accounts.id, name: accounts.name, lifecycleStage: accounts.lifecycleStage, status: accounts.status, onboardingStage: accounts.onboardingStage, riskStatus: accounts.riskStatus,
          tier: accounts.tier, expansionStatus: accounts.expansionStatus, expansionType: accounts.expansionType, health: accounts.health, arr: accounts.arr,
          mrr: accounts.mrr, employees: accounts.employees, location: accounts.location, billingCycle: accounts.billingCycle,
          modulesPurchased: accounts.modulesPurchased, renewalDate: accounts.renewalDate,
          renewalStage: accounts.renewalStage, renewalProbability: accounts.renewalProbability, forecastArr: accounts.forecastArr,
          csmId: accounts.csmId, csmName: users.name, churnRisk: accounts.churnRisk,
          notes: accounts.notes, customData: accounts.customData, createdAt: accounts.createdAt,
          csmRole: accountAssignments.roleType,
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
      const results = await query;
      const { tier, status, renewWithinDays, healthLt } = req.query as Record<string, string | undefined>;
      const now = new Date();
      const filtered = results.filter((acc: any) => {
        if (tier && acc.tier !== tier) return false;
        if (status && normalizeLifecycleStatus(acc.lifecycleStage || acc.status) !== normalizeLifecycleStatus(status)) return false;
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
        onboardingStage: normalizeStatus(acc.onboardingStage || (normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
        riskStatus: normalizeStatus(acc.riskStatus || (normalizeStatus(acc.lifecycleStage || acc.status) === 'at risk' ? 'at risk' : normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'churned' ? 'critical' : 'healthy')),
        tier: normalizeAccountTier(acc.tier),
        expansionStatus: normalizeStatus(acc.expansionStatus || 'no opportunity'),
        expansionType: acc.expansionType ? normalizeStatus(acc.expansionType) : '',
      }));
      res.json(standardized);
    } catch (err) {
      console.error("Error fetching comments:", err);
      res.status(500).json({ error: "Failed to fetch comments" });
    }
  });

  app.post("/api/accounts", authenticate, isAdmin, async (req, res) => {
    const data = { ...req.body };
    data.tier = normalizeAccountTier(data.tier);
    data.lifecycleStage = normalizeLifecycleStatus(data.lifecycleStage || data.status || "onboarding");
    data.status = data.lifecycleStage;
    data.onboardingStage = normalizeStatus(data.onboardingStage || "kickoff pending");
    data.riskStatus = normalizeStatus(data.riskStatus || (data.lifecycleStage === "churned" ? "critical" : "healthy"));
    data.expansionStatus = normalizeStatus(data.expansionStatus || "no opportunity");
    data.expansionType = data.expansionType ? normalizeStatus(data.expansionType) : null;
    data.billingCycle = normalizeBillingCycle(data.billingCycle);

    if (!isValidAccountStatus(data.lifecycleStage)) return res.status(400).json({ error: `Invalid lifecycleStage. Allowed: ${ALLOWED_ACCOUNT_STATUSES.join(", ")}` });
    if (!ALLOWED_ONBOARDING_STAGES.includes(data.onboardingStage)) return res.status(400).json({ error: `Invalid onboardingStage. Allowed: ${ALLOWED_ONBOARDING_STAGES.join(", ")}` });
    if (!ALLOWED_RISK_STATUSES.includes(data.riskStatus)) return res.status(400).json({ error: `Invalid riskStatus. Allowed: ${ALLOWED_RISK_STATUSES.join(", ")}` });
    if (!ALLOWED_EXPANSION_STATUSES.includes(data.expansionStatus)) return res.status(400).json({ error: `Invalid expansionStatus. Allowed: ${ALLOWED_EXPANSION_STATUSES.join(", ")}` });
    if (data.expansionType && !ALLOWED_EXPANSION_TYPES.includes(data.expansionType)) return res.status(400).json({ error: `Invalid expansionType. Allowed: ${ALLOWED_EXPANSION_TYPES.join(", ")}` });
    if (data.billingCycle && !ALLOWED_BILLING_CYCLES.includes(data.billingCycle)) return res.status(400).json({ error: `Invalid billingCycle. Allowed: ${ALLOWED_BILLING_CYCLES.join(", ")}` });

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

  app.patch("/api/support-tickets/:ticketId/comments/:commentId", authenticate, async (req, res) => {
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
        "Organization Name", "Status", "Category", "ARR", "MRR",
        "Location", "Total Employees", "Billing Cycle",
        "Contract Signed Date", "Payment Received Date",
        "Subscription Started On", "Anticipated Go Live Date",
        "Subscription Renewal On", "Agreement Doc URL", "PH Sales Contact",
        "Modules Purchased", "Modules Not Adopted", "Modules Not Adopted Reason", "Notes",
        "Primary CSM Email", "Secondary CSM Email", "Payroll CSM Email",
        "Decision Maker Name", "Decision Maker Email", "Decision Maker Phone", "Decision Maker Designation",
        "Champion Name", "Champion Email", "Champion Phone", "Champion Designation",
        "Billing Contact Name", "Billing Contact Email", "Billing Contact Phone", "Billing Contact Designation",
        "Technical Admin Name", "Technical Admin Email", "Technical Admin Phone", "Technical Admin Designation",
        ...customFields.map((f) => `Custom: ${f.fieldLabel}`),
      ];
      const sampleRow = [
        "", "Acme Corp", "active", "Gold", "120000", "10000",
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
      const csvContent = [headers.join(','), sampleRow.join(',')].join('\n');
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename=accounts_template.csv');
      res.send(csvContent);
    } catch (err) {
      console.error("Error updating comment:", err);
      res.status(500).json({ error: "Failed to update comment" });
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

      const parsed = new Date(raw);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error(`Invalid date in "${fieldLabel}": "${raw}"`);
      }
      return parsed;
    };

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

      res.json({
        accounts: accountRows,
        portalUsers: portalRows.filter(u => u.isActive),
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

          const customData: Record<string, any> = {};
          for (const f of customFields) {
            const column = `Custom: ${f.fieldLabel}`;
            const raw = row[column];
            if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
              customData[f.fieldKey] = raw;
            }
          }

          const normalizedLifecycle = normalizeLifecycleStatus(row['Status'] || 'onboarding');
          const legacyStatus = normalizeStatus(row['Status'] || '');
          const accountData: any = {
            name:                    orgName,
            lifecycleStage:          normalizedLifecycle,
            status:                  normalizedLifecycle,
            onboardingStage:         normalizeStatus(row['Onboarding Stage'] || (normalizedLifecycle === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
            riskStatus:              legacyStatus === 'at risk' ? 'at risk' : (normalizedLifecycle === 'churned' ? 'critical' : 'healthy'),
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
            throw new Error(`Invalid status value "${row['Status']}"`);
          }
          if (accountData.billingCycle && !ALLOWED_BILLING_CYCLES.includes(accountData.billingCycle)) throw new Error(`Invalid billing cycle "${row['Billing Cycle']}"`);
          if (!ALLOWED_ONBOARDING_STAGES.includes(accountData.onboardingStage)) throw new Error(`Invalid onboarding stage "${row['Onboarding Stage']}"`);
          if (!ALLOWED_RISK_STATUSES.includes(accountData.riskStatus)) throw new Error(`Invalid risk status "${accountData.riskStatus}"`);
          if (!ALLOWED_EXPANSION_STATUSES.includes(accountData.expansionStatus)) throw new Error(`Invalid expansion status "${row['Expansion Status']}"`);
          if (accountData.expansionType && !ALLOWED_EXPANSION_TYPES.includes(accountData.expansionType)) throw new Error(`Invalid expansion type "${row['Expansion Type']}"`);

      const [portalUser] = await db.select({ id: portalUsers.id, accountId: portalUsers.accountId })
        .from(portalUsers)
        .where(eq(portalUsers.id, portalUserId))
        .limit(1);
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

          if (existingId) {
            if (!isValidUuid(String(existingId))) {
              throw new Error(`Invalid ID (Optional for update) UUID: "${existingId}"`);
            }
            await db.update(accounts).set(accountData).where(eq(accounts.id, existingId));
            accountId = existingId;
            results.updated++;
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
      let query;
      if (user.role === 'admin') {
        query = db.select({
          id: accounts.id, name: accounts.name, lifecycleStage: accounts.lifecycleStage, status: accounts.status, onboardingStage: accounts.onboardingStage, riskStatus: accounts.riskStatus,
          tier: accounts.tier, expansionStatus: accounts.expansionStatus, expansionType: accounts.expansionType, health: accounts.health, arr: accounts.arr,
          mrr: accounts.mrr, employees: accounts.employees, location: accounts.location, billingCycle: accounts.billingCycle,
          modulesPurchased: accounts.modulesPurchased, renewalDate: accounts.renewalDate,
          renewalStage: accounts.renewalStage, renewalProbability: accounts.renewalProbability, forecastArr: accounts.forecastArr,
          csmId: accounts.csmId, csmName: users.name, churnRisk: accounts.churnRisk,
          notes: accounts.notes, customData: accounts.customData, createdAt: accounts.createdAt,
        })
        .from(accounts)
        .leftJoin(users, eq(accounts.csmId, users.id))
        .orderBy(desc(accounts.createdAt));
      } else {
        // ✅ Returns csmRole so frontend can filter My Accounts vs All Assigned
        query = db.select({
          id: accounts.id, name: accounts.name, lifecycleStage: accounts.lifecycleStage, status: accounts.status, onboardingStage: accounts.onboardingStage, riskStatus: accounts.riskStatus,
          tier: accounts.tier, expansionStatus: accounts.expansionStatus, expansionType: accounts.expansionType, health: accounts.health, arr: accounts.arr,
          mrr: accounts.mrr, employees: accounts.employees, location: accounts.location, billingCycle: accounts.billingCycle,
          modulesPurchased: accounts.modulesPurchased, renewalDate: accounts.renewalDate,
          renewalStage: accounts.renewalStage, renewalProbability: accounts.renewalProbability, forecastArr: accounts.forecastArr,
          csmId: accounts.csmId, csmName: users.name, churnRisk: accounts.churnRisk,
          notes: accounts.notes, customData: accounts.customData, createdAt: accounts.createdAt,
          csmRole: accountAssignments.roleType,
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
      const results = await query;
      const { tier, status, renewWithinDays, healthLt } = req.query as Record<string, string | undefined>;
      const now = new Date();
      const filtered = results.filter((acc: any) => {
        if (tier && acc.tier !== tier) return false;
        if (status && normalizeLifecycleStatus(acc.lifecycleStage || acc.status) !== normalizeLifecycleStatus(status)) return false;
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
        onboardingStage: normalizeStatus(acc.onboardingStage || (normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
        riskStatus: normalizeStatus(acc.riskStatus || (normalizeStatus(acc.lifecycleStage || acc.status) === 'at risk' ? 'at risk' : normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'churned' ? 'critical' : 'healthy')),
        tier: normalizeAccountTier(acc.tier),
        expansionStatus: normalizeStatus(acc.expansionStatus || 'no opportunity'),
        expansionType: acc.expansionType ? normalizeStatus(acc.expansionType) : '',
      }));
      res.json(standardized);
    } catch (err) {
      console.error("Error fetching comments:", err);
      res.status(500).json({ error: "Failed to fetch comments" });
    }
  });

  app.post("/api/accounts", authenticate, isAdmin, async (req, res) => {
    const data = { ...req.body };
    data.tier = normalizeAccountTier(data.tier);
    data.lifecycleStage = normalizeLifecycleStatus(data.lifecycleStage || data.status || "onboarding");
    data.status = data.lifecycleStage;
    data.onboardingStage = normalizeStatus(data.onboardingStage || "kickoff pending");
    data.riskStatus = normalizeStatus(data.riskStatus || (data.lifecycleStage === "churned" ? "critical" : "healthy"));
    data.expansionStatus = normalizeStatus(data.expansionStatus || "no opportunity");
    data.expansionType = data.expansionType ? normalizeStatus(data.expansionType) : null;
    data.billingCycle = normalizeBillingCycle(data.billingCycle);

    if (!isValidAccountStatus(data.lifecycleStage)) return res.status(400).json({ error: `Invalid lifecycleStage. Allowed: ${ALLOWED_ACCOUNT_STATUSES.join(", ")}` });
    if (!ALLOWED_ONBOARDING_STAGES.includes(data.onboardingStage)) return res.status(400).json({ error: `Invalid onboardingStage. Allowed: ${ALLOWED_ONBOARDING_STAGES.join(", ")}` });
    if (!ALLOWED_RISK_STATUSES.includes(data.riskStatus)) return res.status(400).json({ error: `Invalid riskStatus. Allowed: ${ALLOWED_RISK_STATUSES.join(", ")}` });
    if (!ALLOWED_EXPANSION_STATUSES.includes(data.expansionStatus)) return res.status(400).json({ error: `Invalid expansionStatus. Allowed: ${ALLOWED_EXPANSION_STATUSES.join(", ")}` });
    if (data.expansionType && !ALLOWED_EXPANSION_TYPES.includes(data.expansionType)) return res.status(400).json({ error: `Invalid expansionType. Allowed: ${ALLOWED_EXPANSION_TYPES.join(", ")}` });
    if (data.billingCycle && !ALLOWED_BILLING_CYCLES.includes(data.billingCycle)) return res.status(400).json({ error: `Invalid billingCycle. Allowed: ${ALLOWED_BILLING_CYCLES.join(", ")}` });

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

  app.patch("/api/support-tickets/:ticketId/comments/:commentId", authenticate, async (req, res) => {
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
        "Organization Name", "Status", "Category", "ARR", "MRR",
        "Location", "Total Employees", "Billing Cycle",
        "Contract Signed Date", "Payment Received Date",
        "Subscription Started On", "Anticipated Go Live Date",
        "Subscription Renewal On", "Agreement Doc URL", "PH Sales Contact",
        "Modules Purchased", "Modules Not Adopted", "Modules Not Adopted Reason", "Notes",
        "Primary CSM Email", "Secondary CSM Email", "Payroll CSM Email",
        "Decision Maker Name", "Decision Maker Email", "Decision Maker Phone", "Decision Maker Designation",
        "Champion Name", "Champion Email", "Champion Phone", "Champion Designation",
        "Billing Contact Name", "Billing Contact Email", "Billing Contact Phone", "Billing Contact Designation",
        "Technical Admin Name", "Technical Admin Email", "Technical Admin Phone", "Technical Admin Designation",
        ...customFields.map((f) => `Custom: ${f.fieldLabel}`),
      ];
      const sampleRow = [
        "", "Acme Corp", "active", "Gold", "120000", "10000",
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
      const csvContent = [headers.join(','), sampleRow.join(',')].join('\n');
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename=accounts_template.csv');
      res.send(csvContent);
    } catch (err) {
      console.error("Error updating comment:", err);
      res.status(500).json({ error: "Failed to update comment" });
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

      const parsed = new Date(raw);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error(`Invalid date in "${fieldLabel}": "${raw}"`);
      }
      return parsed;
    };

      res.json({
        accounts: accountRows,
        portalUsers: portalRows.filter(u => u.isActive),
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

          const customData: Record<string, any> = {};
          for (const f of customFields) {
            const column = `Custom: ${f.fieldLabel}`;
            const raw = row[column];
            if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
              customData[f.fieldKey] = raw;
            }
          }

          const normalizedLifecycle = normalizeLifecycleStatus(row['Status'] || 'onboarding');
          const legacyStatus = normalizeStatus(row['Status'] || '');
          const accountData: any = {
            name:                    orgName,
            lifecycleStage:          normalizedLifecycle,
            status:                  normalizedLifecycle,
            onboardingStage:         normalizeStatus(row['Onboarding Stage'] || (normalizedLifecycle === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
            riskStatus:              legacyStatus === 'at risk' ? 'at risk' : (normalizedLifecycle === 'churned' ? 'critical' : 'healthy'),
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
            throw new Error(`Invalid status value "${row['Status']}"`);
          }
          if (accountData.billingCycle && !ALLOWED_BILLING_CYCLES.includes(accountData.billingCycle)) throw new Error(`Invalid billing cycle "${row['Billing Cycle']}"`);
          if (!ALLOWED_ONBOARDING_STAGES.includes(accountData.onboardingStage)) throw new Error(`Invalid onboarding stage "${row['Onboarding Stage']}"`);
          if (!ALLOWED_RISK_STATUSES.includes(accountData.riskStatus)) throw new Error(`Invalid risk status "${accountData.riskStatus}"`);
          if (!ALLOWED_EXPANSION_STATUSES.includes(accountData.expansionStatus)) throw new Error(`Invalid expansion status "${row['Expansion Status']}"`);
          if (accountData.expansionType && !ALLOWED_EXPANSION_TYPES.includes(accountData.expansionType)) throw new Error(`Invalid expansion type "${row['Expansion Type']}"`);

      const [portalUser] = await db.select({ id: portalUsers.id, accountId: portalUsers.accountId })
        .from(portalUsers)
        .where(eq(portalUsers.id, portalUserId))
        .limit(1);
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

          if (existingId) {
            if (!isValidUuid(String(existingId))) {
              throw new Error(`Invalid ID (Optional for update) UUID: "${existingId}"`);
            }
            await db.update(accounts).set(accountData).where(eq(accounts.id, existingId));
            accountId = existingId;
            results.updated++;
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
      let query;
      if (user.role === 'admin') {
        query = db.select({
          id: accounts.id, name: accounts.name, lifecycleStage: accounts.lifecycleStage, status: accounts.status, onboardingStage: accounts.onboardingStage, riskStatus: accounts.riskStatus,
          tier: accounts.tier, expansionStatus: accounts.expansionStatus, expansionType: accounts.expansionType, health: accounts.health, arr: accounts.arr,
          mrr: accounts.mrr, employees: accounts.employees, location: accounts.location, billingCycle: accounts.billingCycle,
          modulesPurchased: accounts.modulesPurchased, renewalDate: accounts.renewalDate,
          renewalStage: accounts.renewalStage, renewalProbability: accounts.renewalProbability, forecastArr: accounts.forecastArr,
          csmId: accounts.csmId, csmName: users.name, churnRisk: accounts.churnRisk,
          notes: accounts.notes, customData: accounts.customData, createdAt: accounts.createdAt,
        })
        .from(accounts)
        .leftJoin(users, eq(accounts.csmId, users.id))
        .orderBy(desc(accounts.createdAt));
      } else {
        // ✅ Returns csmRole so frontend can filter My Accounts vs All Assigned
        query = db.select({
          id: accounts.id, name: accounts.name, lifecycleStage: accounts.lifecycleStage, status: accounts.status, onboardingStage: accounts.onboardingStage, riskStatus: accounts.riskStatus,
          tier: accounts.tier, expansionStatus: accounts.expansionStatus, expansionType: accounts.expansionType, health: accounts.health, arr: accounts.arr,
          mrr: accounts.mrr, employees: accounts.employees, location: accounts.location, billingCycle: accounts.billingCycle,
          modulesPurchased: accounts.modulesPurchased, renewalDate: accounts.renewalDate,
          renewalStage: accounts.renewalStage, renewalProbability: accounts.renewalProbability, forecastArr: accounts.forecastArr,
          csmId: accounts.csmId, csmName: users.name, churnRisk: accounts.churnRisk,
          notes: accounts.notes, customData: accounts.customData, createdAt: accounts.createdAt,
          csmRole: accountAssignments.roleType,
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
      const results = await query;
      const { tier, status, renewWithinDays, healthLt } = req.query as Record<string, string | undefined>;
      const now = new Date();
      const filtered = results.filter((acc: any) => {
        if (tier && acc.tier !== tier) return false;
        if (status && normalizeLifecycleStatus(acc.lifecycleStage || acc.status) !== normalizeLifecycleStatus(status)) return false;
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
        onboardingStage: normalizeStatus(acc.onboardingStage || (normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
        riskStatus: normalizeStatus(acc.riskStatus || (normalizeStatus(acc.lifecycleStage || acc.status) === 'at risk' ? 'at risk' : normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'churned' ? 'critical' : 'healthy')),
        tier: normalizeAccountTier(acc.tier),
        expansionStatus: normalizeStatus(acc.expansionStatus || 'no opportunity'),
        expansionType: acc.expansionType ? normalizeStatus(acc.expansionType) : '',
      }));
      res.json(standardized);
    } catch (err) {
      console.error("Error fetching comments:", err);
      res.status(500).json({ error: "Failed to fetch comments" });
    }
  });

  app.post("/api/accounts", authenticate, isAdmin, async (req, res) => {
    try {
      const data = { ...req.body };
      data.tier = normalizeAccountTier(data.tier);
      data.lifecycleStage = normalizeLifecycleStatus(data.lifecycleStage || data.status || 'onboarding');
      data.status = data.lifecycleStage;
      data.onboardingStage = normalizeStatus(data.onboardingStage || 'kickoff pending');
      data.riskStatus = normalizeStatus(data.riskStatus || (data.lifecycleStage === 'churned' ? 'critical' : 'healthy'));
      data.expansionStatus = normalizeStatus(data.expansionStatus || 'no opportunity');
      data.expansionType = data.expansionType ? normalizeStatus(data.expansionType) : null;
      data.billingCycle = normalizeBillingCycle(data.billingCycle);

      if (!isValidAccountStatus(data.lifecycleStage)) {
        return res.status(400).json({ error: `Invalid lifecycleStage. Allowed: ${ALLOWED_ACCOUNT_STATUSES.join(', ')}` });
      }
      if (!ALLOWED_ONBOARDING_STAGES.includes(data.onboardingStage)) {
        return res.status(400).json({ error: `Invalid onboardingStage. Allowed: ${ALLOWED_ONBOARDING_STAGES.join(', ')}` });
      }
      if (!ALLOWED_RISK_STATUSES.includes(data.riskStatus)) {
        return res.status(400).json({ error: `Invalid riskStatus. Allowed: ${ALLOWED_RISK_STATUSES.join(', ')}` });
      }
      if (!ALLOWED_EXPANSION_STATUSES.includes(data.expansionStatus)) {
        return res.status(400).json({ error: `Invalid expansionStatus. Allowed: ${ALLOWED_EXPANSION_STATUSES.join(', ')}` });
      }
      if (data.expansionType && !ALLOWED_EXPANSION_TYPES.includes(data.expansionType)) {
        return res.status(400).json({ error: `Invalid expansionType. Allowed: ${ALLOWED_EXPANSION_TYPES.join(', ')}` });
      }
      if (data.billingCycle && !ALLOWED_BILLING_CYCLES.includes(data.billingCycle)) {
        return res.status(400).json({ error: `Invalid billingCycle. Allowed: ${ALLOWED_BILLING_CYCLES.join(', ')}` });
      }

      const [newAccount] = await db.insert(accounts).values({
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
      await logHealthPoint({
        accountId: newAccount.id,
        health: Number(newAccount.health ?? 100),
        source: 'account_create',
        changedBy: (req as any).user?.id,
        note: 'Initial health baseline',
      });
      res.json(newAccount);
    } catch (err) {
      console.error("Error creating comment:", err);
      res.status(500).json({ error: "Failed to save comment" });
    }
  });

  app.patch("/api/support-tickets/:ticketId/comments/:commentId", authenticate, async (req, res) => {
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
        "Organization Name", "Status", "Category", "ARR", "MRR",
        "Location", "Total Employees", "Billing Cycle",
        "Contract Signed Date", "Payment Received Date",
        "Subscription Started On", "Anticipated Go Live Date",
        "Subscription Renewal On", "Agreement Doc URL", "PH Sales Contact",
        "Modules Purchased", "Modules Not Adopted", "Modules Not Adopted Reason", "Notes",
        "Primary CSM Email", "Secondary CSM Email", "Payroll CSM Email",
        "Decision Maker Name", "Decision Maker Email", "Decision Maker Phone", "Decision Maker Designation",
        "Champion Name", "Champion Email", "Champion Phone", "Champion Designation",
        "Billing Contact Name", "Billing Contact Email", "Billing Contact Phone", "Billing Contact Designation",
        "Technical Admin Name", "Technical Admin Email", "Technical Admin Phone", "Technical Admin Designation",
        ...customFields.map((f) => `Custom: ${f.fieldLabel}`),
      ];
      const sampleRow = [
        "", "Acme Corp", "active", "Gold", "120000", "10000",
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
      const csvContent = [headers.join(','), sampleRow.join(',')].join('\n');
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename=accounts_template.csv');
      res.send(csvContent);
    } catch (err) {
      console.error("Error updating comment:", err);
      res.status(500).json({ error: "Failed to update comment" });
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

      const parsed = new Date(raw);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error(`Invalid date in "${fieldLabel}": "${raw}"`);
      }
      return parsed;
    };

  app.post("/api/support-tickets", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const { accountId, portalUserId, title, description, ticketType, priority, status, assignedTo, tags, attachmentUrl, internalNotes } = req.body || {};
      if (!accountId || !portalUserId || !title) {
        return res.status(400).json({ error: "accountId, portalUserId, and title are required" });
      }

          const customData: Record<string, any> = {};
          for (const f of customFields) {
            const column = `Custom: ${f.fieldLabel}`;
            const raw = row[column];
            if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
              customData[f.fieldKey] = raw;
            }
          }

          const normalizedLifecycle = normalizeLifecycleStatus(row['Status'] || 'onboarding');
          const legacyStatus = normalizeStatus(row['Status'] || '');
          const accountData: any = {
            name:                    orgName,
            lifecycleStage:          normalizedLifecycle,
            status:                  normalizedLifecycle,
            onboardingStage:         normalizeStatus(row['Onboarding Stage'] || (normalizedLifecycle === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
            riskStatus:              legacyStatus === 'at risk' ? 'at risk' : (normalizedLifecycle === 'churned' ? 'critical' : 'healthy'),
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
            throw new Error(`Invalid status value "${row['Status']}"`);
          }
          if (accountData.billingCycle && !ALLOWED_BILLING_CYCLES.includes(accountData.billingCycle)) throw new Error(`Invalid billing cycle "${row['Billing Cycle']}"`);
          if (!ALLOWED_ONBOARDING_STAGES.includes(accountData.onboardingStage)) throw new Error(`Invalid onboarding stage "${row['Onboarding Stage']}"`);
          if (!ALLOWED_RISK_STATUSES.includes(accountData.riskStatus)) throw new Error(`Invalid risk status "${accountData.riskStatus}"`);
          if (!ALLOWED_EXPANSION_STATUSES.includes(accountData.expansionStatus)) throw new Error(`Invalid expansion status "${row['Expansion Status']}"`);
          if (accountData.expansionType && !ALLOWED_EXPANSION_TYPES.includes(accountData.expansionType)) throw new Error(`Invalid expansion type "${row['Expansion Type']}"`);

      const [portalUser] = await db.select({ id: portalUsers.id, accountId: portalUsers.accountId })
        .from(portalUsers)
        .where(eq(portalUsers.id, portalUserId))
        .limit(1);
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

          if (existingId) {
            if (!isValidUuid(String(existingId))) {
              throw new Error(`Invalid ID (Optional for update) UUID: "${existingId}"`);
            }
            await db.update(accounts).set(accountData).where(eq(accounts.id, existingId));
            accountId = existingId;
            results.updated++;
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
      let query;
      if (user.role === 'admin') {
        query = db.select({
          id: accounts.id, name: accounts.name, lifecycleStage: accounts.lifecycleStage, status: accounts.status, onboardingStage: accounts.onboardingStage, riskStatus: accounts.riskStatus,
          tier: accounts.tier, expansionStatus: accounts.expansionStatus, expansionType: accounts.expansionType, health: accounts.health, arr: accounts.arr,
          mrr: accounts.mrr, employees: accounts.employees, location: accounts.location, billingCycle: accounts.billingCycle,
          modulesPurchased: accounts.modulesPurchased, renewalDate: accounts.renewalDate,
          renewalStage: accounts.renewalStage, renewalProbability: accounts.renewalProbability, forecastArr: accounts.forecastArr,
          csmId: accounts.csmId, csmName: users.name, churnRisk: accounts.churnRisk,
          notes: accounts.notes, customData: accounts.customData, createdAt: accounts.createdAt,
        })
        .from(accounts)
        .leftJoin(users, eq(accounts.csmId, users.id))
        .orderBy(desc(accounts.createdAt));
      } else {
        // ✅ Returns csmRole so frontend can filter My Accounts vs All Assigned
        query = db.select({
          id: accounts.id, name: accounts.name, lifecycleStage: accounts.lifecycleStage, status: accounts.status, onboardingStage: accounts.onboardingStage, riskStatus: accounts.riskStatus,
          tier: accounts.tier, expansionStatus: accounts.expansionStatus, expansionType: accounts.expansionType, health: accounts.health, arr: accounts.arr,
          mrr: accounts.mrr, employees: accounts.employees, location: accounts.location, billingCycle: accounts.billingCycle,
          modulesPurchased: accounts.modulesPurchased, renewalDate: accounts.renewalDate,
          renewalStage: accounts.renewalStage, renewalProbability: accounts.renewalProbability, forecastArr: accounts.forecastArr,
          csmId: accounts.csmId, csmName: users.name, churnRisk: accounts.churnRisk,
          notes: accounts.notes, customData: accounts.customData, createdAt: accounts.createdAt,
          csmRole: accountAssignments.roleType,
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
      const results = await query;
      const { tier, status, renewWithinDays, healthLt } = req.query as Record<string, string | undefined>;
      const now = new Date();
      const filtered = results.filter((acc: any) => {
        if (tier && acc.tier !== tier) return false;
        if (status && normalizeLifecycleStatus(acc.lifecycleStage || acc.status) !== normalizeLifecycleStatus(status)) return false;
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
        onboardingStage: normalizeStatus(acc.onboardingStage || (normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
        riskStatus: normalizeStatus(acc.riskStatus || (normalizeStatus(acc.lifecycleStage || acc.status) === 'at risk' ? 'at risk' : normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'churned' ? 'critical' : 'healthy')),
        tier: normalizeAccountTier(acc.tier),
        expansionStatus: normalizeStatus(acc.expansionStatus || 'no opportunity'),
        expansionType: acc.expansionType ? normalizeStatus(acc.expansionType) : '',
      }));
      res.json(standardized);
    } catch (err) {
      console.error("Error fetching comments:", err);
      res.status(500).json({ error: "Failed to fetch comments" });
    }
  });

  app.post("/api/accounts", authenticate, isAdmin, async (req, res) => {
    const data = { ...req.body };
    data.tier = normalizeAccountTier(data.tier);
    data.lifecycleStage = normalizeLifecycleStatus(data.lifecycleStage || data.status || 'onboarding');
    data.status = data.lifecycleStage;
    data.onboardingStage = normalizeStatus(data.onboardingStage || 'kickoff pending');
    data.riskStatus = normalizeStatus(data.riskStatus || (data.lifecycleStage === 'churned' ? 'critical' : 'healthy'));
    data.expansionStatus = normalizeStatus(data.expansionStatus || 'no opportunity');
    data.expansionType = data.expansionType ? normalizeStatus(data.expansionType) : null;
    data.billingCycle = normalizeBillingCycle(data.billingCycle);
    if (!isValidAccountStatus(data.lifecycleStage)) return res.status(400).json({ error: `Invalid lifecycleStage. Allowed: ${ALLOWED_ACCOUNT_STATUSES.join(', ')}` });
    if (!ALLOWED_ONBOARDING_STAGES.includes(data.onboardingStage)) return res.status(400).json({ error: `Invalid onboardingStage. Allowed: ${ALLOWED_ONBOARDING_STAGES.join(', ')}` });
    if (!ALLOWED_RISK_STATUSES.includes(data.riskStatus)) return res.status(400).json({ error: `Invalid riskStatus. Allowed: ${ALLOWED_RISK_STATUSES.join(', ')}` });
    if (!ALLOWED_EXPANSION_STATUSES.includes(data.expansionStatus)) return res.status(400).json({ error: `Invalid expansionStatus. Allowed: ${ALLOWED_EXPANSION_STATUSES.join(', ')}` });
    if (data.expansionType && !ALLOWED_EXPANSION_TYPES.includes(data.expansionType)) return res.status(400).json({ error: `Invalid expansionType. Allowed: ${ALLOWED_EXPANSION_TYPES.join(', ')}` });
    if (data.billingCycle && !ALLOWED_BILLING_CYCLES.includes(data.billingCycle)) return res.status(400).json({ error: `Invalid billingCycle. Allowed: ${ALLOWED_BILLING_CYCLES.join(', ')}` });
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
      await logHealthPoint({
        accountId: newAccount.id,
        health: Number(newAccount.health ?? 100),
        source: 'account_create',
        changedBy: (req as any).user?.id,
        note: 'Initial health baseline',
      });
      res.json(newAccount);
    } catch (err) {
      console.error("Error creating comment:", err);
      res.status(500).json({ error: "Failed to save comment" });
    }
  });

  app.patch("/api/support-tickets/:ticketId/comments/:commentId", authenticate, async (req, res) => {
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
        "Organization Name", "Status", "Category", "ARR", "MRR",
        "Location", "Total Employees", "Billing Cycle",
        "Contract Signed Date", "Payment Received Date",
        "Subscription Started On", "Anticipated Go Live Date",
        "Subscription Renewal On", "Agreement Doc URL", "PH Sales Contact",
        "Modules Purchased", "Modules Not Adopted", "Modules Not Adopted Reason", "Notes",
        "Primary CSM Email", "Secondary CSM Email", "Payroll CSM Email",
        "Decision Maker Name", "Decision Maker Email", "Decision Maker Phone", "Decision Maker Designation",
        "Champion Name", "Champion Email", "Champion Phone", "Champion Designation",
        "Billing Contact Name", "Billing Contact Email", "Billing Contact Phone", "Billing Contact Designation",
        "Technical Admin Name", "Technical Admin Email", "Technical Admin Phone", "Technical Admin Designation",
        ...customFields.map((f) => `Custom: ${f.fieldLabel}`),
      ];
      const sampleRow = [
        "", "Acme Corp", "active", "Gold", "120000", "10000",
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
      const csvContent = [headers.join(','), sampleRow.join(',')].join('\n');
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename=accounts_template.csv');
      res.send(csvContent);
    } catch (err) {
      console.error("Error updating comment:", err);
      res.status(500).json({ error: "Failed to update comment" });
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

      const parsed = new Date(raw);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error(`Invalid date in "${fieldLabel}": "${raw}"`);
      }
      return parsed;
    };

  app.post("/api/support-tickets", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const { accountId, portalUserId, title, description, ticketType, priority, status, assignedTo, tags, attachmentUrl, internalNotes } = req.body || {};
      if (!accountId || !portalUserId || !title) {
        return res.status(400).json({ error: "accountId, portalUserId, and title are required" });
      }

          const customData: Record<string, any> = {};
          for (const f of customFields) {
            const column = `Custom: ${f.fieldLabel}`;
            const raw = row[column];
            if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
              customData[f.fieldKey] = raw;
            }
          }

          const normalizedLifecycle = normalizeLifecycleStatus(row['Status'] || 'onboarding');
          const legacyStatus = normalizeStatus(row['Status'] || '');
          const accountData: any = {
            name:                    orgName,
            lifecycleStage:          normalizedLifecycle,
            status:                  normalizedLifecycle,
            onboardingStage:         normalizeStatus(row['Onboarding Stage'] || (normalizedLifecycle === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
            riskStatus:              legacyStatus === 'at risk' ? 'at risk' : (normalizedLifecycle === 'churned' ? 'critical' : 'healthy'),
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
            throw new Error(`Invalid status value "${row['Status']}"`);
          }
          if (accountData.billingCycle && !ALLOWED_BILLING_CYCLES.includes(accountData.billingCycle)) throw new Error(`Invalid billing cycle "${row['Billing Cycle']}"`);
          if (!ALLOWED_ONBOARDING_STAGES.includes(accountData.onboardingStage)) throw new Error(`Invalid onboarding stage "${row['Onboarding Stage']}"`);
          if (!ALLOWED_RISK_STATUSES.includes(accountData.riskStatus)) throw new Error(`Invalid risk status "${accountData.riskStatus}"`);
          if (!ALLOWED_EXPANSION_STATUSES.includes(accountData.expansionStatus)) throw new Error(`Invalid expansion status "${row['Expansion Status']}"`);
          if (accountData.expansionType && !ALLOWED_EXPANSION_TYPES.includes(accountData.expansionType)) throw new Error(`Invalid expansion type "${row['Expansion Type']}"`);

      const [portalUser] = await db.select({ id: portalUsers.id, accountId: portalUsers.accountId })
        .from(portalUsers)
        .where(eq(portalUsers.id, portalUserId))
        .limit(1);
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

          if (existingId) {
            if (!isValidUuid(String(existingId))) {
              throw new Error(`Invalid ID (Optional for update) UUID: "${existingId}"`);
            }
            await db.update(accounts).set(accountData).where(eq(accounts.id, existingId));
            accountId = existingId;
            results.updated++;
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
      let query;
      if (user.role === 'admin') {
        query = db.select({
          id: accounts.id, name: accounts.name, lifecycleStage: accounts.lifecycleStage, status: accounts.status, onboardingStage: accounts.onboardingStage, riskStatus: accounts.riskStatus,
          tier: accounts.tier, expansionStatus: accounts.expansionStatus, expansionType: accounts.expansionType, health: accounts.health, arr: accounts.arr,
          mrr: accounts.mrr, employees: accounts.employees, location: accounts.location, billingCycle: accounts.billingCycle,
          modulesPurchased: accounts.modulesPurchased, renewalDate: accounts.renewalDate,
          renewalStage: accounts.renewalStage, renewalProbability: accounts.renewalProbability, forecastArr: accounts.forecastArr,
          csmId: accounts.csmId, csmName: users.name, churnRisk: accounts.churnRisk,
          notes: accounts.notes, customData: accounts.customData, createdAt: accounts.createdAt,
        })
        .from(accounts)
        .leftJoin(users, eq(accounts.csmId, users.id))
        .orderBy(desc(accounts.createdAt));
      } else {
        // ✅ Returns csmRole so frontend can filter My Accounts vs All Assigned
        query = db.select({
          id: accounts.id, name: accounts.name, lifecycleStage: accounts.lifecycleStage, status: accounts.status, onboardingStage: accounts.onboardingStage, riskStatus: accounts.riskStatus,
          tier: accounts.tier, expansionStatus: accounts.expansionStatus, expansionType: accounts.expansionType, health: accounts.health, arr: accounts.arr,
          mrr: accounts.mrr, employees: accounts.employees, location: accounts.location, billingCycle: accounts.billingCycle,
          modulesPurchased: accounts.modulesPurchased, renewalDate: accounts.renewalDate,
          renewalStage: accounts.renewalStage, renewalProbability: accounts.renewalProbability, forecastArr: accounts.forecastArr,
          csmId: accounts.csmId, csmName: users.name, churnRisk: accounts.churnRisk,
          notes: accounts.notes, customData: accounts.customData, createdAt: accounts.createdAt,
          csmRole: accountAssignments.roleType,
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
      const results = await query;
      const { tier, status, renewWithinDays, healthLt } = req.query as Record<string, string | undefined>;
      const now = new Date();
      const filtered = results.filter((acc: any) => {
        if (tier && acc.tier !== tier) return false;
        if (status && normalizeLifecycleStatus(acc.lifecycleStage || acc.status) !== normalizeLifecycleStatus(status)) return false;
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
        onboardingStage: normalizeStatus(acc.onboardingStage || (normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
        riskStatus: normalizeStatus(acc.riskStatus || (normalizeStatus(acc.lifecycleStage || acc.status) === 'at risk' ? 'at risk' : normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'churned' ? 'critical' : 'healthy')),
        tier: normalizeAccountTier(acc.tier),
        expansionStatus: normalizeStatus(acc.expansionStatus || 'no opportunity'),
        expansionType: acc.expansionType ? normalizeStatus(acc.expansionType) : '',
      }));
      res.json(standardized);
    } catch (err) {
      console.error("Error fetching comments:", err);
      res.status(500).json({ error: "Failed to fetch comments" });
    }
  });

  app.post("/api/accounts", authenticate, isAdmin, async (req, res) => {
    const data = { ...req.body };
    data.tier = normalizeAccountTier(data.tier);
    data.lifecycleStage = normalizeLifecycleStatus(data.lifecycleStage || data.status || 'onboarding');
    data.status = data.lifecycleStage;
    data.onboardingStage = normalizeStatus(data.onboardingStage || 'kickoff pending');
    data.riskStatus = normalizeStatus(data.riskStatus || (data.lifecycleStage === 'churned' ? 'critical' : 'healthy'));
    data.expansionStatus = normalizeStatus(data.expansionStatus || 'no opportunity');
    data.expansionType = data.expansionType ? normalizeStatus(data.expansionType) : null;
    data.billingCycle = normalizeBillingCycle(data.billingCycle);
    if (!isValidAccountStatus(data.lifecycleStage)) return res.status(400).json({ error: `Invalid lifecycleStage. Allowed: ${ALLOWED_ACCOUNT_STATUSES.join(', ')}` });
    if (!ALLOWED_ONBOARDING_STAGES.includes(data.onboardingStage)) return res.status(400).json({ error: `Invalid onboardingStage. Allowed: ${ALLOWED_ONBOARDING_STAGES.join(', ')}` });
    if (!ALLOWED_RISK_STATUSES.includes(data.riskStatus)) return res.status(400).json({ error: `Invalid riskStatus. Allowed: ${ALLOWED_RISK_STATUSES.join(', ')}` });
    if (!ALLOWED_EXPANSION_STATUSES.includes(data.expansionStatus)) return res.status(400).json({ error: `Invalid expansionStatus. Allowed: ${ALLOWED_EXPANSION_STATUSES.join(', ')}` });
    if (data.expansionType && !ALLOWED_EXPANSION_TYPES.includes(data.expansionType)) return res.status(400).json({ error: `Invalid expansionType. Allowed: ${ALLOWED_EXPANSION_TYPES.join(', ')}` });
    if (data.billingCycle && !ALLOWED_BILLING_CYCLES.includes(data.billingCycle)) return res.status(400).json({ error: `Invalid billingCycle. Allowed: ${ALLOWED_BILLING_CYCLES.join(', ')}` });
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
      await logHealthPoint({
        accountId: newAccount.id,
        health: Number(newAccount.health ?? 100),
        source: 'account_create',
        changedBy: (req as any).user?.id,
        note: 'Initial health baseline',
      });
      res.json(newAccount);
    } catch (err) {
      console.error("Error creating comment:", err);
      res.status(500).json({ error: "Failed to save comment" });
    }
  });

  app.patch("/api/support-tickets/:ticketId/comments/:commentId", authenticate, async (req, res) => {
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
        "Organization Name", "Status", "Category", "ARR", "MRR",
        "Location", "Total Employees", "Billing Cycle",
        "Contract Signed Date", "Payment Received Date",
        "Subscription Started On", "Anticipated Go Live Date",
        "Subscription Renewal On", "Agreement Doc URL", "PH Sales Contact",
        "Modules Purchased", "Modules Not Adopted", "Modules Not Adopted Reason", "Notes",
        "Primary CSM Email", "Secondary CSM Email", "Payroll CSM Email",
        "Decision Maker Name", "Decision Maker Email", "Decision Maker Phone", "Decision Maker Designation",
        "Champion Name", "Champion Email", "Champion Phone", "Champion Designation",
        "Billing Contact Name", "Billing Contact Email", "Billing Contact Phone", "Billing Contact Designation",
        "Technical Admin Name", "Technical Admin Email", "Technical Admin Phone", "Technical Admin Designation",
        ...customFields.map((f) => `Custom: ${f.fieldLabel}`),
      ];
      const sampleRow = [
        "", "Acme Corp", "active", "Gold", "120000", "10000",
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
      const csvContent = [headers.join(','), sampleRow.join(',')].join('\n');
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename=accounts_template.csv');
      res.send(csvContent);
    } catch (err) {
      console.error("Error updating comment:", err);
      res.status(500).json({ error: "Failed to update comment" });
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

      const parsed = new Date(raw);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error(`Invalid date in "${fieldLabel}": "${raw}"`);
      }
      return parsed;
    };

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

      const accountRows = user.role === 'admin'
        ? await db.select({ id: accounts.id, name: accounts.name }).from(accounts).orderBy(accounts.name)
        : await db.select({ id: accounts.id, name: accounts.name }).from(accounts).where(inArray(accounts.id, scopedAccountIds)).orderBy(accounts.name);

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

      res.json({
        accounts: accountRows,
        portalUsers: portalRows.filter(u => u.isActive),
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

      const [portalUser] = await db.select({ id: portalUsers.id, accountId: portalUsers.accountId })
        .from(portalUsers)
        .where(eq(portalUsers.id, portalUserId))
        .limit(1);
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
      const links = await db.select().from(portalQuickLinks).where(eq(portalQuickLinks.isActive, true));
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
        quickLinks: links,
      });
    } catch (err) {
      res.status(500).json({ error: "Failed to load portal data" });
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
      const { title, description, ticketType, priority, attachmentUrl, tags } = req.body || {};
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
        tags: tags || '',
        createdAt: new Date(),
        updatedAt: new Date(),
      }).returning();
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

  // ✅ UPDATED: Secondary CSM can also log interactions
  app.post("/api/accounts/:id/interactions", authenticate, async (req, res) => {
    const { type, date, summary, nextAction, nextActionDate, createTask, taskAssignedTo } = req.body;
    if (!type || !date || !summary)
      return res.status(400).json({ error: "type, date and summary are required" });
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
      let query;
      if (user.role === 'admin') {
        query = db.select({
          id: accounts.id, name: accounts.name, lifecycleStage: accounts.lifecycleStage, status: accounts.status, onboardingStage: accounts.onboardingStage, riskStatus: accounts.riskStatus,
          tier: accounts.tier, expansionStatus: accounts.expansionStatus, expansionType: accounts.expansionType, health: accounts.health, arr: accounts.arr,
          mrr: accounts.mrr, employees: accounts.employees, location: accounts.location, billingCycle: accounts.billingCycle,
          modulesPurchased: accounts.modulesPurchased, renewalDate: accounts.renewalDate,
          renewalStage: accounts.renewalStage, renewalProbability: accounts.renewalProbability, forecastArr: accounts.forecastArr,
          csmId: accounts.csmId, csmName: users.name, churnRisk: accounts.churnRisk,
          notes: accounts.notes, customData: accounts.customData, createdAt: accounts.createdAt,
        })
        .from(accounts)
        .leftJoin(users, eq(accounts.csmId, users.id))
        .orderBy(desc(accounts.createdAt));
      } else {
        // ✅ Returns csmRole so frontend can filter My Accounts vs All Assigned
        query = db.select({
          id: accounts.id, name: accounts.name, lifecycleStage: accounts.lifecycleStage, status: accounts.status, onboardingStage: accounts.onboardingStage, riskStatus: accounts.riskStatus,
          tier: accounts.tier, expansionStatus: accounts.expansionStatus, expansionType: accounts.expansionType, health: accounts.health, arr: accounts.arr,
          mrr: accounts.mrr, employees: accounts.employees, location: accounts.location, billingCycle: accounts.billingCycle,
          modulesPurchased: accounts.modulesPurchased, renewalDate: accounts.renewalDate,
          renewalStage: accounts.renewalStage, renewalProbability: accounts.renewalProbability, forecastArr: accounts.forecastArr,
          csmId: accounts.csmId, csmName: users.name, churnRisk: accounts.churnRisk,
          notes: accounts.notes, customData: accounts.customData, createdAt: accounts.createdAt,
          csmRole: accountAssignments.roleType,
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
      const results = await query;
      const { tier, status, renewWithinDays, healthLt } = req.query as Record<string, string | undefined>;
      const now = new Date();
      const filtered = results.filter((acc: any) => {
        if (tier && acc.tier !== tier) return false;
        if (status && normalizeLifecycleStatus(acc.lifecycleStage || acc.status) !== normalizeLifecycleStatus(status)) return false;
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
        onboardingStage: normalizeStatus(acc.onboardingStage || (normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
        riskStatus: normalizeStatus(acc.riskStatus || (normalizeStatus(acc.lifecycleStage || acc.status) === 'at risk' ? 'at risk' : normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'churned' ? 'critical' : 'healthy')),
        tier: normalizeAccountTier(acc.tier),
        expansionStatus: normalizeStatus(acc.expansionStatus || 'no opportunity'),
        expansionType: acc.expansionType ? normalizeStatus(acc.expansionType) : '',
      }));
      res.json(standardized);
    } catch (err) {
      console.error("Error fetching comments:", err);
      res.status(500).json({ error: "Failed to fetch comments" });
    }
  });

  app.post("/api/accounts", authenticate, isAdmin, async (req, res) => {
    const data = { ...req.body };
    data.tier = normalizeAccountTier(data.tier);
    data.lifecycleStage = normalizeLifecycleStatus(data.lifecycleStage || data.status || 'onboarding');
    data.status = data.lifecycleStage;
    data.onboardingStage = normalizeStatus(data.onboardingStage || 'kickoff pending');
    data.riskStatus = normalizeStatus(data.riskStatus || (data.lifecycleStage === 'churned' ? 'critical' : 'healthy'));
    data.expansionStatus = normalizeStatus(data.expansionStatus || 'no opportunity');
    data.expansionType = data.expansionType ? normalizeStatus(data.expansionType) : null;
    data.billingCycle = normalizeBillingCycle(data.billingCycle);
    if (!isValidAccountStatus(data.lifecycleStage)) return res.status(400).json({ error: `Invalid lifecycleStage. Allowed: ${ALLOWED_ACCOUNT_STATUSES.join(', ')}` });
    if (!ALLOWED_ONBOARDING_STAGES.includes(data.onboardingStage)) return res.status(400).json({ error: `Invalid onboardingStage. Allowed: ${ALLOWED_ONBOARDING_STAGES.join(', ')}` });
    if (!ALLOWED_RISK_STATUSES.includes(data.riskStatus)) return res.status(400).json({ error: `Invalid riskStatus. Allowed: ${ALLOWED_RISK_STATUSES.join(', ')}` });
    if (!ALLOWED_EXPANSION_STATUSES.includes(data.expansionStatus)) return res.status(400).json({ error: `Invalid expansionStatus. Allowed: ${ALLOWED_EXPANSION_STATUSES.join(', ')}` });
    if (data.expansionType && !ALLOWED_EXPANSION_TYPES.includes(data.expansionType)) return res.status(400).json({ error: `Invalid expansionType. Allowed: ${ALLOWED_EXPANSION_TYPES.join(', ')}` });
    if (data.billingCycle && !ALLOWED_BILLING_CYCLES.includes(data.billingCycle)) return res.status(400).json({ error: `Invalid billingCycle. Allowed: ${ALLOWED_BILLING_CYCLES.join(', ')}` });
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
      await logHealthPoint({
        accountId: newAccount.id,
        health: Number(newAccount.health ?? 100),
        source: 'account_create',
        changedBy: (req as any).user?.id,
        note: 'Initial health baseline',
      });
      res.json(newAccount);
    } catch (err) {
      console.error("Error creating comment:", err);
      res.status(500).json({ error: "Failed to save comment" });
    }
  });

  app.patch("/api/support-tickets/:ticketId/comments/:commentId", authenticate, async (req, res) => {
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
        "Organization Name", "Status", "Category", "ARR", "MRR",
        "Location", "Total Employees", "Billing Cycle",
        "Contract Signed Date", "Payment Received Date",
        "Subscription Started On", "Anticipated Go Live Date",
        "Subscription Renewal On", "Agreement Doc URL", "PH Sales Contact",
        "Modules Purchased", "Modules Not Adopted", "Modules Not Adopted Reason", "Notes",
        "Primary CSM Email", "Secondary CSM Email", "Payroll CSM Email",
        "Decision Maker Name", "Decision Maker Email", "Decision Maker Phone", "Decision Maker Designation",
        "Champion Name", "Champion Email", "Champion Phone", "Champion Designation",
        "Billing Contact Name", "Billing Contact Email", "Billing Contact Phone", "Billing Contact Designation",
        "Technical Admin Name", "Technical Admin Email", "Technical Admin Phone", "Technical Admin Designation",
        ...customFields.map((f) => `Custom: ${f.fieldLabel}`),
      ];
      const sampleRow = [
        "", "Acme Corp", "active", "Gold", "120000", "10000",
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
      const csvContent = [headers.join(','), sampleRow.join(',')].join('\n');
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename=accounts_template.csv');
      res.send(csvContent);
    } catch (err) {
      console.error("Error updating comment:", err);
      res.status(500).json({ error: "Failed to update comment" });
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

      const parsed = new Date(raw);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error(`Invalid date in "${fieldLabel}": "${raw}"`);
      }
      return parsed;
    };

  app.post("/api/support-tickets", authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const { accountId, portalUserId, title, description, ticketType, priority, status, assignedTo, tags, attachmentUrl, internalNotes } = req.body || {};
      if (!accountId || !portalUserId || !title) {
        return res.status(400).json({ error: "accountId, portalUserId, and title are required" });
      }

          const customData: Record<string, any> = {};
          for (const f of customFields) {
            const column = `Custom: ${f.fieldLabel}`;
            const raw = row[column];
            if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
              customData[f.fieldKey] = raw;
            }
          }

          const normalizedLifecycle = normalizeLifecycleStatus(row['Status'] || 'onboarding');
          const legacyStatus = normalizeStatus(row['Status'] || '');
          const accountData: any = {
            name:                    orgName,
            lifecycleStage:          normalizedLifecycle,
            status:                  normalizedLifecycle,
            onboardingStage:         normalizeStatus(row['Onboarding Stage'] || (normalizedLifecycle === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
            riskStatus:              legacyStatus === 'at risk' ? 'at risk' : (normalizedLifecycle === 'churned' ? 'critical' : 'healthy'),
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
            throw new Error(`Invalid status value "${row['Status']}"`);
          }
          if (accountData.billingCycle && !ALLOWED_BILLING_CYCLES.includes(accountData.billingCycle)) throw new Error(`Invalid billing cycle "${row['Billing Cycle']}"`);
          if (!ALLOWED_ONBOARDING_STAGES.includes(accountData.onboardingStage)) throw new Error(`Invalid onboarding stage "${row['Onboarding Stage']}"`);
          if (!ALLOWED_RISK_STATUSES.includes(accountData.riskStatus)) throw new Error(`Invalid risk status "${accountData.riskStatus}"`);
          if (!ALLOWED_EXPANSION_STATUSES.includes(accountData.expansionStatus)) throw new Error(`Invalid expansion status "${row['Expansion Status']}"`);
          if (accountData.expansionType && !ALLOWED_EXPANSION_TYPES.includes(accountData.expansionType)) throw new Error(`Invalid expansion type "${row['Expansion Type']}"`);

      const [portalUser] = await db.select({ id: portalUsers.id, accountId: portalUsers.accountId })
        .from(portalUsers)
        .where(eq(portalUsers.id, portalUserId))
        .limit(1);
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
        riskStatus: normalizeStatus(account.riskStatus || (normalizeLifecycleStatus(account.lifecycleStage || account.status) === 'churned' ? 'critical' : 'healthy')),
        tier: normalizeAccountTier(account.tier),
        expansionStatus: normalizeStatus(account.expansionStatus || 'no opportunity'),
        expansionType: account.expansionType ? normalizeStatus(account.expansionType) : '',
      });
    } catch (err) {
      res.status(500).json({ error: "Failed to create persona" });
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

  // ✅ UPDATED: Secondary CSM blocked from editing; Payroll CSM can edit
  app.patch("/api/accounts/:id", authenticate, async (req, res) => {
    const accountId = req.params.id;
    const updates = req.body;
    try {
      const user = (req as any).user;
      const [existingAccount] = await db.select().from(accounts).where(eq(accounts.id, accountId));
      if (!existingAccount) return res.status(404).json({ error: "Account not found" });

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
        const normalizedLifecycle = normalizeLifecycleStatus(updateData.lifecycleStage ?? updateData.status);
        updateData.lifecycleStage = normalizedLifecycle;
        updateData.status = normalizedLifecycle;
        if (!isValidAccountStatus(normalizedLifecycle)) {
          return res.status(400).json({ error: `Invalid lifecycleStage. Allowed: ${ALLOWED_ACCOUNT_STATUSES.join(', ')}` });
        }
      }
      if (updateData.onboardingStage !== undefined) {
        updateData.onboardingStage = normalizeStatus(updateData.onboardingStage);
        if (!ALLOWED_ONBOARDING_STAGES.includes(updateData.onboardingStage)) return res.status(400).json({ error: `Invalid onboardingStage. Allowed: ${ALLOWED_ONBOARDING_STAGES.join(', ')}` });
      }
      if (updateData.riskStatus !== undefined) {
        updateData.riskStatus = normalizeStatus(updateData.riskStatus);
        if (!ALLOWED_RISK_STATUSES.includes(updateData.riskStatus)) return res.status(400).json({ error: `Invalid riskStatus. Allowed: ${ALLOWED_RISK_STATUSES.join(', ')}` });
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

      const changedFields = Object.keys(updateData).filter((field) => {
        const oldVal = (existingAccount as any)[field];
        const newVal = updateData[field];
        return String(oldVal ?? '') !== String(newVal ?? '');
      });

      await db.update(accounts).set(updateData).where(eq(accounts.id, accountId));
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

          const customData: Record<string, any> = {};
          for (const f of customFields) {
            const column = `Custom: ${f.fieldLabel}`;
            const raw = row[column];
            if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
              customData[f.fieldKey] = raw;
            }
          }

          const normalizedLifecycle = normalizeLifecycleStatus(row['Status'] || 'onboarding');
          const legacyStatus = normalizeStatus(row['Status'] || '');
          const accountData: any = {
            name:                    orgName,
            lifecycleStage:          normalizedLifecycle,
            status:                  normalizedLifecycle,
            onboardingStage:         normalizeStatus(row['Onboarding Stage'] || (normalizedLifecycle === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
            riskStatus:              legacyStatus === 'at risk' ? 'at risk' : (normalizedLifecycle === 'churned' ? 'critical' : 'healthy'),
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
            throw new Error(`Invalid status value "${row['Status']}"`);
          }
          if (accountData.billingCycle && !ALLOWED_BILLING_CYCLES.includes(accountData.billingCycle)) throw new Error(`Invalid billing cycle "${row['Billing Cycle']}"`);
          if (!ALLOWED_ONBOARDING_STAGES.includes(accountData.onboardingStage)) throw new Error(`Invalid onboarding stage "${row['Onboarding Stage']}"`);
          if (!ALLOWED_RISK_STATUSES.includes(accountData.riskStatus)) throw new Error(`Invalid risk status "${accountData.riskStatus}"`);
          if (!ALLOWED_EXPANSION_STATUSES.includes(accountData.expansionStatus)) throw new Error(`Invalid expansion status "${row['Expansion Status']}"`);
          if (accountData.expansionType && !ALLOWED_EXPANSION_TYPES.includes(accountData.expansionType)) throw new Error(`Invalid expansion type "${row['Expansion Type']}"`);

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
            break;
          }
        }
        return { ...factor, score };
      }));

      res.json(breakdown);
    } catch (err) {
      console.error("Error creating share link:", err);
      res.status(500).json({ error: "Failed to create share link" });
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

  app.patch("/api/accounts/:id/assignments", authenticate, async (req, res) => {
    const { roleType, csmId, phone } = req.body;
    const normalizedRoleType = String(roleType || '').toLowerCase();
    const accountId = req.params.id;
    try {
      const [existing] = await db.select()
        .from(accountAssignments)
        .where(and(
          eq(accountAssignments.accountId, accountId),
          eq(accountAssignments.roleType, normalizedRoleType),
          eq(accountAssignments.isActive, true)
        ));

      if (['customer-feedback', 'onboarding-feedback', 'support-feedback', 'relationship-feedback'].includes(link.formType)) {
        const { accountId, csat, nps, feedback, customData } = req.body;
        if (!accountId) {
          return res.status(400).json({ error: "accountId is required for customer feedback" });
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
      console.error("Error submitting public form:", err);
      res.status(500).json({ error: "Failed to submit form" });
    }
  });

  app.post("/api/forms/customer-feedback", authenticate, async (req, res) => {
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

      await recomputeAndPersistHealth(accountId, 'feedback_update', user.id);
      res.json(row);
    } catch (err) {
      console.error("Error saving customer feedback:", err);
      res.status(500).json({ error: "Failed to save customer feedback" });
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
      contactLogs.forEach((l) => {
        if (l.changedBy) userIds.add(l.changedBy);
      });
      accountLogs.forEach((l) => {
        if (l.updatedBy) userIds.add(l.updatedBy);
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
      .from(accountContacts)
      .leftJoin(accounts, eq(accountContacts.accountId, accounts.id))
      .leftJoin(contactPersonas, eq(accountContacts.personaId, contactPersonas.id));

      if (!account) return res.status(404).json({ error: "Account not found" });
      res.json({
        ...account,
        lifecycleStage: normalizeLifecycleStatus(account.lifecycleStage || account.status),
        status: normalizeLifecycleStatus(account.lifecycleStage || account.status),
        onboardingStage: normalizeStatus(account.onboardingStage || (normalizeLifecycleStatus(account.lifecycleStage || account.status) === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
        riskStatus: normalizeStatus(account.riskStatus || (normalizeLifecycleStatus(account.lifecycleStage || account.status) === 'churned' ? 'critical' : 'healthy')),
        tier: normalizeAccountTier(account.tier),
        expansionStatus: normalizeStatus(account.expansionStatus || 'no opportunity'),
        expansionType: account.expansionType ? normalizeStatus(account.expansionType) : '',
      });
    } catch (err) {
      console.error("Error fetching contacts:", err);
      res.status(500).json({ error: "Failed to fetch contacts" });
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

  // ✅ UPDATED: Secondary CSM blocked from editing; Payroll CSM can edit
  app.patch("/api/accounts/:id", authenticate, async (req, res) => {
    const accountId = req.params.id;
    const updates = req.body;
    try {
      const user = (req as any).user;
      const [existingAccount] = await db.select().from(accounts).where(eq(accounts.id, accountId));
      if (!existingAccount) return res.status(404).json({ error: "Account not found" });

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

      const allowedFields = [
        'name', 'lifecycleStage', 'status', 'onboardingStage', 'riskStatus', 'tier', 'expansionStatus', 'expansionType', 'arr', 'mrr', 'employees',
        'location', 'modulesPurchased', 'modulesNotAdopted', 'modulesNotAdoptedReason',
        'billingCycle', 'contractSignedDate', 'paymentReceivedDate',
        'subscriptionStartedOn', 'anticipatedGoLiveDate',
        'renewalDate', 'renewalStage', 'renewalProbability', 'forecastArr', 'agreementDocUrl', 'phSalesContact',
        'csmId', 'churnRisk', 'notes', 'customData',
      ];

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

      if (updateData.tier !== undefined) {
        updateData.tier = normalizeAccountTier(updateData.tier);
      }
      if (updateData.lifecycleStage !== undefined || updateData.status !== undefined) {
        const normalizedLifecycle = normalizeLifecycleStatus(updateData.lifecycleStage ?? updateData.status);
        updateData.lifecycleStage = normalizedLifecycle;
        updateData.status = normalizedLifecycle;
        if (!isValidAccountStatus(normalizedLifecycle)) {
          return res.status(400).json({ error: `Invalid lifecycleStage. Allowed: ${ALLOWED_ACCOUNT_STATUSES.join(', ')}` });
        }
      }
      if (updateData.onboardingStage !== undefined) {
        updateData.onboardingStage = normalizeStatus(updateData.onboardingStage);
        if (!ALLOWED_ONBOARDING_STAGES.includes(updateData.onboardingStage)) return res.status(400).json({ error: `Invalid onboardingStage. Allowed: ${ALLOWED_ONBOARDING_STAGES.join(', ')}` });
      }
      if (updateData.riskStatus !== undefined) {
        updateData.riskStatus = normalizeStatus(updateData.riskStatus);
        if (!ALLOWED_RISK_STATUSES.includes(updateData.riskStatus)) return res.status(400).json({ error: `Invalid riskStatus. Allowed: ${ALLOWED_RISK_STATUSES.join(', ')}` });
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

      const changedFields = Object.keys(updateData).filter((field) => {
        const oldVal = (existingAccount as any)[field];
        const newVal = updateData[field];
        return String(oldVal ?? '') !== String(newVal ?? '');
      });

      await db.update(accounts).set(updateData).where(eq(accounts.id, accountId));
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

  app.get("/api/contact-personas", authenticate, async (_req, res) => {
    try {
      const rows = await db.select().from(contactPersonas).orderBy(contactPersonas.name);
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch personas" });
    }
  });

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

  app.patch("/api/accounts/:id/assignments", authenticate, async (req, res) => {
    const { roleType, csmId, phone } = req.body;
    const normalizedRoleType = String(roleType || '').toLowerCase();
    const accountId = req.params.id;
    try {
      const [existing] = await db.select()
        .from(accountAssignments)
        .where(and(
          eq(accountAssignments.accountId, accountId),
          eq(accountAssignments.roleType, normalizedRoleType),
          eq(accountAssignments.isActive, true)
        ));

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
      console.error("Error submitting public form:", err);
      res.status(500).json({ error: "Failed to submit form" });
    }
  });

  app.post("/api/forms/customer-feedback", authenticate, async (req, res) => {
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
      contactLogs.forEach((l) => {
        if (l.changedBy) userIds.add(l.changedBy);
      });
      accountLogs.forEach((l) => {
        if (l.updatedBy) userIds.add(l.updatedBy);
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
      .from(accountContacts)
      .leftJoin(accounts, eq(accountContacts.accountId, accounts.id))
      .leftJoin(contactPersonas, eq(accountContacts.personaId, contactPersonas.id));

      if (!account) return res.status(404).json({ error: "Account not found" });
      res.json({
        ...account,
        lifecycleStage: normalizeLifecycleStatus(account.lifecycleStage || account.status),
        status: normalizeLifecycleStatus(account.lifecycleStage || account.status),
        onboardingStage: normalizeStatus(account.onboardingStage || (normalizeLifecycleStatus(account.lifecycleStage || account.status) === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
        riskStatus: normalizeStatus(account.riskStatus || (normalizeLifecycleStatus(account.lifecycleStage || account.status) === 'churned' ? 'critical' : 'healthy')),
        tier: normalizeAccountTier(account.tier),
        expansionStatus: normalizeStatus(account.expansionStatus || 'no opportunity'),
        expansionType: account.expansionType ? normalizeStatus(account.expansionType) : '',
      });
    } catch (err) {
      console.error("Error fetching contacts:", err);
      res.status(500).json({ error: "Failed to fetch contacts" });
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

  // ✅ UPDATED: Secondary CSM blocked from editing; Payroll CSM can edit
  app.patch("/api/accounts/:id", authenticate, async (req, res) => {
    const accountId = req.params.id;
    const updates = req.body;
    try {
      const user = (req as any).user;
      const [existingAccount] = await db.select().from(accounts).where(eq(accounts.id, accountId));
      if (!existingAccount) return res.status(404).json({ error: "Account not found" });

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

      const allowedFields = [
        'name', 'lifecycleStage', 'status', 'onboardingStage', 'riskStatus', 'tier', 'expansionStatus', 'expansionType', 'arr', 'mrr', 'employees',
        'location', 'modulesPurchased', 'modulesNotAdopted', 'modulesNotAdoptedReason',
        'billingCycle', 'contractSignedDate', 'paymentReceivedDate',
        'subscriptionStartedOn', 'anticipatedGoLiveDate',
        'renewalDate', 'renewalStage', 'renewalProbability', 'forecastArr', 'agreementDocUrl', 'phSalesContact',
        'csmId', 'churnRisk', 'notes', 'customData',
      ];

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

      if (updateData.tier !== undefined) {
        updateData.tier = normalizeAccountTier(updateData.tier);
      }
      if (updateData.lifecycleStage !== undefined || updateData.status !== undefined) {
        const normalizedLifecycle = normalizeLifecycleStatus(updateData.lifecycleStage ?? updateData.status);
        updateData.lifecycleStage = normalizedLifecycle;
        updateData.status = normalizedLifecycle;
        if (!isValidAccountStatus(normalizedLifecycle)) {
          return res.status(400).json({ error: `Invalid lifecycleStage. Allowed: ${ALLOWED_ACCOUNT_STATUSES.join(', ')}` });
        }
      }
      if (updateData.onboardingStage !== undefined) {
        updateData.onboardingStage = normalizeStatus(updateData.onboardingStage);
        if (!ALLOWED_ONBOARDING_STAGES.includes(updateData.onboardingStage)) return res.status(400).json({ error: `Invalid onboardingStage. Allowed: ${ALLOWED_ONBOARDING_STAGES.join(', ')}` });
      }
      if (updateData.riskStatus !== undefined) {
        updateData.riskStatus = normalizeStatus(updateData.riskStatus);
        if (!ALLOWED_RISK_STATUSES.includes(updateData.riskStatus)) return res.status(400).json({ error: `Invalid riskStatus. Allowed: ${ALLOWED_RISK_STATUSES.join(', ')}` });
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

      const changedFields = Object.keys(updateData).filter((field) => {
        const oldVal = (existingAccount as any)[field];
        const newVal = updateData[field];
        return String(oldVal ?? '') !== String(newVal ?? '');
      });

      await db.update(accounts).set(updateData).where(eq(accounts.id, accountId));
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

  app.get("/api/contact-personas", authenticate, async (_req, res) => {
    try {
      const rows = await db.select().from(contactPersonas).orderBy(contactPersonas.name);
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch personas" });
    }
  });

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

  app.patch("/api/accounts/:id/assignments", authenticate, async (req, res) => {
    const { roleType, csmId, phone } = req.body;
    const normalizedRoleType = String(roleType || '').toLowerCase();
    const accountId = req.params.id;
    try {
      const [existing] = await db.select()
        .from(accountAssignments)
        .where(and(
          eq(accountAssignments.accountId, accountId),
          eq(accountAssignments.roleType, normalizedRoleType),
          eq(accountAssignments.isActive, true)
        ));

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
      console.error("Error submitting public form:", err);
      res.status(500).json({ error: "Failed to submit form" });
    }
  });

  app.post("/api/forms/customer-feedback", authenticate, async (req, res) => {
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
      contactLogs.forEach((l) => {
        if (l.changedBy) userIds.add(l.changedBy);
      });
      accountLogs.forEach((l) => {
        if (l.updatedBy) userIds.add(l.updatedBy);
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
      .from(accountContacts)
      .leftJoin(accounts, eq(accountContacts.accountId, accounts.id))
      .leftJoin(contactPersonas, eq(accountContacts.personaId, contactPersonas.id));

      if (!account) return res.status(404).json({ error: "Account not found" });
      res.json({
        ...account,
        lifecycleStage: normalizeLifecycleStatus(account.lifecycleStage || account.status),
        status: normalizeLifecycleStatus(account.lifecycleStage || account.status),
        onboardingStage: normalizeStatus(account.onboardingStage || (normalizeLifecycleStatus(account.lifecycleStage || account.status) === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
        riskStatus: normalizeStatus(account.riskStatus || (normalizeLifecycleStatus(account.lifecycleStage || account.status) === 'churned' ? 'critical' : 'healthy')),
        tier: normalizeAccountTier(account.tier),
        expansionStatus: normalizeStatus(account.expansionStatus || 'no opportunity'),
        expansionType: account.expansionType ? normalizeStatus(account.expansionType) : '',
      });
    } catch (err) {
      console.error("Error fetching contacts:", err);
      res.status(500).json({ error: "Failed to fetch contacts" });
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

  // ✅ UPDATED: Secondary CSM blocked from editing; Payroll CSM can edit
  app.patch("/api/accounts/:id", authenticate, async (req, res) => {
    const accountId = req.params.id;
    const updates = req.body;
    try {
      const user = (req as any).user;
      const [existingAccount] = await db.select().from(accounts).where(eq(accounts.id, accountId));
      if (!existingAccount) return res.status(404).json({ error: "Account not found" });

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

      const allowedFields = [
        'name', 'lifecycleStage', 'status', 'onboardingStage', 'riskStatus', 'tier', 'expansionStatus', 'expansionType', 'arr', 'mrr', 'employees',
        'location', 'modulesPurchased', 'modulesNotAdopted', 'modulesNotAdoptedReason',
        'billingCycle', 'contractSignedDate', 'paymentReceivedDate',
        'subscriptionStartedOn', 'anticipatedGoLiveDate',
        'renewalDate', 'renewalStage', 'renewalProbability', 'forecastArr', 'agreementDocUrl', 'phSalesContact',
        'csmId', 'churnRisk', 'notes', 'customData',
      ];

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

      if (updateData.tier !== undefined) {
        updateData.tier = normalizeAccountTier(updateData.tier);
      }
      if (updateData.lifecycleStage !== undefined || updateData.status !== undefined) {
        const normalizedLifecycle = normalizeLifecycleStatus(updateData.lifecycleStage ?? updateData.status);
        updateData.lifecycleStage = normalizedLifecycle;
        updateData.status = normalizedLifecycle;
        if (!isValidAccountStatus(normalizedLifecycle)) {
          return res.status(400).json({ error: `Invalid lifecycleStage. Allowed: ${ALLOWED_ACCOUNT_STATUSES.join(', ')}` });
        }
      }
      if (updateData.onboardingStage !== undefined) {
        updateData.onboardingStage = normalizeStatus(updateData.onboardingStage);
        if (!ALLOWED_ONBOARDING_STAGES.includes(updateData.onboardingStage)) return res.status(400).json({ error: `Invalid onboardingStage. Allowed: ${ALLOWED_ONBOARDING_STAGES.join(', ')}` });
      }
      if (updateData.riskStatus !== undefined) {
        updateData.riskStatus = normalizeStatus(updateData.riskStatus);
        if (!ALLOWED_RISK_STATUSES.includes(updateData.riskStatus)) return res.status(400).json({ error: `Invalid riskStatus. Allowed: ${ALLOWED_RISK_STATUSES.join(', ')}` });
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

      const changedFields = Object.keys(updateData).filter((field) => {
        const oldVal = (existingAccount as any)[field];
        const newVal = updateData[field];
        return String(oldVal ?? '') !== String(newVal ?? '');
      });

      await db.update(accounts).set(updateData).where(eq(accounts.id, accountId));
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

  app.get("/api/contact-personas", authenticate, async (_req, res) => {
    try {
      const rows = await db.select().from(contactPersonas).orderBy(contactPersonas.name);
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch personas" });
    }
  });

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

  app.patch("/api/accounts/:id/assignments", authenticate, async (req, res) => {
    const { roleType, csmId, phone } = req.body;
    const normalizedRoleType = String(roleType || '').toLowerCase();
    const accountId = req.params.id;
    try {
      const [existing] = await db.select()
        .from(accountAssignments)
        .where(and(
          eq(accountAssignments.accountId, accountId),
          eq(accountAssignments.roleType, normalizedRoleType),
          eq(accountAssignments.isActive, true)
        ));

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
      console.error("Error submitting public form:", err);
      res.status(500).json({ error: "Failed to submit form" });
    }
  });

  app.post("/api/forms/customer-feedback", authenticate, async (req, res) => {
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
      contactLogs.forEach((l) => {
        if (l.changedBy) userIds.add(l.changedBy);
      });
      accountLogs.forEach((l) => {
        if (l.updatedBy) userIds.add(l.updatedBy);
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
      .from(accountContacts)
      .leftJoin(accounts, eq(accountContacts.accountId, accounts.id))
      .leftJoin(contactPersonas, eq(accountContacts.personaId, contactPersonas.id));

      if (!account) return res.status(404).json({ error: "Account not found" });
      res.json({
        ...account,
        lifecycleStage: normalizeLifecycleStatus(account.lifecycleStage || account.status),
        status: normalizeLifecycleStatus(account.lifecycleStage || account.status),
        onboardingStage: normalizeStatus(account.onboardingStage || (normalizeLifecycleStatus(account.lifecycleStage || account.status) === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
        riskStatus: normalizeStatus(account.riskStatus || (normalizeLifecycleStatus(account.lifecycleStage || account.status) === 'churned' ? 'critical' : 'healthy')),
        tier: normalizeAccountTier(account.tier),
        expansionStatus: normalizeStatus(account.expansionStatus || 'no opportunity'),
        expansionType: account.expansionType ? normalizeStatus(account.expansionType) : '',
      });
    } catch (err) {
      console.error("Error fetching contacts:", err);
      res.status(500).json({ error: "Failed to fetch contacts" });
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

  // ✅ UPDATED: Secondary CSM blocked from editing; Payroll CSM can edit
  app.patch("/api/accounts/:id", authenticate, async (req, res) => {
    const accountId = req.params.id;
    const updates = req.body;
    try {
      const user = (req as any).user;
      const [existingAccount] = await db.select().from(accounts).where(eq(accounts.id, accountId));
      if (!existingAccount) return res.status(404).json({ error: "Account not found" });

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

      const allowedFields = [
        'name', 'lifecycleStage', 'status', 'onboardingStage', 'riskStatus', 'tier', 'expansionStatus', 'expansionType', 'arr', 'mrr', 'employees',
        'location', 'modulesPurchased', 'modulesNotAdopted', 'modulesNotAdoptedReason',
        'billingCycle', 'contractSignedDate', 'paymentReceivedDate',
        'subscriptionStartedOn', 'anticipatedGoLiveDate',
        'renewalDate', 'renewalStage', 'renewalProbability', 'forecastArr', 'agreementDocUrl', 'phSalesContact',
        'csmId', 'churnRisk', 'notes', 'customData',
      ];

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

      if (updateData.tier !== undefined) {
        updateData.tier = normalizeAccountTier(updateData.tier);
      }
      if (updateData.lifecycleStage !== undefined || updateData.status !== undefined) {
        const normalizedLifecycle = normalizeLifecycleStatus(updateData.lifecycleStage ?? updateData.status);
        updateData.lifecycleStage = normalizedLifecycle;
        updateData.status = normalizedLifecycle;
        if (!isValidAccountStatus(normalizedLifecycle)) {
          return res.status(400).json({ error: `Invalid lifecycleStage. Allowed: ${ALLOWED_ACCOUNT_STATUSES.join(', ')}` });
        }
      }
      if (updateData.onboardingStage !== undefined) {
        updateData.onboardingStage = normalizeStatus(updateData.onboardingStage);
        if (!ALLOWED_ONBOARDING_STAGES.includes(updateData.onboardingStage)) return res.status(400).json({ error: `Invalid onboardingStage. Allowed: ${ALLOWED_ONBOARDING_STAGES.join(', ')}` });
      }
      if (updateData.riskStatus !== undefined) {
        updateData.riskStatus = normalizeStatus(updateData.riskStatus);
        if (!ALLOWED_RISK_STATUSES.includes(updateData.riskStatus)) return res.status(400).json({ error: `Invalid riskStatus. Allowed: ${ALLOWED_RISK_STATUSES.join(', ')}` });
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

      const changedFields = Object.keys(updateData).filter((field) => {
        const oldVal = (existingAccount as any)[field];
        const newVal = updateData[field];
        return String(oldVal ?? '') !== String(newVal ?? '');
      });

      await db.update(accounts).set(updateData).where(eq(accounts.id, accountId));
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

  app.get("/api/contact-personas", authenticate, async (_req, res) => {
    try {
      const rows = await db.select().from(contactPersonas).orderBy(contactPersonas.name);
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch personas" });
    }
  });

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

  app.patch("/api/accounts/:id/assignments", authenticate, async (req, res) => {
    const { roleType, csmId, phone } = req.body;
    const normalizedRoleType = String(roleType || '').toLowerCase();
    const accountId = req.params.id;
    try {
      const [existing] = await db.select()
        .from(accountAssignments)
        .where(and(
          eq(accountAssignments.accountId, accountId),
          eq(accountAssignments.roleType, normalizedRoleType),
          eq(accountAssignments.isActive, true)
        ));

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
      console.error("Error submitting public form:", err);
      res.status(500).json({ error: "Failed to submit form" });
    }
  });

  app.post("/api/forms/customer-feedback", authenticate, async (req, res) => {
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
      contactLogs.forEach((l) => {
        if (l.changedBy) userIds.add(l.changedBy);
      });
      accountLogs.forEach((l) => {
        if (l.updatedBy) userIds.add(l.updatedBy);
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
      .from(accountContacts)
      .leftJoin(accounts, eq(accountContacts.accountId, accounts.id))
      .leftJoin(contactPersonas, eq(accountContacts.personaId, contactPersonas.id));

      if (!account) return res.status(404).json({ error: "Account not found" });
      res.json({
        ...account,
        lifecycleStage: normalizeLifecycleStatus(account.lifecycleStage || account.status),
        status: normalizeLifecycleStatus(account.lifecycleStage || account.status),
        onboardingStage: normalizeStatus(account.onboardingStage || (normalizeLifecycleStatus(account.lifecycleStage || account.status) === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
        riskStatus: normalizeStatus(account.riskStatus || (normalizeLifecycleStatus(account.lifecycleStage || account.status) === 'churned' ? 'critical' : 'healthy')),
        tier: normalizeAccountTier(account.tier),
        expansionStatus: normalizeStatus(account.expansionStatus || 'no opportunity'),
        expansionType: account.expansionType ? normalizeStatus(account.expansionType) : '',
      });
    } catch (err) {
      console.error("Error fetching contacts:", err);
      res.status(500).json({ error: "Failed to fetch contacts" });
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

  // ✅ UPDATED: Secondary CSM blocked from editing; Payroll CSM can edit
  app.patch("/api/accounts/:id", authenticate, async (req, res) => {
    const accountId = req.params.id;
    const updates = req.body;
    try {
      const user = (req as any).user;
      const [existingAccount] = await db.select().from(accounts).where(eq(accounts.id, accountId));
      if (!existingAccount) return res.status(404).json({ error: "Account not found" });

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

      const allowedFields = [
        'name', 'lifecycleStage', 'status', 'onboardingStage', 'riskStatus', 'tier', 'expansionStatus', 'expansionType', 'arr', 'mrr', 'employees',
        'location', 'modulesPurchased', 'modulesNotAdopted', 'modulesNotAdoptedReason',
        'billingCycle', 'contractSignedDate', 'paymentReceivedDate',
        'subscriptionStartedOn', 'anticipatedGoLiveDate',
        'renewalDate', 'renewalStage', 'renewalProbability', 'forecastArr', 'agreementDocUrl', 'phSalesContact',
        'csmId', 'churnRisk', 'notes', 'customData',
      ];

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

      if (updateData.tier !== undefined) {
        updateData.tier = normalizeAccountTier(updateData.tier);
      }
      if (updateData.lifecycleStage !== undefined || updateData.status !== undefined) {
        const normalizedLifecycle = normalizeLifecycleStatus(updateData.lifecycleStage ?? updateData.status);
        updateData.lifecycleStage = normalizedLifecycle;
        updateData.status = normalizedLifecycle;
        if (!isValidAccountStatus(normalizedLifecycle)) {
          return res.status(400).json({ error: `Invalid lifecycleStage. Allowed: ${ALLOWED_ACCOUNT_STATUSES.join(', ')}` });
        }
      }
      if (updateData.onboardingStage !== undefined) {
        updateData.onboardingStage = normalizeStatus(updateData.onboardingStage);
        if (!ALLOWED_ONBOARDING_STAGES.includes(updateData.onboardingStage)) return res.status(400).json({ error: `Invalid onboardingStage. Allowed: ${ALLOWED_ONBOARDING_STAGES.join(', ')}` });
      }
      if (updateData.riskStatus !== undefined) {
        updateData.riskStatus = normalizeStatus(updateData.riskStatus);
        if (!ALLOWED_RISK_STATUSES.includes(updateData.riskStatus)) return res.status(400).json({ error: `Invalid riskStatus. Allowed: ${ALLOWED_RISK_STATUSES.join(', ')}` });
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

      const changedFields = Object.keys(updateData).filter((field) => {
        const oldVal = (existingAccount as any)[field];
        const newVal = updateData[field];
        return String(oldVal ?? '') !== String(newVal ?? '');
      });

      await db.update(accounts).set(updateData).where(eq(accounts.id, accountId));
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

  app.get("/api/contact-personas", authenticate, async (_req, res) => {
    try {
      const rows = await db.select().from(contactPersonas).orderBy(contactPersonas.name);
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch personas" });
    }
  });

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

  app.patch("/api/accounts/:id/assignments", authenticate, async (req, res) => {
    const { roleType, csmId, phone } = req.body;
    const normalizedRoleType = String(roleType || '').toLowerCase();
    const accountId = req.params.id;
    try {
      const [existing] = await db.select()
        .from(accountAssignments)
        .where(and(
          eq(accountAssignments.accountId, accountId),
          eq(accountAssignments.roleType, normalizedRoleType),
          eq(accountAssignments.isActive, true)
        ));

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
      console.error("Error submitting public form:", err);
      res.status(500).json({ error: "Failed to submit form" });
    }
  });

  app.post("/api/forms/customer-feedback", authenticate, async (req, res) => {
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
      contactLogs.forEach((l) => {
        if (l.changedBy) userIds.add(l.changedBy);
      });
      accountLogs.forEach((l) => {
        if (l.updatedBy) userIds.add(l.updatedBy);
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
      .from(accountContacts)
      .leftJoin(accounts, eq(accountContacts.accountId, accounts.id))
      .leftJoin(contactPersonas, eq(accountContacts.personaId, contactPersonas.id));

      if (!account) return res.status(404).json({ error: "Account not found" });
      res.json({
        ...account,
        lifecycleStage: normalizeLifecycleStatus(account.lifecycleStage || account.status),
        status: normalizeLifecycleStatus(account.lifecycleStage || account.status),
        onboardingStage: normalizeStatus(account.onboardingStage || (normalizeLifecycleStatus(account.lifecycleStage || account.status) === 'onboarding' ? 'kickoff pending' : 'phase 1 live')),
        riskStatus: normalizeStatus(account.riskStatus || (normalizeLifecycleStatus(account.lifecycleStage || account.status) === 'churned' ? 'critical' : 'healthy')),
        tier: normalizeAccountTier(account.tier),
        expansionStatus: normalizeStatus(account.expansionStatus || 'no opportunity'),
        expansionType: account.expansionType ? normalizeStatus(account.expansionType) : '',
      });
    } catch (err) {
      console.error("Error fetching contacts:", err);
      res.status(500).json({ error: "Failed to fetch contacts" });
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

  // ✅ UPDATED: Secondary CSM blocked from editing; Payroll CSM can edit
  app.patch("/api/accounts/:id", authenticate, async (req, res) => {
    const accountId = req.params.id;
    const updates = req.body;
    try {
      const user = (req as any).user;
      const [existingAccount] = await db.select().from(accounts).where(eq(accounts.id, accountId));
      if (!existingAccount) return res.status(404).json({ error: "Account not found" });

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

      const allowedFields = [
        'name', 'lifecycleStage', 'status', 'onboardingStage', 'riskStatus', 'tier', 'expansionStatus', 'expansionType', 'arr', 'mrr', 'employees',
        'location', 'modulesPurchased', 'modulesNotAdopted', 'modulesNotAdoptedReason',
        'billingCycle', 'contractSignedDate', 'paymentReceivedDate',
        'subscriptionStartedOn', 'anticipatedGoLiveDate',
        'renewalDate', 'renewalStage', 'renewalProbability', 'forecastArr', 'agreementDocUrl', 'phSalesContact',
        'csmId', 'churnRisk', 'notes', 'customData',
      ];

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

      if (updateData.tier !== undefined) {
        updateData.tier = normalizeAccountTier(updateData.tier);
      }
      if (updateData.lifecycleStage !== undefined || updateData.status !== undefined) {
        const normalizedLifecycle = normalizeLifecycleStatus(updateData.lifecycleStage ?? updateData.status);
        updateData.lifecycleStage = normalizedLifecycle;
        updateData.status = normalizedLifecycle;
        if (!isValidAccountStatus(normalizedLifecycle)) {
          return res.status(400).json({ error: `Invalid lifecycleStage. Allowed: ${ALLOWED_ACCOUNT_STATUSES.join(', ')}` });
        }
      }
      if (updateData.onboardingStage !== undefined) {
        updateData.onboardingStage = normalizeStatus(updateData.onboardingStage);
        if (!ALLOWED_ONBOARDING_STAGES.includes(updateData.onboardingStage)) return res.status(400).json({ error: `Invalid onboardingStage. Allowed: ${ALLOWED_ONBOARDING_STAGES.join(', ')}` });
      }
      if (updateData.riskStatus !== undefined) {
        updateData.riskStatus = normalizeStatus(updateData.riskStatus);
        if (!ALLOWED_RISK_STATUSES.includes(updateData.riskStatus)) return res.status(400).json({ error: `Invalid riskStatus. Allowed: ${ALLOWED_RISK_STATUSES.join(', ')}` });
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

      const changedFields = Object.keys(updateData).filter((field) => {
        const oldVal = (existingAccount as any)[field];
        const newVal = updateData[field];
        return String(oldVal ?? '') !== String(newVal ?? '');
      });

      await db.update(accounts).set(updateData).where(eq(accounts.id, accountId));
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

  app.get("/api/contact-personas", authenticate, async (_req, res) => {
    try {
      const rows = await db.select().from(contactPersonas).orderBy(contactPersonas.name);
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch personas" });
    }
  });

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

  app.patch("/api/accounts/:id/assignments", authenticate, async (req, res) => {
    const { roleType, csmId, phone } = req.body;
    const normalizedRoleType = String(roleType || '').toLowerCase();
    const accountId = req.params.id;
    try {
      const [existing] = await db.select()
        .from(accountAssignments)
        .where(and(
          eq(accountAssignments.accountId, accountId),
          eq(accountAssignments.roleType, normalizedRoleType),
          eq(accountAssignments.isActive, true)
        ));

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
      console.error("Error submitting public form:", err);
      res.status(500).json({ error: "Failed to submit form" });
    }
  });

  app.post("/api/forms/customer-feedback", authenticate, async (req, res) => {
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
      contactLogs.forEach((l) => {
        if (l.changedBy) userIds.add(l.changedBy);
      });
      accountLogs.forEach((l) => {
        if (l.updatedBy) userIds.add(l.updatedBy);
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

  app.get("/api/knowledge-base", authenticate, async (_req, res) => {
    try {
      const rows = await db.select().from(fieldConfig)
        .where(eq(fieldConfig.section, 'knowledge_base'))
        .orderBy(fieldConfig.sortOrder);
      res.json(rows.map((r: any) => ({
        id: r.id,
        question: r.fieldLabel,
        answer: String(r.dropdownOptions || ''),
        showInPortalHelp: String(r.fieldType || '').toLowerCase() === 'true',
      })));
    } catch {
      res.status(500).json({ error: "Failed to fetch knowledge base" });
    }
  });

  app.post("/api/knowledge-base", authenticate, isAdmin, async (req, res) => {
    try {
      const { question, answer, showInPortalHelp } = req.body || {};
      if (!question || !answer) return res.status(400).json({ error: "question and answer are required" });
      const [row] = await db.insert(fieldConfig).values({
        id: crypto.randomUUID(),
        fieldKey: `kb_${Date.now()}`,
        fieldLabel: String(question).trim(),
        fieldType: showInPortalHelp ? 'true' : 'false',
        showInTable: false,
        showInDetail: false,
        isRequired: false,
        isCustom: true,
        dropdownOptions: String(answer).trim(),
        section: 'knowledge_base',
        sortOrder: Date.now(),
        isActive: true,
        createdBy: null,
        updatedAt: new Date(),
      }).returning();
      res.status(201).json(row);
    } catch {
      res.status(500).json({ error: "Failed to create FAQ" });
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
      const allAccounts    = await db.select().from(accounts);
      const allUsers       = await db.select().from(users).where(eq(users.role, 'csm'));
      const allAssignments = await db.select().from(accountAssignments).where(eq(accountAssignments.isActive, true));
      const allTickets = await db.select().from(supportTickets);

      const totalArr   = allAccounts.reduce((sum, acc) => sum + Number(acc.arr || 0), 0);
      const avgHealth  = allAccounts.length > 0
        ? Math.round(allAccounts.reduce((sum, acc) => sum + (acc.health || 0), 0) / allAccounts.length)
        : 0;
      const churnRiskArr = allAccounts
        .filter(acc => (acc.health || 0) < 50)
        .reduce((sum, acc) => sum + Number(acc.arr || 0), 0);

      const csmPerformance = await Promise.all(allUsers.map(async (user) => {
        const userAssignments = allAssignments.filter(a => a.csmId === user.id);
        const userAccountIds  = userAssignments.map(a => a.accountId);
        const userAccounts    = allAccounts.filter(acc => userAccountIds.includes(acc.id));
        const userArr         = userAccounts.reduce((sum, acc) => sum + Number(acc.arr || 0), 0);
        const userChurnedArr  = userAccounts
          .filter((acc: any) => normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'churned')
          .reduce((sum, acc) => sum + Number(acc.arr || 0), 0);
        const userNrr = userArr > 0 ? Number((((userArr - userChurnedArr) / userArr) * 100).toFixed(2)) : 100;
        const userAvgHealth   = userAccounts.length > 0
          ? Math.round(userAccounts.reduce((sum, acc) => sum + (acc.health || 0), 0) / userAccounts.length)
          : 0;
        return { name: user.name, accounts: userAccounts.length, arr: `$${(userArr / 1000000).toFixed(1)}M`, health: userAvgHealth, nrr: userNrr };
      }));

      const healthData = [
        { name: 'Advocacy', value: allAccounts.filter(a => (a.health || 0) >= 90).length, color: '#8b5cf6' },
        { name: 'Green', value: allAccounts.filter(a => (a.health || 0) >= 70 && (a.health || 0) < 90).length, color: '#10b981' },
        { name: 'Amber', value: allAccounts.filter(a => (a.health || 0) >= 40 && (a.health || 0) < 70).length, color: '#f59e0b' },
        { name: 'Red',   value: allAccounts.filter(a => (a.health || 0) < 40).length,  color: '#f43f5e' },
      ];

      const atRisk = allAccounts
        .filter(a => (a.health || 0) < 60)
        .sort((a, b) => (a.health || 0) - (b.health || 0))
        .slice(0, 5)
        .map(a => ({
          name: a.name, arr: `$${(Number(a.arr || 0) / 1000).toFixed(0)}k`,
          health: a.health, reason: (a.health || 0) < 40 ? 'Critical Health' : 'Low Adoption',
        }));

      const activeAccounts = allAccounts.filter((acc) => normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'live').length;
      const onboardingAccounts = allAccounts.filter((acc) => normalizeLifecycleStatus(acc.lifecycleStage || acc.status) === 'onboarding').length;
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
        totalAccounts: allAccounts.length,
        activeAccounts,
        onboardingAccounts,
        churnedAccounts: churnedAccounts.length,
        closedAccounts,
        totalCsms: allUsers.length,
        totalArr: `$${(totalArr / 1000000).toFixed(1)}M`,
        activeCsms: allUsers.length,
        avgHealth: `${avgHealth}%`,
        churnRisk: `$${(churnRiskArr / 1000).toFixed(0)}k`,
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
        myAccounts = await db.select().from(accounts);
        myQbrs = await db.select().from(qbr);
        myTickets = await db.select().from(supportTickets);
      } else {
        const myAssignments = await db.select({ accountId: accountAssignments.accountId })
          .from(accountAssignments)
          .where(and(eq(accountAssignments.csmId, userId), eq(accountAssignments.isActive, true)));
        const myAccountIds = myAssignments.map(a => a.accountId);
        myAccounts = myAccountIds.length === 0 ? [] : await db.select().from(accounts).where(inArray(accounts.id, myAccountIds));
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

      const totalArr  = myAccounts.reduce((sum, acc) => sum + Number(acc.arr || 0), 0);
      const avgHealth = myAccounts.length > 0
        ? Math.round(myAccounts.reduce((sum, acc) => sum + (acc.health || 0), 0) / myAccounts.length)
        : 0;
      const healthData = [
        { name: 'Advocacy', value: myAccounts.filter(a => (a.health || 0) >= 90).length, color: '#8b5cf6' },
        { name: 'Green', value: myAccounts.filter(a => (a.health || 0) >= 70 && (a.health || 0) < 90).length, color: '#10b981' },
        { name: 'Amber', value: myAccounts.filter(a => (a.health || 0) >= 40 && (a.health || 0) < 70).length, color: '#f59e0b' },
        { name: 'Red',   value: myAccounts.filter(a => (a.health || 0) < 40).length,  color: '#f43f5e' },
      ];
      const atRisk = myAccounts
        .filter(a => (a.health || 0) < 60)
        .sort((a, b) => (a.health || 0) - (b.health || 0))
        .slice(0, 5)
        .map(a => ({
          name: a.name, arr: `$${(Number(a.arr || 0) / 1000).toFixed(0)}k`,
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
        totalAccounts: myAccounts.length,
        totalArr: `$${(totalArr / 1000000).toFixed(1)}M`,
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
        scopedAccounts = await db.select().from(accounts);
      } else {
        const myAssignments = await db.select({ accountId: accountAssignments.accountId })
          .from(accountAssignments)
          .where(and(eq(accountAssignments.csmId, userId), eq(accountAssignments.isActive, true)));
        const myAccountIds = myAssignments.map((a) => a.accountId);
        scopedAccounts = myAccountIds.length === 0 ? [] : await db.select().from(accounts).where(inArray(accounts.id, myAccountIds));
      }

      const totalAccounts = scopedAccounts.length;
      const activeAccounts = scopedAccounts.filter((a) => normalizeLifecycleStatus(a.lifecycleStage || a.status) === 'live').length;
      const onboardingAccounts = scopedAccounts.filter((a) => normalizeLifecycleStatus(a.lifecycleStage || a.status) === 'onboarding').length;
      const churnedAccounts = scopedAccounts.filter((a) => normalizeLifecycleStatus(a.lifecycleStage || a.status) === 'churned').length;
      const closedAccounts = scopedAccounts.filter((a) => normalizeLifecycleStatus(a.lifecycleStage || a.status) === 'closed').length;
      const atRiskAccounts = scopedAccounts.filter((a) => ['live', 'onboarding'].includes(normalizeLifecycleStatus(a.lifecycleStage || a.status)) && Number(a.health || 0) < 60).length;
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
      if (status === 'Completed') await recomputeAndPersistHealth(accountId, 'qbr_update', (req as any).user?.id);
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

      await db.update(qbr).set({
        status, outcome, risks, nextSteps, healthBefore, healthAfter,
        completedDate: completedDate ? new Date(completedDate) : null,
        scheduledDate: scheduledDate ? new Date(scheduledDate) : undefined,
      }).where(eq(qbr.id, req.params.id));

      if (status === 'Completed') await recomputeAndPersistHealth(existingQbr.accountId, 'qbr_update', (req as any).user?.id);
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
      res.json({ success: true, accountId });
    } catch (err) {
      res.status(500).json({ error: "Failed to create churn record" });
    }
  });

  app.get("/api/leaderboard", authenticate, async (req, res) => {
    try {
      const allUsers       = await db.select().from(users).where(eq(users.role, 'csm'));
      const allAssignments = await db.select().from(accountAssignments).where(eq(accountAssignments.isActive, true));
      const allAccounts    = await db.select().from(accounts);
      const allQbrs        = await db.select().from(qbr);

      const leaderboard = allUsers.map(user => {
        const userAssignments = allAssignments.filter(a => a.csmId === user.id);
        const userAccountIds  = userAssignments.map(a => a.accountId);
        const userAccounts    = allAccounts.filter(acc => userAccountIds.includes(acc.id));
        const userQbrs        = allQbrs.filter(q => q.csmId === user.id && q.status === 'Completed');
        const avgHealth       = userAccounts.length > 0
          ? Math.round(userAccounts.reduce((s, a) => s + (a.health || 0), 0) / userAccounts.length)
          : 0;
        const totalArr        = userAccounts.reduce((s, a) => s + Number(a.arr || 0), 0);
        const score           = (avgHealth * 0.4) + (userQbrs.length * 5) + (userAccounts.length * 2);
        return {
          id: user.id, name: user.name, email: user.email,
          accounts: userAccounts.length, avgHealth, qbrsCompleted: userQbrs.length,
          arr: `$${(totalArr / 1000000).toFixed(1)}M`, score: Math.round(score),
          streak: user.streak || 0, points: user.points || 0,
        };
      }).sort((a, b) => b.score - a.score);

      res.json(leaderboard);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch leaderboard" });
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
