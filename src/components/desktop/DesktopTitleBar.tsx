// Desktop app only: a transparent title bar in place of the native one. A menu on the left, window
// controls on the right, and the rest drags the window. Window actions go to the app's local server
// (src-tauri/src/window.rs) because the page has no Tauri IPC.
import { useEffect, useState } from 'react';
import { Copy, Menu, Minus, Square, X } from '@/components/icons';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

interface WindowState { maximized:boolean; fullscreen:boolean; alwaysOnTop:boolean }
const ZOOM_KEY='admax-desktop-zoom';
const ZOOMS=[{value:'0.9',label:'Small'},{value:'1',label:'Default'},{value:'1.1',label:'Large'},{value:'1.25',label:'Extra large'}];

const windowOp=(op:string,extra:Record<string,unknown>={})=>fetch('/desktop/window',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op,...extra})}).catch(()=>undefined);
const readState=():Promise<WindowState|undefined>=>fetch('/desktop/window').then(response=>response.ok?response.json():undefined).catch(()=>undefined);
// The router lives inside <App>; a pushState plus popstate is what BrowserRouter listens for.
const go=(path:string)=>{window.history.pushState(null,'',path);window.dispatchEvent(new PopStateEvent('popstate'));};
const storedZoom=()=>{try{return localStorage.getItem(ZOOM_KEY)||'1';}catch{return '1';}};
const applyZoom=(value:string)=>{document.documentElement.style.setProperty('zoom',value==='1'?'':value);};

export default function DesktopTitleBar(){
  const [state,setState]=useState<WindowState>({maximized:false,fullscreen:false,alwaysOnTop:false});
  const [zoom,setZoom]=useState(storedZoom);
  const refresh=()=>{void readState().then(next=>{if(next)setState(prev=>prev.maximized===next.maximized&&prev.fullscreen===next.fullscreen&&prev.alwaysOnTop===next.alwaysOnTop?prev:next);});};

  useEffect(()=>{
    document.documentElement.classList.add('desktop-app');
    applyZoom(storedZoom());refresh();
    // One state read after a resize settles, not one HTTP request per resize event.
    let resizeTimer:number|undefined;
    const onResize=()=>{window.clearTimeout(resizeTimer);resizeTimer=window.setTimeout(refresh,150);};
    window.addEventListener('resize',onResize);
    // Player fullscreen fills the webview only; take the whole window (and screen) with it.
    const onFullscreen=()=>{void windowOp('fullscreen',{value:!!document.fullscreenElement}).then(refresh);};
    const onKey=(event:KeyboardEvent)=>{
      if(event.key==='F11'){event.preventDefault();void readState().then(next=>windowOp('fullscreen',{value:!next?.fullscreen})).then(refresh);}
    };
    document.addEventListener('fullscreenchange',onFullscreen);window.addEventListener('keydown',onKey);
    return()=>{document.documentElement.classList.remove('desktop-app');window.removeEventListener('resize',onResize);window.clearTimeout(resizeTimer);document.removeEventListener('fullscreenchange',onFullscreen);window.removeEventListener('keydown',onKey);};
  },[]);

  const changeZoom=(value:string)=>{setZoom(value);applyZoom(value);try{localStorage.setItem(ZOOM_KEY,value);}catch{/* Storage is optional. */}};
  if(state.fullscreen)return null;

  return <div className="desktop-titlebar" onMouseDown={event=>{if(event.button===0&&event.target===event.currentTarget)void windowOp('drag');}} onDoubleClick={event=>{if(event.target===event.currentTarget)void windowOp('toggle-maximize').then(refresh);}}>
    <DropdownMenu>
      <DropdownMenuTrigger className="desktop-titlebar-button desktop-titlebar-menu" aria-label="App menu"><Menu size={16}/></DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={6} className="w-60">
        <DropdownMenuLabel>Window</DropdownMenuLabel>
        <DropdownMenuCheckboxItem checked={state.alwaysOnTop} onCheckedChange={value=>void windowOp('always-on-top',{value}).then(refresh)}>Keep on top</DropdownMenuCheckboxItem>
        <DropdownMenuItem onSelect={()=>void windowOp('fullscreen',{value:true}).then(refresh)}>Full screen<DropdownMenuShortcut>F11</DropdownMenuShortcut></DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Interface size</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={zoom} onValueChange={changeZoom}>
              {ZOOMS.map(option=><DropdownMenuRadioItem key={option.value} value={option.value}>{option.label}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator/>
        <DropdownMenuLabel>App</DropdownMenuLabel>
        <DropdownMenuItem onSelect={()=>go('/addons')}>Add-ons</DropdownMenuItem>
        <DropdownMenuItem onSelect={()=>go('/watch-history')}>Watch history</DropdownMenuItem>
        <DropdownMenuItem onSelect={()=>go('/help')}>Help</DropdownMenuItem>
        <DropdownMenuItem onSelect={()=>window.location.reload()}>Reload<DropdownMenuShortcut>Ctrl+R</DropdownMenuShortcut></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <div className="desktop-titlebar-controls">
      <button type="button" className="desktop-titlebar-button" aria-label="Minimize" onClick={()=>void windowOp('minimize')}><Minus size={16}/></button>
      <button type="button" className="desktop-titlebar-button" aria-label={state.maximized?'Restore':'Maximize'} onClick={()=>void windowOp('toggle-maximize').then(refresh)}>{state.maximized?<Copy size={13}/>:<Square size={13}/>}</button>
      <button type="button" className="desktop-titlebar-button desktop-titlebar-close" aria-label="Close" onClick={()=>void windowOp('close')}><X size={17}/></button>
    </div>
  </div>;
}
