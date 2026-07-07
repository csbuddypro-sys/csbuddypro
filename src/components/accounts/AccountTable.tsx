import { useState, useEffect, useMemo, useRef } from 'react';
import { 
  MoreHorizontal, 
  ExternalLink,
  ShieldCheck,
  ShieldAlert,
  Shield
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';

const DEFAULT_TABLE_FIELDS = [
  { id: 'default-name', fieldKey: 'name', fieldLabel: 'Account Name', fieldType: 'text' },
  { id: 'default-status', fieldKey: 'status', fieldLabel: 'Status', fieldType: 'select' },
  { id: 'default-health', fieldKey: 'health', fieldLabel: 'Health', fieldType: 'number' },
  { id: 'default-arr', fieldKey: 'arr', fieldLabel: 'ARR', fieldType: 'currency' },
  { id: 'default-csmName', fieldKey: 'csmName', fieldLabel: 'CSM', fieldType: 'text' },
  { id: 'default-tier', fieldKey: 'tier', fieldLabel: 'Tier', fieldType: 'text' },
];

const normalizeTier = (tier: any) => {
  const value = String(tier || '').toLowerCase().trim();
  if (value === 'new' || value === 'bronze') return 'Bronze';
  if (value === 'renewal' || value === 'silver') return 'Silver';
  if (value === 'expansion' || value === 'gold') return 'Gold';
  if (value === 'enterprise' || value === 'platinum') return 'Platinum';
  return 'Bronze';
};

export default function AccountTable({ accounts, loading }: { accounts: any[], loading: boolean }) {
  const navigate = useNavigate();
  const [fieldConfig, setFieldConfig] = useState<any[]>([]);
  const [configLoading, setConfigLoading] = useState(true);
  const [currencyCode, setCurrencyCode] = useState('USD');
  const [openMenuAccountId, setOpenMenuAccountId] = useState<string | number | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const normalizeFields = (configData: any[]) => {
    const visibleFields = configData.filter((f: any) => f.showInTable && f.isActive && f.fieldKey && f.fieldLabel && ['accounts', 'core', undefined, null].includes(f.section));
    const visibleByKey = new Map(visibleFields.map((field: any) => [field.fieldKey, field]));
    const baseFields = DEFAULT_TABLE_FIELDS.map((field) => visibleByKey.get(field.fieldKey) || field);
    const customFields = visibleFields.filter((field: any) => field.isCustom && !DEFAULT_TABLE_FIELDS.some((base) => base.fieldKey === field.fieldKey));
    return [...baseFields, ...customFields];
  };

  useEffect(() => {
    fetch('/api/field-config')
      .then(res => res.json())
      .then(configData => {
        if (Array.isArray(configData)) {
          setFieldConfig(normalizeFields(configData));
        } else {
          setFieldConfig(DEFAULT_TABLE_FIELDS);
        }
        setConfigLoading(false);
      })
      .catch(err => {
        console.error('Error fetching field config:', err);
        setFieldConfig(DEFAULT_TABLE_FIELDS);
        setConfigLoading(false);
      });
  }, []);

  useEffect(() => {
    fetch('/api/settings')
      .then((res) => res.json())
      .then((data) => setCurrencyCode((data?.currencyCode || 'USD').toUpperCase()))
      .catch(() => setCurrencyCode('USD'));
  }, []);

  const formatMoney = (value: number) => {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: currencyCode, maximumFractionDigits: 0 }).format(Number(value || 0));
    } catch {
      return `$${Number(value || 0).toLocaleString()}`;
    }
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setOpenMenuAccountId(null);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredAccounts = useMemo(() => accounts, [accounts]);

  const getHealthIcon = (score: number) => {
    if (score >= 80) return <ShieldCheck className="w-4 h-4 text-primary" />;
    if (score >= 50) return <Shield className="w-4 h-4 text-amber-500" />;
    return <ShieldAlert className="w-4 h-4 text-rose-500" />;
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'Live': return 'bg-primary/5 text-primary border-primary/10';
      case 'At-Risk': return 'bg-accent/5 text-accent border-accent/10';
      case 'Onboarding started': return 'bg-blue-50 text-blue-700 border-blue-100';
      case 'Onboarding completed': return 'bg-primary/10 text-primary border-primary/20';
      case 'Self onboarding': return 'bg-sky-50 text-sky-700 border-sky-100';
      case 'Churned': return 'bg-zinc-50 text-zinc-700 border-zinc-100';
      case 'Paused': return 'bg-amber-50 text-amber-700 border-amber-100';
      default: return 'bg-zinc-50 text-zinc-700 border-zinc-100';
    }
  };

  const getRoleLabel = (role: string) => {
    if (role === 'primary') return 'Primary';
    if (role === 'secondary') return 'Secondary';
    if (role === 'secondary2') return 'Secondary CSA 2';
    return role;
  };

  const getRoleBadge = (role: string) => {
    switch (role) {
      case 'primary':
      case 'Primary': return 'bg-primary/10 text-primary border-primary/20';
      case 'secondary':
      case 'Secondary': return 'bg-blue-100 text-blue-800 border-blue-200';
      case 'Secondary CSA 2':
      case 'secondary2': return 'bg-purple-100 text-purple-800 border-purple-200';
      default: return 'bg-zinc-100 text-zinc-800 border-zinc-200';
    }
  };

  const renderCellValue = (account: any, field: any) => {
    let value = account[field.fieldKey];
    
    // If not found in main account object, check customData. API rows may send customData as JSON text.
    if (value === undefined && account.customData) {
      let parsedCustomData = account.customData;
      if (typeof parsedCustomData === 'string') {
        try { parsedCustomData = JSON.parse(parsedCustomData || '{}'); } catch { parsedCustomData = {}; }
      }
      value = parsedCustomData?.[field.fieldKey];
    }
    
    if (field.fieldKey === 'name') {
      return (
        <div className="flex flex-col">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-zinc-900">{account.name}</span>
            {account.csmRole && (
              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border ${getRoleBadge(account.csmRole)}`}>
                {getRoleLabel(account.csmRole)}
              </span>
            )}
          </div>
          <span className="text-xs text-zinc-500">ID: {account.id}</span>
        </div>
      );
    }

    if (field.fieldKey === 'status') {
      return (
        <span className={`px-2 py-1 rounded-full text-xs font-medium border ${getStatusColor(value)}`}>
          {value}
        </span>
      );
    }

    if (field.fieldKey === 'arr' || field.fieldKey === 'mrr') {
      return <span className="text-sm font-bold text-zinc-900">{formatMoney(Number(value))}</span>;
    }

    if (field.fieldType === 'date') {
      return <span className="text-sm text-zinc-600">{value ? new Date(value).toLocaleDateString() : '-'}</span>;
    }

    if (field.fieldKey === 'health') {
      return (
        <div className="flex items-center gap-2">
          {getHealthIcon(value ?? 0)}
          <span className="text-sm font-medium text-zinc-900">{value ?? 0}%</span>
        </div>
      );
    }

    if (field.fieldKey === 'tier') {
      return <span className="text-sm text-zinc-600">{normalizeTier(value)}</span>;
    }

    return <span className="text-sm text-zinc-600">{value?.toString() || '-'}</span>;
  };

  return (
    <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden">
      <div className="p-5 border-b border-zinc-100 bg-zinc-50/70">
        <p className="text-sm font-semibold text-zinc-800">Accounts</p>
        <p className="text-xs text-zinc-500 mt-1">Hover rows for quick actions and details.</p>
      </div>

      <div className="px-3 pb-3 bg-zinc-50/40">
        {loading || configLoading ? (
          <div className="p-12 text-center text-zinc-500">Loading accounts...</div>
        ) : (
          <>
            <div className="space-y-3 py-3 md:hidden">
              {filteredAccounts.length === 0 ? (
                <div className="rounded-xl border border-zinc-200 bg-white p-5 text-center">
                  <p className="text-sm font-semibold text-zinc-800">No accounts found</p>
                  <p className="mt-1 text-xs text-zinc-500">Try changing filters, clearing search, or adding/importing accounts if you are an admin.</p>
                </div>
              ) : filteredAccounts.map((account) => (
                <article key={account.id} className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate text-base font-semibold text-zinc-900">{account.name}</h3>
                      <p className="mt-1 text-xs text-zinc-500">ID: {account.id}</p>
                    </div>
                    <span className={`shrink-0 rounded-full border px-2 py-1 text-xs font-medium ${getStatusColor(account.status)}`}>{account.status || '—'}</span>
                  </div>
                  <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">ARR</dt>
                      <dd className="mt-1 font-semibold text-zinc-900">{formatMoney(Number(account.arr || 0))}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">Health</dt>
                      <dd className="mt-1 flex items-center gap-2 font-semibold text-zinc-900">{getHealthIcon(account.health ?? 0)} {account.health ?? 0}%</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">CSM</dt>
                      <dd className="mt-1 text-zinc-700">{account.csmName || '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">Tier</dt>
                      <dd className="mt-1 text-zinc-700">{normalizeTier(account.tier)}</dd>
                    </div>
                  </dl>
                  <button type="button" onClick={() => navigate(`/accounts/${account.id}`)} className="mt-4 w-full rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white hover:bg-primary/90">
                    View account
                  </button>
                </article>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-zinc-800 border-separate border-spacing-y-2">
            <thead>
              <tr className="bg-zinc-50 text-zinc-500 text-xs uppercase tracking-wider">
                {fieldConfig.map(field => (
                  <th key={field.id} className="px-6 py-4 font-semibold">{field.fieldLabel}</th>
                ))}
                <th className="px-6 py-4 font-semibold"></th>
              </tr>
            </thead>
            <tbody>
              {filteredAccounts.length === 0 ? (
                <tr>
                  <td colSpan={fieldConfig.length + 1} className="px-6 py-12 text-center">
                    <div className="mx-auto max-w-md space-y-2">
                      <p className="text-sm font-semibold text-zinc-800">No accounts found</p>
                      <p className="text-xs text-zinc-500">
                        Try changing filters, clearing search, or adding/importing accounts if you are an admin.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : filteredAccounts.map((account) => (
                <tr key={account.id} className="bg-white hover:bg-zinc-50 transition-colors group shadow-sm rounded-xl">
                  {fieldConfig.map(field => (
                    <td key={field.id} className="px-6 py-4 text-zinc-800">
                      {renderCellValue(account, field)}
                    </td>
                  ))}
                  <td className="px-6 py-4 text-right">
                    <div className="relative flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                      <a
                        href={`/accounts/${account.id}`}
                        className="p-2 hover:bg-zinc-100 rounded-lg text-zinc-400 hover:text-primary transition-colors"
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open in new tab"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </a>
                      <button
                        className="p-2 hover:bg-zinc-100 rounded-lg text-zinc-400 hover:text-zinc-600 transition-colors"
                        onClick={() => setOpenMenuAccountId(openMenuAccountId === account.id ? null : account.id)}
                        aria-label={`More actions for ${account.name}`}
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>
                      {openMenuAccountId === account.id && (
                        <div
                          ref={menuRef}
                          className="absolute right-0 top-full mt-2 w-48 rounded-lg border border-zinc-200 bg-white shadow-lg z-20 overflow-hidden"
                        >
                          <button
                            type="button"
                            className="block w-full text-left px-4 py-2 text-sm text-zinc-700 hover:bg-zinc-50"
                            onClick={() => { setOpenMenuAccountId(null); navigate(`/accounts/${account.id}`); }}
                          >
                            Open account
                          </button>
                          <a
                            href={`/accounts/${account.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block px-4 py-2 text-sm text-zinc-700 hover:bg-zinc-50"
                            onClick={() => setOpenMenuAccountId(null)}
                          >
                            Open in new tab
                          </a>
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
            </div>
          </>
        )}
      </div>

      <div className="p-6 border-t border-zinc-100 flex items-center justify-between text-sm text-zinc-500">
        <p>Showing {filteredAccounts.length} of {accounts.length} accounts</p>
        <div className="flex gap-2">
          <button className="px-3 py-1 border border-zinc-200 rounded hover:bg-zinc-50 transition-colors disabled:opacity-50" disabled>Previous</button>
          <button className="px-3 py-1 border border-zinc-200 rounded hover:bg-zinc-50 transition-colors">Next</button>
        </div>
      </div>
    </div>
  );
}
