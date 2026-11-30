import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  useReactTable,
  getCoreRowModel,
  flexRender,
  createColumnHelper,
} from "@tanstack/react-table";
import { useCrm } from "./CrmContext";
import {
  MagnifyingGlass,
  DownloadSimple,
  CaretUp,
  CaretDown,
  CaretUpDown,
  Sparkle,
  Phone,
  EnvelopeSimple,
  WarningCircle,
  Funnel,
  ArrowRight,
} from "@phosphor-icons/react";

export interface LeadItem {
  id: string;
  businessId: string;
  contactId: string | null;
  source: string;
  qualificationScore: number;
  qualificationStatus: string;
  pipelineStage: string;
  assignedTo: string | null;
  aiSummary: string;
  followUpDate: string | null;
  priority: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  conversationSessionId?: string | null;
}

interface CrmLeadsTableProps {
  onSelectLead: (leadId: string) => void;
}

export function CrmLeadsTable({ onSelectLead }: CrmLeadsTableProps) {
  const { apiFetch, user } = useCrm();
  const [leads, setLeads] = useState<LeadItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  // Search & filters
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  // Pagination & sorting
  const [page, setPage] = useState(0);
  const pageSize = 15;
  const [sortBy, setSortBy] = useState("updated_at");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const [exporting, setExporting] = useState(false);

  const fetchLeads = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (stageFilter !== "all") params.set("stage", stageFilter);
      if (priorityFilter !== "all") params.set("priority", priorityFilter);
      if (statusFilter !== "all") params.set("status", statusFilter);
      params.set("sort", sortBy);
      params.set("dir", sortDir);
      params.set("limit", String(pageSize));
      params.set("offset", String(page * pageSize));

      const res = await apiFetch(`/api/crm/leads?${params.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as { leads?: LeadItem[]; total?: number };
        setLeads(data.leads || []);
        setTotal(data.total || 0);
      }
    } catch (err) {
      console.error("Failed to fetch leads:", err);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, search, stageFilter, priorityFilter, statusFilter, sortBy, sortDir, page, pageSize]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchLeads();
    }, 200);
    return () => clearTimeout(timer);
  }, [fetchLeads]);

  // Handle inline stage update
  const handleStageChange = async (leadId: string, newStage: string) => {
    try {
      const res = await apiFetch(`/api/crm/leads/${leadId}`, {
        method: "PUT",
        body: JSON.stringify({ pipelineStage: newStage }),
      });
      if (res.ok) {
        setLeads((prev) =>
          prev.map((l) => (l.id === leadId ? { ...l, pipelineStage: newStage } : l)),
        );
      }
    } catch (err) {
      console.error("Failed to update stage:", err);
    }
  };

  // Handle inline priority update
  const handlePriorityChange = async (leadId: string, newPriority: string) => {
    try {
      const res = await apiFetch(`/api/crm/leads/${leadId}`, {
        method: "PUT",
        body: JSON.stringify({ priority: newPriority }),
      });
      if (res.ok) {
        setLeads((prev) =>
          prev.map((l) => (l.id === leadId ? { ...l, priority: newPriority } : l)),
        );
      }
    } catch (err) {
      console.error("Failed to update priority:", err);
    }
  };

  // CSV Export
  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const params = new URLSearchParams();
      if (stageFilter !== "all") params.set("stage", stageFilter);
      const res = await apiFetch(`/api/crm/export/leads?${params.toString()}`);
      if (res.ok) {
        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `leads-${user?.businessId || "crm"}-${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
      }
    } catch (err) {
      console.error("Export error:", err);
    } finally {
      setExporting(false);
    }
  };

  // Column definitions using TanStack Table
  const columnHelper = createColumnHelper<LeadItem>();

  const columns = useMemo(
    () => [
      columnHelper.accessor("contactName", {
        header: "Contact / Customer",
        cell: (info) => {
          const lead = info.row.original;
          const name = lead.contactName || "Anonymous Prospect";
          return (
            <div className="flex flex-col">
              <span className="font-semibold text-slate-100 hover:text-indigo-400 transition cursor-pointer">
                {name}
              </span>
              <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5">
                {lead.contactEmail && (
                  <span className="inline-flex items-center gap-0.5">
                    <EnvelopeSimple size={12} /> {lead.contactEmail}
                  </span>
                )}
                {lead.contactPhone && (
                  <span className="inline-flex items-center gap-0.5">
                    <Phone size={12} /> {lead.contactPhone}
                  </span>
                )}
              </div>
            </div>
          );
        },
      }),

      columnHelper.accessor("qualificationScore", {
        header: "Score",
        cell: (info) => {
          const score = info.getValue();
          const color =
            score >= 70
              ? "text-emerald-400 bg-emerald-950/60 border-emerald-800"
              : score >= 40
                ? "text-amber-400 bg-amber-950/60 border-amber-800"
                : "text-slate-400 bg-slate-900 border-slate-800";
          return (
            <div className="inline-flex items-center gap-1">
              <span
                className={`px-2 py-0.5 text-xs font-bold rounded-lg border flex items-center gap-1 ${color}`}
              >
                <Sparkle size={12} />
                {score}/100
              </span>
            </div>
          );
        },
      }),

      columnHelper.accessor("pipelineStage", {
        header: "Pipeline Stage",
        cell: (info) => {
          const currentStage = info.getValue();
          const leadId = info.row.original.id;
          return (
            <select
              value={currentStage}
              onChange={(e) => void handleStageChange(leadId, e.target.value)}
              onClick={(e) => e.stopPropagation()}
              className="bg-slate-950 border border-slate-800 text-xs rounded-lg px-2.5 py-1 text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="New">New</option>
              <option value="Qualified">Qualified</option>
              <option value="Contacted">Contacted</option>
              <option value="Meeting Scheduled">Meeting Scheduled</option>
              <option value="Proposal Sent">Proposal Sent</option>
              <option value="Won">Won</option>
              <option value="Lost">Lost</option>
            </select>
          );
        },
      }),

      columnHelper.accessor("priority", {
        header: "Priority",
        cell: (info) => {
          const priority = info.getValue();
          const leadId = info.row.original.id;
          return (
            <select
              value={priority}
              onChange={(e) => void handlePriorityChange(leadId, e.target.value)}
              onClick={(e) => e.stopPropagation()}
              className="bg-slate-950 border border-slate-800 text-xs rounded-lg px-2 py-1 text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer capitalize"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          );
        },
      }),

      columnHelper.accessor("aiSummary", {
        header: "AI Consultation Summary",
        cell: (info) => {
          const summary = info.getValue() || "Inquiry recorded by sales assistant.";
          return <p className="text-xs text-slate-400 line-clamp-1 max-w-xs">{summary}</p>;
        },
      }),

      columnHelper.accessor("updatedAt", {
        header: "Last Activity",
        cell: (info) => {
          const date = new Date(info.getValue());
          return (
            <span className="text-xs text-slate-400">
              {date.toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
              })}
            </span>
          );
        },
      }),

      columnHelper.display({
        id: "actions",
        header: "",
        cell: (info) => (
          <button
            onClick={() => onSelectLead(info.row.original.id)}
            className="p-1.5 text-slate-400 hover:text-indigo-400 hover:bg-slate-800 rounded-lg transition"
            title="View Details"
          >
            <ArrowRight size={16} />
          </button>
        ),
      }),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const table = useReactTable({
    data: leads,
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    pageCount: Math.ceil(total / pageSize),
  });

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4">
      {/* Top Filter & Action Bar */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4 backdrop-blur-sm flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        {/* Search */}
        <div className="relative flex-1 max-w-md">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500">
            <MagnifyingGlass size={16} />
          </div>
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="Search leads by name, email, or summary…"
            className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>

        {/* Dropdown Filters & Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Stage Filter */}
          <select
            value={stageFilter}
            onChange={(e) => {
              setStageFilter(e.target.value);
              setPage(0);
            }}
            className="bg-slate-950 border border-slate-800 text-xs rounded-xl px-3 py-2 text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            <option value="all">All Stages</option>
            <option value="New">New</option>
            <option value="Qualified">Qualified</option>
            <option value="Contacted">Contacted</option>
            <option value="Meeting Scheduled">Meeting Scheduled</option>
            <option value="Won">Won</option>
            <option value="Lost">Lost</option>
          </select>

          {/* Priority Filter */}
          <select
            value={priorityFilter}
            onChange={(e) => {
              setPriorityFilter(e.target.value);
              setPage(0);
            }}
            className="bg-slate-950 border border-slate-800 text-xs rounded-xl px-3 py-2 text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            <option value="all">All Priorities</option>
            <option value="high">High Priority</option>
            <option value="medium">Medium Priority</option>
            <option value="low">Low Priority</option>
          </select>

          {/* Export CSV Button */}
          <button
            onClick={() => void handleExportCsv()}
            disabled={exporting || total === 0}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 text-xs font-medium rounded-xl transition border border-slate-700 cursor-pointer"
          >
            <DownloadSimple size={14} />
            <span>{exporting ? "Exporting…" : "Export CSV"}</span>
          </button>
        </div>
      </div>

      {/* Leads Table Container */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl overflow-hidden backdrop-blur-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id} className="border-b border-slate-800 bg-slate-950/60">
                  {headerGroup.headers.map((header) => (
                    <th
                      key={header.id}
                      className="px-4 py-3 text-[11px] font-semibold text-slate-400 uppercase tracking-wider"
                    >
                      {header.isPlaceholder
                        ? null
                        : flexRender(header.column.columnDef.header, header.getContext())}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {loading && leads.length === 0 ? (
                <tr>
                  <td colSpan={columns.length} className="py-16 text-center text-slate-500 text-sm">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <div className="w-6 h-6 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
                      <span>Loading leads from D1 database…</span>
                    </div>
                  </td>
                </tr>
              ) : leads.length === 0 ? (
                <tr>
                  <td colSpan={columns.length} className="py-16 text-center text-slate-500 text-sm">
                    <div className="flex flex-col items-center justify-center gap-2 max-w-sm mx-auto">
                      <Funnel size={32} className="text-slate-600" />
                      <p className="font-semibold text-slate-300">No leads match your criteria</p>
                      <p className="text-xs text-slate-500">
                        Try adjusting your search or filters, or start an AI chat on your public
                        business URL to generate a new qualified prospect.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => onSelectLead(row.original.id)}
                    className="hover:bg-slate-800/40 transition cursor-pointer"
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className="px-4 py-3.5 text-xs text-slate-300">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="px-4 py-3 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between text-xs text-slate-400">
          <div>
            Showing <span className="font-bold text-slate-200">{leads.length}</span> of{" "}
            <span className="font-bold text-slate-200">{total}</span> total leads
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0 || loading}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-slate-200 transition"
            >
              Previous
            </button>
            <span>
              Page <span className="font-semibold text-slate-200">{page + 1}</span> of{" "}
              <span className="font-semibold text-slate-200">{totalPages}</span>
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1 || loading}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-slate-200 transition"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
