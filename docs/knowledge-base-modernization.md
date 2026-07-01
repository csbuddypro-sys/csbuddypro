# Knowledge Base Modernization

The Knowledge Base module is scaffolded for Phase 3 and is disabled by default in `modules/registry.json`.

## Planned user experience

- Global search and instant suggestions.
- Category sidebar with categories, subcategories, and sections.
- Recently viewed and popular articles.
- Quick access shortcuts for common CS playbooks.

## Planned article workflow

- Rich text editing.
- Drafts and publishing workflow.
- Article version history.
- Author attribution.
- Public, internal, and role-based visibility.

## Planned information architecture

```text
Product
├── Onboarding
├── Configuration
└── Troubleshooting

Customer Success
├── SOPs
├── Escalations
└── Playbooks
```


## Implemented product experience

The `/knowledge-base` page now includes:

- Global search across title, content, tags, category, subcategory, and section.
- Instant suggestions after typing two or more characters.
- Category sidebar and quick tag filtering.
- Admin article creation/editing with draft, review, published, and archived statuses.
- Public, internal, and role-based visibility values.
- Version history metadata retained on article updates.
- Recently updated and popular article shortcuts.

Articles are currently stored through the existing configuration-backed storage so the feature remains backward compatible with the previous FAQ implementation.


## Master Data integration

Article category, subcategory, section, and tag picklists are powered by `/api/master-data/values` and are managed from `/settings/master-data`.
