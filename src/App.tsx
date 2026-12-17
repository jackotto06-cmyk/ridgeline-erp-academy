import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { Layout } from './ui/components/Layout';
import { ReviewScreen } from './ui/screens/ReviewScreen';
import { HomeScreen } from './ui/screens/HomeScreen';
import { ModuleMapScreen } from './ui/screens/ModuleMapScreen';
import { LessonViewerScreen } from './ui/screens/LessonViewerScreen';
import { NotFoundScreen } from './ui/screens/NotFoundScreen';
import { CoursesScreen } from './ui/screens/CoursesScreen';
import { CourseScreen, QuickCheckScreen } from './ui/screens/CourseScreen';

// The simulation-heavy screens load on first use, which keeps the first download small.
const ActivityScreen = lazy(() => import('./ui/screens/ActivityScreen').then((m) => ({ default: m.ActivityScreen })));
const KpiDashboardScreen = lazy(() => import('./ui/screens/KpiDashboardScreen').then((m) => ({ default: m.KpiDashboardScreen })));
const LabScreen = lazy(() => import('./ui/screens/LabScreen').then((m) => ({ default: m.LabScreen })));

function Loading() {
  return <p className="py-16 text-center text-muted">Loading…</p>;
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomeScreen />} />
        <Route path="modules" element={<ModuleMapScreen />} />
        <Route path="lesson/:lessonId" element={<LessonViewerScreen />} />
        <Route path="activity/:activityId" element={<Suspense fallback={<Loading />}><ActivityScreen /></Suspense>} />
        <Route path="kpis" element={<Suspense fallback={<Loading />}><KpiDashboardScreen /></Suspense>} />
        <Route path="review" element={<ReviewScreen />} />
        <Route path="courses" element={<CoursesScreen />} />
        <Route path="course/:courseId" element={<CourseScreen />} />
        <Route path="course/:courseId/check/:checkId" element={<QuickCheckScreen />} />
        <Route path="course/:courseId/lab/:labId" element={<Suspense fallback={<Loading />}><LabScreen /></Suspense>} />
        <Route path="*" element={<NotFoundScreen />} />
      </Route>
    </Routes>
  );
}
