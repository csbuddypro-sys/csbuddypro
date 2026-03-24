import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { 
  Settings, 
  Save, 
  AlertCircle, 
  CheckCircle2, 
  RefreshCcw,
  Info,
  History,
  Activity
} from 'lucide-react';
import { useAuth } from '../auth';
import { db } from '../db';
import { healthConfig } from '../db/schema';
import { eq, desc } from 'drizzle-orm';
import { format } from 'date-fns';
import { DEFAULT_HEALTH_CONFIG, recalculateHealthScores, HealthFactorConfig } from '../services/healthService';

const AdminHealthConfig: React.FC = () => {
  const { user } = useAuth();
  const [config, setConfig] = useState<HealthFactorConfig[]>(DEFAULT_HEALTH_CONFIG);
  const [lastUpdated, setLastUpdated] = useState<{ date: Date; name: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [isRecalculating, setIsRecalculating] = useState(false);

  useEffect(() => {
    const fetchConfig = async () => {
      try {
        const response = await fetch('/api/admin/health-config');
        if (!response.ok) throw new Error('Failed to fetch');
        const results = await response.json();
        
        if (Array.isArray(results) && results.length > 0) {
          // Group by factorKey and take the latest for each
          const latestConfig: Record<string, any> = {};
          results.forEach((item: any) => {
            if (!latestConfig[item.factorKey]) {
              latestConfig[item.factorKey] = item;
            }
          });
          
          const mappedConfig = DEFAULT_HEALTH_CONFIG.map(def => {
            const saved = latestConfig[def.factorKey];
            return saved ? {
              factorKey: saved.factorKey,
              factorLabel: saved.factorLabel,
              weight: saved.weight,
              isActive: saved.isActive
            } : def;
          });
          
          setConfig(mappedConfig);
          
          // Find the overall latest update
          const latest = results[0];
          setLastUpdated({
            date: new Date(latest.updatedAt),
            name: latest.updatedByName || 'System'
          });
        }
      } catch (error) {
        console.error('Error fetching health config:', error);
      }
    };
    fetchConfig();
  }, []);

  const totalWeight = config.reduce((sum, factor) => sum + factor.weight, 0);
  const isValid = totalWeight === 100 && config.every(f => f.weight >= 5 && f.weight <= 50);

  const handleWeightChange = (key: string, value: number) => {
    setConfig(prev => prev.map(f => 
      f.factorKey === key ? { ...f, weight: value } : f
    ));
    setSaveStatus('idle');
  };

  const handleLabelChange = (key: string, value: string) => {
    setConfig(prev => prev.map(f => 
      f.factorKey === key ? { ...f, factorLabel: value } : f
    ));
    setSaveStatus('idle');
  };

  const handleSave = async () => {
    if (!isValid) return;
    
    setIsSaving(true);
    setSaveStatus('idle');
    
    try {
      const response = await fetch('/api/admin/health-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config)
      });
      
      if (!response.ok) throw new Error('Failed to save');
      
      setSaveStatus('success');
      setLastUpdated({
        date: new Date(),
        name: user?.name || 'Current User'
      });
      
      // The recalculation is triggered on the server side in the POST route
      
    } catch (error) {
      console.error('Error saving config:', error);
      setSaveStatus('error');
    } finally {
      setIsSaving(false);
    }
  };

  const getScoreColor = (weight: number) => {
    if (weight <= 40) return 'text-red-500';
    if (weight <= 70) return 'text-amber-500';
    return 'text-primary';
  };

  return (
    <div className="p-8 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-3xl font-bold text-zinc-900 flex items-center gap-3">
            <Settings className="w-8 h-8 text-primary" />
            Health Score Configuration
          </h1>
          <p className="text-zinc-500 mt-2">
            Configure weights and factors for account health calculation.
          </p>
        </div>
        
        {lastUpdated && (
          <div className="text-right text-sm text-zinc-400">
            <div className="flex items-center gap-1 justify-end">
              <History className="w-4 h-4" />
              Last updated by {lastUpdated.name}
            </div>
            <div>{format(lastUpdated.date, 'MMM dd, yyyy HH:mm')}</div>
          </div>
        )}
      </div>

      <div className="grid gap-6">
        {/* Validation Banner */}
        <motion.div 
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className={`p-4 rounded-xl border flex items-center justify-between ${
            totalWeight === 100 
              ? 'bg-primary/10 border-primary/20 text-primary' 
              : 'bg-amber-50 border-amber-100 text-amber-700'
          }`}
        >
          <div className="flex items-center gap-3">
            {totalWeight === 100 ? (
              <CheckCircle2 className="w-5 h-5" />
            ) : (
              <AlertCircle className="w-5 h-5" />
            )}
            <div>
              <span className="font-semibold">Total Weight: {totalWeight}%</span>
              <span className="ml-2 text-sm opacity-80">
                (Must equal 100%. Each factor: 5-50%)
              </span>
            </div>
          </div>
          
          {isRecalculating && (
            <div className="flex items-center gap-2 text-primary animate-pulse">
              <RefreshCcw className="w-4 h-4 animate-spin" />
              Recalculating scores...
            </div>
          )}
        </motion.div>

        {/* Factors List */}
        <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden">
          <div className="p-6 space-y-8">
            {config.map((factor) => (
              <div key={factor.factorKey} className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex-1 max-w-md">
                    <input
                      type="text"
                      value={factor.factorLabel}
                      onChange={(e) => handleLabelChange(factor.factorKey, e.target.value)}
                      className="text-lg font-semibold text-zinc-800 bg-transparent border-b border-transparent hover:border-zinc-200 focus:border-primary focus:outline-none transition-colors w-full"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`text-xl font-bold w-12 text-right ${
                      factor.weight < 5 || factor.weight > 50 ? 'text-red-500' : 'text-primary'
                    }`}>
                      {factor.weight}%
                    </span>
                  </div>
                </div>
                
                <div className="flex items-center gap-4">
                  <span className="text-xs text-zinc-400 w-8">5%</span>
                  <input
                    type="range"
                    min="5"
                    max="50"
                    step="1"
                    value={factor.weight}
                    onChange={(e) => handleWeightChange(factor.factorKey, parseInt(e.target.value))}
                    className="flex-1 h-2 bg-zinc-100 rounded-lg appearance-none cursor-pointer accent-primary"
                  />
                  <span className="text-xs text-zinc-400 w-8 text-right">50%</span>
                </div>
              </div>
            ))}
          </div>

          <div className="bg-zinc-50 p-6 border-t border-zinc-200 flex items-center justify-between">
            <div className="flex items-center gap-2 text-zinc-500 text-sm">
              <Info className="w-4 h-4" />
              Changes apply globally to all accounts.
            </div>
            
            <button
              onClick={handleSave}
              disabled={!isValid || isSaving}
              className={`flex items-center gap-2 px-6 py-2.5 rounded-xl font-semibold transition-all shadow-sm ${
                isValid && !isSaving
                  ? 'bg-primary text-white hover:bg-primary/90 active:scale-95'
                  : 'bg-zinc-200 text-zinc-400 cursor-not-allowed'
              }`}
            >
              {isSaving ? (
                <RefreshCcw className="w-5 h-5 animate-spin" />
              ) : (
                <Save className="w-5 h-5" />
              )}
              {isSaving ? 'Saving...' : 'Save Configuration'}
            </button>
          </div>
        </div>

        {/* Legend */}
        <div className="grid grid-cols-3 gap-4">
          <div className="bg-red-50 border border-red-100 p-4 rounded-xl">
            <div className="text-red-700 font-bold">0 - 40</div>
            <div className="text-red-600 text-sm">Critical (Red)</div>
          </div>
          <div className="bg-amber-50 border border-amber-100 p-4 rounded-xl">
            <div className="text-amber-700 font-bold">41 - 70</div>
            <div className="text-amber-600 text-sm">At Risk (Amber)</div>
          </div>
          <div className="bg-primary/10 border border-primary/20 p-4 rounded-xl">
            <div className="text-primary font-bold">71 - 100</div>
            <div className="text-primary/80 text-sm">Healthy</div>
          </div>
        </div>

        {saveStatus === 'success' && (
          <motion.div 
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className="flex items-center gap-2 text-primary justify-center font-medium"
          >
            <CheckCircle2 className="w-5 h-5" />
            Configuration saved and recalculation started!
          </motion.div>
        )}
      </div>
    </div>
  );
};

export default AdminHealthConfig;
