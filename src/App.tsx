import { Route, Routes } from 'react-router-dom';
import { Layout } from './ui/components/Layout';
import { HomeScreen } from './ui/screens/HomeScreen';
import { ModuleMapScreen } from './ui/screens/ModuleMapScreen';
import { LessonViewerScreen } from './ui/screens/LessonViewerScreen';
import { ActivityScreen } from './ui/screens/ActivityScreen';
import { KpiDashboardScreen } from './ui/screens/KpiDashboardScreen';
import { NotFoundScreen } from './ui/screens/NotFoundScreen';

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomeScreen />} />
        <Route path="modules" element={<ModuleMapScreen />} />
        <Route path="lesson/:lessonId" element={<LessonViewerScreen />} />
        <Route path="activity/:activityId" element={<ActivityScreen />} />
        <Route path="kpis" element={<KpiDashboardScreen />} />
        <Route path="*" element={<NotFoundScreen />} />
      </Route>
    </Routes>
  );
}
