import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Layout from './components/layout/Layout';
import DashboardPage from './pages/DashboardPage';
import ScraperPage from './pages/ScraperPage';
import AdsPage from './pages/AdsPage';
import CopyRankPage from './pages/CopyRankPage';
import SettingsPage from './pages/SettingsPage';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/scraper" element={<ScraperPage />} />
          <Route path="/ads" element={<AdsPage />} />
          <Route path="/copy-rank" element={<CopyRankPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
