import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from '@/components/AppShell'
import AboutPage from '@/pages/AboutPage'
import ChatPage from '@/pages/ChatPage'
import DashboardPage from '@/pages/DashboardPage'
import DevComponentsPage from '@/pages/DevComponentsPage'
import FloatingMiniPage from '@/pages/FloatingMiniPage'
import FloatingPage from '@/pages/FloatingPage'
import MembersPage from '@/pages/MembersPage'
import MemoryPage from '@/pages/MemoryPage'
import ProvidersPage from '@/pages/ProvidersPage'
import SettingsPage from '@/pages/SettingsPage'
import SkillsPage from '@/pages/SkillsPage'
import TasksPage from '@/pages/TasksPage'
import TeamPage from '@/pages/TeamPage'

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="floating-mini" element={<FloatingMiniPage />} />
        <Route element={<AppShell />}>
          <Route index element={<DashboardPage />} />
          <Route path="chat" element={<ChatPage />} />
          <Route path="team" element={<TeamPage />} />
          <Route path="tasks" element={<TasksPage />} />
          <Route path="memory" element={<MemoryPage />} />
          <Route path="members" element={<MembersPage />} />
          <Route path="providers" element={<ProvidersPage />} />
          <Route path="skills" element={<SkillsPage />} />
          <Route path="floating" element={<FloatingPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="about" element={<AboutPage />} />
          <Route path="dev/components" element={<DevComponentsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  )
}
