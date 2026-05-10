import { db } from '../db';
import { accounts, qbr, supportTickets, customerFeedback, interactions } from '../db/schema';
import { eq, and, gte, desc } from 'drizzle-orm';
import { subDays } from 'date-fns';

export interface HealthFactorConfig {
  factorKey: string;
  factorLabel: string;
  weight: number;
  isActive: boolean;
}

/**
 * Recalculates health scores for all active accounts based on the provided configuration.
 * Pulls real metrics (QBRs, renewal dates, etc.) and applies the weighted formula.
 */
export async function recalculateHealthScores(config: HealthFactorConfig[]) {
  console.log('Starting production health score recalculation...');
  
  try {
    // 1. Fetch all accounts
    const allAccounts = await db.select().from(accounts);
    
    // 2. Define the scoring logic for each factor
    const calculateScore = async (account: any, factor: HealthFactorConfig) => {
      switch (factor.factorKey) {
        case 'qbr_completion': {
          // Calculate QBR completion rate in the last 180 days
          const sixMonthsAgo = subDays(new Date(), 180);
          const qbrs = await db.select()
            .from(qbr)
            .where(and(
              eq(qbr.accountId, account.id),
              gte(qbr.scheduledDate, sixMonthsAgo)
            ));
          
          if (qbrs.length === 0) return 70; // Neutral if no QBRs scheduled
          const completed = qbrs.filter(q => q.status === 'Completed').length;
          return Math.round((completed / qbrs.length) * 100);
        }
        case 'module_adoption': {
          // Count modules in the comma-separated string
          const modulesList = account.modulesPurchased ? account.modulesPurchased.split(',').filter(Boolean) : [];
          const totalPossibleModules = 5; // Assuming 5 total modules available in the platform
          return Math.min(100, Math.round((modulesList.length / totalPossibleModules) * 100));
        }
        case 'last_login': {
          const [lastInteraction] = await db.select({ createdAt: interactions.createdAt })
            .from(interactions)
            .where(eq(interactions.accountId, account.id))
            .orderBy(desc(interactions.createdAt))
            .limit(1);
          if (!lastInteraction?.createdAt) return 40;
          const days = Math.ceil((new Date().getTime() - new Date(lastInteraction.createdAt).getTime()) / (1000 * 60 * 60 * 24));
          if (days <= 7) return 100;
          if (days <= 30) return 85;
          if (days <= 60) return 65;
          return 40;
        }
        case 'support_volume': {
          const thirtyDaysAgo = subDays(new Date(), 30);
          const ticketRows = await db.select()
            .from(supportTickets)
            .where(and(
              eq(supportTickets.accountId, account.id),
              gte(supportTickets.createdAt, thirtyDaysAgo),
            ));
          const openCount = ticketRows.filter(t => !['Resolved', 'Closed'].includes(String(t.status))).length;
          if (openCount === 0) return 100;
          if (openCount <= 2) return 85;
          if (openCount <= 5) return 65;
          return 35;
        }
        case 'renewal_proximity': {
          const now = new Date();
          const renewal = new Date(account.renewalDate);
          const daysToRenewal = Math.ceil((renewal.getTime() - now.getTime()) / (1000 * 3600 * 24));
          
          if (daysToRenewal < 0) return 0; // Overdue
          if (daysToRenewal > 180) return 100;
          if (daysToRenewal > 90) return 80;
          if (daysToRenewal > 30) return 60;
          return 30;
        }
        case 'nps_sentiment': {
          const [latestFeedback] = await db.select({ nps: customerFeedback.nps })
            .from(customerFeedback)
            .where(eq(customerFeedback.accountId, account.id))
            .orderBy(desc(customerFeedback.createdAt))
            .limit(1);
          if (latestFeedback?.nps === null || latestFeedback?.nps === undefined) return 65;
          const nps = Number(latestFeedback.nps);
          if (nps >= 9) return 100;
          if (nps >= 7) return 80;
          if (nps >= 5) return 55;
          return 30;
        }
        default:
          return 70;
      }
    };

    // 3. Update each account
    let updatedCount = 0;
    for (const account of allAccounts) {
      let totalScore = 0;
      const activeFactors = config.filter(f => f.isActive);
      const totalWeight = activeFactors.reduce((sum, f) => sum + f.weight, 0);

      if (totalWeight === 0) continue;

      for (const factor of activeFactors) {
        const factorScore = await calculateScore(account, factor);
        totalScore += (factorScore * (factor.weight / totalWeight));
      }

      const finalScore = Math.round(totalScore);
      
      // Update the account in the database
      await db.update(accounts)
        .set({ health: finalScore })
        .where(eq(accounts.id, account.id));
      
      updatedCount++;
    }

    console.log(`Successfully recalculated health scores for ${updatedCount} accounts.`);
    return { success: true, count: updatedCount };
  } catch (error) {
    console.error('Failed to recalculate health scores:', error);
    throw error;
  }
}

export const DEFAULT_HEALTH_CONFIG: HealthFactorConfig[] = [
  { factorKey: 'qbr_completion', factorLabel: 'QBR Completion Rate', weight: 25, isActive: true },
  { factorKey: 'module_adoption', factorLabel: 'Module Adoption Rate', weight: 20, isActive: true },
  { factorKey: 'last_login', factorLabel: 'Days Since Last Login', weight: 15, isActive: true },
  { factorKey: 'support_volume', factorLabel: 'Support Ticket Volume', weight: 15, isActive: true },
  { factorKey: 'renewal_proximity', factorLabel: 'Renewal Date Proximity', weight: 15, isActive: true },
  { factorKey: 'nps_sentiment', factorLabel: 'NPS / Sentiment', weight: 10, isActive: true },
];
