import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  History,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  createKpaCatalogApi,
  createTaxonomyEntryApi,
  deleteKpaCatalogApi,
  fetchChangeLogs,
  fetchKpaCatalog,
  updateKpaCatalogApi,
} from '../api';
import type { AppMeta, ChangeLogRecord, KpaCatalogRecord } from '../types';
import { PaginationBar } from './PaginationBar';

interface Step2CatalogViewProps {
  meta: AppMeta | null;
  refreshSignal: number;
  onDataMutated: (toastMsg: string) => void;
}

const PAGE_SIZE = 10;

export function Step2CatalogView({
  meta,
  refreshSignal,
  onDataMutated,
}: Step2CatalogViewProps) {
  const [subTab, setSubTab] = useState<'catalog' | 'taxonomy' | 'audit'>('catalog');
  const [catalog, setCatalog] = useState<KpaCatalogRecord[]>([]);
  const [changeLogs, setChangeLogs] = useState<ChangeLogRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [vendorFilter, setVendorFilter] = useState('ALL');
  const [layerFilter, setLayerFilter] = useState('ALL');
  const [sortOrder, setSortOrder] = useState<'recent' | 'id'>('recent');
  const [showFilters, setShowFilters] = useState(false);
  const [page, setPage] = useState(1);

  // Add / Edit Modal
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

  // Dynamic Taxonomy Form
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
    try {
      const res = await fetchChangeLogs();
      setChangeLogs(res.logs);
    } catch {
      // handled cleanly
    }
  };

  useEffect(() => {
    loadCatalog();
    loadLogs();
  }, [refreshSignal, vendorFilter, layerFilter, sortOrder]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setPage(1);
      loadCatalog();
    }, 200);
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
        onDataMutated(`Updated KPI record ${editingRecord.system_id} (${formState.system_name}).`);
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
        onDataMutated(`Created KPI record ${res.record.system_id} (${res.record.system_name}).`);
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
      onDataMutated(`Removed ${rec.system_id} (${rec.system_name}) from KPI Catalogue.`);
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
      const added = taxName;
      setTaxName('');
      setTaxNotes('');
      setTaxProtocol('');
      onDataMutated(`Added "${added}" to dynamic telecom taxonomy.`);
      await loadLogs();
    } catch (err) {
      setTaxError(err instanceof Error ? err.message : 'Could not add taxonomy item.');
    }
  };

  const totalPages = Math.max(1, Math.ceil(catalog.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = catalog.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div className="space-y-4">
      <section className="bg-white border border-[#E5E3DC] rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
        {/* Card Header */}
        <div className="px-6 py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-[19px] font-bold tracking-[-0.015em] text-[#11181C]">
              KPI Catalogue (Master)
            </h1>
            <p className="text-[13px] text-[#5A5F6B] mt-0.5">
              Repository of all standard KPI/KPA records with network layer and adapter mapping.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {subTab === 'catalog' && (
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-[#8E929D] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search KPI ID, KPI Name, or Adapter..."
                  className="w-full pl-9 pr-3 py-2 text-[13px] bg-white border border-[#DCDAD2] rounded-lg text-[#11181C] placeholder:text-[#8E929D] focus:outline-none focus:border-[#12352C]"
                />
              </div>
            )}

            <button
              onClick={() => setShowFilters((v) => !v)}
              title="Filter, sort, or manage taxonomy & audit log"
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                showFilters || subTab !== 'catalog'
                  ? 'bg-[#12352C] text-white border-[#12352C]'
                  : 'bg-white text-[#374151] border-[#DCDAD2] hover:bg-[#F5F4F0]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Manage
            </button>

            <button
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#11181C] bg-white hover:bg-[#F5F4F0] border border-[#DCDAD2] rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Record
            </button>
          </div>
        </div>

        {/* Collapsible Management & Filter Strip */}
        {(showFilters || subTab !== 'catalog') && (
          <div className="mx-6 mb-4 p-3 bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-0.5 bg-[#ECEAE3] rounded-lg">
              {(
                [
                  { id: 'catalog', label: `Master Records (${catalog.length})` },
                  { id: 'taxonomy', label: 'Taxonomy' },
                  { id: 'audit', label: `Change Audit (${changeLogs.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setSubTab(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    subTab === tab.id
                      ? 'bg-white text-[#11181C] shadow-xs'
                      : 'text-[#5A5F6B] hover:text-[#11181C]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {subTab === 'catalog' && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={vendorFilter}
                  onChange={(e) => {
                    setVendorFilter(e.target.value);
                    setPage(1);
                  }}
                  className="text-xs font-medium border border-[#DCDAD2] rounded-lg px-2.5 py-1.5 bg-white text-[#1F2937]"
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
                  onChange={(e) => {
                    setLayerFilter(e.target.value);
                    setPage(1);
                  }}
                  className="text-xs font-medium border border-[#DCDAD2] rounded-lg px-2.5 py-1.5 bg-white text-[#1F2937]"
                >
                  <option value="ALL">All Network Layers</option>
                  {(meta?.networkLayers || []).map((l) => (
                    <option key={l.id} value={l.name}>
                      {l.name}
                    </option>
                  ))}
                </select>

                <div className="flex items-center border border-[#DCDAD2] rounded-lg overflow-hidden">
                  <button
                    onClick={() => setSortOrder('recent')}
                    className={`px-2.5 py-1.5 text-xs font-medium border-r border-[#DCDAD2] whitespace-nowrap ${
                      sortOrder === 'recent'
                        ? 'bg-[#12352C] text-white'
                        : 'bg-white text-[#5A5F6B] hover:text-[#11181C]'
                    }`}
                  >
                    Recently Stored
                  </button>
                  <button
                    onClick={() => setSortOrder('id')}
                    className={`px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                      sortOrder === 'id'
                        ? 'bg-[#12352C] text-white'
                        : 'bg-white text-[#5A5F6B] hover:text-[#11181C]'
                    }`}
                  >
                    By ID
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Sub-view 1: Master KPI Catalogue Table (Default) */}
        {subTab === 'catalog' && (
          <>
            {loading ? (
              <div className="px-6 pb-6 space-y-2.5">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="h-11 bg-[#F5F4F0] rounded-lg animate-pulse" />
                ))}
              </div>
            ) : catalog.length === 0 ? (
              <div className="px-6 py-14 text-center border-t border-[#ECEAE3]">
                <p className="text-sm font-semibold text-[#11181C]">
                  No KPI Catalogue records match the current filters
                </p>
                <p className="text-xs text-[#6B7280] mt-1">
                  Try adjusting your search or filter criteria, or add a new master KPI record.
                </p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto px-4">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#EDE8E0] text-[13px] font-semibold text-[#17191E]">
                        <th className="py-3 pl-5 pr-3 whitespace-nowrap rounded-l-md">KPI ID</th>
                        <th className="py-3 px-3 whitespace-nowrap">KPI Name (KPA Catalogue)</th>
                        <th className="py-3 px-3 whitespace-nowrap">Network Layer</th>
                        <th className="py-3 px-3 whitespace-nowrap">Adapter (Vendor)</th>
                        <th className="py-3 px-3">Description</th>
                        <th className="py-3 pl-3 pr-5 text-right whitespace-nowrap rounded-r-md">
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFECE6] text-[13.5px]">
                      {pageRows.map((rec, idx) => (
                        <tr
                          key={rec.id}
                          className={`group transition-colors ${
                            idx % 2 === 1 ? 'bg-[#F8F7F4]/80' : 'bg-white'
                          } hover:bg-[#F0F6F1]`}
                        >
                          <td className="py-3.5 pl-5 pr-3 whitespace-nowrap">
                            <span className="inline-block font-mono text-xs font-semibold text-[#174C2B] bg-[#E5F2E5] px-2.5 py-1 rounded-md">
                              {rec.system_id}
                            </span>
                          </td>
                          <td className="py-3.5 px-3">
                            <button
                              onClick={() => openEditModal(rec)}
                              className="text-left font-semibold text-[#11181C] hover:text-[#12352C] transition-colors"
                            >
                              {rec.system_name}
                            </button>
                          </td>
                          <td className="py-3.5 px-3 text-[#2D313A] whitespace-nowrap">
                            {rec.network_layer}
                          </td>
                          <td className="py-3.5 px-3 font-semibold text-[#11181C] whitespace-nowrap">
                            {rec.vendor}
                          </td>
                          <td className="py-3.5 px-3 text-[13px] text-[#374151] max-w-md">
                            <span className="line-clamp-1" title={rec.system_description}>
                              {rec.system_description}
                            </span>
                          </td>
                          <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-2">
                              <span
                                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
                                  rec.existing_status === 'ACTIVE'
                                    ? 'bg-[#E4F4E4] text-[#157A34]'
                                    : rec.existing_status === 'PLANNED'
                                    ? 'bg-[#E6F1FA] text-[#1D4ED8]'
                                    : 'bg-[#F1F1EE] text-[#6B7280]'
                                }`}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {rec.existing_status === 'ACTIVE'
                                  ? 'Active'
                                  : rec.existing_status === 'PLANNED'
                                  ? 'Planned'
                                  : 'Deprecated'}
                              </span>
                              <div className="inline-flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                <button
                                  onClick={() => openEditModal(rec)}
                                  title="Edit record"
                                  className="p-1 text-[#6B7280] hover:text-[#12352C] rounded"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => handleDeleteRecord(rec)}
                                  title="Delete record"
                                  className="p-1 text-[#6B7280] hover:text-[#B91C1C] rounded"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <PaginationBar
                  currentPage={safePage}
                  totalItems={catalog.length}
                  pageSize={PAGE_SIZE}
                  itemLabel="KPI Catalogue records"
                  onPageChange={setPage}
                />
              </>
            )}
          </>
        )}

        {/* Sub-view 2: Dynamic Taxonomy Management */}
        {subTab === 'taxonomy' && (
          <div className="p-6 pt-2 grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-5">
              <h2 className="text-[15px] font-semibold text-[#11181C]">
                Register Dynamic Taxonomy Entry
              </h2>
              <p className="text-xs text-[#6B7280] mt-1 mb-4">
                Extend supported adapters, network layers, or interface protocols directly in SQLite.
              </p>
              <form onSubmit={handleAddTaxonomy} className="space-y-3.5">
                {taxError && (
                  <div className="p-2.5 text-xs text-[#991B1B] bg-[#FDF4F4] border border-[#EBC7C7] rounded-lg">
                    {taxError}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
                    Category Type
                  </label>
                  <select
                    value={taxType}
                    onChange={(e) =>
                      setTaxType(e.target.value as 'vendor' | 'network_layer' | 'adapter_category')
                    }
                    className="w-full px-3 py-2 text-[13px] border border-[#DCDAD2] rounded-lg bg-white"
                  >
                    <option value="vendor">Telecom Adapter</option>
                    <option value="network_layer">Network Layer</option>
                    <option value="adapter_category">Interface Protocol</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">Name</label>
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
                    className="w-full px-3 py-2 text-[13px] border border-[#DCDAD2] rounded-lg bg-white"
                  />
                </div>
                {taxType === 'adapter_category' && (
                  <div>
                    <label className="block text-xs font-medium text-[#4B5563] mb-1">
                      Protocol Hint
                    </label>
                    <input
                      type="text"
                      value={taxProtocol}
                      onChange={(e) => setTaxProtocol(e.target.value)}
                      placeholder="e.g., gRPC, OpenConfig, SNMPv3"
                      className="w-full px-3 py-2 text-[13px] border border-[#DCDAD2] rounded-lg bg-white"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
                    Description / Notes
                  </label>
                  <textarea
                    rows={2}
                    value={taxNotes}
                    onChange={(e) => setTaxNotes(e.target.value)}
                    className="w-full px-3 py-2 text-[13px] border border-[#DCDAD2] rounded-lg bg-white"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2 text-xs font-medium text-white bg-[#12352C] hover:bg-[#1B4A3E] rounded-lg transition-colors"
                >
                  Save to Database Taxonomy
                </button>
              </form>
            </div>

            <div className="lg:col-span-7 space-y-4">
              <div className="bg-white border border-[#E5E3DC] rounded-xl p-4">
                <h3 className="text-sm font-semibold text-[#11181C] mb-2">
                  Registered Adapters ({meta?.vendors.length || 0})
                </h3>
                <div className="text-xs text-[#4B5563] leading-relaxed">
                  {(meta?.vendors || []).map((v) => v.name).join(' · ')}
                </div>
              </div>
              <div className="bg-white border border-[#E5E3DC] rounded-xl p-4">
                <h3 className="text-sm font-semibold text-[#11181C] mb-2">
                  Network Layers ({meta?.networkLayers.length || 0})
                </h3>
                <div className="divide-y divide-[#EFECE6]">
                  {(meta?.networkLayers || []).map((l) => (
                    <div key={l.id} className="py-1.5 text-xs flex justify-between gap-4">
                      <span className="font-medium text-[#11181C] whitespace-nowrap">{l.name}</span>
                      <span className="text-[#6B7280] text-right">{l.description}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="bg-white border border-[#E5E3DC] rounded-xl p-4">
                <h3 className="text-sm font-semibold text-[#11181C] mb-2">
                  Interface Protocols ({meta?.adapterCategories.length || 0})
                </h3>
                <div className="divide-y divide-[#EFECE6]">
                  {(meta?.adapterCategories || []).map((a) => (
                    <div key={a.id} className="py-1.5 text-xs flex justify-between gap-4">
                      <span className="font-medium text-[#11181C]">{a.name}</span>
                      <span className="font-mono text-[#6B7280]">{a.protocol_hint}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Sub-view 3: Audit History */}
        {subTab === 'audit' && (
          <div className="px-4 pb-5">
            {changeLogs.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#6B7280]">
                <History className="w-5 h-5 mx-auto mb-2 text-[#9CA3AF]" />
                No catalog changes recorded yet. Revalidations, edits, and approvals are logged automatically.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#EDE8E0] text-[#17191E] font-semibold">
                      <th className="py-2.5 pl-4 pr-3 rounded-l-md">Timestamp</th>
                      <th className="py-2.5 px-3">Entity</th>
                      <th className="py-2.5 px-3">Action</th>
                      <th className="py-2.5 px-3">Actor</th>
                      <th className="py-2.5 pl-3 pr-4 rounded-r-md">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE6]">
                    {changeLogs.slice(0, 40).map((log, idx) => (
                      <tr
                        key={log.id}
                        className={idx % 2 === 1 ? 'bg-[#F8F7F4]/80' : 'bg-white'}
                      >
                        <td className="py-2.5 pl-4 pr-3 font-mono text-[#6B7280] whitespace-nowrap">
                          {log.created_at}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[#1F2937] whitespace-nowrap">
                          {log.entity_type} · {log.entity_id}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-[#11181C] whitespace-nowrap">
                          {log.action}
                        </td>
                        <td className="py-2.5 px-3 text-[#4B5563] whitespace-nowrap">{log.actor}</td>
                        <td className="py-2.5 pl-3 pr-4 text-[#4B5563]">{log.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Add / Edit Record Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg bg-white border border-[#E2E0D8] rounded-2xl overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-[#ECEAE3] bg-[#FAF9F6] flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-[#11181C]">
                {editingRecord ? `Edit ${editingRecord.system_id}` : 'Add Master KPI Record'}
              </h3>
              <button
                onClick={() => setModalOpen(false)}
                className="p-1 text-[#6B7280] hover:text-[#11181C] rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-3.5 max-h-[75vh] overflow-y-auto">
              {formError && (
                <div className="p-2.5 text-xs text-[#991B1B] bg-[#FDF4F4] border border-[#EBC7C7] rounded-lg">
                  {formError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
                    System Name
                  </label>
                  <input
                    type="text"
                    value={formState.system_name}
                    onChange={(e) => setFormState({ ...formState, system_name: e.target.value })}
                    placeholder="e.g., Nokia 7750 SR"
                    className="w-full px-3 py-1.5 text-[13px] border border-[#D8D6CE] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">Version</label>
                  <input
                    type="text"
                    value={formState.version}
                    onChange={(e) => setFormState({ ...formState, version: e.target.value })}
                    placeholder="e.g., 23.10"
                    className="w-full px-3 py-1.5 text-[13px] border border-[#D8D6CE] rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#4B5563] mb-1">
                  Known Aliases (comma-separated)
                </label>
                <input
                  type="text"
                  value={formState.aliases}
                  onChange={(e) => setFormState({ ...formState, aliases: e.target.value })}
                  placeholder="e.g., 7750 SR, Nokia Service Router"
                  className="w-full px-3 py-1.5 text-[13px] border border-[#D8D6CE] rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">Adapter</label>
                  <input
                    list="step2-kpa-vendor-list"
                    value={formState.vendor}
                    onChange={(e) => setFormState({ ...formState, vendor: e.target.value })}
                    className="w-full px-3 py-1.5 text-[13px] border border-[#D8D6CE] rounded-lg"
                  />
                  <datalist id="step2-kpa-vendor-list">
                    {(meta?.vendors || []).map((v) => (
                      <option key={v.id} value={v.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
                    Network Layer
                  </label>
                  <select
                    value={formState.network_layer}
                    onChange={(e) => setFormState({ ...formState, network_layer: e.target.value })}
                    className="w-full px-3 py-1.5 text-[13px] border border-[#D8D6CE] rounded-lg bg-white"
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
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
                    Interface Protocol
                  </label>
                  <select
                    value={formState.adapter_category}
                    onChange={(e) =>
                      setFormState({ ...formState, adapter_category: e.target.value })
                    }
                    className="w-full px-3 py-1.5 text-[13px] border border-[#D8D6CE] rounded-lg bg-white"
                  >
                    {(meta?.adapterCategories || []).map((a) => (
                      <option key={a.id} value={a.name}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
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
                    className="w-full px-3 py-1.5 text-[13px] border border-[#D8D6CE] rounded-lg bg-white"
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="PLANNED">PLANNED</option>
                    <option value="DEPRECATED">DEPRECATED</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#4B5563] mb-1">Description</label>
                <textarea
                  rows={3}
                  value={formState.system_description}
                  onChange={(e) =>
                    setFormState({ ...formState, system_description: e.target.value })
                  }
                  className="w-full px-3 py-1.5 text-[13px] border border-[#D8D6CE] rounded-lg"
                />
              </div>
            </div>
            <div className="px-6 py-3.5 border-t border-[#ECEAE3] bg-[#FAF9F6] flex justify-end gap-2">
              <button
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-[#1F2937] bg-white border border-[#D8D6CE] rounded-lg"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveRecord}
                disabled={saving}
                className="px-4 py-2 text-xs font-medium text-white bg-[#12352C] hover:bg-[#1B4A3E] rounded-lg disabled:opacity-50"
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
