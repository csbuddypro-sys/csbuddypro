import { useState, useEffect, useRef } from 'react';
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
import { Link } from 'react-router-dom';

const DEFAULT_TABLE_FIELDS = [
  { id: 'default-name', fieldKey: 'name', fieldLabel: 'Account Name', fieldType: 'text' },
  { id: 'default-status', fieldKey: 'status', fieldLabel: 'Status', fieldType: 'select' },
  { id: 'default-health', fieldKey: 'health', fieldLabel: 'Health', fieldType: 'number' },
  { id: 'default-arr', fieldKey: 'arr', fieldLabel: 'ARR', fieldType: 'currency' },
  { id: 'default-csmName', fieldKey: 'csmName', fieldLabel: 'CSM', fieldType: 'text' },
  { id: 'default-tier', fieldKey: 'tier', fieldLabel: 'Tier', fieldType: 'text' },
];

export default function AccountTable({ accounts, loading }: { accounts: any[], loading: boolean }) {
  const [fieldConfig, setFieldConfig] = useState<any[]>([]);
  const [configLoading, setConfigLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [openMenuAccountId, setOpenMenuAccountId] = useState<string | number | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetch('/api/field-config')
      .then(res => res.json())
      .then(configData => {
        if (Array.isArray(configData)) {
          const visibleFields = configData.filter((f: any) => f.showInTable && f.isActive);
          setFieldConfig(visibleFields.length > 0 ? visibleFields : DEFAULT_TABLE_FIELDS);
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
    const handleClickOutside = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setOpenMenuAccountId(null);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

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
      return <span className="text-sm font-bold text-zinc-900">${Number(value).toLocaleString()}</span>;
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
          <button className="flex items-center gap-2 px-4 py-2 bg-white border border-zinc-200 rounded-lg text-sm font-medium hover:bg-zinc-50 transition-colors">
            <Filter className="w-4 h-4" />
            Filters
          </button>
          <button className="flex items-center gap-2 px-4 py-2 bg-white border border-zinc-200 rounded-lg text-sm font-medium hover:bg-zinc-50 transition-colors">
            <ArrowUpDown className="w-4 h-4" />
            Sort
          </button>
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
              {accounts.filter(acc => 
                acc.name.toLowerCase().includes(search.toLowerCase()) ||
                acc.csmName?.toLowerCase().includes(search.toLowerCase()) ||
                acc.tier?.toLowerCase().includes(search.toLowerCase())
              ).map((account) => (
                <tr key={account.id} className="hover:bg-zinc-50 transition-colors group">
                  {fieldConfig.map(field => (
                    <td key={field.id} className="px-6 py-4 text-zinc-800">
                      {renderCellValue(account, field)}
                    </td>
                  ))}
                  <td className="px-6 py-4 text-right">
                    <div className="relative flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Link 
                        to={`/accounts/${account.id}`}
                        className="p-2 hover:bg-zinc-100 rounded-lg text-zinc-400 hover:text-primary transition-colors"
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open in new tab"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </Link>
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
                          className="absolute mt-24 w-48 rounded-lg border border-zinc-200 bg-white shadow-lg z-20 overflow-hidden"
                        >
                          <Link
                            to={`/accounts/${account.id}`}
                            className="block px-4 py-2 text-sm text-zinc-700 hover:bg-zinc-50"
                            onClick={() => setOpenMenuAccountId(null)}
                          >
                            Open account
                          </Link>
                          <Link
                            to={`/accounts/${account.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block px-4 py-2 text-sm text-zinc-700 hover:bg-zinc-50"
                            onClick={() => setOpenMenuAccountId(null)}
                          >
                            Open in new tab
                          </Link>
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
        <p>Showing {accounts.length} accounts</p>
        <div className="flex gap-2">
          <button className="px-3 py-1 border border-zinc-200 rounded hover:bg-zinc-50 transition-colors disabled:opacity-50" disabled>Previous</button>
          <button className="px-3 py-1 border border-zinc-200 rounded hover:bg-zinc-50 transition-colors">Next</button>
        </div>
      </div>
    </div>
  );
}
