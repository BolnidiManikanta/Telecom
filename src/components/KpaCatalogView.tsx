import { useEffect, useState } from 'react';
import { Download, Edit3, Plus, Search, Trash2, X } from 'lucide-react';
import {
  createKpaCatalogApi,
  createTaxonomyEntryApi,
  deleteKpaCatalogApi,
  fetchChangeLogs,
  fetchKpaCatalog,
  triggerReportDownload,
  updateKpaCatalogApi,
} from '../api';
import type { AppMeta, ChangeLogRecord, KpaCatalogRecord } from '../types';

interface KpaCatalogViewProps {
  meta: AppMeta | null;
  refreshSignal: number;
  onDataMutated: (toastMsg: string) => void;
}

export function KpaCatalogView({
  meta,
  refreshSignal,
  onDataMutated,
}: KpaCatalogViewProps) {
  const [subTab, setSubTab] = useState<'catalog' | 'taxonomy' | 'audit'>('catalog');
  const [catalog, setCatalog] = useState<KpaCatalogRecord[]>([]);
  const [changeLogs, setChangeLogs] = useState<ChangeLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [vendorFilter, setVendorFilter] = useState('ALL');
  const [layerFilter, setLayerFilter] = useState('ALL');
  const [sortOrder, setSortOrder] = useState<'recent' | 'id'>('recent');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<KpaCatalogRecord | null>(null);
  const [formState, setFormState] = useState({
    system_name: '',
    aliases: '',
    vendor: 'Nokia',
    network_layer: 'Core Layer',
    adapter_category: 'REST / OpenAPI Adapter',
    existing_status: 'ACTIVE' as 'ACTIVE' | 'DEPRECATED' | 'PLANNED',
    version: '1.0',
    system_description: '',
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [taxType, setTaxType] = useState<'vendor' | 'network_layer' | 'adapter_category'>('vendor');
  const [taxName, setTaxName] = useState('');
  const [taxNotes, setTaxNotes] = useState('');
  const [taxProtocol, setTaxProtocol] = useState('');
  const [taxError, setTaxError] = useState<string | null>(null);

  const loadCatalog = async () => {
    setLoading(true);
    try {
      const res = await fetchKpaCatalog({
        search,
        vendor: vendorFilter,
        layer: layerFilter,
        sort: sortOrder,
      });
      setCatalog(res.catalog);
    } finally {
      setLoading(false);
    }
  };

  const loadLogs = async () => {
    const res = await fetchChangeLogs();
    setChangeLogs(res.logs);
  };

  useEffect(() => {
    loadCatalog();
    loadLogs();
  }, [refreshSignal, vendorFilter, layerFilter, sortOrder]);

  useEffect(() => {
    const t = window.setTimeout(() => loadCatalog(), 200);
    return () => window.clearTimeout(t);
  }, [search]);

  const openCreateModal = () => {
    setEditingRecord(null);
    setFormError(null);
    setFormState({
      system_name: '',
      aliases: '',
      vendor: 'Nokia',
      network_layer: 'Core Layer',
      adapter_category: 'REST / OpenAPI Adapter',
      existing_status: 'ACTIVE',
      version: '1.0',
      system_description: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (rec: KpaCatalogRecord) => {
    setEditingRecord(rec);
    setFormError(null);
    let aliasStr = '';
    try {
      const arr = JSON.parse(rec.aliases);
      if (Array.isArray(arr)) aliasStr = arr.join(', ');
    } catch {
      aliasStr = '';
    }
    setFormState({
      system_name: rec.system_name,
      aliases: aliasStr,
      vendor: rec.vendor,
      network_layer: rec.network_layer,
      adapter_category: rec.adapter_category,
      existing_status: rec.existing_status,
      version: rec.version,
      system_description: rec.system_description,
    });
    setModalOpen(true);
  };

  const handleSaveRecord = async () => {
    setSaving(true);
    setFormError(null);
    const aliases = formState.aliases
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      if (editingRecord) {
        await updateKpaCatalogApi(editingRecord.id, {
          system_name: formState.system_name,
          aliases,
          vendor: formState.vendor,
          network_layer: formState.network_layer,
          adapter_category: formState.adapter_category,
          existing_status: formState.existing_status,
          version: formState.version,
          system_description: formState.system_description,
        });
        onDataMutated(`Updated KPA record ${editingRecord.system_id} (${formState.system_name}).`);
      } else {
        const res = await createKpaCatalogApi({
          system_name: formState.system_name,
          aliases,
          vendor: formState.vendor,
          network_layer: formState.network_layer,
          adapter_category: formState.adapter_category,
          existing_status: formState.existing_status,
          version: formState.version,
          system_description: formState.system_description,
        });
        onDataMutated(`Created KPA record ${res.record.system_id} (${res.record.system_name}).`);
      }
      setModalOpen(false);
      await loadCatalog();
      await loadLogs();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRecord = async (rec: KpaCatalogRecord) => {
    try {
      await deleteKpaCatalogApi(rec.id);
      await loadCatalog();
      await loadLogs();
      onDataMutated(`Removed ${rec.system_id} (${rec.system_name}) from KPA Catalog.`);
    } catch {
      // noop
    }
  };

  const handleAddTaxonomy = async (e: React.FormEvent) => {
    e.preventDefault();
    setTaxError(null);
    try {
      await createTaxonomyEntryApi({
        type: taxType,
        name: taxName,
        notes: taxNotes,
        protocol_hint: taxProtocol,
      });
      setTaxName('');
      setTaxNotes('');
      setTaxProtocol('');
      onDataMutated(`Added "${taxName}" to dynamic telecom taxonomy.`);
      await loadLogs();
    } catch (err) {
      setTaxError(err instanceof Error ? err.message : 'Could not add taxonomy item.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-[#DCDBD4]">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-[#17191E]">
            Master KPA Catalog &amp; Taxonomy
          </h1>
          <p className="text-sm text-[#5A5F6B] mt-1">
            Authoritative telecom system registry governing deterministic Existing / New / Updated matching and audit history.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => triggerReportDownload('kpa_catalog', 'xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#17191E] bg-white hover:bg-[#F3F2EE] border border-[#CECDC5] rounded-[3px] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export Catalog
          </button>
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#17191E] hover:bg-[#2B2F39] rounded-[3px] whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add KPA Record
          </button>
        </div>
      </div>

      {/* Sub-navigation Segmented Tabs */}
      <div className="flex items-center border border-[#CECDC5] rounded-[3px] overflow-hidden w-fit">
        {(
          [
            { id: 'catalog', label: `Master Catalog (${catalog.length})` },
            { id: 'taxonomy', label: 'Adapters, Layers & Protocols' },
            { id: 'audit', label: `Change Audit (${changeLogs.length})` },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            onClick={() => setSubTab(t.id)}
            className={`px-3.5 py-1.5 text-xs font-medium border-r last:border-r-0 border-[#CECDC5] transition-colors whitespace-nowrap ${
              subTab === t.id
                ? 'bg-[#17191E] text-white'
                : 'bg-white text-[#5A5F6B] hover:text-[#17191E]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'catalog' && (
        <>
          <div className="bg-white border border-[#DCDBD4] rounded-[3px] p-3 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[#8E929D] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search KPA ID, system name, adapter, or description..."
                className="w-full pl-9 pr-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px] focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <select
              value={vendorFilter}
              onChange={(e) => setVendorFilter(e.target.value)}
              className="text-xs font-medium border border-[#CECDC5] rounded-[3px] px-2.5 py-2 bg-white text-[#2D313A]"
            >
              <option value="ALL">All Adapters</option>
              {(meta?.vendors || []).map((v) => (
                <option key={v.id} value={v.name}>
                  {v.name}
                </option>
              ))}
            </select>

            <select
              value={layerFilter}
              onChange={(e) => setLayerFilter(e.target.value)}
              className="text-xs font-medium border border-[#CECDC5] rounded-[3px] px-2.5 py-2 bg-white text-[#2D313A]"
            >
              <option value="ALL">All Network Layers</option>
              {(meta?.networkLayers || []).map((l) => (
                <option key={l.id} value={l.name}>
                  {l.name}
                </option>
              ))}
            </select>

            <div className="flex items-center border border-[#CECDC5] rounded-[3px] overflow-hidden">
              <button
                onClick={() => setSortOrder('recent')}
                className={`px-2.5 py-1.5 text-xs font-medium border-r border-[#CECDC5] whitespace-nowrap ${
                  sortOrder === 'recent' ? 'bg-[#17191E] text-white' : 'bg-white text-[#5A5F6B] hover:text-[#17191E]'
                }`}
              >
                Recently Stored
              </button>
              <button
                onClick={() => setSortOrder('id')}
                className={`px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                  sortOrder === 'id' ? 'bg-[#17191E] text-white' : 'bg-white text-[#5A5F6B] hover:text-[#17191E]'
                }`}
              >
                By ID
              </button>
            </div>
          </div>

          <div className="bg-white border border-[#DCDBD4] rounded-[3px] overflow-hidden">
            {loading ? (
              <div className="p-6 space-y-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="h-10 bg-[#F3F2EE] rounded-[2px] animate-pulse" />
                ))}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b border-[#DCDBD4] bg-[#FAF9F6] text-[11px] font-medium text-[#6B707B]">
                      <th className="py-2.5 px-4">System ID</th>
                      <th className="py-2.5 px-3">System Name</th>
                      <th className="py-2.5 px-3">Adapter</th>
                      <th className="py-2.5 px-3">Network Layer</th>
                      <th className="py-2.5 px-3">Interface Protocol</th>
                      <th className="py-2.5 px-3">Version</th>
                      <th className="py-2.5 px-3">Updated</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-4 text-right">Edit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE6]">
                    {catalog.map((rec) => (
                      <tr key={rec.id} className="hover:bg-[#F9F8F5] transition-colors">
                        <td className="py-2.5 px-4 font-mono text-xs font-medium text-[#4B505C] whitespace-nowrap">
                          {rec.system_id}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-[#17191E]">{rec.system_name}</div>
                          <div className="text-[11px] text-[#6B707B] line-clamp-1 max-w-sm">
                            {rec.system_description}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-[#2D313A] whitespace-nowrap">{rec.vendor}</td>
                        <td className="py-2.5 px-3 text-[#2D313A] whitespace-nowrap">
                          {rec.network_layer}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-[#5A5F6B]">
                          {rec.adapter_category}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs text-[#2D313A] whitespace-nowrap">
                          {rec.version}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-[#6B707B] whitespace-nowrap">
                          {rec.last_updated ? rec.last_updated.slice(0, 16).replace('T', ' ') : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-xs font-medium whitespace-nowrap">
                          <span
                            className={
                              rec.existing_status === 'ACTIVE'
                                ? 'text-[#15803D]'
                                : rec.existing_status === 'DEPRECATED'
                                ? 'text-[#8E929D]'
                                : 'text-[#0F766E]'
                            }
                          >
                            {rec.existing_status}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              onClick={() => openEditModal(rec)}
                              title="Edit catalog record"
                              className="p-1.5 text-[#8E929D] hover:text-[#17191E]"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => handleDeleteRecord(rec)}
                              title="Delete catalog record"
                              className="p-1.5 text-[#8E929D] hover:text-[#B91C1C]"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {subTab === 'taxonomy' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-[#DCDBD4] rounded-[3px] p-5">
            <h2 className="text-[15px] font-semibold text-[#17191E]">
              Register Dynamic Taxonomy Entry
            </h2>
            <p className="text-xs text-[#6B707B] mt-1 mb-4">
              Extend supported adapters, network layers, or interface protocols directly in SQLite without code edits.
            </p>
            <form onSubmit={handleAddTaxonomy} className="space-y-3.5">
              {taxError && (
                <div className="p-2.5 text-xs text-[#991B1B] bg-[#FDF4F4] border border-[#EBC7C7] rounded-[3px]">
                  {taxError}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-[#5A5F6B] mb-1">Category Type</label>
                <select
                  value={taxType}
                  onChange={(e) =>
                    setTaxType(e.target.value as 'vendor' | 'network_layer' | 'adapter_category')
                  }
                  className="w-full px-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px] bg-white"
                >
                  <option value="vendor">Telecom Adapter</option>
                  <option value="network_layer">Network Layer</option>
                  <option value="adapter_category">Interface Protocol</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5A5F6B] mb-1">Name</label>
                <input
                  type="text"
                  required
                  value={taxName}
                  onChange={(e) => setTaxName(e.target.value)}
                  placeholder={
                    taxType === 'vendor'
                      ? 'e.g., Arista Networks'
                      : taxType === 'network_layer'
                      ? 'e.g., Edge Compute Layer'
                      : 'e.g., OpenConfig Telemetry Adapter'
                  }
                  className="w-full px-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px]"
                />
              </div>
              {taxType === 'adapter_category' && (
                <div>
                  <label className="block text-xs font-medium text-[#5A5F6B] mb-1">
                    Protocol Hint
                  </label>
                  <input
                    type="text"
                    value={taxProtocol}
                    onChange={(e) => setTaxProtocol(e.target.value)}
                    placeholder="e.g., gRPC, OpenConfig, SNMPv3"
                    className="w-full px-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px]"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-[#5A5F6B] mb-1">
                  Description / Notes
                </label>
                <textarea
                  rows={2}
                  value={taxNotes}
                  onChange={(e) => setTaxNotes(e.target.value)}
                  className="w-full px-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px]"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 text-xs font-medium text-white bg-[#17191E] hover:bg-[#2B2F39] rounded-[3px] transition-colors"
              >
                Save to Database Taxonomy
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 space-y-4">
            <div className="bg-white border border-[#DCDBD4] rounded-[3px] p-5">
              <h3 className="text-sm font-semibold text-[#17191E] mb-2">
                Registered Adapters ({meta?.vendors.length || 0})
              </h3>
              <div className="text-xs text-[#4B505C] leading-relaxed">
                {(meta?.vendors || []).map((v) => v.name).join(' · ')}
              </div>
            </div>
            <div className="bg-white border border-[#DCDBD4] rounded-[3px] p-5">
              <h3 className="text-sm font-semibold text-[#17191E] mb-2">
                Network Layers ({meta?.networkLayers.length || 0})
              </h3>
              <div className="divide-y divide-[#EFECE6]">
                {(meta?.networkLayers || []).map((l) => (
                  <div key={l.id} className="py-1.5 text-xs flex justify-between gap-4">
                    <span className="font-medium text-[#17191E] whitespace-nowrap">{l.name}</span>
                    <span className="text-[#6B707B] text-right">{l.description}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="bg-white border border-[#DCDBD4] rounded-[3px] p-5">
              <h3 className="text-sm font-semibold text-[#17191E] mb-2">
                Interface Protocols ({meta?.adapterCategories.length || 0})
              </h3>
              <div className="divide-y divide-[#EFECE6]">
                {(meta?.adapterCategories || []).map((a) => (
                  <div key={a.id} className="py-1.5 text-xs flex justify-between gap-4">
                    <span className="font-medium text-[#17191E]">{a.name}</span>
                    <span className="font-mono text-[#6B707B]">{a.protocol_hint}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {subTab === 'audit' && (
        <div className="bg-white border border-[#DCDBD4] rounded-[3px] overflow-hidden">
          {changeLogs.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#6B707B]">
              No catalog changes recorded yet. Revalidations, edits, and approvals are logged automatically.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#DCDBD4] bg-[#FAF9F6] text-[11px] font-medium text-[#6B707B]">
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-3">Entity</th>
                  <th className="py-2.5 px-3">Action</th>
                  <th className="py-2.5 px-3">Actor</th>
                  <th className="py-2.5 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE6]">
                {changeLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#F9F8F5]">
                    <td className="py-2.5 px-4 font-mono text-[#6B707B] whitespace-nowrap">
                      {log.created_at}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#2D313A] whitespace-nowrap">
                      {log.entity_type} · {log.entity_id}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-[#17191E] whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-2.5 px-3 text-[#4B505C] whitespace-nowrap">{log.actor}</td>
                    <td className="py-2.5 px-4 text-[#5A5F6B]">{log.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-lg bg-white border border-[#DCDBD4] rounded-[3px] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#DCDBD4] bg-[#FAF9F6] flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-[#17191E]">
                {editingRecord ? `Edit ${editingRecord.system_id}` : 'Add Master KPA Record'}
              </h3>
              <button onClick={() => setModalOpen(false)} className="text-[#6B707B] hover:text-[#17191E]">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 max-h-[75vh] overflow-y-auto">
              {formError && (
                <div className="p-2.5 text-xs text-[#991B1B] bg-[#FDF4F4] border border-[#EBC7C7] rounded-[3px]">
                  {formError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#5A5F6B] mb-1">System Name</label>
                  <input
                    type="text"
                    value={formState.system_name}
                    onChange={(e) => setFormState({ ...formState, system_name: e.target.value })}
                    placeholder="e.g., Nokia 7750 SR"
                    className="w-full px-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5A5F6B] mb-1">Version</label>
                  <input
                    type="text"
                    value={formState.version}
                    onChange={(e) => setFormState({ ...formState, version: e.target.value })}
                    placeholder="e.g., 23.10"
                    className="w-full px-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px] font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5A5F6B] mb-1">
                  Known Aliases (comma-separated)
                </label>
                <input
                  type="text"
                  value={formState.aliases}
                  onChange={(e) => setFormState({ ...formState, aliases: e.target.value })}
                  placeholder="e.g., 7750 SR, Nokia Service Router"
                  className="w-full px-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#5A5F6B] mb-1">Adapter</label>
                  <input
                    list="kpa-vendor-list"
                    value={formState.vendor}
                    onChange={(e) => setFormState({ ...formState, vendor: e.target.value })}
                    className="w-full px-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px]"
                  />
                  <datalist id="kpa-vendor-list">
                    {(meta?.vendors || []).map((v) => (
                      <option key={v.id} value={v.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5A5F6B] mb-1">Network Layer</label>
                  <select
                    value={formState.network_layer}
                    onChange={(e) => setFormState({ ...formState, network_layer: e.target.value })}
                    className="w-full px-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px] bg-white"
                  >
                    {(meta?.networkLayers || []).map((l) => (
                      <option key={l.id} value={l.name}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#5A5F6B] mb-1">
                    Interface Protocol
                  </label>
                  <select
                    value={formState.adapter_category}
                    onChange={(e) =>
                      setFormState({ ...formState, adapter_category: e.target.value })
                    }
                    className="w-full px-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px] bg-white"
                  >
                    {(meta?.adapterCategories || []).map((a) => (
                      <option key={a.id} value={a.name}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5A5F6B] mb-1">
                    Lifecycle Status
                  </label>
                  <select
                    value={formState.existing_status}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        existing_status: e.target.value as 'ACTIVE' | 'DEPRECATED' | 'PLANNED',
                      })
                    }
                    className="w-full px-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px] bg-white"
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="PLANNED">PLANNED</option>
                    <option value="DEPRECATED">DEPRECATED</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5A5F6B] mb-1">Description</label>
                <textarea
                  rows={3}
                  value={formState.system_description}
                  onChange={(e) =>
                    setFormState({ ...formState, system_description: e.target.value })
                  }
                  className="w-full px-3 py-1.5 text-[13px] border border-[#CECDC5] rounded-[3px]"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-[#DCDBD4] bg-[#FAF9F6] flex justify-end gap-2">
              <button
                onClick={() => setModalOpen(false)}
                className="px-3.5 py-1.5 text-xs font-medium text-[#17191E] bg-white border border-[#CECDC5] rounded-[3px]"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveRecord}
                disabled={saving}
                className="px-4 py-1.5 text-xs font-medium text-white bg-[#17191E] hover:bg-[#2B2F39] rounded-[3px] disabled:opacity-50"
              >
                {saving ? 'Saving...' : editingRecord ? 'Save Changes' : 'Create Record'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
