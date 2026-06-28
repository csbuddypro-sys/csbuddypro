import { useState, useEffect, useMemo } from 'react';
import type { FormEvent, ChangeEvent } from 'react';
import { Plus, Download, X, Upload, FileText, AlertCircle, CheckCircle2, Search, SlidersHorizontal, ArrowUpDown, Archive } from 'lucide-react';
import { Link } from 'react-router-dom';
import Papa from 'papaparse';
import AccountTable from '../components/accounts/AccountTable';
import { exportToCSV } from '../lib/csv';
import { useAuth } from '../auth';
import { DEFAULT_STATUS_FRAMEWORK } from '../platform/statusFramework';

export default function Accounts() {
  const { user } = useAuth();
  const [accountsData, setAccountsData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddAccount, setShowAddAccount] = useState(false);
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importResults, setImportResults] = useState<any>(null);
  const [importing, setImporting] = useState(false);
  const [csms, setCsms] = useState<any[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filterPreset, setFilterPreset] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [csmFilter, setCsmFilter] = useState('all');
  const [tierFilter, setTierFilter] = useState('all');
  const [healthFilter, setHealthFilter] = useState('all');
  const [renewalFrom, setRenewalFrom] = useState('');
  const [renewalTo, setRenewalTo] = useState('');
  const [sortBy, setSortBy] = useState<'updatedAt' | 'arr' | 'health'>('updatedAt');
  const [statusFramework, setStatusFramework] = useState(DEFAULT_STATUS_FRAMEWORK);
  const [masterValues, setMasterValues] = useState<any[]>([]);
  const [profileData, setProfileData] = useState({
    industry: '',
    customerSegment: '',
    region: '',
    customerType: '',
    product: '',
  });
  const [formData, setFormData] = useState({
    name: '',
    tier: 'gold',
    status: 'live',
    onboardingStage: 'not started',
    riskStatus: 'healthy',
    expansionStatus: 'no opportunity',
    expansionType: '',
    arr: 0,
    mrr: 0,
    employees: 0,
    location: '',
    billingCycle: '',
    contractSignedDate: '',
    paymentReceivedDate: '',
    subscriptionStartedOn: '',
    anticipatedGoLiveDate: '',
    renewalDate: new Date().toISOString().split('T')[0],
    agreementDocUrl: '',
    phSalesContact: '',
    modulesPurchased: '',
    modulesNotAdopted: '',
    modulesNotAdoptedReason: '',
    notes: '',
    csmId: '',
  });

  const fetchAccounts = () => {
    setLoading(true);
    fetch('/api/accounts')
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Unable to fetch accounts');
        }
        return data;
      })
      .then(data => {
        if (Array.isArray(data)) {
          setAccountsData(data);
          setError('');
        } else {
          setAccountsData([]);
          setError('Unexpected accounts response from server.');
        }
        setLoading(false);
      })
      .catch(err => {
        console.error('Error fetching accounts:', err);
        setError('Unable to fetch accounts. Please retry.');
        setLoading(false);
      });
  };

  useEffect(() => {
    fetchAccounts();
    if (user?.role === 'admin') {
      fetch('/api/admin/users')
        .then(res => res.json())
        .then(data => {
          if (Array.isArray(data)) setCsms(data.filter((u: any) => u.role === 'csm'));
        })
        .catch(err => console.error('Error fetching CSMs:', err));
    }
    fetch('/api/status-framework')
      .then(res => res.json())
      .then(data => {
        if (data?.lifecycleStages && data?.healthStatuses && data?.onboardingStatuses) {
          const uniqueOptions = (options: any[]) => {
            const seen = new Set<string>();
            return options.filter((option) => {
              const key = String(option.value || option.label || '').trim().toLowerCase();
              if (!key || seen.has(key)) return false;
              seen.add(key);
              return true;
            });
          };
          setStatusFramework({
            ...data,
            lifecycleStages: uniqueOptions(data.lifecycleStages || []),
            healthStatuses: uniqueOptions(data.healthStatuses || []),
            onboardingStatuses: uniqueOptions(data.onboardingStatuses || []),
            renewalStatuses: uniqueOptions(data.renewalStatuses || []),
          });
        }
      })
      .catch(err => console.error('Error fetching status framework:', err));
    fetch('/api/master-data/values?active=true')
      .then(res => res.json())
      .then(data => { if (Array.isArray(data)) setMasterValues(data); })
      .catch(err => console.error('Error fetching master data:', err));
  }, [user, refreshKey]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim().toLowerCase()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (filterPreset === 'all') {
      setStatusFilter('all');
      setCsmFilter('all');
      setTierFilter('all');
      setHealthFilter('all');
      setRenewalFrom('');
      setRenewalTo('');
      return;
    }
    if (filterPreset === 'at-risk') {
      setStatusFilter('live');
      setCsmFilter('all');
      setTierFilter('all');
      setHealthFilter('low');
      return;
    }
    if (filterPreset === 'gold') {
      setTierFilter('gold');
      setStatusFilter('live');
      setCsmFilter('all');
      setHealthFilter('all');
      return;
    }
    if (filterPreset === 'renewing-90') {
      setStatusFilter('all');
      setCsmFilter('all');
      setTierFilter('all');
      setHealthFilter('all');
      const now = new Date();
      const inNinetyDays = new Date(now.getTime() + (90 * 24 * 60 * 60 * 1000));
      setRenewalFrom(now.toISOString().split('T')[0]);
      setRenewalTo(inNinetyDays.toISOString().split('T')[0]);
    }
  }, [filterPreset]);

  const masterOptionsFor = (typeKey: string, parentName?: string) => masterValues
    .filter((value) => value.dropdownTypeKey === typeKey && (!parentName || value.parentName === parentName))
    .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));

  const filteredAccounts = useMemo(() => {
    const fromTs = renewalFrom ? new Date(renewalFrom).getTime() : null;
    const toTs = renewalTo ? new Date(renewalTo).getTime() : null;
    const out = accountsData.filter((a: any) => {
      const text = `${a.name || ''} ${a.location || ''} ${a.modulesPurchased || ''} ${a.notes || ''}`.toLowerCase();
      if (debouncedSearch && !text.includes(debouncedSearch)) return false;
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (csmFilter !== 'all' && a.csmId !== csmFilter) return false;
      if (tierFilter !== 'all' && a.tier !== tierFilter) return false;
      if (healthFilter !== 'all') {
        const h = Number(a.health || 0);
        if (healthFilter === 'high' && h < 80) return false;
        if (healthFilter === 'medium' && (h < 50 || h >= 80)) return false;
        if (healthFilter === 'low' && h >= 50) return false;
      }
      if (fromTs || toTs) {
        const renewal = a.renewalDate ? new Date(a.renewalDate).getTime() : null;
        if (!renewal) return false;
        if (fromTs && renewal < fromTs) return false;
        if (toTs && renewal > toTs) return false;
      }
      return true;
    });
    return out.sort((x: any, y: any) => {
      if (sortBy === 'arr') return Number(y.arr || 0) - Number(x.arr || 0);
      if (sortBy === 'health') return Number(y.health || 0) - Number(x.health || 0);
      return new Date(y.updatedAt || y.createdAt || 0).getTime() - new Date(x.updatedAt || x.createdAt || 0).getTime();
    });
  }, [accountsData, debouncedSearch, statusFilter, csmFilter, tierFilter, healthFilter, renewalFrom, renewalTo, sortBy]);

  const handleExport = () => {
    const allKeys = Array.from(new Set(accountsData.flatMap((acc) => Object.keys(acc || {})))) as string[];
    const formattedData = accountsData.map((acc) => {
      const row: Record<string, any> = {};
      allKeys.forEach((key) => {
        const value = (acc as any)[key];
        row[key] = value instanceof Date ? value.toISOString() : value ?? '';
      });
      return row;
    });
    exportToCSV(formattedData, 'accounts');
  };

  const handleDownloadSample = () => {
    window.open('/api/accounts/sample-csv', '_blank');
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setImportFile(e.target.files[0]);
      setImportResults(null);
    }
  };

  const handleBulkUpload = async () => {
    if (!importFile) return;
    setImporting(true);
    Papa.parse(importFile, {
      header: true,
      skipEmptyLines: true,
      complete: async (results) => {
        try {
          if (results.errors?.length || (results.data as any[]).some((row) => Array.isArray(row.__parsed_extra) && row.__parsed_extra.length > 0)) {
            setImportResults({
              created: 0,
              updated: 0,
              errors: ['CSV structure mismatch. Please use the latest template.'],
              failedRows: results.data,
            });
            return;
          }
          const res = await fetch('/api/accounts/bulk-upload', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ data: results.data }),
          });
          if (res.ok) {
            const data = await res.json();
            setImportResults(data);
            setRefreshKey(prev => prev + 1);
            setError('');
          } else {
            const err = await res.json().catch(() => ({}));
            setError(err?.error || 'Failed to upload data');
          }
        } catch (err) {
          console.error('Bulk upload error:', err);
          setError('An unexpected error occurred during upload');
        } finally {
          setImporting(false);
        }
      },
    });
  };

  // Download failed rows as CSV
  const downloadErrorFile = (failedRows: any[]) => {
    if (!failedRows?.length) return;
    const baseHeaders = Object.keys(failedRows[0]).filter(k => k !== '__error');
    const headers = [...baseHeaders, '__error (reason — fix and remove this column before re-uploading)'];
    const csvLines = [
      headers.join(','),
      ...failedRows.map(row => {
        const values = baseHeaders.map(h => {
          const val = row[h] ?? '';
          return String(val).includes(',') || String(val).includes('\n')
            ? `"${String(val).replace(/"/g, '""')}"`
            : String(val);
        });
        const errorVal = `"${(row.__error || '').replace(/"/g, '""')}"`;
        return [...values, errorVal].join(',');
      }),
    ];
    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `failed-rows-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...formData, customData: JSON.stringify(profileData) }),
      });
      if (res.ok) {
        setShowAddAccount(false);
        setFormData({
          name: '',
          tier: 'gold',
          status: 'live',
          onboardingStage: 'not started',
          riskStatus: 'healthy',
          expansionStatus: 'no opportunity',
          expansionType: '',
          arr: 0,
          mrr: 0,
          employees: 0,
          location: '',
          billingCycle: '',
          contractSignedDate: '',
          paymentReceivedDate: '',
          subscriptionStartedOn: '',
          anticipatedGoLiveDate: '',
          renewalDate: new Date().toISOString().split('T')[0],
          agreementDocUrl: '',
          phSalesContact: '',
          modulesPurchased: '',
          modulesNotAdopted: '',
          modulesNotAdoptedReason: '',
          notes: '',
          csmId: '',
        });
        setProfileData({
          industry: '',
          customerSegment: '',
          region: '',
          customerType: '',
          product: '',
        });
        setRefreshKey(prev => prev + 1);
        setError('');
      } else {
        const err = await res.json();
        setError(err.error || 'Failed to create account');
      }
    } catch (err) {
      console.error('Error creating account:', err);
      setError('An unexpected error occurred while creating the account');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {error && <div className="p-3 text-sm rounded-xl border border-rose-200 bg-rose-50 text-rose-700">{error}</div>}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-zinc-900">Customer Accounts</h1>
          <p className="text-zinc-500 mt-1">Manage every account with clear health, status, and revenue context.</p>
        </div>
      </div>

      <section className="rounded-2xl border border-zinc-200 bg-white shadow-sm p-4 md:p-5">
        <div className="space-y-4">
          <div className="relative w-full">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search account name, location, modules, notes..."
              className="w-full pl-10 pr-4 py-3 rounded-xl border border-zinc-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/40"
            />
          </div>
          <div className="flex flex-wrap gap-3">
            <label className="flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2.5 bg-white">
              <SlidersHorizontal className="w-4 h-4 text-zinc-500" />
              <select value={filterPreset} onChange={(e) => setFilterPreset(e.target.value)} className="bg-transparent text-sm text-zinc-700 outline-none">
                <option value="custom">Filter: Custom</option>
                <option value="all">Filter: All Accounts</option>
                <option value="at-risk">Filter: At Risk</option>
                <option value="renewing-90">Filter: Renewing in 90 days</option>
                <option value="gold">Filter: Gold Tier</option>
              </select>
            </label>
            <select value={statusFilter} onChange={(e) => { setFilterPreset('custom'); setStatusFilter(e.target.value); }} className="rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-sm text-zinc-700 outline-none">
              <option value="all">Status: All</option>
              {statusFramework.lifecycleStages.map((option) => <option key={option.value} value={option.value}>Status: {option.label}</option>)}
            </select>
            <select value={csmFilter} onChange={(e) => { setFilterPreset('custom'); setCsmFilter(e.target.value); }} className="rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-sm text-zinc-700 outline-none">
              <option value="all">CSM: All</option>
              {csms.map((csm) => <option key={csm.id} value={csm.id}>CSM: {csm.name}</option>)}
            </select>
            <select value={tierFilter} onChange={(e) => { setFilterPreset('custom'); setTierFilter(e.target.value); }} className="rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-sm text-zinc-700 outline-none">
              <option value="all">Tier: All</option>
              {['bronze', 'silver', 'gold', 'platinum'].map((tier) => <option key={tier} value={tier}>Tier: {tier.charAt(0).toUpperCase() + tier.slice(1)}</option>)}
            </select>
            <label className="flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2.5 bg-white">
              <ArrowUpDown className="w-4 h-4 text-zinc-500" />
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value as any)} className="bg-transparent text-sm text-zinc-700 outline-none">
                <option value="updatedAt">Sort: Last Updated</option>
                <option value="arr">Sort: ARR (High to Low)</option>
                <option value="health">Sort: Health (High to Low)</option>
              </select>
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={handleExport}
              className="flex items-center gap-2 px-4 py-2.5 bg-white border border-zinc-200 rounded-xl text-sm font-medium hover:bg-zinc-50 transition-colors"
            >
              <Download className="w-4 h-4" />
              Export
            </button>
            <Link
              to="/accounts/archived"
              className="flex items-center gap-2 px-4 py-2.5 bg-white border border-zinc-200 rounded-xl text-sm font-medium hover:bg-zinc-50 transition-colors"
            >
              <Archive className="w-4 h-4" />
              Archived
            </Link>
          {user?.role === 'admin' && (
            <>
              <button
                onClick={() => setShowBulkImport(true)}
                className="flex items-center gap-2 px-4 py-2.5 bg-white border border-zinc-200 rounded-xl text-sm font-medium hover:bg-zinc-50 transition-colors"
              >
                <Upload className="w-4 h-4" />
                Import
              </button>
              <button
                onClick={() => setShowAddAccount(true)}
                className="flex items-center gap-2 px-4 py-2.5 bg-primary text-white rounded-xl text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm"
              >
                <Plus className="w-4 h-4" />
                Add Account
              </button>
            </>
          )}
          </div>
        </div>
      </section>

      {/* ── Bulk Import Modal ── */}
      {showBulkImport && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-xl overflow-hidden shadow-2xl">
            <div className="px-8 py-6 border-b border-zinc-100 flex items-center justify-between">
              <h2 className="text-xl font-bold text-zinc-900">Bulk Import Accounts</h2>
              <button
                onClick={() => { setShowBulkImport(false); setImportResults(null); setImportFile(null); }}
                className="p-2 hover:bg-zinc-100 rounded-full transition-colors"
              >
                <X className="w-5 h-5 text-zinc-400" />
              </button>
            </div>
            <div className="p-8 space-y-6">
              {!importResults ? (
                <>
                  <div className="bg-zinc-50 border-2 border-dashed border-zinc-200 rounded-2xl p-8 text-center space-y-4">
                    <div className="w-12 h-12 bg-white rounded-xl shadow-sm border border-zinc-100 flex items-center justify-center mx-auto">
                      <FileText className="w-6 h-6 text-zinc-400" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-zinc-900">Upload CSV File</p>
                      <p className="text-xs text-zinc-500 mt-1">Drag and drop or click to select</p>
                    </div>
                    <input
                      type="file"
                      accept=".csv"
                      onChange={handleFileChange}
                      className="hidden"
                      id="csv-upload"
                    />
                    <label
                      htmlFor="csv-upload"
                      className="inline-block px-4 py-2 bg-white border border-zinc-200 rounded-lg text-xs font-bold cursor-pointer hover:bg-zinc-50 transition-colors"
                    >
                      {importFile ? importFile.name : 'Select File'}
                    </label>
                  </div>

                  <div className="flex items-center justify-between p-4 bg-primary/5 rounded-xl border border-primary/10">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 bg-white rounded-lg flex items-center justify-center shadow-sm">
                        <Download className="w-4 h-4 text-primary" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-primary">Need a template?</p>
                        <p className="text-[10px] text-primary/70">Download our sample CSV to get started</p>
                      </div>
                    </div>
                    <button
                      onClick={handleDownloadSample}
                      className="px-3 py-1.5 bg-primary text-white rounded-lg text-[10px] font-bold hover:bg-primary/90 transition-colors"
                    >
                      Download Sample
                    </button>
                  </div>

                  <div className="pt-4 flex gap-3">
                    <button
                      onClick={() => setShowBulkImport(false)}
                      className="flex-1 px-4 py-3 bg-zinc-100 text-zinc-900 rounded-xl text-sm font-bold hover:bg-zinc-200 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleBulkUpload}
                      disabled={!importFile || importing}
                      className="flex-1 px-4 py-3 bg-primary text-white rounded-xl text-sm font-bold hover:bg-primary/90 transition-colors disabled:opacity-50"
                    >
                      {importing ? 'Importing...' : 'Start Import'}
                    </button>
                  </div>
                </>
              ) : (
                <div className="space-y-6">
                  <div className="flex items-center gap-4 p-4 bg-zinc-50 rounded-2xl border border-zinc-100">
                    <div className="w-12 h-12 bg-primary/10 rounded-xl flex items-center justify-center">
                      <CheckCircle2 className="w-6 h-6 text-primary" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-zinc-900">Import Complete</p>
                      <p className="text-xs text-zinc-500">
                        {importResults.created} created, {importResults.updated} updated
                        {importResults.failedRows?.length > 0 && `, ${importResults.failedRows.length} failed`}
                      </p>
                    </div>
                  </div>

                  {importResults.errors?.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-bold text-zinc-500 uppercase tracking-wider flex items-center gap-2">
                        <AlertCircle className="w-3 h-3 text-amber-500" />
                        Issues Encountered ({importResults.errors.length})
                      </p>
                      <div className="max-h-40 overflow-y-auto bg-amber-50 border border-amber-100 rounded-xl p-4 space-y-1">
                        {importResults.errors.map((err: string, i: number) => (
                          <p key={i} className="text-[10px] text-amber-800">• {err}</p>
                        ))}
                      </div>
                      {/* ── Download failed rows ── */}
                      {importResults.failedRows?.length > 0 && (
                        <button
                          onClick={() => downloadErrorFile(importResults.failedRows)}
                          className="w-full py-2.5 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 transition-colors flex items-center justify-center gap-2"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download Failed Rows — Fix & Re-upload
                        </button>
                      )}
                    </div>
                  )}

                  <button
                    onClick={() => { setShowBulkImport(false); setImportResults(null); setImportFile(null); }}
                    className="w-full px-4 py-3 bg-primary text-white rounded-xl text-sm font-bold hover:bg-primary/90 transition-colors"
                  >
                    Done
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Add Account Modal ── */}
      {showAddAccount && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="px-8 py-6 border-b border-zinc-100 flex items-center justify-between">
              <h2 className="text-xl font-bold text-zinc-900">Add New Account</h2>
              <button
                onClick={() => setShowAddAccount(false)}
                className="p-2 hover:bg-zinc-100 rounded-full transition-colors"
              >
                <X className="w-5 h-5 text-zinc-400" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-8 grid grid-cols-2 gap-6">
              {error && <div className="col-span-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
              <div className="space-y-1 col-span-2">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Account Name *</label>
                <input
                  required
                  type="text"
                  value={formData.name}
                  onChange={e => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all"
                  placeholder="Acme Corp"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Tier</label>
                <select
                  value={formData.tier}
                  onChange={e => setFormData({ ...formData, tier: e.target.value })}
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all"
                >
                  <option value="bronze">bronze</option>
                  <option value="silver">silver</option>
                  <option value="gold">gold</option>
                  <option value="platinum">platinum</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Lifecycle Stage</label>
                <select
                  value={formData.status}
                  onChange={e => setFormData({ ...formData, status: e.target.value })}
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all"
                >
                  {statusFramework.lifecycleStages.map(option => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Onboarding Status</label>
                <select value={formData.onboardingStage} onChange={e => setFormData({ ...formData, onboardingStage: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all">
                  {statusFramework.onboardingStatuses.map(option => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Health Status</label>
                <select value={formData.riskStatus} onChange={e => setFormData({ ...formData, riskStatus: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all">
                  {statusFramework.healthStatuses.map(option => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">ARR *</label>
                <input
                  required
                  type="number"
                  value={formData.arr}
                  onChange={e => setFormData({ ...formData, arr: Number(e.target.value) })}
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">MRR *</label>
                <input
                  required
                  type="number"
                  value={formData.mrr}
                  onChange={e => setFormData({ ...formData, mrr: Number(e.target.value) })}
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Expansion Status</label>
                <select value={formData.expansionStatus} onChange={e => setFormData({ ...formData, expansionStatus: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all">
                  <option value="no opportunity">no opportunity</option>
                  <option value="identified">identified</option>
                  <option value="pitching">pitching</option>
                  <option value="negotiation">negotiation</option>
                  <option value="closed won">closed won</option>
                  <option value="closed lost">closed lost</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Expansion Type</label>
                <select value={formData.expansionType} onChange={e => setFormData({ ...formData, expansionType: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all">
                  <option value="">none</option>
                  <option value="upsell">upsell</option>
                  <option value="cross-sell">cross-sell</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Renewal Date *</label>
                <input
                  required
                  type="date"
                  value={formData.renewalDate}
                  onChange={e => setFormData({ ...formData, renewalDate: e.target.value })}
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Employees</label>
                <input
                  type="number"
                  value={formData.employees}
                  onChange={e => setFormData({ ...formData, employees: Number(e.target.value) })}
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Location</label>
                <input
                  type="text"
                  value={formData.location}
                  onChange={e => setFormData({ ...formData, location: e.target.value })}
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Industry</label>
                <select value={profileData.industry} onChange={e => setProfileData({ ...profileData, industry: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl">
                  <option value="">Select industry</option>
                  {masterOptionsFor('account.industry').map(option => <option key={option.id} value={option.name}>{option.name}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Customer Segment</label>
                <select value={profileData.customerSegment} onChange={e => setProfileData({ ...profileData, customerSegment: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl">
                  <option value="">Select segment</option>
                  {masterOptionsFor('account.customer_segment').map(option => <option key={option.id} value={option.name}>{option.name}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Region</label>
                <select value={profileData.region} onChange={e => setProfileData({ ...profileData, region: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl">
                  <option value="">Select region</option>
                  {masterOptionsFor('account.region').map(option => <option key={option.id} value={option.name}>{option.name}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Customer Type</label>
                <select value={profileData.customerType} onChange={e => setProfileData({ ...profileData, customerType: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl">
                  <option value="">Select type</option>
                  {masterOptionsFor('account.customer_type').map(option => <option key={option.id} value={option.name}>{option.name}</option>)}
                </select>
              </div>
              <div className="space-y-1 col-span-2">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Product</label>
                <select value={profileData.product} onChange={e => setProfileData({ ...profileData, product: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl">
                  <option value="">Select product</option>
                  {masterOptionsFor('account.product').map(option => <option key={option.id} value={option.name}>{option.name}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Billing Cycle</label>
                <select value={formData.billingCycle} onChange={e => setFormData({ ...formData, billingCycle: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl">
                  <option value="">Select</option>
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="half_yearly">Half-Yearly</option>
                  <option value="annually">Annually</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Contract Signed Date</label>
                <input type="date" value={formData.contractSignedDate} onChange={e => setFormData({ ...formData, contractSignedDate: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Payment Received Date</label>
                <input type="date" value={formData.paymentReceivedDate} onChange={e => setFormData({ ...formData, paymentReceivedDate: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Subscription Started On</label>
                <input type="date" value={formData.subscriptionStartedOn} onChange={e => setFormData({ ...formData, subscriptionStartedOn: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Anticipated Go Live Date</label>
                <input type="date" value={formData.anticipatedGoLiveDate} onChange={e => setFormData({ ...formData, anticipatedGoLiveDate: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl" />
              </div>
              <div className="space-y-1 col-span-2">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Agreement Doc URL</label>
                <input type="url" value={formData.agreementDocUrl} onChange={e => setFormData({ ...formData, agreementDocUrl: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl" />
              </div>
              <div className="space-y-1 col-span-2">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">PH Sales Contact</label>
                <input type="text" value={formData.phSalesContact} onChange={e => setFormData({ ...formData, phSalesContact: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl" />
              </div>
              <div className="space-y-1 col-span-2">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Modules Purchased</label>
                <input type="text" value={formData.modulesPurchased} onChange={e => setFormData({ ...formData, modulesPurchased: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl" />
              </div>
              <div className="space-y-1 col-span-2">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Modules Not Adopted</label>
                <input type="text" value={formData.modulesNotAdopted} onChange={e => setFormData({ ...formData, modulesNotAdopted: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl" />
              </div>
              <div className="space-y-1 col-span-2">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Modules Not Adopted Reason</label>
                <input type="text" value={formData.modulesNotAdoptedReason} onChange={e => setFormData({ ...formData, modulesNotAdoptedReason: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl" />
              </div>
              <div className="space-y-1 col-span-2">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Notes</label>
                <textarea value={formData.notes} onChange={e => setFormData({ ...formData, notes: e.target.value })} className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl" rows={3} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">CSM Owner</label>
                <select
                  value={formData.csmId}
                  onChange={e => setFormData({ ...formData, csmId: e.target.value })}
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all"
                >
                  <option value="">Unassigned</option>
                  {csms.map(csm => (
                    <option key={csm.id} value={csm.id}>{csm.name}</option>
                  ))}
                </select>
              </div>
              <div className="pt-4 flex gap-3 col-span-2">
                <button
                  type="button"
                  onClick={() => setShowAddAccount(false)}
                  className="flex-1 px-4 py-3 bg-zinc-100 text-zinc-900 rounded-xl text-sm font-bold hover:bg-zinc-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 px-4 py-3 bg-primary text-white rounded-xl text-sm font-bold hover:bg-primary/90 transition-colors disabled:opacity-50"
                >
                  {submitting ? 'Creating...' : 'Create Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <AccountTable accounts={filteredAccounts} loading={loading} />
    </div>
  );
}
