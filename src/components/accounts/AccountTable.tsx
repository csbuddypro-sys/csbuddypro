import { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Search, 
  Filter, 
  MoreHorizontal, 
  ArrowUpDown,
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
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [tierFilter, setTierFilter] = useState('all');
  const [sortKey, setSortKey] = useState<'name' | 'health' | 'arr' | 'renewalDate'>('name');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [currencyCode, setCurrencyCode] = useState('USD');
  const [openMenuAccountId, setOpenMenuAccountId] = useState<string | number | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const normalizeFields = (configData: any[]) => {
    const visibleFields = configData.filter((f: any) => f.showInTable && f.isActive && f.fieldKey && f.fieldLabel);
    return visibleFields.length > 0 ? visibleFields : DEFAULT_TABLE_FIELDS;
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
    fetch('/api/currency-config')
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

  const statusOptions = useMemo(
    () => [...new Set(accounts.map((account) => account.status).filter(Boolean))],
    [accounts]
  );
  const tierOptions = useMemo(
    () => [...new Set(accounts.map((account) => normalizeTier(account.tier)).filter(Boolean))],
    [accounts]
  );

  const filteredAccounts = useMemo(() => {
    const searchText = search.toLowerCase().trim();
    const filtered = accounts.filter((acc) => {
      const matchesSearch =
        !searchText ||
        acc.name?.toLowerCase().includes(searchText) ||
        acc.csmName?.toLowerCase().includes(searchText) ||
        normalizeTier(acc.tier).toLowerCase().includes(searchText);
      const matchesStatus = statusFilter === 'all' || acc.status === statusFilter;
      const matchesTier = tierFilter === 'all' || normalizeTier(acc.tier) === tierFilter;
      return matchesSearch && matchesStatus && matchesTier;
    });

    const sorted = [...filtered].sort((a, b) => {
      const direction = sortDirection === 'asc' ? 1 : -1;
      switch (sortKey) {
        case 'health':
          return ((Number(a.health) || 0) - (Number(b.health) || 0)) * direction;
        case 'arr':
          return ((Number(a.arr) || 0) - (Number(b.arr) || 0)) * direction;
        case 'renewalDate':
          return ((new Date(a.renewalDate || 0).getTime()) - (new Date(b.renewalDate || 0).getTime())) * direction;
        case 'name':
        default:
          return (a.name || '').localeCompare(b.name || '') * direction;
      }
    });

    return sorted;
  }, [accounts, search, statusFilter, tierFilter, sortKey, sortDirection]);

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

  const getRoleBadge = (role: string) => {
    switch (role) {
      case 'Primary': return 'bg-primary/10 text-primary border-primary/20';
      case 'Secondary': return 'bg-blue-100 text-blue-800 border-blue-200';
      case 'Payroll': return 'bg-purple-100 text-purple-800 border-purple-200';
      default: return 'bg-zinc-100 text-zinc-800 border-zinc-200';
    }
  };

  const renderCellValue = (account: any, field: any) => {
    let value = account[field.fieldKey];
    
    // If not found in main account object, check customData
    if (value === undefined && account.customData) {
      value = account.customData[field.fieldKey];
    }
    
    if (field.fieldKey === 'name') {
      return (
        <div className="flex flex-col">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-zinc-900">{account.name}</span>
            {account.csmRole && (
              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border ${getRoleBadge(account.csmRole)}`}>
                {account.csmRole}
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
      <div className="p-6 border-b border-zinc-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
          <input
            type="text"
            placeholder="Search accounts, CSMs, or tiers..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
          />
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 px-3 py-2 bg-white border border-zinc-200 rounded-lg text-sm">
            <Filter className="w-4 h-4" />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-transparent outline-none text-zinc-700"
            >
              <option value="all">All Statuses</option>
              {statusOptions.map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
            <select
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value)}
              className="bg-transparent outline-none text-zinc-700"
            >
              <option value="all">All Tiers</option>
              {tierOptions.map((tier) => <option key={tier} value={tier}>{tier}</option>)}
            </select>
          </div>
          <div className="flex items-center gap-2 px-3 py-2 bg-white border border-zinc-200 rounded-lg text-sm">
            <ArrowUpDown className="w-4 h-4" />
            <select
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as 'name' | 'health' | 'arr' | 'renewalDate')}
              className="bg-transparent outline-none text-zinc-700"
            >
              <option value="name">Name</option>
              <option value="health">Health</option>
              <option value="arr">ARR</option>
              <option value="renewalDate">Renewal Date</option>
            </select>
            <button
              className="text-xs font-semibold text-zinc-600 hover:text-zinc-900"
              onClick={() => setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc')}
              title="Toggle sort direction"
            >
              {sortDirection === 'asc' ? 'Asc' : 'Desc'}
            </button>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        {loading || configLoading ? (
          <div className="p-12 text-center text-zinc-500">Loading accounts...</div>
        ) : (
          <table className="w-full text-left text-zinc-800">
            <thead>
              <tr className="bg-zinc-50 text-zinc-500 text-xs uppercase tracking-wider">
                {fieldConfig.map(field => (
                  <th key={field.id} className="px-6 py-4 font-semibold">{field.fieldLabel}</th>
                ))}
                <th className="px-6 py-4 font-semibold"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {filteredAccounts.map((account) => (
                <tr key={account.id} className="hover:bg-zinc-50 transition-colors group">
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
