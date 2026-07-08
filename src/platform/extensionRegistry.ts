import fs from 'fs';
import path from 'path';

export type ModuleManifest = {
  name: string;
  version: string;
  enabled?: boolean;
  permissions?: string[];
  migrations?: string[];
  backend?: { routes?: string[]; services?: string[] };
  frontend?: { routes?: string[]; components?: string[] };
};

export type PluginManifest = {
  name: string;
  version: string;
  enabled?: boolean;
  permissions?: string[];
  apiKeys?: string[];
  hooks?: string[];
  routes?: string[];
};

function readJson<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

export function loadEnabledModules(repoRoot: string): ModuleManifest[] {
  const registryPath = path.join(repoRoot, 'modules', 'registry.json');
  const registry = readJson<{ modules: Array<{ entry: string; enabled: boolean }> }>(registryPath);
  return registry.modules
    .filter((m) => m.enabled)
    .map((m) => path.join(repoRoot, 'modules', m.entry.replace('./', '')))
    .map((manifestPath) => readJson<ModuleManifest>(manifestPath));
}

export function loadEnabledPlugins(repoRoot: string): PluginManifest[] {
  const registryPath = path.join(repoRoot, 'plugins', 'registry.json');
  const registry = readJson<{ plugins: Array<{ entry: string; enabled: boolean }> }>(registryPath);
  return registry.plugins
    .filter((p) => p.enabled)
    .map((p) => path.join(repoRoot, 'plugins', p.entry.replace('./', '')))
    .map((manifestPath) => readJson<PluginManifest>(manifestPath));
}
