# Module Development Guide
1. Create folder under `modules/<name>`.
2. Add `module.json` metadata (version, permissions, migrations).
3. Register in `modules/registry.json`.
4. Wire routes/services incrementally with backward compatibility.
