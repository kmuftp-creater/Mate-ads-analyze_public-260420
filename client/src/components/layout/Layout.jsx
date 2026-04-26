import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';
import Header from './Header';
import { useTheme } from '../../hooks/useTheme';
import { JobProvider } from '../../contexts/JobContext';

export default function Layout() {
  const { theme, toggleTheme } = useTheme();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <JobProvider>
    <div className="flex h-screen bg-page dark:bg-dark-bg">
      {/* 手機遮罩 */}
      {sidebarOpen && (
        <div className="fixed inset-0 bg-black/40 z-30 md:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {/* Sidebar */}
      <div className={`fixed inset-y-0 left-0 z-40 md:static md:z-auto transition-transform duration-200 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}`}>
        <Sidebar onClose={() => setSidebarOpen(false)} />
      </div>

      <div className="flex-1 flex flex-col overflow-hidden">
        <Header theme={theme} onToggleTheme={toggleTheme} onMenuClick={() => setSidebarOpen(true)} />
        <main className="flex-1 overflow-y-auto p-4 md:p-6">
          <Outlet />
        </main>
        <footer className="shrink-0 border-t border-border dark:border-dark-border px-6 py-3 text-center text-xs text-text-secondary dark:text-dark-text-secondary">
          &copy;2026 <a href="https://huobest.com/" target="_blank" rel="noopener noreferrer" className="text-brand hover:underline">霍家私塾</a>
        </footer>
      </div>
    </div>
    </JobProvider>
  );
}
