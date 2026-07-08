# Administration, Portal, Knowledge Base & API Transformation

This release moves CSBuddyPro toward a Customer Success Operating System with a centralized administration experience.

## Navigation model

The sidebar is grouped by operating area:

- **Customer Success**: Dashboard, Accounts, Contacts, Onboarding, Pipeline, QBR Tracker, Churn Records, Goals, Tasks, Tickets.
- **Knowledge**: Knowledge Base.
- **Automation**: Playbook Setup, AI Predictions, Form Submissions, Sales Handoff Form, Persona Setup.
- **Administration**: Admin Panel, User Management, Roles & Permissions, Health Score Configuration, Workflow Configuration, Dropdown Management, Field & Form Configuration, Customer Portal Configuration, AI Configuration, API Management.

## Admin Panel

The Admin Panel is now the configuration hub for:

- User & Security.
- Customer Success Configuration.
- Data Configuration.
- Knowledge Base Configuration.
- Integrations.
- Platform Configuration.

## Dropdown Management

Dropdown Management continues to use the centralized master-data framework. Use it for Customer Success lifecycle values, customer data values, Knowledge Base categories, subcategories, sections, and tags.

## API Management

API Management is organized as an integration center with:

- Overview metrics.
- API key creation, regeneration, revocation, and scoped permissions.
- Documentation grouped by business object.
- Webhook event catalog.
- Logs and analytics readiness.

## Customer Portal Configuration

Customer Portal Configuration supports the existing customer login and quick-link workflows while expanding into:

- Portal overview metrics.
- Branding and theme settings.
- Custom domain capture.
- Portal module navigation controls.
- Portal user management.
- Resource Center management.
- Portal roles and permission-readiness.

Portal settings are persisted through `/api/admin/portal-config` to avoid adding a second portal-specific configuration table.
