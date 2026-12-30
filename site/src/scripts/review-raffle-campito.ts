const host=document.querySelector<HTMLElement>('[data-campito-scene]');
if(host){
 const video=host.querySelector<HTMLVideoElement>('[data-scene-video]')!,replay=host.querySelector<HTMLButtonElement>('[data-scene-replay]')!,play=host.querySelector<HTMLButtonElement>('[data-scene-play]')!,pause=host.querySelector<HTMLButtonElement>('[data-scene-pause]')!,hint=host.querySelector<HTMLElement>('[data-scene-hint]')!,status=host.querySelector<HTMLElement>('[data-scene-status]')!;
 const poster=host.querySelector<HTMLImageElement>('[data-scene-poster]')!;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 let visible=false,userPaused=false,resumeWhenVisible=false,started=false,failed=false,request=0,feedbackTimer=0,frameCallback=0;
 const silence=()=>{video.defaultMuted=true;video.muted=true;video.volume=0;};
 const feedback=(text:string)=>{clearTimeout(feedbackTimer);status.textContent=text;feedbackTimer=window.setTimeout(()=>{status.textContent='';},4000);};
 const update=()=>{const flat=reduced.matches;host.toggleAttribute('data-caption-visible',flat||failed||video.currentTime>=4.7&&video.currentTime<7.85);poster.src=failed?'/assets/campu/campito-prize-still-v3.webp':'/assets/campu/campito-prize-start-v3.webp';replay.setAttribute('aria-label',flat?'Leer mensaje de Campito':'Repetir animación de Campito');play.textContent=flat?'Leer mensaje':'Repetir animación';hint.textContent=flat?'Solo por mis reseñas':failed?'Toca a Campito para volver a intentarlo':'Toca a Campito para repetir';pause.hidden=flat||failed||!started||video.ended;pause.dataset.paused=String(video.paused);const label=video.paused?'Continuar animación':'Pausar animación';pause.setAttribute('aria-label',label);pause.title=label;host.dataset.sceneActivity=flat?'reduced':video.ended?'idle':video.paused?'paused':'playing';};
 const cancelFrame=()=>{if(frameCallback){video.cancelVideoFrameCallback(frameCallback);frameCallback=0;}};
 const reveal=()=>{if(reduced.matches||failed||video.readyState<2)return;cancelFrame();if(typeof video.requestVideoFrameCallback==='function'){frameCallback=video.requestVideoFrameCallback(()=>{frameCallback=0;if(!reduced.matches&&!failed)host.setAttribute('data-scene-ready','');});}else requestAnimationFrame(()=>{if(!reduced.matches&&!failed&&video.readyState>=2)host.setAttribute('data-scene-ready','');});};
 const source=()=>{if(!video.hasAttribute('src')){video.src=video.dataset.src!;video.load();}};
 const start=async(restart:boolean)=>{
  if(reduced.matches){feedback('Campito te dice: «Solo por mis reseñas».');return;}
  const token=++request;userPaused=false;resumeWhenVisible=true;const retry=failed;failed=false;silence();source();if(retry)video.load();if(restart){video.currentTime=0;feedback('Campito vuelve a llegar con el premio.');}
  try{await video.play();if(token!==request){if(userPaused||!visible||document.hidden||reduced.matches)video.pause();update();return;}started=true;if(!visible||document.hidden){video.pause();}else reveal();update();}
  catch{if(token!==request)return;resumeWhenVisible=false;update();if(video.error)return;hint.textContent='Toca a Campito para ver la animación';}
 };
 const stopForVisibility=()=>{request++;if(!video.paused&&!video.ended)resumeWhenVisible=true;video.pause();update();};
 const visiblePlayback=()=>{if(visible&&!document.hidden){if(!reduced.matches&&(!started||resumeWhenVisible)&&!userPaused&&!video.ended)void start(false);}else stopForVisibility();};
 const repeat=()=>void start(true);
 replay.addEventListener('click',repeat);play.addEventListener('click',repeat);
 pause.addEventListener('click',()=>{if(video.paused){void start(false);}else{request++;userPaused=true;resumeWhenVisible=false;video.pause();update();}});
 video.addEventListener('volumechange',()=>{if(!video.muted||!video.defaultMuted||video.volume!==0)silence();});
 video.addEventListener('playing',()=>{if(userPaused||!visible||document.hidden||reduced.matches){video.pause();update();return;}started=true;silence();reveal();update();});video.addEventListener('pause',update);
 video.addEventListener('timeupdate',update);video.addEventListener('seeked',update);
 video.addEventListener('ended',()=>{resumeWhenVisible=false;update();});
 video.addEventListener('error',()=>{request++;failed=true;resumeWhenVisible=false;cancelFrame();host.removeAttribute('data-scene-ready');update();feedback('Campito te dice: «Solo por mis reseñas».');});
 const observer=new IntersectionObserver(entries=>{visible=entries[0]?.isIntersecting===true&&entries[0].intersectionRatio>=.1;visiblePlayback();},{threshold:.1});observer.observe(host);
 document.addEventListener('visibilitychange',visiblePlayback);
 reduced.addEventListener('change',()=>{request++;cancelFrame();video.pause();resumeWhenVisible=false;started=false;userPaused=false;host.removeAttribute('data-scene-ready');if(reduced.matches){video.removeAttribute('src');video.load();}else visiblePlayback();update();});
 window.addEventListener('pagehide',()=>{stopForVisibility();observer.disconnect();clearTimeout(feedbackTimer);cancelFrame();});
 window.addEventListener('pageshow',event=>{if(event.persisted)observer.observe(host);});
 // The visibility controller owns autoplay so WebKit cannot resume a manual pause.
 silence();video.autoplay=false;update();
}
export {};
