import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import cookieParser from "cookie-parser";
import { db } from './src/db';
import { users, healthConfig, accounts, qbr, accountAssignments,
  accountContacts, fieldConfig, assignmentLogs, onboarding,
  churnRecords, goals, interactions } from './src/db/schema';
import { eq, desc, and, gte, or, inArray } from "drizzle-orm";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { recalculateHealthScores } from "./src/services/healthService";

const JWT_SECRET = process.env.NEXTAUTH_SECRET || "super-secret-key";

async function startServer() {
  const app = express();
  const PORT = 3000;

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

  app.get("/api/admin/field-config", authenticate, isAdmin, async (req, res) => {
    try {
      const config = await db.select().from(fieldConfig).orderBy(fieldConfig.sortOrder);
      res.json(config);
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
    const { type, date, summary, nextAction, nextActionDate } = req.body;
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
      let query;
      if (user.role === 'admin') {
        query = db.select({
          id: accounts.id, name: accounts.name, status: accounts.status,
          tier: accounts.tier, health: accounts.health, arr: accounts.arr,
          mrr: accounts.mrr, employees: accounts.employees, location: accounts.location,
          modulesPurchased: accounts.modulesPurchased, renewalDate: accounts.renewalDate,
          csmId: accounts.csmId, csmName: users.name, churnRisk: accounts.churnRisk,
          notes: accounts.notes, customData: accounts.customData, createdAt: accounts.createdAt,
        })
        .from(accounts)
        .leftJoin(users, eq(accounts.csmId, users.id))
        .orderBy(desc(accounts.createdAt));
      } else {
        // ✅ Returns csmRole so frontend can filter My Accounts vs All Assigned
        query = db.select({
          id: accounts.id, name: accounts.name, status: accounts.status,
          tier: accounts.tier, health: accounts.health, arr: accounts.arr,
          mrr: accounts.mrr, employees: accounts.employees, location: accounts.location,
          modulesPurchased: accounts.modulesPurchased, renewalDate: accounts.renewalDate,
          csmId: accounts.csmId, csmName: users.name, churnRisk: accounts.churnRisk,
          notes: accounts.notes, customData: accounts.customData, createdAt: accounts.createdAt,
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
      }
      const results = await query;
      res.json(results);
    } catch (err) {
      console.error("Error fetching accounts:", err);
      res.status(500).json({ error: "Failed to fetch accounts" });
    }
  });

  app.post("/api/accounts", authenticate, isAdmin, async (req, res) => {
    const data = req.body;
    try {
      const [newAccount] = await db.insert(accounts).values({
        id: crypto.randomUUID(),
        ...data,
        createdAt: new Date(),
      }).returning();
      res.json(newAccount);
    } catch (err) {
      console.error("Error creating account:", err);
      res.status(500).json({ error: "Failed to create account" });
    }
  });

  app.get("/api/accounts/sample-csv", authenticate, isAdmin, async (req, res) => {
    try {
      const headers = [
        "ID (Optional for update)",
        "Organization Name", "Status", "Category", "ARR", "MRR",
        "Location", "Total Employees", "Billing Cycle",
        "Contract Signed Date", "Payment Received Date",
        "Subscription Started On", "Anticipated Go Live Date",
        "Subscription Renewal On", "Agreement Doc URL", "PH Sales Contact",
        "Modules Purchased", "Modules Not Adopted", "Modules Not Adopted Reason", "Notes",
        "Primary CSM Email", "Secondary CSM Email", "Payroll CSM Email",
        "Primary Contact Name", "Primary Contact Email", "Primary Contact Phone", "Primary Contact Designation",
        "Secondary Contact Name", "Secondary Contact Email", "Secondary Contact Phone",
        "HR Contact Name", "HR Contact Email",
        "Finance Contact Name", "Finance Contact Email",
      ];
      const sampleRow = [
        "", "Acme Corp", "Live", "Gold", "120000", "10000",
        "Mumbai, India", "500", "Yearly",
        "2025-01-15", "2025-01-20", "2025-02-01", "2025-03-01",
        "2026-01-31", "https://drive.google.com/sample", "John Sales",
        "Payroll,Attendance,Leave", "Leave", "Training pending", "Key account",
        "csm@yourcompany.com", "", "",
        "Raj Kumar", "raj@acme.com", "+91-9999999999", "HR Manager",
        "", "", "", "", "", "", "",
      ];
      const csvContent = [headers.join(','), sampleRow.join(',')].join('\n');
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
    const results = { created: 0, updated: 0, errors: [] as string[], failedRows: [] as any[] };

    try {
      for (const row of data) {
        try {
          const orgName = row['Organization Name'];
          if (!orgName) {
            results.errors.push('Row skipped: Missing Organization Name');
            results.failedRows.push({ ...row, __error: 'Missing Organization Name' });
            continue;
          }

          const accountData: any = {
            name:                    orgName,
            status:                  row['Status']                    || 'Onboarding started',
            tier:                    row['Category']                  || 'Bronze',
            arr:                     row['ARR']                       || '0',
            mrr:                     row['MRR']                       || '0',
            location:                row['Location']                  || null,
            employees:               row['Total Employees']           ? Number(row['Total Employees']) : null,
            billingCycle:            row['Billing Cycle']             || null,
            contractSignedDate:      row['Contract Signed Date']      ? new Date(row['Contract Signed Date']) : null,
            paymentReceivedDate:     row['Payment Received Date']     ? new Date(row['Payment Received Date']) : null,
            subscriptionStartedOn:   row['Subscription Started On']   ? new Date(row['Subscription Started On']) : null,
            anticipatedGoLiveDate:   row['Anticipated Go Live Date']  ? new Date(row['Anticipated Go Live Date']) : null,
            renewalDate:             row['Subscription Renewal On']   ? new Date(row['Subscription Renewal On']) : new Date(Date.now() + 365*24*60*60*1000),
            agreementDocUrl:         row['Agreement Doc URL']         || null,
            phSalesContact:          row['PH Sales Contact']          || null,
            modulesPurchased:        row['Modules Purchased']         || null,
            modulesNotAdopted:       row['Modules Not Adopted']       || null,
            modulesNotAdoptedReason: row['Modules Not Adopted Reason']|| null,
            notes:                   row['Notes']                     || null,
            customData:              '{}',
            churnRisk:               false,
          };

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
            { col: 'Payroll CSM Email',   role: 'payroll' },
          ];
          for (const { col, role } of csmRoles) {
            const email = row[col];
            if (!email) continue;
            const csm = allUsers.find(u => u.email.toLowerCase() === email.toLowerCase());
            if (!csm) continue;
            await db.update(accountAssignments)
              .set({ isActive: false })
              .where(and(eq(accountAssignments.accountId, accountId), eq(accountAssignments.roleType, role)));
            await db.insert(accountAssignments).values({
              id: crypto.randomUUID(), accountId, csmId: csm.id, roleType: role,
              assignedBy: (req as any).user.id, assignedAt: new Date(), isActive: true,
            });
          }

          const contactDefs = [
            { prefix: 'Primary Contact',   type: 'primary' },
            { prefix: 'Secondary Contact', type: 'secondary' },
            { prefix: 'HR Contact',        type: 'hr_management' },
            { prefix: 'Finance Contact',   type: 'finance' },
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
        id: accounts.id, name: accounts.name, status: accounts.status,
        tier: accounts.tier, health: accounts.health, arr: accounts.arr,
        mrr: accounts.mrr, employees: accounts.employees, location: accounts.location,
        modulesPurchased: accounts.modulesPurchased,
        billingCycle: accounts.billingCycle,
        contractSignedDate: accounts.contractSignedDate,
        paymentReceivedDate: accounts.paymentReceivedDate,
        subscriptionStartedOn: accounts.subscriptionStartedOn,
        anticipatedGoLiveDate: accounts.anticipatedGoLiveDate,
        renewalDate: accounts.renewalDate,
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
      res.json(account);
    } catch (err) {
      console.error("Error fetching account:", err);
      res.status(500).json({ error: "Failed to fetch account" });
    }
  });

  // ✅ UPDATED: Secondary CSM blocked from editing; Payroll CSM can edit
  app.patch("/api/accounts/:id", authenticate, async (req, res) => {
    const accountId = req.params.id;
    const updates = req.body;
    try {
      const user = (req as any).user;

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
        'name', 'status', 'tier', 'health', 'arr', 'mrr', 'employees',
        'location', 'modulesPurchased', 'modulesNotAdopted', 'modulesNotAdoptedReason',
        'billingCycle', 'contractSignedDate', 'paymentReceivedDate',
        'subscriptionStartedOn', 'anticipatedGoLiveDate',
        'renewalDate', 'agreementDocUrl', 'phSalesContact',
        'csmId', 'churnRisk', 'notes', 'customData',
      ];

      const updateData: any = {};
      allowedFields.forEach(field => {
        if (updates[field] !== undefined) updateData[field] = updates[field];
      });

      if (updateData.customData && typeof updateData.customData !== 'string') {
        updateData.customData = JSON.stringify(updateData.customData);
      }

      await db.update(accounts).set(updateData).where(eq(accounts.id, accountId));
      res.json({ success: true });
    } catch (err) {
      console.error("Error updating account:", err);
      res.status(500).json({ error: "Failed to update account" });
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
      const activeFactors = Object.values(latestConfig).filter(f => f.isActive);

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
          case 'last_login':     score = 85; break;
          case 'support_volume': score = account.tier === 'Platinum' ? 95 : 75; break;
          case 'nps_sentiment':  score = 80; break;
        }
        return { ...factor, score };
      }));

      res.json(breakdown);
    } catch (err) {
      console.error("Error fetching health breakdown:", err);
      res.status(500).json({ error: "Failed to fetch health breakdown" });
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
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch assignments" });
    }
  });

  app.patch("/api/accounts/:id/assignments", authenticate, async (req, res) => {
    const { roleType, csmId, phone } = req.body;
    const accountId = req.params.id;
    try {
      const [existing] = await db.select()
        .from(accountAssignments)
        .where(and(
          eq(accountAssignments.accountId, accountId),
          eq(accountAssignments.roleType, roleType),
          eq(accountAssignments.isActive, true)
        ));

      if (existing) {
        if (existing.csmId === csmId && existing.phone === phone) {
          return res.json({ success: true, message: "No changes needed" });
        }
        await db.update(accountAssignments).set({ isActive: false }).where(eq(accountAssignments.id, existing.id));
        await db.insert(assignmentLogs).values({
          accountId, roleType,
          previousCsmId: existing.csmId,
          newCsmId: csmId,
          changedBy: (req as any).user.id,
          changedAt: new Date(),
        });
      } else {
        await db.insert(assignmentLogs).values({
          accountId, roleType,
          previousCsmId: null,
          newCsmId: csmId,
          changedBy: (req as any).user.id,
          changedAt: new Date(),
        });
      }

      await db.insert(accountAssignments).values({
        accountId, csmId, roleType, phone,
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

      const userIds = new Set<string>();
      logs.forEach(l => {
        if (l.newCsmId)      userIds.add(l.newCsmId);
        if (l.previousCsmId) userIds.add(l.previousCsmId);
        if (l.changedBy)     userIds.add(l.changedBy);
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
      res.json(formattedLogs);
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
    const { contactType, name, designation, email, phone } = req.body;
    const accountId = req.params.id;
    try {
      const [existing] = await db.select().from(accountContacts)
        .where(and(eq(accountContacts.accountId, accountId), eq(accountContacts.contactType, contactType)));

      if (existing) {
        await db.update(accountContacts).set({
          name, designation, email, phone,
          updatedBy: (req as any).user.id,
          updatedAt: new Date(),
        }).where(eq(accountContacts.id, existing.id));
      } else {
        await db.insert(accountContacts).values({
          accountId, contactType, name, designation, email, phone,
          updatedBy: (req as any).user.id,
          updatedAt: new Date(),
        });
      }
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: "Failed to save contact" });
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
        await db.update(accounts).set({ status: stageToStatus[stage] }).where(eq(accounts.id, accountId));
      }
      res.json(result[0]);
    } catch (err) {
      console.error('Error saving onboarding', err);
      res.status(500).json({ error: 'Failed to save onboarding' });
    }
  });

  // ── Admin Routes ─────────────────────────────────────────────
  app.get("/api/admin/stats", authenticate, isAdmin, async (req, res) => {
    try {
      const allAccounts    = await db.select().from(accounts);
      const allUsers       = await db.select().from(users).where(eq(users.role, 'csm'));
      const allAssignments = await db.select().from(accountAssignments).where(eq(accountAssignments.isActive, true));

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
        const userAvgHealth   = userAccounts.length > 0
          ? Math.round(userAccounts.reduce((sum, acc) => sum + (acc.health || 0), 0) / userAccounts.length)
          : 0;
        return { name: user.name, accounts: userAccounts.length, arr: `$${(userArr / 1000000).toFixed(1)}M`, health: userAvgHealth };
      }));

      const healthData = [
        { name: 'Green', value: allAccounts.filter(a => (a.health || 0) >= 70).length, color: '#10b981' },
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

      const churnedArr = await db.select().from(churnRecords);
      const totalChurnedArr = churnedArr.reduce((s: number, r: any) => s + Number(r.arrLost || 0), 0);
      const nrr = totalArr > 0
        ? Math.round(((totalArr) / (totalArr + totalChurnedArr)) * 110)
        : 100;

      res.json({
        totalAccounts: allAccounts.length,
        totalCsms: allUsers.length,
        totalArr: `$${(totalArr / 1000000).toFixed(1)}M`,
        activeCsms: allUsers.length,
        avgHealth: `${avgHealth}%`,
        churnRisk: `$${(churnRiskArr / 1000).toFixed(0)}k`,
        csmPerformance, healthData, nrr, atRisk,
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
      if (userRole === 'admin') {
        myAccounts = await db.select().from(accounts);
      } else {
        const myAssignments = await db.select({ accountId: accountAssignments.accountId })
          .from(accountAssignments)
          .where(and(eq(accountAssignments.csmId, userId), eq(accountAssignments.isActive, true)));
        const myAccountIds = myAssignments.map(a => a.accountId);
        myAccounts = myAccountIds.length === 0 ? [] : await db.select().from(accounts).where(inArray(accounts.id, myAccountIds));
      }
      const totalArr  = myAccounts.reduce((sum, acc) => sum + Number(acc.arr || 0), 0);
      const avgHealth = myAccounts.length > 0
        ? Math.round(myAccounts.reduce((sum, acc) => sum + (acc.health || 0), 0) / myAccounts.length)
        : 0;
      const healthData = [
        { name: 'Green', value: myAccounts.filter(a => (a.health || 0) >= 70).length, color: '#10b981' },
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
      res.json({ totalAccounts: myAccounts.length, totalArr: `$${(totalArr / 1000000).toFixed(1)}M`, avgHealth: `${avgHealth}%`, healthData, atRisk });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch stats" });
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
      res.json(row);
    } catch (err) {
      res.status(500).json({ error: "Failed to create QBR" });
    }
  });

  app.patch("/api/qbr/:id", authenticate, async (req, res) => {
    const { status, outcome, risks, nextSteps, healthBefore, healthAfter, completedDate, scheduledDate } = req.body;
    try {
      await db.update(qbr).set({
        status, outcome, risks, nextSteps, healthBefore, healthAfter,
        completedDate: completedDate ? new Date(completedDate) : null,
        scheduledDate: scheduledDate ? new Date(scheduledDate) : undefined,
      }).where(eq(qbr.id, req.params.id));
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
      let rows;
      if (userRole === 'admin') {
        rows = await db.select({
          id: churnRecords.id, accountId: churnRecords.accountId, accountName: accounts.name,
          csmId: churnRecords.csmId, csmName: users.name,
          churnDate: churnRecords.churnDate, reason: churnRecords.reason,
          arrLost: churnRecords.arrLost, mrrLost: churnRecords.mrrLost,
          quarter: churnRecords.quarter, notes: churnRecords.notes,
        })
        .from(churnRecords)
        .leftJoin(accounts, eq(churnRecords.accountId, accounts.id))
        .leftJoin(users, eq(churnRecords.csmId, users.id))
        .orderBy(desc(churnRecords.churnDate));
      } else {
        rows = await db.select({
          id: churnRecords.id, accountId: churnRecords.accountId, accountName: accounts.name,
          csmId: churnRecords.csmId, csmName: users.name,
          churnDate: churnRecords.churnDate, reason: churnRecords.reason,
          arrLost: churnRecords.arrLost, mrrLost: churnRecords.mrrLost,
          quarter: churnRecords.quarter, notes: churnRecords.notes,
        })
        .from(churnRecords)
        .leftJoin(accounts, eq(churnRecords.accountId, accounts.id))
        .leftJoin(users, eq(churnRecords.csmId, users.id))
        .where(eq(churnRecords.csmId, userId))
        .orderBy(desc(churnRecords.churnDate));
      }
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch churn records" });
    }
  });

  app.post("/api/churn-records", authenticate, isAdmin, async (req, res) => {
    const { accountId, reason, arrLost, mrrLost, quarter, notes } = req.body;
    try {
      const [row] = await db.insert(churnRecords).values({
        id: crypto.randomUUID(),
        accountId, csmId: (req as any).user.id,
        churnDate: new Date(),
        reason, arrLost: String(arrLost), mrrLost: String(mrrLost),
        quarter, notes,
      }).returning();
      res.json(row);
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
  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(path.join(process.cwd(), 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.join(process.cwd(), 'dist', 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}

startServer();
