import { useState, useMemo } from "react";
import {
  useReactTable,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  flexRender,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import type { BusinessSummary } from "../types/tenant";
import {
  MagnifyingGlass,
  CheckCircle,
  PauseCircle,
  Clock,
  ArrowSquareOut,
  PencilSimple,
  ArrowsClockwise,
} from "@phosphor-icons/react";

interface BusinessesTableProps {
  businesses: BusinessSummary[];
  loading: boolean;
  onRefresh: () => void;
  onSelectBusiness: (biz: BusinessSummary) => void;
  onToggleStatus: (biz: BusinessSummary) => void;
  onOpenWizard: () => void;
}

export function BusinessesTable({
  businesses,
  loading,
  onRefresh,
  onSelectBusiness,
  onToggleStatus,
  onOpenWizard,
}: BusinessesTableProps) {
  const [globalFilter, setGlobalFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sorting, setSorting] = useState<SortingState>([]);

  const filteredData = useMemo(() => {
    return businesses.filter((b) => {
      if (statusFilter !== "all" && b.status !== statusFilter) return false;
      if (!globalFilter) return true;
      const term = globalFilter.toLowerCase();
      return (
        b.name.toLowerCase().includes(term) ||
        b.slug.toLowerCase().includes(term) ||
        b.category.toLowerCase().includes(term)
      );
    });
  }, [businesses, statusFilter, globalFilter]);

  const columns = useMemo<ColumnDef<BusinessSummary>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Business Name & Public URL",
        cell: ({ row }) => (
          <div>
            <div className="font-semibold text-white">{row.original.name}</div>
            <div className="text-xs text-slate-400 font-mono">
              /{row.original.publicUrl || row.original.slug}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "category",
        header: "Category",
        cell: ({ row }) => (
          <span className="capitalize px-2 py-0.5 rounded bg-slate-800 text-xs text-slate-300 border border-slate-700">
            {row.original.category.replace("_", " ")}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const status = row.original.status;
          if (status === "active") {
            return (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-950/80 text-emerald-400 border border-emerald-800">
                <CheckCircle size={14} weight="fill" /> Active
              </span>
            );
          }
          if (status === "paused") {
            return (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-950/80 text-amber-400 border border-amber-800">
                <PauseCircle size={14} weight="fill" /> Paused
              </span>
            );
          }
          return (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-blue-950/80 text-blue-400 border border-blue-800">
              <Clock size={14} weight="fill" /> Onboarding
            </span>
          );
        },
      },
      {
        accessorKey: "currentVersion",
        header: "Version",
        cell: ({ row }) => (
          <span className="font-mono text-xs text-slate-400">v{row.original.currentVersion}</span>
        ),
      },
      {
        id: "publicChat",
        header: "Public Chat Link",
        cell: ({ row }) => {
          const alias = row.original.publicUrl || row.original.slug;
          return (
            <div className="flex items-center gap-2">
              <a
                href={`/${alias}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300 hover:underline"
              >
                Open Live Chat <ArrowSquareOut size={13} />
              </a>
              <button
                type="button"
                onClick={() =>
                  navigator.clipboard?.writeText(`${window.location.origin}/${alias}`).catch(() => undefined)
                }
                title={`Copy ${window.location.origin}/${alias}`}
                className="text-[11px] px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
              >
                Copy Link
              </button>
            </div>
          );
        },
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => {
          const biz = row.original;
          const isActive = biz.status === "active";
          return (
            <div className="flex items-center gap-2">
              <button
                onClick={() => onSelectBusiness(biz)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700 transition-colors"
                title="Edit Configuration"
              >
                <PencilSimple size={13} /> Edit
              </button>
              <button
                onClick={() => onToggleStatus(biz)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors border ${
                  isActive
                    ? "bg-amber-950/60 hover:bg-amber-900/60 text-amber-300 border-amber-800"
                    : "bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-300 border-emerald-800"
                }`}
              >
                {isActive ? "Pause" : "Activate"}
              </button>
            </div>
          );
        },
      },
    ],
    [onSelectBusiness, onToggleStatus],
  );

  const table = useReactTable({
    data: filteredData,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <div className="space-y-4">
      {/* Top Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 max-w-md">
          <div className="relative flex-1">
            <MagnifyingGlass
              size={16}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={globalFilter}
              onChange={(e) => setGlobalFilter(e.target.value)}
              placeholder="Search by name, slug, or category..."
              className="w-full pl-9 pr-4 py-2 bg-slate-900 border border-slate-800 rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-sm text-slate-300 focus:outline-none focus:border-indigo-500"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="paused">Paused</option>
            <option value="onboarding">Onboarding</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onRefresh}
            disabled={loading}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors disabled:opacity-50"
            title="Refresh list"
          >
            <ArrowsClockwise size={16} className={loading ? "animate-spin" : ""} />
          </button>
          <button
            onClick={onOpenWizard}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold shadow-md shadow-indigo-500/20 transition-colors"
          >
            + Onboard New Business
          </button>
        </div>
      </div>

      {/* Table Container */}
      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/80 shadow-xl">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            {table.getHeaderGroups().map((headerGroup) => (
              <tr
                key={headerGroup.id}
                className="border-b border-slate-800 bg-slate-950/50 text-slate-400 font-medium"
              >
                {headerGroup.headers.map((header) => (
                  <th key={header.id} className="px-4 py-3.5">
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.header, header.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {table.getRowModel().rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-12 text-center text-slate-500">
                  {loading ? "Loading businesses..." : "No businesses found matching your filter."}
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <tr key={row.id} className="hover:bg-slate-800/40 transition-colors">
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="px-4 py-3.5">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Controls */}
      {table.getPageCount() > 1 && (
        <div className="flex items-center justify-between text-xs text-slate-400 px-2">
          <div>
            Showing {table.getRowModel().rows.length} of {filteredData.length} businesses
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
              className="px-3 py-1 rounded bg-slate-800 text-slate-300 disabled:opacity-40"
            >
              Previous
            </button>
            <span>
              Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount()}
            </span>
            <button
              onClick={() => table.nextPage()}
              disabled={!table.getCanNextPage()}
              className="px-3 py-1 rounded bg-slate-800 text-slate-300 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
