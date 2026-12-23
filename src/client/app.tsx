import { BrowserRouter, Route, Routes } from "react-router";
import { AppShell } from "./components/app-shell";
import { ChatPage } from "./screens/chat-page";
import { NotFoundPage } from "./screens/not-found-page";
import { OnboardingPage } from "./screens/onboarding-page";
import { RoadmapPage } from "./screens/roadmap-page";
import { SettingsPage } from "./screens/settings-page";
import { TodayPage } from "./screens/today-page";

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route element={<TodayPage />} index />
          <Route element={<RoadmapPage />} path="roadmap" />
          <Route element={<OnboardingPage />} path="onboarding" />
          <Route element={<ChatPage />} path="chat" />
          <Route element={<SettingsPage />} path="settings" />
          <Route element={<NotFoundPage />} path="*" />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
