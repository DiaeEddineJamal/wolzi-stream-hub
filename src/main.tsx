import './lib/install'; // capture the install prompt before React mounts
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import LaunchSplash from './components/layout/LaunchSplash'
import DesktopTitleBar from './components/desktop/DesktopTitleBar'
import { isDesktopApp } from './integrations/api/stremio'
import './index.css'
import { initAnalytics } from './utils/analytics'

initAnalytics()

createRoot(document.getElementById("root")!).render(<>{isDesktopApp()&&<DesktopTitleBar />}<LaunchSplash><App /></LaunchSplash></>);
