import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { HighlightProvider } from './components/Highlights'
import Layout from './components/Layout'
import { Spinner } from './components/ui'
import { AuthProvider, I18nProvider, ToastProvider, useAuth, useTheme } from './context'
import AuthPage, { EmailGate } from './pages/Auth'
import Home from './pages/Home'
import { ImportPage, Library, Search, Stats } from './pages/Misc'
import { NoteEditor, NoteView } from './pages/Notes'
import Settings from './pages/Settings'
import { DrillSession, LearnSession, ReviewSession } from './pages/Study'
import SystemPage from './pages/SystemPage'
import Admin from './pages/Admin'
import { CoursePage, Discover, LearnRedirect } from './pages/Courses'
import TopicPage from './pages/TopicPage'
import { People, Profile } from './pages/People'
import Messages from './pages/Messages'
import FixPage from './pages/Fix'
import CardStudio from './pages/CardStudio'
import { QuestionStudio, QuizManage, QuizPractice } from './pages/Quiz'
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
      <Route path="/study/learn" element={<HighlightProvider><LearnSession /></HighlightProvider>} />
      <Route path="/study/review" element={<HighlightProvider><ReviewSession /></HighlightProvider>} />
      <Route path="/study/drill" element={<HighlightProvider><DrillSession /></HighlightProvider>} />
      <Route path="/topics/:id/cards/new" element={<CardStudio />} />
      <Route path="/cards/:cardId/edit" element={<CardStudio />} />
      <Route path="/quiz/endless/:courseId" element={<HighlightProvider><QuizPractice /></HighlightProvider>} />
      <Route path="/quiz/:setId" element={<HighlightProvider><QuizPractice /></HighlightProvider>} />
      <Route path="/quiz/:setId/questions/new" element={<QuestionStudio />} />
      <Route path="/questions/:qid/edit" element={<QuestionStudio />} />
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="learn" element={<LearnRedirect />} />
        <Route path="systems" element={<Navigate to="/learn" replace />} />
        <Route path="discover" element={<Discover />} />
        <Route path="courses/:id" element={<CoursePage />} />
        <Route path="admin" element={<Admin />} />
        <Route path="systems/:id" element={<SystemPage />} />
        <Route path="topics/:id" element={<TopicPage />} />
        <Route path="notes/new" element={<NoteEditor />} />
        <Route path="notes/:id" element={<NoteView />} />
        <Route path="notes/:id/edit" element={<NoteEditor />} />
        <Route path="library" element={<Library />} />
        <Route path="search" element={<Search />} />
        <Route path="stats" element={<Stats />} />
        <Route path="import" element={<ImportPage />} />
        <Route path="settings" element={<Settings />} />
        <Route path="fix" element={<FixPage />} />
        <Route path="quiz/:setId/manage" element={<QuizManage />} />
        <Route path="people" element={<People />} />
        <Route path="people/:id" element={<Profile />} />
        <Route path="messages" element={<Messages />} />
        <Route path="messages/:id" element={<Messages />} />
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
