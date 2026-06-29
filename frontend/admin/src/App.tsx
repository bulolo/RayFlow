import { Routes, Route, Navigate } from 'react-router-dom';
import AppLayout from './components/Layout/AppLayout';
import Dashboard from './pages/Dashboard';
import FlinkJobs from './pages/FlinkJobs';
import FlussManager from './pages/FlussManager';
import PaimonCatalog from './pages/PaimonCatalog';
import Clusters from './pages/Clusters';
import Projects from './pages/Projects';
import Settings from './pages/Settings';
import Login from './pages/Login';

function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/" element={<AppLayout />}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="flink/jobs" element={<FlinkJobs />} />
        <Route path="fluss" element={<FlussManager />} />
        <Route path="paimon" element={<PaimonCatalog />} />
        <Route path="clusters" element={<Clusters />} />
        <Route path="projects" element={<Projects />} />
        <Route path="settings" element={<Settings />} />
      </Route>
    </Routes>
  );
}

export default App;
