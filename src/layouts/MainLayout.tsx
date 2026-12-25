import { createContext, Suspense, useCallback, useContext, useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Outlet, useLocation, useNavigationType } from 'react-router-dom';
import NavBar from '@/components/layout/NavBar';
import SceneAmbience from '@/components/layout/SceneAmbience';
import Footer from '@/components/layout/Footer';
import MobileBottomNav from '@/components/layout/MobileBottomNav';
import InstallApp from '@/components/layout/InstallApp';
import LoadingState from '@/components/primitives/LoadingState';
import { StremioServiceModal } from '@/components/watch/StreamingServiceSettings';

// The shell (nav, artwork background, footer) is a layout route that stays mounted across
// navigations; only the page inside <main> changes. Pages hand their artwork theme up through
// this context by rendering <MainLayout theme={...}>.
const SetTheme = createContext<(theme:CSSProperties|undefined)=>void>(()=>{});

export function AppShell(){
  const { pathname } = useLocation();
  const [theme,setThemeState]=useState<CSSProperties>();
  // Skip identical themes so a re-sent style object does not re-render the shell.
  const setTheme=useCallback((next:CSSProperties|undefined)=>setThemeState(previous=>JSON.stringify(previous)===JSON.stringify(next)?previous:next),[]);
  const cinematic = ['/', '/movies', '/tv-series', '/anime'].includes(pathname) || /^\/(movie|tv|anime)\/\d+/.test(pathname);
  const information = ['/privacy','/terms','/legal'].includes(pathname);
  return <SetTheme.Provider value={setTheme}><div className="app-shell" style={theme}><SceneAmbience theme={theme}/><a className="skip-link" href="#main">Skip to content</a><NavBar /><main id="main" className={`${cinematic ? 'cinematic-page' : 'standard-page'} ${information ? 'information-page' : ''}`}>
    <Suspense fallback={<div className="grid min-h-[70vh] place-items-center"><LoadingState label="Loading" /></div>}><Outlet /></Suspense>
  </main><Footer /><MobileBottomNav /><InstallApp /><StremioServiceModal /></div></SetTheme.Provider>;
}

// For a page whose theme changes often (the home hero rotates every few seconds): it sets the
// shell theme directly, so the page itself does not re-render on each change.
export function useSceneTheme(){
  const setTheme=useContext(SetTheme);
  return setTheme;
}

export default function MainLayout({ children, theme, manualTheme=false }: { children: ReactNode; theme?:CSSProperties; manualTheme?:boolean }) {
  const { pathname } = useLocation(), navigation = useNavigationType();
  const setTheme=useContext(SetTheme);
  // Runs before the page's own effects (this is its child), so a page's useSEO title wins.
  // POP is Back/Forward: the browser restores the previous scroll position itself.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs per page, not per navigation type
  useEffect(() => { if(!document.fullscreenElement&&navigation!=='POP')window.scrollTo(0, 0); document.title = 'A&D MAX — A world of stories'; document.querySelector('meta[name="robots"]')?.setAttribute('content', 'index, follow'); }, [pathname]);
  // Pages build a new style object each render; only a real change updates the shell.
  const key=theme?JSON.stringify(theme):'';
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the serialised theme
  useEffect(()=>{if(!manualTheme)setTheme(theme);},[key,setTheme,manualTheme]);
  // Leaving a themed page clears it; the next page's theme lands in the same commit.
  useEffect(()=>()=>setTheme(undefined),[setTheme]);
  return <>{children}</>;
}
