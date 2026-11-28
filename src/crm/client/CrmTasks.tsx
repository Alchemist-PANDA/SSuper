import React, { useState, useEffect, useCallback } from "react";
import { useCrm } from "./CrmContext";
import {
  CheckSquare,
  WarningCircle,
  CalendarCheck,
  CheckCircle,
  Plus,
  Funnel,
  ArrowRight,
} from "@phosphor-icons/react";

interface TaskItem {
  id: string;
  leadId: string | null;
  assignedTo: string | null;
  title: string;
  description: string;
  dueDate: string | null;
  priority: string;
  status: string;
  createdAt: string;
}

interface CrmTasksProps {
  onSelectLead: (leadId: string) => void;
}

export function CrmTasks({ onSelectLead }: CrmTasksProps) {
  const { apiFetch } = useCrm();
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"all" | "pending" | "completed">("pending");

  const [newTitle, setNewTitle] = useState("");
  const [newDue, setNewDue] = useState("");
  const [newPriority, setNewPriority] = useState("medium");
  const [creating, setCreating] = useState(false);

  const fetchTasks = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (filter !== "all") params.set("status", filter);
      const res = await apiFetch(`/api/crm/tasks?${params.toString()}`);
      if (res.ok) {
        setTasks((await res.json()) as TaskItem[]);
      }
    } catch (err) {
      console.error("Failed to load tasks:", err);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, filter]);

  useEffect(() => {
    void fetchTasks();
  }, [fetchTasks]);

  const handleToggleTask = async (taskId: string, currentStatus: string) => {
    const nextStatus = currentStatus === "completed" ? "pending" : "completed";
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, status: nextStatus } : t)),
    );
    try {
      await apiFetch(`/api/crm/tasks/${taskId}`, {
        method: "PUT",
        body: JSON.stringify({ status: nextStatus }),
      });
    } catch (err) {
      console.error("Failed to toggle task:", err);
      void fetchTasks();
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreating(true);
    try {
      const res = await apiFetch("/api/crm/tasks", {
        method: "POST",
        body: JSON.stringify({
          title: newTitle.trim(),
          dueDate: newDue || undefined,
          priority: newPriority,
        }),
      });
      if (res.ok) {
        setNewTitle("");
        setNewDue("");
        void fetchTasks();
      }
    } finally {
      setCreating(false);
    }
  };

  const now = new Date();

  return (
    <div className="space-y-6">
      {/* Top Creation & Filter Bar */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 backdrop-blur-sm space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white tracking-tight">
              Follow-Up & Task Manager
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Keep customer engagements on schedule and prevent opportunities from going cold.
            </p>
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800">
            {(["pending", "completed", "all"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setFilter(tab)}
                className={`px-3 py-1 rounded-lg text-xs font-medium capitalize transition cursor-pointer ${
                  filter === tab
                    ? "bg-indigo-600 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {/* Quick Task Creation Form */}
        <form onSubmit={handleCreateTask} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2">
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Add general follow-up task…"
            className="sm:col-span-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
          <input
            type="date"
            value={newDue}
            onChange={(e) => setNewDue(e.target.value)}
            className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
          <button
            type="submit"
            disabled={creating || !newTitle.trim()}
            className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium rounded-xl py-2 px-4 transition flex items-center justify-center gap-1.5 cursor-pointer shadow-md shadow-indigo-500/20"
          >
            <Plus size={16} weight="bold" />
            <span>Create Task</span>
          </button>
        </form>
      </div>

      {/* Tasks List */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl overflow-hidden backdrop-blur-sm">
        {loading ? (
          <div className="py-16 text-center text-slate-500 text-sm flex flex-col items-center gap-2">
            <div className="w-6 h-6 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
            <span>Loading follow-up tasks…</span>
          </div>
        ) : tasks.length === 0 ? (
          <div className="py-16 text-center text-slate-500 text-sm flex flex-col items-center gap-2">
            <CalendarCheck size={32} className="text-slate-600" />
            <p className="font-semibold text-slate-300">No tasks found</p>
            <p className="text-xs text-slate-500">
              {filter === "pending"
                ? "All caught up! No pending follow-ups right now."
                : "No tasks recorded in this filter view."}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/60">
            {tasks.map((task) => {
              const isOverdue =
                task.dueDate && task.status !== "completed" && new Date(task.dueDate) < now;
              return (
                <div
                  key={task.id}
                  className="p-4 flex items-center justify-between gap-3 hover:bg-slate-800/30 transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      onClick={() => void handleToggleTask(task.id, task.status)}
                      className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition cursor-pointer ${
                        task.status === "completed"
                          ? "bg-emerald-600 border-emerald-500 text-white"
                          : "border-slate-700 hover:border-slate-500"
                      }`}
                    >
                      {task.status === "completed" && <CheckCircle size={14} weight="bold" />}
                    </button>

                    <div className="min-w-0">
                      <p
                        className={`text-xs font-semibold truncate ${
                          task.status === "completed"
                            ? "line-through text-slate-500"
                            : "text-slate-200"
                        }`}
                      >
                        {task.title}
                      </p>
                      {task.leadId && (
                        <button
                          onClick={() => onSelectLead(task.leadId!)}
                          className="text-[11px] text-indigo-400 hover:underline mt-0.5 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>Linked Lead: {task.leadId}</span>
                          <ArrowRight size={10} />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {task.dueDate && (
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-medium border flex items-center gap-1 ${
                          isOverdue
                            ? "bg-rose-950/80 border-rose-800 text-rose-300"
                            : "bg-slate-950 border-slate-800 text-slate-400"
                        }`}
                      >
                        {isOverdue && <WarningCircle size={12} />}
                        Due: {new Date(task.dueDate).toLocaleDateString()}
                      </span>
                    )}

                    <span className="capitalize text-[10px] font-semibold text-slate-400 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                      {task.priority}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
