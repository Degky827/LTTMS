import React, { useEffect, useState } from 'react';
import Head from 'next/head';
import { AdminLayout } from '@/components/layouts/AdminLayout';
import { ProtectedRoute } from '@/lib/auth/ProtectedRoute';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { apiClient } from '@/lib/api/client';
import { API_ENDPOINTS } from '@/lib/api/endpoints';
import { useToast } from '@/contexts/ToastContext';
import { useLanguage } from '@/contexts/LanguageContext';

interface PermitRuleRow {
  id: string;
  vendorType: string;
  ruleKey: string;
  requiredPermitTypes: string[];
  matchMode: string;
  enabled: boolean;
  description?: string;
}

export default function AdminPermitRulesPage() {
  const { toast } = useToast();
  const { t } = useLanguage();
  const [rules, setRules] = useState<PermitRuleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  // Assisted vendor registration state
  const [assistedForm, setAssistedForm] = useState({
    name: '',
    phone: '',
    email: '',
    businessName: '',
    vendorType: 'boat_fisher',
    location: 'Bahir Dar',
    permitType: 'fishing_permit',
    permitNumber: '',
    issuer: ''
  });
  const [assistedSaving, setAssistedSaving] = useState(false);

  const loadRules = async () => {
    try {
      setLoading(true);
      const res = await apiClient.get<{ success: boolean; data: PermitRuleRow[] }>(API_ENDPOINTS.ADMIN.PERMIT_RULES);
      if (res?.success && Array.isArray(res.data)) {
        setRules(res.data);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load permit rules');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRules();
  }, []);

  const toggleRule = async (rule: PermitRuleRow) => {
    setSavingId(rule.id);
    try {
      const res = await apiClient.patch<{ success: boolean; data: PermitRuleRow }>(
        API_ENDPOINTS.ADMIN.PERMIT_RULE_BY_ID(rule.id),
        { enabled: !rule.enabled }
      );
      if (res?.success) {
        setRules((prev) => prev.map((r) => (r.id === rule.id ? res.data : r)));
        toast.success(`Rule ${!rule.enabled ? 'enabled' : 'disabled'}`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update permit rule');
    } finally {
      setSavingId(null);
    }
  };

  const handleAssistedSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAssistedSaving(true);
    try {
      const res = await apiClient.post<{ success: boolean; message?: string }>(
        API_ENDPOINTS.VENDORS.ASSISTED_REGISTER,
        {
          name: assistedForm.name,
          phone: assistedForm.phone || undefined,
          email: assistedForm.email || undefined,
          businessName: assistedForm.businessName,
          vendorType: assistedForm.vendorType,
          location: assistedForm.location,
          permits: assistedForm.permitNumber
            ? [{
                permitType: assistedForm.permitType,
                permitNumber: assistedForm.permitNumber,
                issuer: assistedForm.issuer || undefined
              }]
            : []
        }
      );
      if (res?.success) {
        toast.success('Vendor registered on behalf of owner');
        setAssistedForm({
          name: '',
          phone: '',
          email: '',
          businessName: '',
          vendorType: 'boat_fisher',
          location: 'Bahir Dar',
          permitType: 'fishing_permit',
          permitNumber: '',
          issuer: ''
        });
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to register vendor');
    } finally {
      setAssistedSaving(false);
    }
  };

  return (
    <ProtectedRoute allowedRoles={['admin', 'cooperative_leader']}>
      <AdminLayout title="Permit Rules & Assisted Registration">
        <Head>
          <title>Permit Rules & Assisted Registration | LTTMS Admin</title>
        </Head>

        <div className="space-y-6">
          <Card className="p-6">
            <h2 className="text-lg font-bold text-lake-deep mb-1">Configurable Permit Rules</h2>
            <p className="text-xs text-text-secondary mb-4">
              Enable or disable permit requirements per vendor type without code changes (e.g. Inland Water Transport Directive 1162/2026).
            </p>
            {loading ? (
              <p className="text-sm text-text-muted">Loading rules...</p>
            ) : (
              <div className="space-y-3">
                {rules.map((rule) => (
                  <div
                    key={rule.id}
                    className="p-4 rounded-lg border border-border bg-surface-elevated flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm text-lake-deep">{rule.vendorType}</span>
                        <Badge variant={rule.enabled ? 'success' : 'default'}>
                          {rule.enabled ? 'Enabled' : 'Disabled'}
                        </Badge>
                        <span className="text-xs font-mono text-text-muted">({rule.matchMode})</span>
                      </div>
                      <p className="text-xs text-text-secondary mt-1">
                        Required: {(rule.requiredPermitTypes || []).join(', ')}
                      </p>
                      {rule.description && (
                        <p className="text-xs text-text-muted mt-0.5">{rule.description}</p>
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant={rule.enabled ? 'outline' : 'primary'}
                      disabled={savingId === rule.id}
                      onClick={() => toggleRule(rule)}
                    >
                      {rule.enabled ? 'Disable Rule' : 'Enable Rule'}
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-6">
            <h2 className="text-lg font-bold text-lake-deep mb-1">
              {t('auth.assistedRegisterTitle', 'Register Vendor on Behalf of Owner')}
            </h2>
            <p className="text-xs text-text-secondary mb-4">
              {t('auth.assistedRegisterSubtitle', 'For admins and cooperative leaders assisting fishers or owners without a smartphone')}
            </p>
            <form onSubmit={handleAssistedSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                placeholder="Owner Full Name *"
                value={assistedForm.name}
                onChange={(e) => setAssistedForm((p) => ({ ...p, name: e.target.value }))}
                className="px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              />
              <input
                type="text"
                required
                placeholder="Business / Boat Name *"
                value={assistedForm.businessName}
                onChange={(e) => setAssistedForm((p) => ({ ...p, businessName: e.target.value }))}
                className="px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              />
              <input
                type="tel"
                placeholder="Phone (+251...)"
                value={assistedForm.phone}
                onChange={(e) => setAssistedForm((p) => ({ ...p, phone: e.target.value }))}
                className="px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              />
              <input
                type="email"
                placeholder="Email (optional)"
                value={assistedForm.email}
                onChange={(e) => setAssistedForm((p) => ({ ...p, email: e.target.value }))}
                className="px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              />
              <select
                value={assistedForm.vendorType}
                onChange={(e) => setAssistedForm((p) => ({ ...p, vendorType: e.target.value }))}
                className="px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              >
                <option value="general">General Tourism Vendor</option>
                <option value="rental_owner">Boat / Equipment Rental Owner</option>
                <option value="boat_fisher">Boat Fisher</option>
                <option value="shore_fisher">Shore Fisher</option>
              </select>
              <input
                type="text"
                placeholder="Location (e.g. Bahir Dar)"
                value={assistedForm.location}
                onChange={(e) => setAssistedForm((p) => ({ ...p, location: e.target.value }))}
                className="px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              />
              <select
                value={assistedForm.permitType}
                onChange={(e) => setAssistedForm((p) => ({ ...p, permitType: e.target.value }))}
                className="px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              >
                <option value="fishing_permit">Fishing Permit</option>
                <option value="cooperative_membership">Cooperative Membership</option>
                <option value="vessel_registration">Vessel Registration</option>
                <option value="rental_permit">Rental Permit</option>
                <option value="trade_licence">Trade Licence</option>
                <option value="skipper_certificate">Skipper Certificate</option>
              </select>
              <input
                type="text"
                placeholder="Permit Number (optional)"
                value={assistedForm.permitNumber}
                onChange={(e) => setAssistedForm((p) => ({ ...p, permitNumber: e.target.value }))}
                className="px-3 py-2 rounded-lg border border-border bg-surface text-sm"
              />
              <div className="sm:col-span-2">
                <Button type="submit" isLoading={assistedSaving}>
                  Register Vendor on Behalf
                </Button>
              </div>
            </form>
          </Card>
        </div>
      </AdminLayout>
    </ProtectedRoute>
  );
}
