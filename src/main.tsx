import './lib/install'; // capture the install prompt before React mounts
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import LaunchSplash from './components/layout/LaunchSplash'
import DesktopTitleBar from './components/desktop/DesktopTitleBar'
import UpdatePrompt from './components/desktop/UpdatePrompt'
import { isDesktopApp } from './integrations/api/stremio'
import './index.css'
import { initAnalytics } from './utils/analytics'
import { dropResizedCandidates } from './lib/artwork'

initAnalytics()
// A resized artwork that fails to load (see src/lib/artwork.ts) retries with TMDB's own sizes.
document.addEventListener('error',event=>{if(event.target instanceof HTMLImageElement)dropResizedCandidates(event.target);},true);

createRoot(document.getElementById("root")!).render(<>{isDesktopApp()&&<><DesktopTitleBar /><UpdatePrompt /></>}<LaunchSplash><App /></LaunchSplash></>);
