import { useParams, Link, useNavigate } from 'react-router-dom';
// ✅ Fix
import {
  ArrowLeft, Edit2, Save, X, Plus, Trash2, Phone, Mail,
  User, Building2, Calendar, DollarSign, Activity, Heart, Download,
  TrendingUp, AlertTriangle, CheckCircle2, Clock, FileText,
  ChevronDown, ChevronUp, Users, Shield, RefreshCw, AlertCircle, Briefcase
} from 'lucide-react';
import { 
  useState, 
  useEffect, 
  useCallback,
  useMemo
} from 'react';
import { motion, AnimatePresence } from 'motion/react';
import InteractionLog from '../components/InteractionLog';
import { DEFAULT_STATUS_FRAMEWORK } from '../platform/statusFramework';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';

const CRM_CONTACT_ROLES = [
  { key: 'decision_maker', label: 'Decision Maker' },
  { key: 'champion', label: 'Champion' },
  { key: 'billing_contact', label: 'Billing Contact' },
  { key: 'technical_admin', label: 'Technical Admin' },
  { key: 'end_user_lead', label: 'End User Lead' },
];

const DEFAULT_DETAIL_FIELDS = [
  { id: 'detail-name', fieldKey: 'name', fieldLabel: 'Account Name', fieldType: 'text', isCustom: false, section: 'accounts' },
  { id: 'detail-status', fieldKey: 'status', fieldLabel: 'Lifecycle Stage', fieldType: 'text', isCustom: false, section: 'accounts' },
  { id: 'detail-tier', fieldKey: 'tier', fieldLabel: 'Tier', fieldType: 'text', isCustom: false, section: 'accounts' },
  { id: 'detail-health', fieldKey: 'health', fieldLabel: 'Health', fieldType: 'number', isCustom: false, section: 'accounts' },
  { id: 'detail-arr', fieldKey: 'arr', fieldLabel: 'ARR', fieldType: 'number', isCustom: false, section: 'accounts' },
  { id: 'detail-mrr', fieldKey: 'mrr', fieldLabel: 'MRR', fieldType: 'number', isCustom: false, section: 'accounts' },
  { id: 'detail-location', fieldKey: 'location', fieldLabel: 'Location', fieldType: 'text', isCustom: false, section: 'accounts' },
  { id: 'detail-employees', fieldKey: 'employees', fieldLabel: 'Employees', fieldType: 'number', isCustom: false, section: 'accounts' },
  { id: 'detail-billingCycle', fieldKey: 'billingCycle', fieldLabel: 'Billing Cycle', fieldType: 'text', isCustom: false, section: 'accounts' },
  { id: 'detail-contractSignedDate', fieldKey: 'contractSignedDate', fieldLabel: 'Contract Signed Date', fieldType: 'date', isCustom: false, section: 'accounts' },
  { id: 'detail-paymentReceivedDate', fieldKey: 'paymentReceivedDate', fieldLabel: 'Payment Received Date', fieldType: 'date', isCustom: false, section: 'accounts' },
  { id: 'detail-subscriptionStartedOn', fieldKey: 'subscriptionStartedOn', fieldLabel: 'Subscription Started On', fieldType: 'date', isCustom: false, section: 'accounts' },
  { id: 'detail-anticipatedGoLiveDate', fieldKey: 'anticipatedGoLiveDate', fieldLabel: 'Anticipated Go Live Date', fieldType: 'date', isCustom: false, section: 'accounts' },
  { id: 'detail-renewalDate', fieldKey: 'renewalDate', fieldLabel: 'Renewal Date', fieldType: 'date', isCustom: false, section: 'accounts' },
  { id: 'detail-agreementDocUrl', fieldKey: 'agreementDocUrl', fieldLabel: 'Agreement Doc URL', fieldType: 'url', isCustom: false, section: 'accounts' },
  { id: 'detail-phSalesContact', fieldKey: 'phSalesContact', fieldLabel: 'PH Sales Contact', fieldType: 'text', isCustom: false, section: 'accounts' },
  { id: 'detail-modulesPurchased', fieldKey: 'modulesPurchased', fieldLabel: 'Modules Purchased', fieldType: 'text', isCustom: false, section: 'accounts' },
  { id: 'detail-modulesNotAdopted', fieldKey: 'modulesNotAdopted', fieldLabel: 'Modules Not Adopted', fieldType: 'text', isCustom: false, section: 'accounts' },
  { id: 'detail-modulesNotAdoptedReason', fieldKey: 'modulesNotAdoptedReason', fieldLabel: 'Modules Not Adopted Reason', fieldType: 'text', isCustom: false, section: 'accounts' },
  { id: 'detail-notes', fieldKey: 'notes', fieldLabel: 'Notes', fieldType: 'text', isCustom: false, section: 'accounts' },
];

const normalizeTier = (tier: any) => {
  const value = String(tier || '').toLowerCase().trim();
  if (value === 'new' || value === 'bronze') return 'Bronze';
  if (value === 'renewal' || value === 'silver') return 'Silver';
  if (value === 'expansion' || value === 'gold') return 'Gold';
  if (value === 'enterprise' || value === 'platinum') return 'Platinum';
  return 'Bronze';
};

// Main Component
export default function AccountDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [account, setAccount] = useState<any>(null);
  const [healthBreakdown, setHealthBreakdown] = useState<any[]>([]);
  const [assignments, setAssignments] = useState<any[]>([]);
  const [contacts, setContacts] = useState<any[]>([]);
  const [fieldConfig, setFieldConfig] = useState<any[]>([]);
  const [csms, setCsms] = useState<any[]>([]);
  const [activityLogs, setActivityLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isEditDrawerOpen, setIsEditDrawerOpen] = useState(false);
  const [editForm, setEditForm] = useState<any>({});
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteChecked, setDeleteChecked] = useState(false);
  const [expandedContacts, setExpandedContacts] = useState<string[]>([]);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [healthTimeline, setHealthTimeline] = useState<any[]>([]);
  const [currencyCode, setCurrencyCode] = useState('USD');
  const [statusFramework, setStatusFramework] = useState(DEFAULT_STATUS_FRAMEWORK);

  const fetchData = useCallback(async () => {
    try {
      const [accountRes, breakdownRes, assignmentsRes, contactsRes, configRes, csmsRes, meRes, activityRes, historyRes, statusRes] = await Promise.all([
        fetch(`/api/accounts/${id}`),
        fetch(`/api/accounts/${id}/health-breakdown`),
        fetch(`/api/accounts/${id}/assignments`),
        fetch(`/api/accounts/${id}/contacts`),
        fetch(`/api/field-config`),
        fetch(`/api/csm-users`),
        fetch(`/api/me`),
        fetch(`/api/accounts/${id}/activity`),
        fetch(`/api/accounts/${id}/health-history`),
        fetch('/api/status-framework'),
      ]);

      if (accountRes.ok)     setAccount(await accountRes.json());
      if (breakdownRes.ok)   { const d = await breakdownRes.json();   if (Array.isArray(d)) setHealthBreakdown(d); }
      if (assignmentsRes.ok) { const d = await assignmentsRes.json(); if (Array.isArray(d)) setAssignments(d); }
      if (contactsRes.ok)    { const d = await contactsRes.json();    if (Array.isArray(d)) setContacts(d); }
      if (configRes.ok)      { const d = await configRes.json();      if (Array.isArray(d)) setFieldConfig(d); }
      if (csmsRes.ok)        { const d = await csmsRes.json();        if (Array.isArray(d)) setCsms(d); }
      if (meRes.ok)          setCurrentUser(await meRes.json());
      if (activityRes.ok)    { const d = await activityRes.json();    if (Array.isArray(d)) setActivityLogs(d); }
      if (historyRes.ok)     { const d = await historyRes.json();     if (Array.isArray(d)) setHealthTimeline(d); }
      if (statusRes.ok)      { const d = await statusRes.json();      if (d?.lifecycleStages && d?.healthStatuses && d?.onboardingStatuses) setStatusFramework(d); }
    } catch (err) {
      console.error('Error fetching account data:', err);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { fetchData(); }, [fetchData]);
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

  const customData: Record<string, any> = useMemo(() => {
    try { return JSON.parse(account?.customData || '{}'); }
    catch { return {}; }
  }, [account]);

  const customFieldDefs = useMemo(
    () => fieldConfig.filter(f => f.isCustom && f.showInDetail && f.isActive && (f.section || 'accounts') === 'accounts'),
    [fieldConfig]
  );

  const handleCustomFieldSave = async (fieldKey: string, value: any) => {
    const updated = { ...customData, [fieldKey]: value };
    try {
      await fetch(`/api/accounts/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customData: JSON.stringify(updated) }),
      });
      fetchData();
    } catch (err) {
      console.error('Failed to save custom field', err);
    }
  };

  const handleEditAccount = () => {
    navigate(`/accounts/${id}/edit`);
  };

  const handleSaveAccount = async () => {
    try {
      const res = await fetch(`/api/accounts/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editForm)
      });
      if (res.ok) { setIsEditDrawerOpen(false); fetchData(); }
      else {
        const err = await res.json().catch(() => ({}));
        alert(`Failed to save account. Reason: ${err.reason || err.error || err.message || `HTTP ${res.status}`}`);
      }
    } catch (err) {
      console.error('Error saving account:', err);
    }
  };

  const handleDeleteAccount = async () => {
    if (!deleteChecked) return;
    try {
      const exportRes = await fetch(`/api/accounts/${id}/full-export`);
      const exportRows = await exportRes.json().catch(() => []);
      if (!exportRes.ok || !Array.isArray(exportRows) || exportRows.length === 0) {
        alert('Backup failed. Account not deleted.');
        return;
      }
      const keys = Array.from(new Set(exportRows.flatMap((r: any) => Object.keys(r))));
      const escapeCsv = (value: any) => {
        const val = value === undefined || value === null ? '' : String(value);
        return /[",\n\r]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;
      };
      const csv = [keys.map(escapeCsv).join(','), ...exportRows.map((r: any) => keys.map((k) => {
        const val = r[k] === undefined || r[k] === null ? '' : String(r[k]);
        return escapeCsv(val);
      }).join(','))].join('\n');
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `account-${String(account.name || 'account').replace(/\\s+/g, '-').toLowerCase()}-${new Date().toISOString().split('T')[0]}-backup.csv`;
      a.click();
      URL.revokeObjectURL(url);

      const res = await fetch(`/api/accounts/${id}`, { method: 'DELETE' });
      if (res.ok) navigate('/accounts');
      else alert('Delete failed. Backup CSV has been downloaded.');
    } catch (err) {
      console.error('Failed to delete account', err);
      alert('Backup failed. Account not deleted.');
    } finally {
      setShowDeleteModal(false);
      setDeleteChecked(false);
    }
  };

  const handleExportAccount = () => {
    const escapeCsv = (value: any) => {
      const str = value === null || value === undefined ? '' : String(value);
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const rows: Array<Record<string, any>> = [];
    const pushRows = (prefix: string, data: any[]) => {
      data.forEach((item, idx) => {
        const row: Record<string, any> = { section: prefix, index: idx + 1 };
        Object.entries(item || {}).forEach(([k, v]) => {
          row[k] = typeof v === 'object' && v !== null ? JSON.stringify(v) : v;
        });
        rows.push(row);
      });
    };

    rows.push({ section: 'account', ...(account || {}), exportedAt: new Date().toISOString() });
    pushRows('assignments', assignments);
    pushRows('contacts', contacts);
    pushRows('health_breakdown', healthBreakdown);
    pushRows('health_timeline', healthTimeline);
    pushRows('activity_logs', activityLogs);

    const allKeys = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
    const csv = [allKeys.join(','), ...rows.map((r) => allKeys.map((k) => escapeCsv((r as any)[k])).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${String(account?.name || 'account').replace(/\s+/g, '-').toLowerCase()}-full-export.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAssignCSA = async (roleType: string, csmId: string, phone: string) => {
    try {
      const res = await fetch(`/api/accounts/${id}/assignments`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roleType: roleType.toLowerCase(), csmId, phone })
      });
      if (res.ok) fetchData();
    } catch (err) { console.error('Error assigning CSA:', err); }
  };

  const handleSaveContact = async (contactType: string, data: any) => {
    try {
      const existingContact = contacts.find((c) => (c.contactType || '').toLowerCase() === contactType.toLowerCase());
      const res = await fetch(`/api/accounts/${id}/contacts`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contactId: existingContact?.id, contactType, ...data })
      });
      if (res.ok) fetchData();
    } catch (err) { console.error('Error saving contact:', err); }
  };

  const toggleContact = (type: string) => {
    setExpandedContacts(prev =>
      prev.includes(type) ? prev.filter(t => t !== type) : [...prev, type]
    );
  };

  const renderField = (field: any, isEdit = false) => {
    const isCustom = !!field.isCustom;
    const value = isCustom
      ? (isEdit ? editForm.customData?.[field.fieldKey] : customData[field.fieldKey])
      : (isEdit ? editForm[field.fieldKey] : account[field.fieldKey]);

    if (!isEdit) {
      if (field.fieldType === 'date') return value ? new Date(value).toLocaleDateString() : '-';
      if (field.fieldKey === 'tier') return normalizeTier(value);
      if (field.fieldKey === 'arr' || field.fieldKey === 'mrr') return formatMoney(Number(value || 0));
      if (field.fieldType === 'url' && value) return (
        <a
          href={value.startsWith('http') ? value : `https://${value}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary text-sm underline underline-offset-2 hover:text-primary/70 transition-colors truncate"
        >
          {value}
        </a>
      );
      if (field.fieldType === 'checkbox') return value ? 'Yes' : 'No';
      return value?.toString() || '-';
    }

    const onChange = (val: any) => {
      if (isCustom) setEditForm({ ...editForm, customData: { ...editForm.customData, [field.fieldKey]: val } });
      else if (field.fieldKey === 'status' || field.fieldKey === 'lifecycleStage') setEditForm({ ...editForm, status: val, lifecycleStage: val });
      else setEditForm({ ...editForm, [field.fieldKey]: val });
    };

    if (field.fieldKey === 'status' || field.fieldKey === 'lifecycleStage') {
      return (
        <select value={value || ''} onChange={e => onChange(e.target.value)} className="w-full px-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm focus:ring-2 focus:ring-primary outline-none">
          {statusFramework.lifecycleStages.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
        </select>
      );
    }

    if (field.fieldKey === 'onboardingStage') {
      return (
        <select value={value || ''} onChange={e => onChange(e.target.value)} className="w-full px-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm focus:ring-2 focus:ring-primary outline-none">
          {statusFramework.onboardingStatuses.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
        </select>
      );
    }

    if (field.fieldKey === 'riskStatus') {
      return (
        <select value={value || ''} onChange={e => onChange(e.target.value)} className="w-full px-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm focus:ring-2 focus:ring-primary outline-none">
          {statusFramework.healthStatuses.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
        </select>
      );
    }

    if (field.fieldKey === 'tier') {
      const options = ['Bronze', 'Silver', 'Gold', 'Platinum'];
      return (
        <select value={normalizeTier(value)} onChange={e => onChange(e.target.value)} className="w-full px-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm focus:ring-2 focus:ring-primary outline-none">
          {options.map((opt: string) => <option key={opt} value={opt}>{opt}</option>)}
        </select>
      );
    }

    if (field.fieldType === 'dropdown') {
      const options = (() => {
        try { return JSON.parse(field.dropdownOptions || '[]'); }
        catch { return (field.dropdownOptions || '').split(',').map((s: string) => s.trim()); }
      })();
      return (
        <select value={value || ''} onChange={e => onChange(e.target.value)} className="w-full px-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm focus:ring-2 focus:ring-primary outline-none">
          <option value="">Select...</option>
          {options.map((opt: string) => <option key={opt} value={opt}>{opt}</option>)}
        </select>
      );
    }
    if (field.fieldType === 'checkbox') {
      return <input type="checkbox" checked={!!value} onChange={e => onChange(e.target.checked)} className="w-4 h-4 text-primary focus:ring-primary border-zinc-300 rounded" />;
    }
    return (
      <input
        type={field.fieldType === 'number' ? 'number' : field.fieldType === 'date' ? 'date' : 'text'}
        value={field.fieldType === 'date' && value ? value.split('T')[0] : value || ''}
        onChange={e => onChange(field.fieldType === 'number' ? Number(e.target.value) : e.target.value)}
        className="w-full px-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm focus:ring-2 focus:ring-primary outline-none"
      />
    );
  };

  // Custom Field Item component
  function CustomFieldItem({ field, value, onSave }: { field: any; value: any; onSave: (val: any) => void }) {
    const [editing, setEditing] = useState(false);
    const [localVal, setLocalVal] = useState(value);
    useEffect(() => { setLocalVal(value); }, [value]);

    const inputCls = 'w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-zinc-900 bg-white';

    const renderInput = () => {
      switch (field.fieldType) {
        case 'number':
          return <input type="number" className={inputCls} value={localVal} onChange={e => setLocalVal(e.target.value)} />;
        case 'date':
          return <input type="date" className={inputCls} value={localVal} onChange={e => setLocalVal(e.target.value)} />;
        case 'url':
          return <input type="url" className={inputCls} value={localVal} onChange={e => setLocalVal(e.target.value)} placeholder="https://" />;
        case 'dropdown': {
          const options: string[] = (() => {
            try { return JSON.parse(field.dropdownOptions || '[]'); }
            catch { return (field.dropdownOptions || '').split(',').map((s: string) => s.trim()); }
          })();
          return (
            <select className={inputCls} value={localVal} onChange={e => setLocalVal(e.target.value)}>
              <option value="">Select...</option>
              {options.map((opt: string) => <option key={opt} value={opt}>{opt}</option>)}
            </select>
          );
        }
        default:
          return <input type="text" className={inputCls} value={localVal} onChange={e => setLocalVal(e.target.value)} placeholder={`Enter ${field.fieldLabel}`} />;
      }
    };

    if (field.fieldType === 'checkbox') {
      return (
        <div className="flex items-center justify-between py-2 border-b border-zinc-50 last:border-0">
          <span className="text-sm text-zinc-500">
            {field.fieldLabel}{field.isRequired && <span className="text-red-400 ml-1">*</span>}
          </span>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              className="w-4 h-4 rounded border-zinc-300"
              checked={localVal === true || localVal === 'true'}
              onChange={e => { setLocalVal(e.target.checked); onSave(e.target.checked); }}
            />
          </label>
        </div>
      );
    }

    return (
      <div className="py-2 border-b border-zinc-50 last:border-0">
        <div className="flex items-center justify-between mb-1">
          <span className="text-sm text-zinc-500">
            {field.fieldLabel}{field.isRequired && <span className="text-red-400 ml-1">*</span>}
          </span>
          {!editing ? (
            <button onClick={() => setEditing(true)} className="text-xs text-zinc-400 hover:text-zinc-900 underline">Edit</button>
          ) : (
            <div className="flex gap-2">
              <button onClick={() => { onSave(localVal); setEditing(false); }} className="text-xs text-green-600 font-bold hover:text-green-800">Save</button>
              <button onClick={() => { setLocalVal(value); setEditing(false); }} className="text-xs text-zinc-400 hover:text-zinc-600">Cancel</button>
            </div>
          )}
        </div>
        {editing ? renderInput() : (
          <p className="text-sm font-semibold text-zinc-900">
            {field.fieldType === 'url' && localVal
              ? <a href={localVal.startsWith('http') ? localVal : `https://${localVal}`} target="_blank" rel="noreferrer" className="text-primary underline truncate block">{localVal}</a>
              : localVal || <span className="text-zinc-400 italic text-xs">Not set</span>
            }
          </p>
        )}
      </div>
    );
  }

  const healthTimelineData = useMemo(() => {
    return (healthTimeline || []).map((point: any) => ({
      ...point,
      label: new Date(point.createdAt).toLocaleDateString(),
      health: Number(point.health),
    }));
  }, [healthTimeline]);

  // Early exits
  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
      </div>
    );
  }
  if (!account) {
    return (
      <div className="text-center py-12">
        <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
        <h2 className="text-xl font-bold text-zinc-900">Account Not Found</h2>
        <p className="text-zinc-500 mt-2">The account you are looking for does not exist or you don't have access.</p>
        <Link to="/accounts" className="inline-block mt-6 text-primary font-medium hover:underline">Back to Accounts</Link>
      </div>
    );
  }

  const normalizeAssignmentRole = (role: any) => {
    const value = String(role || '').trim().toLowerCase().replace(/[\s_-]+/g, ' ');
    if (['payroll', 'payroll csm', 'payroll csa', 'secondary csa 2', 'secondary csm 2', 'secondary 2'].includes(value)) return 'secondary2';
    if (value === 'secondary2') return 'secondary2';
    return value;
  };
  const assignmentRoles = [
    { key: 'primary', label: 'Primary CSA' },
    { key: 'secondary', label: 'Secondary CSA' },
    { key: 'secondary2', label: 'Secondary CSA 2' },
  ];
  const isAdmin = currentUser?.role === 'admin';
  const myAssignment = assignments.find((a: any) => a.csmId === currentUser?.id);
  const myRole = normalizeAssignmentRole(myAssignment?.roleType);
  const canEdit = isAdmin || myRole === 'primary' || myRole === 'secondary2';
  const canLogInteraction = isAdmin || !!myAssignment; // all assigned CSMs can log

  const getAssignment = (role: string) => assignments.find(a => normalizeAssignmentRole(a.roleType) === normalizeAssignmentRole(role));
  const getContact = (type: string) => contacts.find(c => (c.contactType || '').toLowerCase() === type.toLowerCase());

  const actionItems = (() => {
    const items: { label: string; type: 'info' | 'warning' | 'danger' }[] = [];
    const now = new Date();
    if (account.renewalDate) {
      const renewal = new Date(account.renewalDate);
      const diffDays = Math.ceil((renewal.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
      if (diffDays >= 0 && diffDays <= 90) items.push({ label: `Renewal in ${diffDays} days - plan QBR and renewal strategy.`, type: diffDays <= 30 ? 'danger' : 'warning' });
      else if (diffDays < 0) items.push({ label: 'Renewal date has passed - confirm status and update contract.', type: 'danger' });
    }
    if (typeof account.health === 'number' && account.health < 60)
      items.push({ label: `Health score is ${account.health} - schedule QBR and adoption review.`, type: account.health < 40 ? 'danger' : 'warning' });
    if (account.churnRisk)
      items.push({ label: 'Account marked as churn risk - add mitigation plan and timeline.', type: 'danger' });
    if (account.status && (account.status.includes('Onboarding') || account.status === 'Self onboarding'))
      items.push({ label: `Status is "${account.status}" - verify go-live plan and dates.`, type: 'info' });
    const hasPrimary = assignments.some((a: any) => String(a.roleType || '').toLowerCase() === 'primary');
    if (!hasPrimary) items.push({ label: 'No Primary CSM assigned - assign an owner to avoid gaps.', type: 'warning' });
    const modulesNotAdopted = account.modulesNotAdopted || customData?.modulesNotAdopted;
    if (modulesNotAdopted) items.push({ label: `Modules not adopted: ${modulesNotAdopted} - identify upsell or adoption plays.`, type: 'info' });
    return items;
  })();

  const standardFields = fieldConfig.filter(f => f.isActive && !f.isCustom && f.showInDetail && (f.section || 'accounts') === 'accounts');
  const effectiveStandardFields = standardFields.length > 0 ? standardFields : DEFAULT_DETAIL_FIELDS;

  const getHealthFactorInsight = (factorKey: string) => {
    switch (factorKey) {
      case 'qbr_completion': return 'Measures consistency and completion rate of QBRs.';
      case 'module_adoption': return 'Tracks adoption depth across purchased modules.';
      case 'renewal_proximity': return 'Scores renewal urgency and readiness by days to renewal.';
      case 'last_login': return 'Reflects recency of customer engagement.';
      case 'support_volume': return 'Highlights support-load friction and operational risk.';
      case 'nps_sentiment': return 'Captures sentiment from NPS and feedback signals.';
      default: return 'Health factor contributing to account score.';
    }
  };

  return (
    <div className="space-y-8 pb-12 relative">

      {/* Header */}
      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <Link to="/accounts" className="p-2 hover:bg-zinc-100 rounded-lg text-zinc-500 transition-colors">
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              <h1 className="min-w-0 break-words text-2xl font-bold text-zinc-900 sm:text-3xl">{account.name}</h1>
              <span className="px-2 py-1 bg-primary/10 text-primary border border-primary/20 rounded-full text-xs font-medium">{account.status}</span>
              <span className="px-2 py-1 bg-primary/10 text-primary border border-primary/20 rounded-full text-xs font-medium">{normalizeTier(account.tier)}</span>
            </div>
            <p className="mt-1 break-all text-sm text-zinc-500">Account ID: {account.id}</p>
          </div>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 xl:w-auto xl:justify-end">
          {canLogInteraction && (
            <button onClick={() => navigate(`/qbr?accountId=${account.id}`)} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-zinc-900 px-3 text-xs font-semibold text-white transition-colors hover:bg-zinc-800">
              <Plus className="w-3.5 h-3.5" />
              New QBR
            </button>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => navigate(`/contacts`)} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium transition-colors hover:bg-zinc-50">
              <Users className="w-3.5 h-3.5" />
              Add Contact
            </button>
            <button onClick={() => navigate(`/tickets`)} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium transition-colors hover:bg-zinc-50">
              <Plus className="w-3.5 h-3.5" />
              Create Ticket
            </button>
            <button onClick={() => document.getElementById('activity-timeline')?.scrollIntoView({ behavior: 'smooth' })} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium transition-colors hover:bg-zinc-50">
              <Clock className="w-3.5 h-3.5" />
              Log Activity
            </button>
          </div>
          <div className="hidden h-5 w-px bg-zinc-200 mx-1 sm:block" />
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <button onClick={handleEditAccount} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium transition-colors hover:bg-zinc-50">
                <Edit2 className="w-3.5 h-3.5" />
                Edit
              </button>
            )}
            <button onClick={handleExportAccount} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium transition-colors hover:bg-zinc-50">
              <Download className="w-3.5 h-3.5" />
              Export
            </button>
            {isAdmin && (
              <button onClick={() => setShowDeleteModal(true)} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-600 transition-colors hover:bg-red-100">
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">

        {/* Right Sidebar */}
        <div className="lg:order-2 lg:col-span-1 space-y-8">

          {/* CS Assignees */}
          <div className="bg-white p-6 rounded-2xl border border-zinc-200 shadow-sm">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-lg font-bold text-zinc-900 flex items-center gap-2">
                <Users className="w-5 h-5 text-primary" />
                CS Assignees
              </h2>
            </div>
            <div className="space-y-4">
              {assignmentRoles.map(({ key: role, label }) => {
                const assignment = getAssignment(role);
                return (
                  <div key={role} className="p-3 rounded-xl border border-zinc-100 bg-zinc-50/50">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-zinc-400 uppercase">{label}</span>
                      {isAdmin && (
                        <select
                          className="text-[10px] bg-transparent border-none focus:ring-0 text-primary font-bold cursor-pointer"
                          onChange={e => { if (e.target.value) handleAssignCSA(role, e.target.value, assignment?.phone || ''); }}
                          value={assignment?.csmId || ''}
                        >
                          <option value="">Assign...</option>
                          {csms.map(csm => <option key={csm.id} value={csm.id}>{csm.name}</option>)}
                        </select>
                      )}
                    </div>
                    {assignment ? (
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-zinc-900">{assignment.csmName}</p>
                        <div className="flex items-center gap-2 text-xs text-zinc-500">
                          <Mail className="w-3 h-3" />{assignment.csmEmail}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-zinc-500">
                          <Phone className="w-3 h-3" />
                          <input
                            type="text"
                            placeholder="Add phone..."
                            defaultValue={assignment.phone}
                            onBlur={e => handleAssignCSA(role, assignment.csmId, e.target.value)}
                            className="bg-transparent border-none p-0 focus:ring-0 text-xs w-full"
                          />
                        </div>
                      </div>
                    ) : <p className="text-xs text-zinc-400 italic">Unassigned</p>}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Key Info */}
          <div className="bg-white p-6 rounded-2xl border border-zinc-200 shadow-sm">
            <h2 className="text-lg font-bold text-zinc-900 mb-6 flex items-center gap-2">
              <FileText className="w-5 h-5 text-primary" />
              Key Info
            </h2>
            <div className="space-y-1">
              {effectiveStandardFields.map(field => (
                <div key={field.id} className="grid gap-1 py-2 sm:grid-cols-[minmax(120px,0.85fr)_minmax(0,1.15fr)] sm:items-start border-b border-zinc-50 last:border-0">
                  <span className="text-sm text-zinc-500">{field.fieldLabel}</span>
                  <span className="min-w-0 break-words text-sm font-semibold text-zinc-900 sm:text-right">{renderField(field)}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Custom Fields */}
          {customFieldDefs.length > 0 && (
            <div className="bg-white p-6 rounded-2xl border border-zinc-200 shadow-sm">
              <h2 className="text-lg font-bold text-zinc-900 mb-4 flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-purple-500 inline-block" />
                Custom Fields
              </h2>
              <div className="space-y-1">
                {customFieldDefs.map(field => (
                  <div key={field.fieldKey}>
                    <CustomFieldItem
                      field={field}
                      value={customData[field.fieldKey] ?? ''}
                      onSave={val => handleCustomFieldSave(field.fieldKey, val)}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Left Main */}
        <div className="lg:order-1 lg:col-span-2 space-y-8">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:gap-8">

            {/* Health Score */}
            <div className="bg-white p-6 rounded-2xl border border-zinc-200 shadow-sm">
              <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 className="text-lg font-bold text-zinc-900">Health Score</h2>
                  <p className="text-xs text-zinc-500">Current performance index</p>
                </div>
                <p className="shrink-0 break-words text-4xl font-bold text-primary">{account.health ?? 0}</p>
              </div>
              <div className="space-y-4">
                {healthBreakdown.map(factor => (
                  <div key={factor.factorKey} className="space-y-1.5">
                    <div className="flex flex-col gap-1 text-xs sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-zinc-600">{factor.factorLabel}</span>
                      <span className="font-bold text-zinc-900">
                        {factor.score}
                        <span className="ml-1 text-zinc-400 font-medium">({factor.weight}% weight)</span>
                      </span>
                    </div>
                    <div className="h-1.5 bg-zinc-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${factor.score >= 70 ? 'bg-primary' : factor.score >= 40 ? 'bg-amber-500' : 'bg-rose-500'}`}
                        style={{ width: `${factor.score}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-zinc-500">
                      <span>{getHealthFactorInsight(factor.factorKey)}</span>
                      <span className="font-semibold text-zinc-700">
                        Impact: {Math.round((Number(factor.score || 0) * Number(factor.weight || 0)) / 100)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Financials */}
            <div className="bg-white p-6 rounded-2xl border border-zinc-200 shadow-sm">
              <h2 className="text-lg font-bold text-zinc-900 mb-6">Financial Summary</h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6">
                <div className="p-4 rounded-xl bg-primary/5 border border-primary/10">
                  <p className="text-[10px] font-bold text-primary uppercase mb-1">ARR</p>
                  <p className="break-words text-lg font-bold text-zinc-900 sm:text-xl">{formatMoney(Number(account.arr))}</p>
                </div>
                <div className="p-4 rounded-xl bg-blue-50/50 border border-blue-100">
                  <p className="text-[10px] font-bold text-blue-600 uppercase mb-1">MRR</p>
                  <p className="break-words text-lg font-bold text-zinc-900 sm:text-xl">{formatMoney(Number(account.mrr))}</p>
                </div>
                <div className="space-y-3 sm:col-span-2">
                  <div className="flex flex-col gap-1 text-sm sm:flex-row sm:items-center sm:justify-between">
                    <span className="text-zinc-500">Billing Cycle</span>
                    <span className="break-words font-semibold text-zinc-900 sm:text-right">{account.billingCycle || 'N/A'}</span>
                  </div>
                  <div className="flex flex-col gap-1 text-sm sm:flex-row sm:items-center sm:justify-between">
                    <span className="text-zinc-500">Renewal Date</span>
                    <span className="break-words font-semibold text-zinc-900 sm:text-right">
                      {account.renewalDate ? new Date(account.renewalDate).toLocaleDateString() : 'N/A'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white p-6 rounded-2xl border border-zinc-200 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-lg font-bold text-zinc-900">Health Timeline</h2>
                <p className="text-xs text-zinc-500">Health score trend over time for this account</p>
              </div>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-primary/10 text-primary">
                {healthTimelineData.length} points
              </span>
            </div>
            {healthTimelineData.length < 2 ? (
              <p className="text-sm text-zinc-500 py-8">
                Not enough history yet. Health snapshots will appear as updates are logged from account edits and completed QBRs.
              </p>
            ) : (
              <div className="h-[280px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={healthTimelineData} margin={{ top: 10, right: 20, left: -20, bottom: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <Tooltip
                      formatter={(value: any) => [`${value}`, 'Health']}
                      labelFormatter={(_, payload: any) => {
                        const point = payload?.[0]?.payload;
                        if (!point) return '';
                        return `${new Date(point.createdAt).toLocaleString()} • ${point.source}`;
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="health"
                      stroke="#004360"
                      strokeWidth={2.5}
                      dot={{ r: 3, fill: '#ff951c' }}
                      activeDot={{ r: 5 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Client Contacts */}
          <div className="bg-white p-6 rounded-2xl border border-zinc-200 shadow-sm">
            <h2 className="text-lg font-bold text-zinc-900 mb-6 flex items-center gap-2">
              <Briefcase className="w-5 h-5 text-primary" />
              Contacts
            </h2>
            <div className="space-y-3">
              {CRM_CONTACT_ROLES.map(({ key, label }) => {
                const contact = getContact(key);
                const isExpanded = expandedContacts.includes(key);
                return (
                  <div key={key} className="border border-zinc-100 rounded-xl overflow-hidden">
                    <button onClick={() => toggleContact(key)} className="w-full p-4 flex items-center justify-between hover:bg-zinc-50 transition-colors">
                      <div className="flex items-center gap-3">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${contact ? 'bg-primary/10 text-primary' : 'bg-zinc-100 text-zinc-400'}`}>
                          <Users className="w-4 h-4" />
                        </div>
                        <div className="text-left">
                          <p className="text-sm font-bold text-zinc-900">{label}</p>
                          {contact && <p className="text-xs text-zinc-500">{contact.name}</p>}
                        </div>
                      </div>
                      {isExpanded ? <ChevronUp className="w-4 h-4 text-zinc-400" /> : <ChevronDown className="w-4 h-4 text-zinc-400" />}
                    </button>
                    <AnimatePresence>
                      {isExpanded && (
                        <motion.div initial={{ height: 0 }} animate={{ height: 'auto' }} exit={{ height: 0 }} className="overflow-hidden border-t border-zinc-100 bg-zinc-50/30">
                          <div className="p-4 space-y-4">
                            <div className="grid grid-cols-2 gap-4">
                              <div className="space-y-1">
                                <label className="text-[10px] font-bold text-zinc-400 uppercase">Name</label>
                                <input type="text" defaultValue={contact?.name} onBlur={e => handleSaveContact(key, { name: e.target.value })} className="w-full bg-transparent border-b border-transparent focus:border-primary text-sm outline-none" />
                              </div>
                              <div className="space-y-1">
                                <label className="text-[10px] font-bold text-zinc-400 uppercase">Designation</label>
                                <input type="text" defaultValue={contact?.designation} onBlur={e => handleSaveContact(key, { designation: e.target.value })} className="w-full bg-transparent border-b border-transparent focus:border-primary text-sm outline-none" />
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                              <div className="space-y-1">
                                <label className="text-[10px] font-bold text-zinc-400 uppercase">Email</label>
                                <input type="email" defaultValue={contact?.email} onBlur={e => handleSaveContact(key, { email: e.target.value })} className="w-full bg-transparent border-b border-transparent focus:border-primary text-sm outline-none" />
                              </div>
                              <div className="space-y-1">
                                <label className="text-[10px] font-bold text-zinc-400 uppercase">Phone</label>
                                <input type="text" defaultValue={contact?.phone} onBlur={e => handleSaveContact(key, { phone: e.target.value })} className="w-full bg-transparent border-b border-transparent focus:border-primary text-sm outline-none" />
                              </div>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </div>
{/* ── Key Metrics Card ── */}
<div className="bg-white p-6 rounded-2xl border border-zinc-200 shadow-sm">
  <h2 className="text-lg font-bold text-zinc-900 mb-6 flex items-center gap-2">
    <TrendingUp className="w-5 h-5 text-primary" />
    Key Metrics
  </h2>
  <div className="grid grid-cols-2 gap-4">

    {/* LTV */}
    {(() => {
      const arr = Number(account.arr ?? 0);
      const avgLife = account.health >= 70 ? 4 : account.health >= 40 ? 2.5 : 1.5;
      const ltv = Math.round(arr * avgLife);
      return (
        <div className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-100">
          <p className="text-[10px] font-bold text-emerald-600 uppercase mb-1">LTV</p>
          <p className="text-xl font-bold text-zinc-900">${ltv.toLocaleString()}</p>
          <p className="text-[10px] text-zinc-400 mt-1">ARR × ~{avgLife}yr est. life</p>
        </div>
      );
    })()}

    {/* Module Adoption */}
    {(() => {
      const purchased  = (account.modulesPurchased ?? '').split(',').filter(Boolean);
      const notAdopted = (account.modulesNotAdopted ?? '').split(',').filter(Boolean);
      const rate = purchased.length > 0
        ? Math.round(((purchased.length - notAdopted.length) / purchased.length) * 100)
        : null;
      return (
        <div className="p-4 rounded-xl bg-violet-50/50 border border-violet-100">
          <p className="text-[10px] font-bold text-violet-600 uppercase mb-1">Module Adoption</p>
          <p className="text-xl font-bold text-zinc-900">{rate !== null ? `${rate}%` : 'N/A'}</p>
          <p className="text-[10px] text-zinc-400 mt-1">
            {purchased.length > 0
              ? `${purchased.length - notAdopted.length} of ${purchased.length} modules`
              : 'No modules data'}
          </p>
        </div>
      );
    })()}

    {/* Time to Go-Live */}
    {(() => {
      if (!account.contractSignedDate || !account.anticipatedGoLiveDate) {
        return (
          <div className="p-4 rounded-xl bg-zinc-50 border border-zinc-100">
            <p className="text-[10px] font-bold text-zinc-400 uppercase mb-1">Time to Go-Live</p>
            <p className="text-xl font-bold text-zinc-400">N/A</p>
            <p className="text-[10px] text-zinc-400 mt-1">Contract signed → Go-live</p>
          </div>
        );
      }
      const days = Math.ceil(
        (new Date(account.anticipatedGoLiveDate).getTime() - new Date(account.contractSignedDate).getTime())
        / (1000 * 60 * 60 * 24)
      );
      return (
        <div className="p-4 rounded-xl bg-amber-50/50 border border-amber-100">
          <p className="text-[10px] font-bold text-amber-600 uppercase mb-1">Time to Go-Live</p>
          <p className={`text-xl font-bold ${days <= 30 ? 'text-emerald-600' : days <= 60 ? 'text-amber-500' : 'text-rose-500'}`}>{days}d</p>
          <p className="text-[10px] text-zinc-400 mt-1">Contract signed → Go-live</p>
        </div>
      );
    })()}

    {/* TTFV */}
    {(() => {
      if (!account.subscriptionStartedOn || !account.anticipatedGoLiveDate) {
        return (
          <div className="p-4 rounded-xl bg-zinc-50 border border-zinc-100">
            <p className="text-[10px] font-bold text-zinc-400 uppercase mb-1">First Value (TTFV)</p>
            <p className="text-xl font-bold text-zinc-400">N/A</p>
            <p className="text-[10px] text-zinc-400 mt-1">Subscription start → Go-live</p>
          </div>
        );
      }
      const days = Math.ceil(
        (new Date(account.anticipatedGoLiveDate).getTime() - new Date(account.subscriptionStartedOn).getTime())
        / (1000 * 60 * 60 * 24)
      );
      return (
        <div className="p-4 rounded-xl bg-blue-50/50 border border-blue-100">
          <p className="text-[10px] font-bold text-blue-600 uppercase mb-1">First Value (TTFV)</p>
          <p className={`text-xl font-bold ${days <= 30 ? 'text-emerald-600' : days <= 60 ? 'text-amber-500' : 'text-rose-500'}`}>{days}d</p>
          <p className="text-[10px] text-zinc-400 mt-1">Subscription start → Go-live</p>
        </div>
      );
    })()}

  </div>
</div>

          {/* Action Items */}
          {actionItems.length > 0 && (
            <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm">
              <div className="p-6 border-b border-zinc-100 flex items-center justify-between">
                <h2 className="text-lg font-bold text-zinc-900 flex items-center gap-2">
                  <AlertCircle className="w-5 h-5 text-amber-500" />
                  Action Items
                </h2>
                <span className="text-xs font-medium text-zinc-500">{actionItems.length} open</span>
              </div>
              <div className="divide-y divide-zinc-100">
                {actionItems.map((item, idx) => (
                  <div key={idx} className="p-4 flex items-start gap-3">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-white ${item.type === 'danger' ? 'bg-rose-500' : item.type === 'warning' ? 'bg-amber-500' : 'bg-primary'}`}>
                      <Clock className="w-4 h-4" />
                    </div>
                    <p className="text-sm text-zinc-800">{item.label}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Interaction Log */}
          <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-6">
            <InteractionLog accountId={id!} canLog={canLogInteraction} />
          </div>

          {/* Activity Feed */}
          <div id="activity-timeline" className="bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden">
            <div className="p-6 border-b border-zinc-100">
              <h2 className="text-lg font-bold text-zinc-900 flex items-center gap-2">
                <Activity className="w-5 h-5 text-zinc-400" />
                Customer 360 Timeline
              </h2>
            </div>
            <div className="divide-y divide-zinc-100 max-h-[400px] overflow-y-auto">
              {activityLogs.length > 0 ? activityLogs.map((log: any) => (
                <div key={log.id} className="p-4 hover:bg-zinc-50 transition-colors">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 bg-zinc-100 rounded-full flex items-center justify-center text-zinc-400">
                      <Clock className="w-4 h-4" />
                    </div>
                    <div className="flex-1">
                      <p className="text-sm text-zinc-900">
                        <span className="font-bold">{log.changedBy || log.adminName || 'System'}</span>{' '}
                        {log.details || `${log.action || 'updated'} ${log.type || 'record'}`}
                      </p>
                      <p className="text-xs text-zinc-500 mt-1">{new Date(log.createdAt).toLocaleString()}</p>
                    </div>
                  </div>
                </div>
              )) : (
                <div className="p-12 text-center text-zinc-400 italic">
                  <Clock className="w-8 h-8 mx-auto mb-2 opacity-20" />
                  No activity logs found
                </div>
              )}
            </div>
          </div>

        </div>
      </div>

      {showDeleteModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-zinc-200 shadow-2xl p-6 space-y-4">
            <h3 className="text-xl font-bold text-zinc-900">Delete Account</h3>
            <p className="text-sm text-zinc-600">
              A backup CSV will be downloaded first. The account will then be archived, removed from active account lists, and preserved for audit/history.
            </p>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={deleteChecked} onChange={(e) => setDeleteChecked(e.target.checked)} />
              I confirm I want to archive this account after downloading the backup
            </label>
            <div className="flex justify-end gap-2">
              <button onClick={() => { setShowDeleteModal(false); setDeleteChecked(false); }} className="px-4 py-2 border border-zinc-200 rounded-lg">Cancel</button>
              <button onClick={handleDeleteAccount} disabled={!deleteChecked} className="px-4 py-2 bg-rose-600 text-white rounded-lg disabled:opacity-50">Backup & Archive</button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Drawer */}
      <AnimatePresence>
        {isEditDrawerOpen && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setIsEditDrawerOpen(false)} className="fixed inset-0 bg-zinc-900/40 backdrop-blur-sm z-40" />
            <motion.div initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'spring', damping: 25, stiffness: 200 }} className="fixed top-0 right-0 h-full w-full max-w-xl bg-white shadow-2xl z-50 overflow-y-auto">
              <div className="p-6 border-b border-zinc-100 flex items-center justify-between sticky top-0 bg-white z-10">
                <div>
                  <h2 className="text-xl font-bold text-zinc-900">Edit Account</h2>
                  <p className="text-sm text-zinc-500">{account.name}</p>
                </div>
                <button onClick={() => setIsEditDrawerOpen(false)} className="p-2 hover:bg-zinc-100 rounded-lg text-zinc-400 transition-colors">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-8 space-y-8">
                {['accounts'].map(section => {
                  const sectionFields = fieldConfig.filter(f => (f.section || 'accounts') === section && f.isActive);
                  const effectiveSectionFields = sectionFields.length > 0 ? sectionFields : DEFAULT_DETAIL_FIELDS;
                  const sectionColors: any = { accounts: 'border-primary' };
                  const sectionLabels: any = { accounts: 'Account Fields' };
                  return (
                    <div key={section} className="space-y-6">
                      <h3 className={`text-sm font-bold text-zinc-900 uppercase tracking-widest border-l-4 ${sectionColors[section]} pl-3`}>
                        {sectionLabels[section]}
                      </h3>
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6">
                        {effectiveSectionFields.map(field => (
                          <div key={field.id} className="space-y-1.5">
                            <label className="text-xs font-bold text-zinc-500 uppercase">
                              {field.fieldLabel}{field.isRequired && <span className="text-rose-500 ml-1">*</span>}
                            </label>
                            {renderField(field, true)}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
                <div className="sticky bottom-0 flex flex-col gap-3 border-t border-zinc-100 bg-white pt-8 pb-8 sm:flex-row">
                  <button onClick={handleSaveAccount} className="flex-1 flex items-center justify-center gap-2 py-3 bg-zinc-900 text-white rounded-xl font-bold hover:bg-zinc-800 transition-colors shadow-lg shadow-zinc-200">
                    <Save className="w-4 h-4" />
                    Save Changes
                  </button>
                  <button onClick={() => setIsEditDrawerOpen(false)} className="px-6 py-3 bg-white border border-zinc-200 text-zinc-600 rounded-xl font-bold hover:bg-zinc-50 transition-colors">
                    Cancel
                  </button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
