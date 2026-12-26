import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { HighlightProvider } from './components/Highlights'
import Layout from './components/Layout'
import { Spinner } from './components/ui'
import { AuthProvider, I18nProvider, ToastProvider, useAuth, useTheme } from './context'
import AuthPage, { EmailGate } from './pages/Auth'
import Home from './pages/Home'

// Pages load when first opened, so the first screen (Home) downloads a fraction of the app.
const named = (load, name) => lazy(() => load().then((m) => ({ default: m[name] })))
const pMisc = () => import('./pages/Misc')
const pNotes = () => import('./pages/Notes')
const pStudy = () => import('./pages/Study')
const pCourses = () => import('./pages/Courses')
const pPeople = () => import('./pages/People')
const pQuiz = () => import('./pages/Quiz')
const ImportPage = named(pMisc, 'ImportPage')
const Library = named(pMisc, 'Library')
const Search = named(pMisc, 'Search')
const Stats = named(pMisc, 'Stats')
const NoteEditor = named(pNotes, 'NoteEditor')
const NoteView = named(pNotes, 'NoteView')
const Settings = lazy(() => import('./pages/Settings'))
const LearnSession = named(pStudy, 'LearnSession')
const ReviewSession = named(pStudy, 'ReviewSession')
const DrillSession = named(pStudy, 'DrillSession')
const SystemPage = lazy(() => import('./pages/SystemPage'))
const Admin = lazy(() => import('./pages/Admin'))
const CoursePage = named(pCourses, 'CoursePage')
const Discover = named(pCourses, 'Discover')
const LearnRedirect = named(pCourses, 'LearnRedirect')
const TopicPage = lazy(() => import('./pages/TopicPage'))
const People = named(pPeople, 'People')
const Profile = named(pPeople, 'Profile')
const Messages = lazy(() => import('./pages/Messages'))
const TogetherPlay = lazy(() => import('./components/Together'))
const FixPage = lazy(() => import('./pages/Fix'))
const CardStudio = lazy(() => import('./pages/CardStudio'))
const QuestionStudio = named(pQuiz, 'QuestionStudio')
const QuizManage = named(pQuiz, 'QuizManage')
const QuizPractice = named(pQuiz, 'QuizPractice')
const S = ({ children }) => <Suspense fallback={<Spinner />}>{children}</Suspense>
import { PresenceProvider } from './components/Social'

function Gate() {
  const { loading, needsSetup, user } = useAuth()
  useTheme()
  if (loading) return <div className="boot"><Spinner /></div>
  if (needsSetup) return <AuthPage setup />
  if (!user) return <AuthPage />
  if (user.needs_email) return <EmailGate />
  return (
    <PresenceProvider>
    <Routes>
      <Route path="/study/learn" element={<S><HighlightProvider><LearnSession /></HighlightProvider></S>} />
      <Route path="/study/review" element={<S><HighlightProvider><ReviewSession /></HighlightProvider></S>} />
      <Route path="/study/drill" element={<S><HighlightProvider><DrillSession /></HighlightProvider></S>} />
      <Route path="/topics/:id/cards/new" element={<S><CardStudio /></S>} />
      <Route path="/cards/:cardId/edit" element={<S><CardStudio /></S>} />
      <Route path="/quiz/endless/:courseId" element={<S><HighlightProvider><QuizPractice /></HighlightProvider></S>} />
      <Route path="/quiz/starred/:starCourseId" element={<S><HighlightProvider><QuizPractice /></HighlightProvider></S>} />
      <Route path="/quiz/:setId" element={<S><HighlightProvider><QuizPractice /></HighlightProvider></S>} />
      <Route path="/together/:id" element={<S><HighlightProvider><TogetherPlay /></HighlightProvider></S>} />
      <Route path="/quiz/:setId/questions/new" element={<S><QuestionStudio /></S>} />
      <Route path="/questions/:qid/edit" element={<S><QuestionStudio /></S>} />
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="learn" element={<S><LearnRedirect /></S>} />
        <Route path="systems" element={<Navigate to="/learn" replace />} />
        <Route path="discover" element={<S><Discover /></S>} />
        <Route path="courses/:id" element={<S><CoursePage /></S>} />
        <Route path="admin" element={<S><Admin /></S>} />
        <Route path="systems/:id" element={<S><SystemPage /></S>} />
        <Route path="topics/:id" element={<S><TopicPage /></S>} />
        <Route path="notes/new" element={<S><NoteEditor /></S>} />
        <Route path="notes/:id" element={<S><NoteView /></S>} />
        <Route path="notes/:id/edit" element={<S><NoteEditor /></S>} />
        <Route path="library" element={<S><Library /></S>} />
        <Route path="search" element={<S><Search /></S>} />
        <Route path="stats" element={<S><Stats /></S>} />
        <Route path="import" element={<S><ImportPage /></S>} />
        <Route path="settings" element={<S><Settings /></S>} />
        <Route path="fix" element={<S><FixPage /></S>} />
        <Route path="quiz/:setId/manage" element={<S><QuizManage /></S>} />
        <Route path="people" element={<S><People /></S>} />
        <Route path="people/:id" element={<S><Profile /></S>} />
        <Route path="messages" element={<S><Messages /></S>} />
        <Route path="messages/:id" element={<S><Messages /></S>} />
        <Route path="messages/g/:gid" element={<S><Messages /></S>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
    </PresenceProvider>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <I18nProvider>
          <ToastProvider>
            <Gate />
          </ToastProvider>
        </I18nProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
