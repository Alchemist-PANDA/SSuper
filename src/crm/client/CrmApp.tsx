import React, { useState } from "react";
import { CrmProvider, useCrm } from "./CrmContext";
import { CrmLogin } from "./CrmLogin";
import { CrmLayout, type CrmTab } from "./CrmLayout";
import { CrmDashboard } from "./CrmDashboard";
import { CrmLeadsTable } from "./CrmLeadsTable";
import { CrmPipeline } from "./CrmPipeline";
import { CrmTasks } from "./CrmTasks";
import { CrmAnalytics } from "./CrmAnalytics";
import { CrmLeadDetail } from "./CrmLeadDetail";
import { CrmProperties } from "./CrmProperties";

function CrmAppContent() {
  const { user, loading } = useCrm();
  const [currentTab, setCurrentTab] = useState<CrmTab>("dashboard");
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center text-slate-400">
        <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin mb-3" />
        <p className="text-sm">Connecting to CRM workspace…</p>
      </div>
    );
  }

  if (!user) {
    return <CrmLogin />;
  }

  return (
    <CrmLayout currentTab={currentTab} onTabChange={setCurrentTab}>
      {currentTab === "dashboard" && (
        <CrmDashboard
          onNavigateToLeads={() => setCurrentTab("leads")}
          onNavigateToPipeline={() => setCurrentTab("pipeline")}
          onNavigateToTasks={() => setCurrentTab("tasks")}
        />
      )}
      {currentTab === "leads" && (
        <CrmLeadsTable onSelectLead={(id) => setSelectedLeadId(id)} />
      )}
      {currentTab === "pipeline" && (
        <CrmPipeline onSelectLead={(id) => setSelectedLeadId(id)} />
      )}
      {currentTab === "properties" && <CrmProperties />}
      {currentTab === "tasks" && (
        <CrmTasks onSelectLead={(id) => setSelectedLeadId(id)} />
      )}
      {currentTab === "analytics" && <CrmAnalytics />}

      {/* Slide-over Detail Drawer */}
      {selectedLeadId && (
        <CrmLeadDetail
          leadId={selectedLeadId}
          onClose={() => setSelectedLeadId(null)}
          onLeadUpdated={() => {}}
        />
      )}
    </CrmLayout>
  );
}

export default function CrmApp() {
  return (
    <CrmProvider>
      <CrmAppContent />
    </CrmProvider>
  );
}
