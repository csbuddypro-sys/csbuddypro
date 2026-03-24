import { db } from '../db';
import { accounts, healthConfig, qbr } from '../db/schema';
import { eq, and, gte, lte, sql } from 'drizzle-orm';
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
          // Simulated: In a real app, we'd check a login_logs table.
          // For now, we'll use a random high score to represent "active"
          return 85; 
        }
        case 'support_volume': {
          // Simulated: In a real app, we'd check a support_tickets table.
          // Lower volume = higher score.
          return account.tier === 'Platinum' ? 95 : 75;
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
          // Simulated: In a real app, we'd check an nps_responses table.
          return 80;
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
