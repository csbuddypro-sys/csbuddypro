export type StatusOption = {
  value: string;
  label: string;
  isDefault?: boolean;
};

export type StatusFramework = {
  lifecycleStages: StatusOption[];
  healthStatuses: StatusOption[];
  onboardingStatuses: StatusOption[];
  renewalStatuses: StatusOption[];
};

export const DEFAULT_STATUS_FRAMEWORK: StatusFramework = {
  lifecycleStages: [
    { value: 'prospect', label: 'Prospect', isDefault: true },
    { value: 'contract signed', label: 'Contract Signed', isDefault: true },
    { value: 'onboarding', label: 'Onboarding', isDefault: true },
    { value: 'adopting', label: 'Adopting', isDefault: true },
    { value: 'live', label: 'Live', isDefault: true },
    { value: 'growing', label: 'Growing', isDefault: true },
    { value: 'renewal due', label: 'Renewal Due', isDefault: true },
    { value: 'renewed', label: 'Renewed', isDefault: true },
    { value: 'churned', label: 'Churned', isDefault: true },
  ],
  healthStatuses: [
    { value: 'healthy', label: 'Healthy', isDefault: true },
    { value: 'stable', label: 'Stable', isDefault: true },
    { value: 'needs attention', label: 'Needs Attention', isDefault: true },
    { value: 'at risk', label: 'At Risk', isDefault: true },
    { value: 'critical', label: 'Critical', isDefault: true },
  ],
  onboardingStatuses: [
    { value: 'not started', label: 'Not Started', isDefault: true },
    { value: 'planning', label: 'Planning', isDefault: true },
    { value: 'implementation', label: 'Implementation', isDefault: true },
    { value: 'training', label: 'Training', isDefault: true },
    { value: 'go live preparation', label: 'Go Live Preparation', isDefault: true },
    { value: 'go live', label: 'Go Live', isDefault: true },
    { value: 'completed', label: 'Completed', isDefault: true },
    { value: 'blocked', label: 'Blocked', isDefault: true },
  ],
  renewalStatuses: [
    { value: 'not applicable', label: 'Not Applicable', isDefault: true },
    { value: 'renewal due', label: 'Renewal Due', isDefault: true },
    { value: 'in negotiation', label: 'In Negotiation', isDefault: true },
    { value: 'renewed', label: 'Renewed', isDefault: true },
    { value: 'lost', label: 'Lost', isDefault: true },
  ],
};

export const statusValues = (options: StatusOption[]) => options.map((option) => option.value);

export const toStatusOptions = (values: string[], defaults: StatusOption[]) => {
  if (!values.length) return defaults;
  const seen = new Set<string>();
  return values
    .map((value) => String(value || '').trim())
    .filter(Boolean)
    .filter((value) => {
      const key = value.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((value) => ({
      value: value.toLowerCase(),
      label: value.replace(/\b\w/g, (c) => c.toUpperCase()),
    }));
};
