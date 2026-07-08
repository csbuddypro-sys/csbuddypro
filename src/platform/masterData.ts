export type MasterDataTypeSeed = {
  key: string;
  name: string;
  module: string;
  description: string;
};

export type MasterDataValueSeed = {
  typeKey: string;
  name: string;
  parentName?: string;
  description?: string;
  sortOrder?: number;
};

export const MASTER_DATA_TYPES: MasterDataTypeSeed[] = [
  { key: 'account.lifecycle_stage', name: 'Lifecycle Stages', module: 'accounts', description: 'Customer journey stage for accounts.' },
  { key: 'account.health_status', name: 'Health Statuses', module: 'accounts', description: 'Customer health and risk status.' },
  { key: 'account.onboarding_status', name: 'Onboarding Statuses', module: 'accounts', description: 'Onboarding progress status.' },
  { key: 'account.renewal_status', name: 'Renewal Statuses', module: 'accounts', description: 'Renewal workflow status.' },
  { key: 'account.customer_segment', name: 'Customer Segments', module: 'accounts', description: 'Customer segment picklist.' },
  { key: 'account.industry', name: 'Industries', module: 'accounts', description: 'Industry picklist.' },
  { key: 'account.region', name: 'Regions', module: 'accounts', description: 'Customer region picklist.' },
  { key: 'account.product', name: 'Products', module: 'accounts', description: 'Products/modules purchased or relevant to account.' },
  { key: 'account.customer_type', name: 'Customer Types', module: 'accounts', description: 'Customer type picklist.' },
  { key: 'account.category', name: 'Account Categories', module: 'accounts', description: 'Top-level account categories.' },
  { key: 'account.subcategory', name: 'Account Subcategories', module: 'accounts', description: 'Child account category values.' },
  { key: 'kb.category', name: 'Article Categories', module: 'knowledge_base', description: 'Knowledge base article categories.' },
  { key: 'kb.subcategory', name: 'Article Subcategories', module: 'knowledge_base', description: 'Knowledge base article subcategories.' },
  { key: 'kb.section', name: 'Article Sections', module: 'knowledge_base', description: 'Knowledge base article sections.' },
  { key: 'kb.tag', name: 'Tags', module: 'knowledge_base', description: 'Knowledge base tags.' },
];

export const MASTER_DATA_VALUES: MasterDataValueSeed[] = [
  ...['Prospect', 'Contract Signed', 'Onboarding', 'Adopting', 'Live', 'Growing', 'Renewal Due', 'Renewed', 'Churned'].map((name, index) => ({ typeKey: 'account.lifecycle_stage', name, sortOrder: index + 1 })),
  ...['Healthy', 'Stable', 'Needs Attention', 'At Risk', 'Critical'].map((name, index) => ({ typeKey: 'account.health_status', name, sortOrder: index + 1 })),
  ...['Not Started', 'Planning', 'Implementation', 'Training', 'Go Live Preparation', 'Go Live', 'Completed', 'Blocked'].map((name, index) => ({ typeKey: 'account.onboarding_status', name, sortOrder: index + 1 })),
  ...['Not Applicable', 'Renewal Due', 'In Negotiation', 'Renewed', 'Lost'].map((name, index) => ({ typeKey: 'account.renewal_status', name, sortOrder: index + 1 })),
  ...['SMB', 'Mid-Market', 'Enterprise', 'Strategic'].map((name, index) => ({ typeKey: 'account.customer_segment', name, sortOrder: index + 1 })),
  ...['SaaS', 'Financial Services', 'Healthcare', 'Education', 'Retail', 'Manufacturing', 'Government'].map((name, index) => ({ typeKey: 'account.industry', name, sortOrder: index + 1 })),
  ...['North America', 'EMEA', 'APAC', 'LATAM', 'India'].map((name, index) => ({ typeKey: 'account.region', name, sortOrder: index + 1 })),
  ...['Core Platform', 'Onboarding', 'Analytics', 'Integrations', 'Support Portal'].map((name, index) => ({ typeKey: 'account.product', name, sortOrder: index + 1 })),
  ...['New Business', 'Expansion', 'Renewal', 'Partner'].map((name, index) => ({ typeKey: 'account.customer_type', name, sortOrder: index + 1 })),
  ...['Enterprise', 'Commercial', 'Startup', 'Partner'].map((name, index) => ({ typeKey: 'account.category', name, sortOrder: index + 1 })),
  { typeKey: 'account.subcategory', parentName: 'Enterprise', name: 'Banking', sortOrder: 1 },
  { typeKey: 'account.subcategory', parentName: 'Enterprise', name: 'Insurance', sortOrder: 2 },
  { typeKey: 'account.subcategory', parentName: 'Commercial', name: 'Regional', sortOrder: 1 },
  { typeKey: 'account.subcategory', parentName: 'Startup', name: 'Early Stage', sortOrder: 1 },
  ...['Product', 'Customer Success', 'Integrations', 'Administration'].map((name, index) => ({ typeKey: 'kb.category', name, sortOrder: index + 1 })),
  { typeKey: 'kb.subcategory', parentName: 'Product', name: 'Onboarding', sortOrder: 1 },
  { typeKey: 'kb.subcategory', parentName: 'Product', name: 'Configuration', sortOrder: 2 },
  { typeKey: 'kb.subcategory', parentName: 'Product', name: 'Troubleshooting', sortOrder: 3 },
  { typeKey: 'kb.subcategory', parentName: 'Customer Success', name: 'SOPs', sortOrder: 1 },
  { typeKey: 'kb.subcategory', parentName: 'Customer Success', name: 'Escalations', sortOrder: 2 },
  { typeKey: 'kb.subcategory', parentName: 'Customer Success', name: 'Playbooks', sortOrder: 3 },
  { typeKey: 'kb.section', parentName: 'Onboarding', name: 'Getting Started', sortOrder: 1 },
  { typeKey: 'kb.section', parentName: 'Onboarding', name: 'User Setup', sortOrder: 2 },
  { typeKey: 'kb.section', parentName: 'Onboarding', name: 'First Success Milestone', sortOrder: 3 },
  ...['Onboarding', 'Renewal', 'Churn Prevention', 'Integration', 'Reporting'].map((name, index) => ({ typeKey: 'kb.tag', name, sortOrder: index + 1 })),
];
