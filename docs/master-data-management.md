# Master Data Management

Master Data Management provides one centralized dropdown framework for structured business data across CSBuddyPro.

## Product page

Admins can manage dropdowns at:

```text
/settings/master-data
```

Use **Seed Defaults** once after creating the `dropdown_types` and `dropdown_values` tables to populate starter values for Accounts and Knowledge Base.

## Generic tables

```sql
create table dropdown_types (
  id uuid primary key,
  key text not null unique,
  name text not null,
  module text not null,
  description text,
  active boolean not null default true,
  created_by uuid,
  created_at timestamp not null default now(),
  updated_at timestamp not null default now()
);

create table dropdown_values (
  id uuid primary key,
  dropdown_type_id uuid not null references dropdown_types(id),
  parent_id uuid references dropdown_values(id),
  name text not null,
  description text,
  sort_order integer not null default 0,
  active boolean not null default true,
  created_by uuid,
  created_at timestamp not null default now(),
  updated_at timestamp not null default now()
);
```

## API

```bash
curl http://localhost:10000/api/master-data/types
curl "http://localhost:10000/api/master-data/values?typeKey=kb.category&active=true"
```

Admin-only examples:

```bash
curl -X POST http://localhost:10000/api/master-data/seed

curl -X POST http://localhost:10000/api/master-data/values \
  -H "Content-Type: application/json" \
  -d '{"typeKey":"kb.category","name":"Product","sortOrder":1}'
```

## Cascading values

Child dropdown values use `parent_id`, so one framework supports:

```text
Product
├── Onboarding
├── Configuration
└── Troubleshooting
```

The same parent-child model works for account categories/subcategories and future modules.
