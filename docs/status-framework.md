# Customer Status Framework

CSBuddyPro separates account tracking into reusable Customer Success dimensions instead of relying on one overloaded status field.

## Dimensions

- **Lifecycle Stage**: Prospect, Contract Signed, Onboarding, Adopting, Live, Growing, Renewal Due, Renewed, Churned.
- **Health Status**: Healthy, Stable, Needs Attention, At Risk, Critical.
- **Onboarding Status**: Not Started, Planning, Implementation, Training, Go Live Preparation, Go Live, Completed, Blocked.
- **Renewal Status**: Not Applicable, Renewal Due, In Negotiation, Renewed, Lost.

## API

```bash
curl http://localhost:10000/api/status-framework \
  --cookie "session=<your-session-cookie>"
```

The endpoint returns reusable option objects for forms, dashboards, reports, workflows, and modules.

## Admin configuration

Administrators can configure account status dimensions from field configuration by editing dropdown options for these account fields:

- `lifecycleStage`
- `riskStatus`
- `onboardingStage`
- `renewalStage`

When no field configuration exists, the platform falls back to the default Customer Success status framework.

## Troubleshooting

- If a new status is rejected when saving an account, confirm the matching field is active in Field Config and the dropdown option is saved.
- If old lifecycle values appear, edit and save the account once; legacy values are normalized by the API.
