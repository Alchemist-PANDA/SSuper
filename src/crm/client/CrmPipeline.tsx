import React, { useState, useEffect, useCallback } from "react";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { useCrm } from "./CrmContext";
import {
  Sparkle,
  User,
  Clock,
  ArrowRight,
  DotsThreeVertical,
} from "@phosphor-icons/react";
import type { LeadItem } from "./CrmLeadsTable";

interface StagePipeline {
  id: string;
  name: string;
  color: string;
  displayOrder: number;
  isWon: boolean;
  isLost: boolean;
  leads: LeadItem[];
}

interface CrmPipelineProps {
  onSelectLead: (leadId: string) => void;
}

export function CrmPipeline({ onSelectLead }: CrmPipelineProps) {
  const { apiFetch } = useCrm();
  const [stages, setStages] = useState<StagePipeline[]>([]);
  const [loading, setLoading] = useState(true);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
  );

  const fetchPipeline = useCallback(async () => {
    try {
      const res = await apiFetch("/api/crm/pipeline");
      if (res.ok) {
        const data = (await res.json()) as StagePipeline[];
        setStages(data);
      }
    } catch (err) {
      console.error("Failed to load pipeline:", err);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void fetchPipeline();
  }, [fetchPipeline]);

  const updateLeadStage = async (leadId: string, targetStage: string) => {
    // Optimistic UI update
    setStages((prev) => {
      let movedLead: LeadItem | null = null;
      const updated = prev.map((stage) => {
        const found = stage.leads.find((l) => l.id === leadId);
        if (found) {
          movedLead = { ...found, pipelineStage: targetStage };
          return {
            ...stage,
            leads: stage.leads.filter((l) => l.id !== leadId),
          };
        }
        return stage;
      });

      if (movedLead) {
        return updated.map((stage) =>
          stage.name === targetStage
            ? { ...stage, leads: [movedLead!, ...stage.leads] }
            : stage,
        );
      }
      return prev;
    });

    try {
      await apiFetch(`/api/crm/leads/${leadId}`, {
        method: "PUT",
        body: JSON.stringify({ pipelineStage: targetStage }),
      });
    } catch (err) {
      console.error("Failed to update stage:", err);
      void fetchPipeline(); // Revert on failure
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over) return;

    const leadId = String(active.id);
    const targetStage = String(over.id);

    // Find current stage of lead
    const currentStage = stages.find((s) => s.leads.some((l) => l.id === leadId))?.name;
    if (currentStage && currentStage !== targetStage) {
      void updateLeadStage(leadId, targetStage);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-slate-400">
        <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin mb-3" />
        <p className="text-sm">Loading visual sales pipeline…</p>
      </div>
    );
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <div className="space-y-4">
        {/* Header note */}
        <div className="flex items-center justify-between text-xs text-slate-400">
          <p>
            Drag opportunities between columns or select a new stage from the card menu. All
            transitions are audited in real time.
          </p>
          <button
            onClick={() => void fetchPipeline()}
            className="hover:text-slate-200 transition underline cursor-pointer"
          >
            Refresh Pipeline
          </button>
        </div>

        {/* Horizontal Kanban Columns */}
        <div className="flex gap-4 overflow-x-auto pb-6 scrollbar-thin">
          {stages.map((stage) => (
            <div
              key={stage.id}
              id={stage.name}
              className="w-72 sm:w-80 shrink-0 bg-slate-900/60 border border-slate-800 rounded-2xl flex flex-col max-h-[calc(100vh-220px)] backdrop-blur-sm"
            >
              {/* Column Header */}
              <div className="p-3.5 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2 truncate">
                  <div
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: stage.color || "#6366f1" }}
                  />
                  <h3 className="text-xs font-bold text-slate-200 tracking-wide truncate">
                    {stage.name}
                  </h3>
                </div>
                <span className="text-xs font-bold text-slate-400 bg-slate-950/80 px-2 py-0.5 rounded-md border border-slate-800 shrink-0">
                  {stage.leads.length}
                </span>
              </div>

              {/* Cards Droppable Area */}
              <div className="p-3 space-y-3 overflow-y-auto flex-1">
                {stage.leads.length === 0 ? (
                  <div className="h-28 border border-dashed border-slate-800/80 rounded-xl flex items-center justify-center text-xs text-slate-600">
                    Drop leads here
                  </div>
                ) : (
                  stage.leads.map((lead) => (
                    <PipelineLeadCard
                      key={lead.id}
                      lead={lead}
                      stages={stages.map((s) => s.name)}
                      onSelectLead={onSelectLead}
                      onMoveStage={(newStage) => void updateLeadStage(lead.id, newStage)}
                    />
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </DndContext>
  );
}

interface PipelineLeadCardProps {
  lead: LeadItem;
  stages: string[];
  onSelectLead: (leadId: string) => void;
  onMoveStage: (newStage: string) => void;
}

function PipelineLeadCard({ lead, stages, onSelectLead, onMoveStage }: PipelineLeadCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const name = lead.contactName || "Anonymous Prospect";
  const score = lead.qualificationScore;
  const scoreColor =
    score >= 70
      ? "text-emerald-400 bg-emerald-950/60 border-emerald-800"
      : score >= 40
        ? "text-amber-400 bg-amber-950/60 border-amber-800"
        : "text-slate-400 bg-slate-900 border-slate-800";

  return (
    <div
      onClick={() => onSelectLead(lead.id)}
      className="p-3.5 rounded-xl bg-slate-950/90 border border-slate-800/90 hover:border-indigo-500/50 hover:shadow-lg hover:shadow-indigo-500/5 transition cursor-pointer relative group"
    >
      {/* Top row: Name & menu */}
      <div className="flex items-start justify-between gap-2 mb-2">
        <h4 className="text-xs font-bold text-slate-100 group-hover:text-indigo-300 transition truncate">
          {name}
        </h4>

        {/* Move dropdown button */}
        <div className="relative" onClick={(e) => e.stopPropagation()}>
          <button
            onClick={() => setMenuOpen(!menuOpen)}
            className="p-1 text-slate-500 hover:text-slate-200 rounded hover:bg-slate-800"
            title="Move Stage"
          >
            <DotsThreeVertical size={16} weight="bold" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-full mt-1 w-44 bg-slate-900 border border-slate-800 rounded-xl shadow-xl z-20 py-1 text-xs">
              <div className="px-3 py-1 font-semibold text-slate-400 text-[10px] uppercase tracking-wider">
                Move to stage:
              </div>
              {stages.map((s) => (
                <button
                  key={s}
                  onClick={() => {
                    onMoveStage(s);
                    setMenuOpen(false);
                  }}
                  className={`w-full text-left px-3 py-1.5 hover:bg-slate-800 transition ${
                    s === lead.pipelineStage
                      ? "text-indigo-400 font-semibold"
                      : "text-slate-300"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* AI Summary excerpt */}
      <p className="text-[11px] text-slate-400 line-clamp-2 mb-3">
        {lead.aiSummary || "Customer consultation captured via conversational assistant."}
      </p>

      {/* Bottom badges */}
      <div className="flex items-center justify-between text-[11px] pt-2 border-t border-slate-900">
        <span
          className={`px-1.5 py-0.5 rounded text-[10px] font-bold border flex items-center gap-1 ${scoreColor}`}
        >
          <Sparkle size={10} />
          {score}/100
        </span>

        <span className="capitalize text-[10px] font-medium text-slate-400 bg-slate-900 px-1.5 py-0.5 rounded border border-slate-800">
          {lead.priority} priority
        </span>
      </div>
    </div>
  );
}
