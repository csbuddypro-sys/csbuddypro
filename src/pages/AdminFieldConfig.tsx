import { useState, useEffect } from 'react';
import {
  Save,
  Plus,
  Trash2,
  GripVertical,
  Settings,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  ChevronRight,
  Layout,
  Type,
  List,
  Calendar,
  Hash,
  Link as LinkIcon,
  CheckSquare,
  X
} from 'lucide-react';
import { motion, Reorder } from 'motion/react';

export default function AdminFieldConfig() {
  const [fields, setFields] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isAddingCustom, setIsAddingCustom] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [currencyCode, setCurrencyCode] = useState('USD');
  const [currencySaving, setCurrencySaving] = useState(false);
  const [newField, setNewField] = useState({
    fieldLabel: '',
    fieldType: 'text',
    section: 'accounts',
    showInTable: false,
    showInDetail: true,
    isRequired: false,
    dropdownOptions: '',
    isActive: true,
  });

  const fetchFields = () => {
    fetch('/api/admin/field-config')
      .then(res => { if (!res.ok) throw new Error('Failed to fetch'); return res.json(); })
      .then(data => {
        if (Array.isArray(data)) {
          setFields(data.map((f: any) => ({
            ...f,
            section: ['accounts', 'contacts', 'form_sales_handoff', 'form_customer_feedback'].includes(f.section)
              ? f.section
              : 'accounts',
          })));
        }
        setLoading(false);
      })
      .catch(err => { console.error('Error fetching fields:', err); setLoading(false); });
  };

  useEffect(() => {
    fetchFields();
    fetch('/api/admin/currency-config')
      .then(res => res.json())
      .then(data => setCurrencyCode((data?.currencyCode || 'USD').toUpperCase()))
      .catch(() => setCurrencyCode('USD'));
  }, []);

  const saveCurrency = async () => {
    setCurrencySaving(true);
    try {
      await fetch('/api/admin/currency-config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currencyCode }),
      });
    } finally {
      setCurrencySaving(false);
    }
  };

  // ── Save all fields + handle deletions ──
  const handleSave = async () => {
    setSaving(true);
    setSaveStatus('idle');
    try {
      // 1. Save current state
      const res = await fetch('/api/admin/field-config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      });

      // 2. Find and delete removed custom fields
      const currentRes = await fetch('/api/admin/field-config');
      const currentFields: any[] = await currentRes.json();
      const currentIds = fields.map((f: any) => f.id).filter(Boolean);
      const toDelete = currentFields.filter((f: any) => f.isCustom && !currentIds.includes(f.id));
      for (const f of toDelete) {
        await fetch(`/api/admin/field-config/${f.id}`, { method: 'DELETE' });
      }

      if (res.ok) {
        setSaveStatus('success');
        fetchFields();
        setTimeout(() => setSaveStatus('idle'), 3000);
      } else {
        setSaveStatus('error');
      }
    } catch (err) {
      console.error('Error saving config:', err);
      setSaveStatus('error');
    } finally {
      setSaving(false);
    }
  };

  // ── Add new custom field ──
  const handleAddField = async () => {
    if (!newField.fieldLabel.trim()) return;
    const fieldKey = newField.fieldLabel.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
    const field = {
      ...newField,
      fieldKey,
      sortOrder: fields.length + 1,
      isCustom: true,
    };
    try {
      const res = await fetch('/api/admin/field-config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: [field] }),
      });
      if (res.ok) {
        setIsAddingCustom(false);
        setNewField({
          fieldLabel: '',
          fieldType: 'text',
          section: 'accounts',
          showInTable: false,
          showInDetail: true,
          isRequired: false,
          dropdownOptions: '',
          isActive: true,
        });
        fetchFields();
      }
    } catch (err) {
      console.error('Error adding field:', err);
    }
  };

  const toggleField = (id: string, key: string) => {
    setFields(fields.map(f => f.id === id ? { ...f, [key]: !f[key] } : f));
  };

  const updateFieldLabel = (id: string, label: string) => {
    setFields(fields.map(f => f.id === id ? { ...f, fieldLabel: label } : f));
  };

  const updateDropdownOptions = (id: string, raw: string) => {
    const opts = raw.split(',').map((s: string) => s.trim()).filter(Boolean);
    setFields(fields.map(f => f.id === id ? { ...f, dropdownOptions: JSON.stringify(opts) } : f));
  };

  const getDropdownOptionsString = (field: any): string => {
    try { return JSON.parse(field.dropdownOptions || '[]').join(', '); }
    catch { return field.dropdownOptions || ''; }
  };

  const deleteCustomField = (id: string, label: string) => {
    if (confirm(`Delete "${label}"? This cannot be undone.`)) {
      setFields(fields.filter(f => f.id !== id));
    }
  };

  const handleReorder = (newOrder: any[], section: string) => {
    const otherFields = fields.filter(f => f.section !== section);
    const updatedSectionFields = newOrder.map((f, i) => ({ ...f, sortOrder: i + 1 }));
    setFields([...otherFields, ...updatedSectionFields].sort((a, b) => a.sortOrder - b.sortOrder));
  };

  const fieldTypeIcons: any = {
    text: Type, number: Hash, date: Calendar,
    dropdown: List, checkbox: CheckSquare, url: LinkIcon,
  };

  const sections = [
    { id: 'accounts', label: 'Accounts', color: 'border-primary', bg: 'bg-primary/5', dot: 'bg-primary' },
    { id: 'contacts', label: 'Contacts', color: 'border-blue-500', bg: 'bg-blue-50', dot: 'bg-blue-500' },
    { id: 'form_sales_handoff', label: 'Sales Handoff Form', color: 'border-emerald-500', bg: 'bg-emerald-50', dot: 'bg-emerald-500' },
    { id: 'form_customer_feedback', label: 'Customer Feedback Form', color: 'border-violet-500', bg: 'bg-violet-50', dot: 'bg-violet-500' },
  ];

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-12">
      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-zinc-900">Field Configuration</h1>
          <p className="text-zinc-500 mt-1">Manage fields separately for Accounts and Contacts.</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => setIsAddingCustom(true)}
            className="flex items-center gap-2 px-4 py-2 bg-white border border-zinc-200 rounded-lg text-sm font-medium hover:bg-zinc-50 transition-colors"
          >
            <Plus className="w-4 h-4" />
            Add Custom Field
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className={`flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-bold transition-colors disabled:opacity-50 ${
              saveStatus === 'success' ? 'bg-green-600 text-white' :
              saveStatus === 'error'   ? 'bg-red-600 text-white' :
              'bg-zinc-900 text-white hover:bg-zinc-700'
            }`}
          >
            {saveStatus === 'success' ? <><CheckCircle2 className="w-4 h-4" /> Saved!</> :
             saveStatus === 'error'   ? <><AlertCircle  className="w-4 h-4" /> Error</> :
             saving                   ? 'Saving...' :
             <><Save className="w-4 h-4" /> Save Configuration</>}
          </button>
        </div>
      </div>

      <div className="bg-white border border-zinc-200 rounded-2xl p-5 flex flex-col md:flex-row md:items-end gap-3 md:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-zinc-900">Revenue Currency (ARR/MRR)</h2>
          <p className="text-sm text-zinc-500 mt-1">Set the default currency symbol/format used across account ARR and MRR views.</p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={currencyCode}
            onChange={(e) => setCurrencyCode(e.target.value)}
            className="px-4 py-2 border border-zinc-200 rounded-lg bg-white text-sm"
          >
            {['USD', 'EUR', 'GBP', 'INR', 'AED', 'CAD', 'AUD', 'SGD'].map((code) => (
              <option key={code} value={code}>{code}</option>
            ))}
          </select>
          <button
            onClick={saveCurrency}
            disabled={currencySaving}
            className="px-4 py-2 bg-zinc-900 text-white rounded-lg text-sm font-semibold disabled:opacity-50"
          >
            {currencySaving ? 'Saving...' : 'Save Currency'}
          </button>
        </div>
      </div>

      {/* ── Legend ── */}
      <div className="flex items-center gap-4 p-4 bg-zinc-50 rounded-xl border border-zinc-100 text-xs text-zinc-500">
        <span className="font-semibold text-zinc-700">💡 Tips:</span>
        <span>Click field name to rename</span>
        <span>·</span>
        <span>Edit dropdown options inline</span>
        <span>·</span>
        <span>🗑 only appears on custom fields</span>
        <span>·</span>
        <span>Drag <GripVertical className="w-3 h-3 inline" /> to reorder</span>
        <span>·</span>
        <span>Click <strong>Save Configuration</strong> to apply all changes</span>
      </div>

      {/* ── Sections ── */}
      {sections.map(section => {
        const sectionFields = fields.filter(f => f.section === section.id);
        return (
          <div key={section.id} className="bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden">
            {/* Section Header */}
            <div className={`px-6 py-4 border-b border-zinc-100 flex items-center justify-between ${section.bg}`}>
              <div className="flex items-center gap-3">
                <span className={`w-2.5 h-2.5 rounded-full ${section.dot}`} />
                <h2 className="text-sm font-bold text-zinc-900 uppercase tracking-wide">
                  {section.label} Fields
                </h2>
                <span className="text-xs text-zinc-400 font-medium">
                  {sectionFields.length} {sectionFields.length === 1 ? 'field' : 'fields'}
                </span>
              </div>
            </div>

            {/* Column headers */}
            <div className="px-6 py-2 border-b border-zinc-50 grid grid-cols-12 gap-2 text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
              <div className="col-span-1" />
              <div className="col-span-3">Field Label / Key</div>
              <div className="col-span-4">Dropdown Options</div>
              <div className="col-span-4">Visibility & Settings</div>
            </div>

            {sectionFields.length === 0 ? (
              <div className="px-6 py-8 text-center text-sm text-zinc-400 italic">
                No fields in this section yet.
                {section.id === 'accounts' && (
                  <button onClick={() => setIsAddingCustom(true)} className="ml-2 text-primary underline font-medium">
                    Add one
                  </button>
                )}
              </div>
            ) : (
              <Reorder.Group
                axis="y"
                values={sectionFields}
                onReorder={(newOrder) => handleReorder(newOrder, section.id)}
                className="divide-y divide-zinc-50"
              >
                {sectionFields.map(field => {
                  const TypeIcon = fieldTypeIcons[field.fieldType] || Type;
                  return (
                    <Reorder.Item
                      key={field.id}
                      value={field}
                      className="px-6 py-4 hover:bg-zinc-50/60 transition-colors"
                    >
                      <div className="grid grid-cols-12 gap-2 items-center">

                        {/* Drag handle */}
                        <div className="col-span-1 flex items-center">
                          <GripVertical className="w-4 h-4 text-zinc-300 cursor-grab" />
                        </div>

                        {/* Label + key + type */}
                        <div className="col-span-3">
                          <div className="flex items-center gap-1.5 mb-0.5">
                            <TypeIcon className="w-3 h-3 text-zinc-400 shrink-0" />
                            <input
                              type="text"
                              value={field.fieldLabel}
                              onChange={e => updateFieldLabel(field.id, e.target.value)}
                              className="text-sm font-semibold text-zinc-900 bg-transparent border-b border-transparent hover:border-zinc-300 focus:border-primary focus:outline-none w-full transition-colors"
                              title="Click to rename"
                            />
                          </div>
                          <p className="text-[10px] text-zinc-400 pl-5">
                            {field.fieldKey} · <span className="capitalize">{field.fieldType}</span>
                          </p>
                        </div>

                        {/* Dropdown options editor */}
                        <div className="col-span-4">
                          {field.fieldType === 'dropdown' ? (
                            <div>
                              <input
                                type="text"
                                value={getDropdownOptionsString(field)}
                                onChange={e => updateDropdownOptions(field.id, e.target.value)}
                                placeholder="Option A, Option B, Option C"
                                className="w-full text-xs px-3 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                              />
                              <p className="text-[10px] text-zinc-400 mt-0.5">Comma-separated</p>
                            </div>
                          ) : (
                            <p className="text-xs text-zinc-300 italic">—</p>
                          )}
                        </div>

                        {/* Visibility toggles + delete */}
                        <div className="col-span-4 flex items-center gap-2 flex-wrap">
                          <button
                            onClick={() => toggleField(field.id, 'showInTable')}
                            className={`flex items-center gap-1.5 px-2 py-1 rounded text-[10px] font-bold uppercase transition-colors ${
                              field.showInTable
                                ? 'bg-primary/10 text-primary'
                                : 'bg-zinc-100 text-zinc-400'
                            }`}
                            title="Show in accounts table"
                          >
                            {field.showInTable ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                            Table
                          </button>
                          <button
                            onClick={() => toggleField(field.id, 'showInDetail')}
                            className={`flex items-center gap-1.5 px-2 py-1 rounded text-[10px] font-bold uppercase transition-colors ${
                              field.showInDetail
                                ? 'bg-primary/10 text-primary'
                                : 'bg-zinc-100 text-zinc-400'
                            }`}
                            title="Show in account detail page"
                          >
                            {field.showInDetail ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                            Detail
                          </button>
                          <label className="flex items-center gap-1 text-[10px] text-zinc-500 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={field.isRequired}
                              onChange={() => toggleField(field.id, 'isRequired')}
                              className="w-3.5 h-3.5 rounded border-zinc-300 text-primary focus:ring-primary"
                            />
                            Required
                          </label>
                          {/* Delete — custom fields only */}
                          {field.isCustom && (
                            <button
                              onClick={() => deleteCustomField(field.id, field.fieldLabel)}
                              className="p-1.5 text-zinc-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors ml-auto"
                              title="Delete this custom field"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </Reorder.Item>
                  );
                })}
              </Reorder.Group>
            )}
          </div>
        );
      })}

      {/* ── Add Custom Field Modal ── */}
      {isAddingCustom && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden"
          >
            <div className="px-8 py-6 border-b border-zinc-100 flex items-center justify-between">
              <h2 className="text-xl font-bold text-zinc-900">Add Custom Field</h2>
              <button onClick={() => setIsAddingCustom(false)} className="p-2 hover:bg-zinc-100 rounded-full transition-colors">
                <X className="w-5 h-5 text-zinc-400" />
              </button>
            </div>

            <div className="p-8 space-y-6">
              {/* Field Label */}
              <div>
                <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">
                  Field Label <span className="text-red-500">*</span>
                </label>
                <input
                  autoFocus
                  type="text"
                  value={newField.fieldLabel}
                  onChange={e => setNewField({ ...newField, fieldLabel: e.target.value })}
                  placeholder="e.g. Implementation Owner"
                  className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none"
                />
                {newField.fieldLabel && (
                  <p className="text-[10px] text-zinc-400 mt-1">
                    Field key: <code className="bg-zinc-100 px-1 rounded">{newField.fieldLabel.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '')}</code>
                  </p>
                )}
              </div>

              {/* Field Type */}
              <div>
                <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-2">
                  Field Type
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'text',     icon: Type,        label: 'Text' },
                    { id: 'number',   icon: Hash,        label: 'Number' },
                    { id: 'date',     icon: Calendar,    label: 'Date' },
                    { id: 'dropdown', icon: List,        label: 'Dropdown' },
                    { id: 'checkbox', icon: CheckSquare, label: 'Checkbox' },
                    { id: 'url',      icon: LinkIcon,    label: 'URL' },
                  ].map(type => {
                    const Icon = type.icon;
                    return (
                      <button
                        key={type.id}
                        onClick={() => setNewField({ ...newField, fieldType: type.id })}
                        className={`p-3 rounded-xl border flex flex-col items-center gap-1.5 transition-all text-sm font-medium ${
                          newField.fieldType === type.id
                            ? 'bg-primary/10 border-primary/30 text-primary'
                            : 'bg-white border-zinc-200 text-zinc-500 hover:border-zinc-300'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        {type.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">Target Module</label>
                <select
                  value={newField.section}
                  onChange={e => setNewField({ ...newField, section: e.target.value })}
                  className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none"
                >
                  <option value="accounts">Accounts</option>
                  <option value="contacts">Contacts</option>
                  <option value="form_sales_handoff">Sales Handoff Form</option>
                  <option value="form_customer_feedback">Customer Feedback Form</option>
                </select>
              </div>

              {/* Dropdown options */}
              {newField.fieldType === 'dropdown' && (
                <div>
                  <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">
                    Options <span className="text-zinc-400 font-normal">(comma separated)</span>
                  </label>
                  <textarea
                    value={newField.dropdownOptions}
                    onChange={e => setNewField({ ...newField, dropdownOptions: e.target.value })}
                    placeholder="Option A, Option B, Option C"
                    className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none h-20 resize-none"
                  />
                </div>
              )}

              {/* Visibility options */}
              <div className="flex items-center gap-6">
                <label className="flex items-center gap-2 cursor-pointer text-sm text-zinc-600 select-none">
                  <input
                    type="checkbox"
                    checked={newField.showInTable}
                    onChange={e => setNewField({ ...newField, showInTable: e.target.checked })}
                    className="w-4 h-4 rounded border-zinc-300 text-primary focus:ring-primary"
                  />
                  Show in Table
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-sm text-zinc-600 select-none">
                  <input
                    type="checkbox"
                    checked={newField.showInDetail}
                    onChange={e => setNewField({ ...newField, showInDetail: e.target.checked })}
                    className="w-4 h-4 rounded border-zinc-300 text-primary focus:ring-primary"
                  />
                  Show in Detail
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-sm text-zinc-600 select-none">
                  <input
                    type="checkbox"
                    checked={newField.isRequired}
                    onChange={e => setNewField({ ...newField, isRequired: e.target.checked })}
                    className="w-4 h-4 rounded border-zinc-300 text-primary focus:ring-primary"
                  />
                  Required
                </label>
              </div>
            </div>

            <div className="px-8 py-5 border-t border-zinc-100 flex gap-3">
              <button
                onClick={() => setIsAddingCustom(false)}
                className="flex-1 py-2.5 bg-zinc-100 text-zinc-700 rounded-xl text-sm font-bold hover:bg-zinc-200 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleAddField}
                disabled={!newField.fieldLabel.trim()}
                className="flex-1 py-2.5 bg-zinc-900 text-white rounded-xl text-sm font-bold hover:bg-zinc-700 transition-colors disabled:opacity-40"
              >
                Create Field
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
