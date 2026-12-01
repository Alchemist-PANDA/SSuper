import React, { useState } from "react";
import { useCrm } from "./CrmContext";
import {
  ChartPieSlice,
  Table,
  Kanban,
  CheckSquare,
  ChartBar,
  SignOut,
  User,
  List,
  X,
  Buildings,
} from "@phosphor-icons/react";

export type CrmTab = "dashboard" | "leads" | "pipeline" | "properties" | "tasks" | "analytics";

interface CrmLayoutProps {
  currentTab: CrmTab;
  onTabChange: (tab: CrmTab) => void;
  children: React.ReactNode;
}

export function CrmLayout({ currentTab, onTabChange, children }: CrmLayoutProps) {
  const { user, logout, businesses, activeBusinessId, setActiveBusinessId } = useCrm();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isPlatformOwner = user?.role === "platform_owner";

  const navItems = [
    { id: "dashboard" as CrmTab, label: "Dashboard", icon: ChartPieSlice },
    { id: "leads" as CrmTab, label: "Leads Grid", icon: Table },
    { id: "pipeline" as CrmTab, label: "Sales Pipeline", icon: Kanban },
    { id: "properties" as CrmTab, label: "Properties & Media", icon: Buildings },
    { id: "tasks" as CrmTab, label: "Follow-Ups & Tasks", icon: CheckSquare },
    { id: "analytics" as CrmTab, label: "Analytics", icon: ChartBar },
  ];

  const handleNavClick = (tab: CrmTab) => {
    onTabChange(tab);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans">
      {/* Top Header */}
      <header className="bg-slate-900/90 border-b border-slate-800 sticky top-0 z-30 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          {/* Left: Brand & Mobile Toggle */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden p-2 text-slate-400 hover:text-slate-100 rounded-lg hover:bg-slate-800"
              aria-label="Toggle Navigation"
            >
              {mobileMenuOpen ? <X size={22} /> : <List size={22} />}
            </button>

            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-sky-400 to-indigo-600 flex items-center justify-center font-bold text-slate-950 text-sm shadow-md shadow-indigo-500/20">
                CRM
              </div>
              <div>
                <div className="text-sm font-bold tracking-tight text-white flex items-center gap-2">
                  <span>AI-10-Sales CRM</span>
                  {isPlatformOwner ? (
                    <span className="hidden sm:inline-flex items-center gap-1 text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                      Platform Owner
                    </span>
                  ) : (
                    <span className="hidden sm:inline-flex items-center gap-1 text-[10px] uppercase font-semibold tracking-wider px-2 py-0.5 rounded-full bg-indigo-950/80 text-indigo-300 border border-indigo-800">
                      <Buildings size={10} />
                      {user?.businessId || "Tenant"}
                    </span>
                  )}
                </div>
                {isPlatformOwner && businesses.length > 0 ? (
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="text-[10px] text-slate-400">Tenant:</span>
                    <select
                      value={activeBusinessId}
                      onChange={(e) => setActiveBusinessId(e.target.value)}
                      className="text-[11px] bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-slate-200 focus:outline-none"
                    >
                      {businesses.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.slug})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400 hidden sm:block">
                    Native Multi-Tenant Sales Hub
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Desktop Navigation Tabs */}
          <nav className="hidden md:flex items-center gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = currentTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleNavClick(item.id)}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium transition cursor-pointer ${
                    active
                      ? "bg-indigo-600 text-white shadow-sm shadow-indigo-500/30"
                      : "text-slate-300 hover:text-white hover:bg-slate-800/80"
                  }`}
                >
                  <Icon size={16} weight={active ? "bold" : "regular"} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right: User Profile & Logout */}
          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 text-right">
              <div>
                <div className="text-xs font-semibold text-slate-200">
                  {user?.displayName || user?.email}
                </div>
                <div className="text-[10px] text-slate-400 capitalize">
                  {user?.role?.replace("_", " ") || "Sales Rep"}
                </div>
              </div>
              <div className="w-8 h-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300">
                <User size={16} />
              </div>
            </div>

            {isPlatformOwner && (
              <a
                href="/admin"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-950/70 hover:bg-indigo-900/70 text-indigo-300 border border-indigo-700/60 transition"
              >
                Control Center
              </a>
            )}

            <button
              onClick={() => void logout()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-rose-300 hover:bg-rose-950/30 border border-transparent hover:border-rose-900 transition cursor-pointer"
              title="Sign Out"
            >
              <SignOut size={16} />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-slate-800 bg-slate-900 px-4 py-3 space-y-1">
            <div className="px-3 py-2 text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-2">
              <Buildings size={14} />
              <span>Workspace: {user?.businessId}</span>
            </div>
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = currentTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleNavClick(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                    active
                      ? "bg-indigo-600 text-white"
                      : "text-slate-300 hover:text-white hover:bg-slate-800"
                  }`}
                >
                  <Icon size={18} weight={active ? "bold" : "regular"} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8">
        {children}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-800/80 bg-slate-950 py-4 px-6 text-center text-xs text-slate-500">
        AI-10-Sales Native CRM • Tenant ID: {user?.businessId} • Real-time DO-to-D1 Sync
      </footer>
    </div>
  );
}
