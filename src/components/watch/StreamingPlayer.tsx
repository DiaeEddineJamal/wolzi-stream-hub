import { useCallback, useEffect, useRef, useState } from 'react';
import type Hls from 'hls.js';
import { Download, ExternalLink, RotateCcw, SkipForward } from '@/components/icons';
import { Button } from '@/components/ui/button';
import LoadingState from '@/components/primitives/LoadingState';
import { hlsPlaybackUrl, hasBuiltInMpv, isDesktopApp, isNativeVideoUrl, type StreamChoice } from '@/integrations/api/stremio';
import { openServiceSetup } from '@/hooks/useStreamingService';
import { decodeSubtitle, normalizeLangCode, subtitleBlobUrl, subtitleLanguage, subtitleUrl, toWebVTT, type SubtitleTrack } from '@/lib/subtitles';
import { playbackBufferConfig, touchPlayerQuery } from '@/lib/mobile-player';
import PlayerControls, { type NextEpisode, type PlayerIdleMeta } from './PlayerControls';
import { cssColorToHex, MpvMedia, prefersMpv } from '@/lib/mpv-media';
interface Props {originalAudioLanguage?:string;source?:StreamChoice;title:string;storageKey:string;poster?:string;onEnded?:()=>void;onProgress?:(seconds:number,duration:number)=>void;onNextSource?:()=>void;onOpenSources?:()=>void;onSourceError?:()=>void;onSourceReady?:()=>void;onRetryService?:()=>void;searching?:boolean;resume?:boolean;initialPosition?:number;nextEpisode?:NextEpisode;autoNext?:boolean;onAutoNextChange?:(value:boolean)=>void;subtitleStatus?:string;idleMeta?:PlayerIdleMeta;autoStart?:boolean;searchLabel?:string}
export default function StreamingPlayer({originalAudioLanguage,source,title,storageKey,poster,onEnded,onProgress,onNextSource,onOpenSources,onSourceError,onSourceReady,onRetryService,searching=false,resume=true,initialPosition,nextEpisode,autoNext,onAutoNextChange,subtitleStatus,idleMeta,autoStart=false,searchLabel='Finding a working source'}:Props){
  const container=useRef<HTMLDivElement>(null),video=useRef<HTMLVideoElement|null>(null);
  const [media,setMedia]=useState<HTMLVideoElement|null>(null),[engine,setEngine]=useState<Hls|null>(null);
  const sourceError=useRef(onSourceError);
  useEffect(()=>{sourceError.current=onSourceError;},[onSourceError]);
  const attach=useCallback((element:HTMLVideoElement|null)=>{video.current=element;setMedia(element);},[]);
  const [loading,setLoading]=useState(true),[failed,setFailed]=useState(false),[slow,setSlow]=useState(false),[retry,setRetry]=useState(0),[hint,setHint]=useState('');
  const [transcodeId,setTranscodeId]=useState<string>(),[nativeId,setNativeId]=useState<string>(),[relayId,setRelayId]=useState<string>();
  const [uploaded,setUploaded]=useState<SubtitleTrack[]>([]);
  const uploadUrls=useRef<string[]>([]),lastSaved=useRef(0),session=useRef(crypto.randomUUID()),conversionRetries=useRef({id:'',count:0}),handledError=useRef(''),everPlayed=useRef(false),playIntent=useRef(false);
  const safe=source?.kind==='video'&&isNativeVideoUrl(source.url||'');
  const transcoding=!!(safe&&source.service&&(transcodeId===source.id||(source.needsConversion&&nativeId!==source.id)));
  // Relayed sources first try loading media directly from the host (keeps video off the server's
  // bandwidth); if that fails, `full=1` sends everything through the relay.
  const relayed=!!safe&&!transcoding&&source.url.includes('/api/playback/media/'),fullRelay=relayed&&relayId===source.id;
  const playbackUrl=safe?(transcoding?hlsPlaybackUrl(source.url,source.service,session.current+'-'+source.id+'-'+retry,window.location.origin):source.url+(fullRelay?'&full=1':'')):undefined;
  const isHls=!!playbackUrl&&/\.m3u8(?:[?#]|$)/i.test(playbackUrl);
  // Desktop app: mpv plays what WebView2 can't decode, under these same controls (src/lib/mpv-media.ts).
  const [mpvId,setMpvId]=useState<string>();
  const useMpv=!!(safe&&playbackUrl&&!isHls&&hasBuiltInMpv()&&(mpvId===source.id||prefersMpv(playbackUrl,[source.filename,source.name,source.description].filter(Boolean).join(' '))));
  const resumePosition=useCallback(()=>{if(!resume)return 0;if(initialPosition!=null)return initialPosition;try{return Number(localStorage.getItem('admax-resume-'+storageKey))||0;}catch{return 0;}},[storageKey,resume,initialPosition]);
  const report=useCallback((seconds:number,duration:number,force=false)=>{
    if(!Number.isFinite(duration)||duration<=0||(!force&&Date.now()-lastSaved.current<15000))return;
    lastSaved.current=Date.now();try{localStorage.setItem('admax-resume-'+storageKey,String(seconds>duration-20?0:seconds));}catch{/* Playback survives full storage. */}onProgress?.(seconds,duration);
  },[storageKey,onProgress]);
  // Updated in an effect, not during render: when the episode changes, the old video's final
  // save must still use the old episode's storage key and progress callback.
  // Kept per episode: the old video's cleanup runs one render after the episode changes, so a
  // single "latest" ref would write the old position under the new episode.
  const reports=useRef<Record<string,typeof report>>({});
  useEffect(()=>{reports.current[storageKey]=report;},[storageKey,report]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the key belongs to this element
  useEffect(()=>{if(!media)return;const key=storageKey;return()=>reports.current[key]?.(media.currentTime,media.duration,true);},[media]);
  // Closing the tab or backgrounding the app never unmounts React: save there too.
  useEffect(()=>{
    if(!media)return;
    const save=()=>report(media.currentTime,media.duration,true),hidden=()=>{if(document.visibilityState==='hidden')save();};
    window.addEventListener('pagehide',save);document.addEventListener('visibilitychange',hidden);
    return()=>{window.removeEventListener('pagehide',save);document.removeEventListener('visibilitychange',hidden);};
  },[media,report]);
  useEffect(()=>{if(media&&resume&&initialPosition>0&&media.readyState>=1&&media.currentTime<1&&!everPlayed.current&&initialPosition<media.duration-20)media.currentTime=initialPosition;},[media,resume,initialPosition]);
  const playbackError=useCallback(()=>{
    const key=source?.id+'-'+retry+'-'+transcoding+'-'+fullRelay;if(handledError.current===key)return;handledError.current=key;
    if(relayed&&!fullRelay){setRelayId(source.id);setLoading(true);setFailed(false);return;}
    if(hasBuiltInMpv()&&!useMpv&&!isHls&&!everPlayed.current&&source){setMpvId(source.id);setLoading(true);setFailed(false);return;}
    // The desktop app has no conversion yet (mpv is next): fail fast so the next source is tried.
    if(source?.service&&!transcoding&&!everPlayed.current&&!isDesktopApp()){setTranscodeId(source.id);setLoading(true);setFailed(false);return;}
    if(source?.service&&transcoding&&!everPlayed.current){if(conversionRetries.current.id!==source.id)conversionRetries.current={id:source.id,count:0};if(conversionRetries.current.count++<1){setRetry(value=>value+1);setLoading(true);setFailed(false);return;}}
    setFailed(true);setLoading(false);sourceError.current?.();
  },[source?.id,source?.service,transcoding,retry,relayed,fullRelay,useMpv,isHls]);
  useEffect(()=>{setLoading(true);setFailed(false);setSlow(false);lastSaved.current=0;handledError.current='';everPlayed.current=false;if(autoStart)playIntent.current=true;},[playbackUrl,source?.id,retry,storageKey,autoStart]);
  // The "still buffering" notice belongs to one buffering spell, not to the whole session.
  useEffect(()=>{if(!loading||failed){setSlow(false);return;}const timeout=setTimeout(()=>setSlow(true),15000);return()=>clearTimeout(timeout);},[loading,failed,playbackUrl,retry]);
  useEffect(()=>{
    if(!media||!safe||!playbackUrl)return;
    let cancelled=false,hls:Hls;const key=storageKey;
    setEngine(null);
    if(isHls){void import('hls.js').then(({default:HlsEngine})=>{
      if(cancelled)return;
      // hls.js needs CORS, which Stremio Service grants only to stremio.com; the browser's own HLS player does not.
      const corsBlocked=!!source?.service&&/^https?:/.test(source.service)&&new URL(source.service).origin!==window.location.origin;
      if(corsBlocked&&media.canPlayType('application/vnd.apple.mpegurl')){media.src=playbackUrl;media.load();}
      else if(HlsEngine.isSupported()){
        hls=new HlsEngine({...playbackBufferConfig(window.matchMedia(touchPlayerQuery).matches),
          // Relayed bytes are billed hosting bandwidth: don't prefetch minutes the viewer may never watch.
          ...(relayed?{maxBufferLength:30,maxMaxBufferLength:45}:{}),enableWorker:true,fragLoadPolicy:{default:{maxTimeToFirstByteMs:25000,maxLoadTimeMs:60000,timeoutRetry:{maxNumRetry:4,retryDelayMs:1000,maxRetryDelayMs:8000},errorRetry:{maxNumRetry:relayed&&!fullRelay?1:4,retryDelayMs:1000,maxRetryDelayMs:8000}}},manifestLoadPolicy:{default:{maxTimeToFirstByteMs:20000,maxLoadTimeMs:30000,timeoutRetry:{maxNumRetry:3,retryDelayMs:1000,maxRetryDelayMs:4000},errorRetry:{maxNumRetry:3,retryDelayMs:1000,maxRetryDelayMs:4000}}}});setEngine(hls);hls.attachMedia(media);hls.loadSource(playbackUrl);
        // Bounded recovery: an unlimited startLoad() on a playlist that always fails re-requests it
        // in a tight loop (thousands of requests a minute against the hosting quota).
        // The budget is per incident: it refills once video is flowing again, so a long film
        // survives more than two hiccups without ever looping on a source that stays broken.
        let restarts=0,mediaRecoveries=0,lastMediaError=0;
        hls.on(HlsEngine.Events.FRAG_BUFFERED,()=>{restarts=0;});
        hls.on(HlsEngine.Events.ERROR,(_,data)=>{
          if(!data.fatal||cancelled)return;
          const manifestFailed=/^manifest/i.test(String(data.details));
          if(data.type===HlsEngine.ErrorTypes.MEDIA_ERROR&&Date.now()-lastMediaError>30000)mediaRecoveries=0;
          if(data.type===HlsEngine.ErrorTypes.NETWORK_ERROR&&!manifestFailed&&!(relayed&&!fullRelay)&&restarts++<2)hls.startLoad();
          else if(data.type===HlsEngine.ErrorTypes.MEDIA_ERROR&&mediaRecoveries++<2){lastMediaError=Date.now();hls.recoverMediaError();}
          else playbackError();
        });
      }else if(media.canPlayType('application/vnd.apple.mpegurl')){media.src=playbackUrl;media.load();}else playbackError();
    }).catch(()=>{if(!cancelled)playbackError();});}
    // destroy() resets the element, so the exact position is saved first.
    return()=>{cancelled=true;if(hls){reports.current[key]?.(media.currentTime,media.duration,true);hls.destroy();}};
  },[media,playbackUrl,isHls,safe,playbackError,source?.service,relayed,fullRelay]);
  useEffect(()=>{if(!loading||failed||!safe||everPlayed.current)return;const timeout=setTimeout(playbackError,transcoding||source?.service?45000:30000);return()=>clearTimeout(timeout);},[loading,failed,safe,transcoding,source?.service,playbackError]);
  useEffect(()=>()=>uploadUrls.current.forEach(url=>URL.revokeObjectURL(url)),[]);
  // Subtitles the site's servers could not fetch are retried from the viewer's browser (see subtitleBlobUrl).
  const [browserSubtitles,setBrowserSubtitles]=useState<Record<string,string>>({}),browserTried=useRef(new Set<string>());
  const subtitleFailed=(url:string)=>{
    const report=()=>{video.current?.dispatchEvent(new Event('admax:subtitleerror'));setHint('A subtitle could not load. Another available track will be used when possible. You can also choose a track or upload a file.');};
    if(url.startsWith('blob:')||browserTried.current.has(url)){report();return;}
    browserTried.current.add(url);
    void subtitleBlobUrl(url).then(blob=>{uploadUrls.current.push(blob);setBrowserSubtitles(previous=>({...previous,[url]:blob}));}).catch(report);
  };
  const upload=async(file:File)=>{if(file.size>2_000_000)throw new Error('Choose a subtitle smaller than 2 MB.');const contents=toWebVTT(decodeSubtitle(new Uint8Array(await file.arrayBuffer()))),url=URL.createObjectURL(new Blob([contents],{type:'text/vtt'}));uploadUrls.current.push(url);setUploaded(previous=>[...previous,{url,lang:'und',label:file.name}]);};
  const needsService=!safe&&/Stremio Service/i.test(source?.reason||'');
  useEffect(()=>{if(!needsService)return;try{if(!sessionStorage.getItem('admax-service-prompt-dismissed'))openServiceSetup(true);}catch{openServiceSetup(true);}},[needsService,source?.id]);
  // Shared by <video> props and the mpv adapter's events, so both play paths behave the same.
  const onMediaEvent:Record<string,()=>void>={
    loadedmetadata:()=>{setLoading(false);onSourceReady?.();const start=resumePosition();if(video.current&&start>0&&start<video.current.duration-20)video.current.currentTime=start;if(playIntent.current&&video.current?.paused)void video.current.play().catch(()=>{});},
    loadeddata:()=>setLoading(false),
    play:()=>{playIntent.current=true;},
    playing:()=>{everPlayed.current=true;setLoading(false);onSourceReady?.();},
    waiting:()=>setLoading(true),
    canplay:()=>{setLoading(false);onSourceReady?.();if(playIntent.current&&video.current?.paused)void video.current.play().catch(()=>{});},
    error:playbackError,
    timeupdate:()=>{if(video.current){if(loading)setLoading(false);report(video.current.currentTime,video.current.duration);}},
    pause:()=>{playIntent.current=false;if(video.current)report(video.current.currentTime,video.current.duration,true);},
    ended:()=>{if(video.current)report(video.current.duration,video.current.duration,true);onEnded?.();},
  };
  const mediaEvents=useRef(onMediaEvent);mediaEvents.current=onMediaEvent;
  const subtitleTracks=[...(source?.subtitles||[]),...uploaded].filter((track,index,list)=>list.findIndex(item=>item.url===track.url)===index);
  const mpvSubtitles=subtitleTracks.filter(track=>!track.url.startsWith('blob:')).map(track=>({url:subtitleUrl(track.url),lang:normalizeLangCode(track.lang),label:subtitleLanguage(track.lang)+(track.label?' · '+track.label:'')}));
  const mpvSubtitlesRef=useRef(mpvSubtitles);mpvSubtitlesRef.current=mpvSubtitles;
  const [mpvMedia,setMpvMedia]=useState<MpvMedia|null>(null);
  useEffect(()=>{
    const stage=container.current;
    if(!useMpv||!stage||!playbackUrl)return;
    const adapter=new MpvMedia(stage);
    video.current=adapter as unknown as HTMLVideoElement;setMedia(video.current);setMpvMedia(adapter);
    const names=Object.keys(mediaEvents.current),handlers=names.map(name=>[name,()=>mediaEvents.current[name]()] as const);
    handlers.forEach(([name,handler])=>adapter.addEventListener(name,handler));
    // mpv paints the page colour around the picture, so read it before clearing anything.
    const background=cssColorToHex(getComputedStyle(document.body).backgroundColor);
    // mpv's video sits behind the page: clear the stage and its ancestors while it plays.
    const cleared:[HTMLElement,string][]=[];
    for(let element:HTMLElement|null=stage;element;element=element.parentElement){cleared.push([element,element.style.background]);element.style.background='transparent';}
    // Layers painted under the stage (page backdrop, glows) get a stage-shaped hole cut in them.
    const masked=new Map<HTMLElement,string>();
    const punch=(r:DOMRect)=>{
      // Earlier in the page, overlapping the stage, and painting something. Hit testing would miss
      // backdrops, which usually have pointer-events:none.
      const under=new Set<HTMLElement>();
      for(const element of document.body.querySelectorAll<HTMLElement>('*')){
        if(!(stage.compareDocumentPosition(element)&Node.DOCUMENT_POSITION_PRECEDING)||element.contains(stage))continue;
        const box=element.getBoundingClientRect();
        if(box.right<=r.left||box.left>=r.right||box.bottom<=r.top||box.top>=r.bottom)continue;
        const style=getComputedStyle(element);
        if(/^(IMG|VIDEO|CANVAS|PICTURE|svg)$/i.test(element.tagName)||style.backgroundImage!=='none'||!/rgba\(\d+, \d+, \d+, 0\)|transparent/.test(style.backgroundColor))under.add(element);
      }
      // The hole follows the stage's rounded corners, so the backdrop still covers the picture's corners.
      const radius=parseFloat(getComputedStyle(stage).borderTopLeftRadius)||0;
      const hole=`url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${r.width}' height='${r.height}'><rect width='100%' height='100%' rx='${radius}'/></svg>`)}")`;
      for(const element of new Set([...masked.keys(),...under])){
        if(!masked.has(element))masked.set(element,element.style.cssText);
        const box=element.getBoundingClientRect();
        Object.assign(element.style,{maskImage:`linear-gradient(#000,#000),${hole}`,maskSize:`100% 100%,${r.width}px ${r.height}px`,maskPosition:`0 0,${r.left-box.left}px ${r.top-box.top}px`,maskRepeat:'no-repeat',maskComposite:'exclude'});
        element.style.setProperty('-webkit-mask-composite','xor');
      }
    };
    let frame=0;
    const place=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{const r=stage.getBoundingClientRect();punch(r);adapter.place({x:r.left,y:r.top,width:r.width,height:r.height});});};
    const observer=new ResizeObserver(place);observer.observe(stage);
    window.addEventListener('resize',place);window.addEventListener('scroll',place,true);document.addEventListener('fullscreenchange',place);
    const start=resumePosition();
    void adapter.open(playbackUrl,{autoplay:playIntent.current,start:start>0?start:0,subtitles:mpvSubtitlesRef.current,background}).then(place).catch(()=>mediaEvents.current.error());
    return()=>{
      cancelAnimationFrame(frame);observer.disconnect();window.removeEventListener('resize',place);window.removeEventListener('scroll',place,true);document.removeEventListener('fullscreenchange',place);
      handlers.forEach(([name,handler])=>adapter.removeEventListener(name,handler));
      reports.current[storageKey]?.(adapter.currentTime,adapter.duration,true);
      adapter.destroy();cleared.forEach(([element,value])=>{element.style.background=value;});masked.forEach((css,element)=>{element.style.cssText=css;});
      if(video.current===(adapter as unknown as HTMLVideoElement)){video.current=null;setMedia(null);}
      setMpvMedia(null);
    };
  },[useMpv,playbackUrl,retry,storageKey,resumePosition]);
  // Subtitles found after playback started (slower providers, uploads are browser-only).
  const mpvSubtitleKey=mpvSubtitles.map(track=>track.url).join('|');
  useEffect(()=>{if(mpvMedia)mpvSubtitlesRef.current.forEach(track=>mpvMedia.addSubtitle(track.url,track.label,track.lang));},[mpvMedia,mpvSubtitleKey]);
  if(!source)return <div className="player-stage player-empty">{searching?<LoadingState label={searchLabel}/>:<div><h2>No playable source yet.</h2><p>Install a stream add-on or retry source discovery.</p></div>}</div>;
  const tracks=subtitleTracks;
  return <div ref={container} className="player-stage cinema-player" aria-busy={loading&&!failed} tabIndex={0} aria-label={`Video player: ${title}`}>
    {!safe?<div className="player-message"><ExternalLink size={28}/><h2>{source.kind==='embed'?'Embedded players are disabled':'A different source is needed'}</h2><p>{source.reason||'Choose direct video for playback without pop-up pages.'}</p><div className="flex flex-wrap justify-center gap-3">{source.externalUrl&&<Button asChild><a href={source.externalUrl} target="_blank" rel="noopener noreferrer">Open external provider</a></Button>}{needsService&&<Button onClick={()=>openServiceSetup(false)}><Download size={16}/>Install Stremio Service</Button>}{onRetryService&&needsService&&<Button variant="secondary" onClick={onRetryService}><RotateCcw size={16}/>Retry connection</Button>}<Button variant="secondary" onClick={onNextSource}>Choose another source</Button></div></div>:<>
      {useMpv?<div className="mpv-surface" aria-hidden="true"/>:<video key={storageKey+'-'+source.id+'-'+retry+'-'+transcoding+'-'+fullRelay} ref={attach} src={isHls?undefined:playbackUrl} poster={poster} playsInline preload="metadata" autoPlay={playIntent.current} onLoadedMetadata={onMediaEvent.loadedmetadata} onLoadedData={onMediaEvent.loadeddata} onPlay={onMediaEvent.play} onPlaying={onMediaEvent.playing} onWaiting={onMediaEvent.waiting} onCanPlay={onMediaEvent.canplay} onError={playbackError} onTimeUpdate={onMediaEvent.timeupdate} onPause={onMediaEvent.pause} onEnded={onMediaEvent.ended}>
        {tracks.map(track=><track key={track.url+(browserSubtitles[track.url]?'|browser':'')} id={normalizeLangCode(track.lang)+'|'+(track.id||track.url)} kind="subtitles" src={browserSubtitles[track.url]||subtitleUrl(track.url)} srcLang={normalizeLangCode(track.lang)} label={subtitleLanguage(track.lang)+(track.label?' · '+track.label:'')} onError={()=>subtitleFailed(track.url)}/>)}
      </video>}
      <PlayerControls originalAudioLanguage={originalAudioLanguage} captionKey={storageKey+'|'+source.id} media={media} engine={engine} container={container} title={title} sourceName={source.name} loading={loading} nextEpisode={nextEpisode} autoNext={autoNext} onAutoNextChange={onAutoNextChange} onNextSource={onNextSource} onOpenSources={onOpenSources} onUpload={upload} subtitleStatus={subtitleStatus} converted={transcoding} idleMeta={idleMeta} onCompatibility={source.service&&!isDesktopApp()?()=>{if(video.current)playIntent.current=!video.current.paused;setNativeId(transcoding?source.id:undefined);setTranscodeId(transcoding?undefined:source.id);}:undefined}/>
      {loading&&!failed&&<div className="player-status pointer-events-none" role="status" aria-label="Loading video"><span className="apple-spinner" aria-hidden="true">{Array.from({length:12},(_,i)=><i key={i} style={{'--blade':i} as React.CSSProperties}/>)}</span><span className="apple-status-label">Loading…</span></div>}
      {slow&&loading&&!failed&&<div className="player-slow"><span>Still buffering. You can try another source.</span><button onClick={onNextSource}>Switch source</button></div>}
      {failed&&<div className="player-message"><h2>This source didn’t play</h2><p>Try it again or choose another source.</p><div className="flex gap-3"><Button onClick={()=>setRetry(value=>value+1)}><RotateCcw size={16}/>Try again</Button><Button variant="secondary" onClick={onNextSource}><SkipForward size={16}/>Next source</Button></div></div>}
    </>}{hint&&<p className="player-hint" role="status">{hint}<button aria-label="Dismiss subtitle notice" onClick={()=>setHint('')}>×</button></p>}
  </div>;
}
