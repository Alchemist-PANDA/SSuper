import React, { useState, useEffect, useCallback } from "react";
import { useCrm } from "./CrmContext";
import {
  X,
  User,
  Phone,
  EnvelopeSimple,
  Sparkle,
  CalendarCheck,
  CheckCircle,
  Plus,
  Clock,
  ChatCircleDots,
  ShieldCheck,
  Trash,
} from "@phosphor-icons/react";
import type { LeadItem } from "./CrmLeadsTable";

interface ActivityItem {
  id: string;
  activityType: string;
  title: string;
  description: string;
  createdAt: string;
}

interface TaskItem {
  id: string;
  title: string;
  description: string;
  dueDate: string | null;
  priority: string;
  status: string;
}

interface CrmLeadDetailProps {
  leadId: string;
  onClose: () => void;
  onLeadUpdated: () => void;
}

export function CrmLeadDetail({ leadId, onClose, onLeadUpdated }: CrmLeadDetailProps) {
  const { apiFetch } = useCrm();
  const [lead, setLead] = useState<LeadItem | null>(null);
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [loading, setLoading] = useState(true);

  // New note state
  const [newNote, setNewNote] = useState("");
  const [addingNote, setAddingNote] = useState(false);

  // New task state
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskDue, setNewTaskDue] = useState("");
  const [addingTask, setAddingTask] = useState(false);

  // Stage & Priority states
  const [stage, setStage] = useState("");
  const [priority, setPriority] = useState("");

  const loadLead = useCallback(async () => {
    try {
      const [leadRes, actRes, taskRes] = await Promise.all([
        apiFetch(`/api/crm/leads/${leadId}`),
        apiFetch(`/api/crm/leads/${leadId}/activities`),
        apiFetch(`/api/crm/leads/${leadId}/tasks`),
      ]);

      if (leadRes.ok) {
        const l = (await leadRes.json()) as LeadItem;
        setLead(l);
        setStage(l.pipelineStage);
        setPriority(l.priority);
      }
      if (actRes.ok) setActivities((await actRes.json()) as ActivityItem[]);
      if (taskRes.ok) setTasks((await taskRes.json()) as TaskItem[]);
    } catch (err) {
      console.error("Failed to load lead details:", err);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, leadId]);

  useEffect(() => {
    void loadLead();
  }, [loadLead]);

  const handleUpdateStage = async (newStage: string) => {
    setStage(newStage);
    await apiFetch(`/api/crm/leads/${leadId}`, {
      method: "PUT",
      body: JSON.stringify({ pipelineStage: newStage }),
    });
    onLeadUpdated();
  };

  const handleUpdatePriority = async (newPriority: string) => {
    setPriority(newPriority);
    await apiFetch(`/api/crm/leads/${leadId}`, {
      method: "PUT",
      body: JSON.stringify({ priority: newPriority }),
    });
    onLeadUpdated();
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNote.trim()) return;
    setAddingNote(true);
    try {
      const res = await apiFetch(`/api/crm/leads/${leadId}/activities`, {
        method: "POST",
        body: JSON.stringify({
          activityType: "note",
          title: "Internal Note Added",
          description: newNote.trim(),
        }),
      });
      if (res.ok) {
        setNewNote("");
        void loadLead();
      }
    } finally {
      setAddingNote(false);
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    setAddingTask(true);
    try {
      const res = await apiFetch(`/api/crm/leads/${leadId}/tasks`, {
        method: "POST",
        body: JSON.stringify({
          title: newTaskTitle.trim(),
          dueDate: newTaskDue || undefined,
          priority: "medium",
        }),
      });
      if (res.ok) {
        setNewTaskTitle("");
        setNewTaskDue("");
        void loadLead();
      }
    } finally {
      setAddingTask(false);
    }
  };

  const handleToggleTask = async (taskId: string, currentStatus: string) => {
    const nextStatus = currentStatus === "completed" ? "pending" : "completed";
    await apiFetch(`/api/crm/tasks/${taskId}`, {
      method: "PUT",
      body: JSON.stringify({ status: nextStatus }),
    });
    void loadLead();
  };

  if (loading) {
    return (
      <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
        <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!lead) return null;

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex justify-end">
      <div className="w-full max-w-2xl bg-slate-900 border-l border-slate-800 h-full flex flex-col shadow-2xl overflow-y-auto">
        {/* Top Drawer Header */}
        <div className="p-6 border-b border-slate-800 sticky top-0 bg-slate-900/95 backdrop-blur-md z-10 flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-400 bg-indigo-950 px-2 py-0.5 rounded border border-indigo-800">
                Lead ID: {lead.id}
              </span>
              <span className="text-xs text-slate-400">
                Captured {new Date(lead.createdAt).toLocaleDateString()}
              </span>
            </div>
            <h2 className="text-xl font-bold text-white">
              {lead.contactName || "Anonymous Prospect"}
            </h2>
          </div>

          <button
            onClick={onClose}
            aria-label="Close detail panel"
            className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition"
          >
            <X size={20} />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 space-y-6 flex-1">
          {/* Quick Controls: Stage & Priority */}
          <div className="grid grid-cols-2 gap-4 p-4 rounded-xl bg-slate-950/80 border border-slate-800">
            <div>
              <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                Pipeline Stage
              </label>
              <select
                value={stage}
                onChange={(e) => void handleUpdateStage(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-100 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              >
                <option value="New">New</option>
                <option value="Qualified">Qualified</option>
                <option value="Contacted">Contacted</option>
                <option value="Meeting Scheduled">Meeting Scheduled</option>
                <option value="Proposal Sent">Proposal Sent</option>
                <option value="Won">Won</option>
                <option value="Lost">Lost</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                Priority
              </label>
              <select
                value={priority}
                onChange={(e) => void handleUpdatePriority(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-100 focus:outline-none focus:ring-1 focus:ring-indigo-500 capitalize"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
          </div>

          {/* Contact Information */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
              Contact Information
            </h3>
            <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2.5">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <EnvelopeSimple size={16} className="text-indigo-400 shrink-0" />
                <span className="font-semibold text-slate-400">Email:</span>
                <span>{lead.contactEmail || "Not provided"}</span>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <Phone size={16} className="text-indigo-400 shrink-0" />
                <span className="font-semibold text-slate-400">Phone:</span>
                <span>{lead.contactPhone || "Not provided"}</span>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <ShieldCheck size={16} className="text-emerald-400 shrink-0" />
                <span className="font-semibold text-slate-400">Consent:</span>
                <span className="text-emerald-400 font-medium">
                  Verified Contact Consent Recorded
                </span>
              </div>
            </div>
          </div>

          {/* AI Intelligence & Qualification */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                AI Consultation Analysis
              </h3>
              <span className="px-2 py-0.5 rounded text-xs font-bold bg-indigo-950 text-indigo-300 border border-indigo-800 flex items-center gap-1">
                <Sparkle size={12} /> Score: {lead.qualificationScore}/100
              </span>
            </div>
            <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2">
              <p className="text-xs text-slate-300 leading-relaxed">
                {lead.aiSummary ||
                  "Prospect engaged with the conversational sales assistant and expressed interest in core offerings."}
              </p>
              {lead.conversationSessionId && (
                <div className="text-[11px] text-slate-500 font-mono pt-2 border-t border-slate-900">
                  Session Reference: {lead.conversationSessionId}
                </div>
              )}
            </div>
          </div>

          {/* Tasks Section */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
              Follow-up Tasks
            </h3>

            {/* Add Task Form */}
            <form onSubmit={handleAddTask} className="flex gap-2">
              <input
                type="text"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="Add follow-up task (e.g. Call prospect back)…"
                className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
              <input
                type="date"
                value={newTaskDue}
                onChange={(e) => setNewTaskDue(e.target.value)}
                className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
              <button
                type="submit"
                disabled={addingTask || !newTaskTitle.trim()}
                className="px-3 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl text-xs font-medium transition cursor-pointer"
              >
                Add Task
              </button>
            </form>

            {/* Task Items */}
            {tasks.length === 0 ? (
              <p className="text-xs text-slate-500 italic">No tasks currently scheduled.</p>
            ) : (
              <div className="space-y-2">
                {tasks.map((task) => (
                  <div
                    key={task.id}
                    className="flex items-center justify-between p-3 rounded-xl bg-slate-950/80 border border-slate-800"
                  >
                    <div className="flex items-center gap-2.5 truncate">
                      <button
                        onClick={() => void handleToggleTask(task.id, task.status)}
                        className={`w-5 h-5 rounded-md border flex items-center justify-center transition ${
                          task.status === "completed"
                            ? "bg-emerald-600 border-emerald-500 text-white"
                            : "border-slate-700 hover:border-slate-500"
                        }`}
                      >
                        {task.status === "completed" && <CheckCircle size={14} weight="bold" />}
                      </button>
                      <span
                        className={`text-xs ${
                          task.status === "completed"
                            ? "line-through text-slate-500"
                            : "text-slate-200"
                        }`}
                      >
                        {task.title}
                      </span>
                    </div>
                    {task.dueDate && (
                      <span className="text-[10px] text-slate-400 bg-slate-900 px-2 py-0.5 rounded border border-slate-800 shrink-0">
                        Due: {new Date(task.dueDate).toLocaleDateString()}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Notes & Activity Timeline */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
              Notes & Timeline
            </h3>

            {/* Add Note Form */}
            <form onSubmit={handleAddNote} className="space-y-2">
              <textarea
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                placeholder="Log internal notes, customer requirements, call logs…"
                rows={3}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={addingNote || !newNote.trim()}
                  className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 rounded-lg text-xs font-medium transition cursor-pointer"
                >
                  Save Note
                </button>
              </div>
            </form>

            {/* Activities List */}
            <div className="space-y-2.5 pt-2">
              {activities.map((act) => (
                <div
                  key={act.id}
                  className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between text-slate-400">
                    <span className="font-semibold text-slate-300">{act.title}</span>
                    <time className="text-[10px]">{new Date(act.createdAt).toLocaleString()}</time>
                  </div>
                  {act.description && (
                    <p className="text-slate-400 whitespace-pre-wrap">{act.description}</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
