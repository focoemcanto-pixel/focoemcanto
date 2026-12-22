import { studioStorage, flushStudio } from './studio-storage';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {PitchStage} from './vendor/components/training-engine/pitch-stage';
import {AQUECIMENTO_TEMPLATES} from './vendor/lib/growth-studio/aquecimento-templates';
import {AQUECIMENTO_STEPS} from './vendor/lib/growth-studio/aquecimento';
import {generateExercise} from './vendor/lib/training-engine/transpose';
import {VOICE_PRESETS} from './vendor/lib/training-engine/voice-presets';
import {midiToBrazilianNoteName} from './vendor/lib/audio/pitch';
const BREATH=[['S',30,'Solte o ar em S contínuo, com suavidade.'],['Z',20,'Faça um Z sonoro, sem apertar a garganta.'],['Mzão',20,'Faça um M confortável, com os lábios juntos.'],['Mzinho',20,'Faça um M menor e delicado, sem pressão.'],['Ataques',null,'Faça quatro ataques leves e curtos e um mais longo, sem forçar. Respire naturalmente e termine quando estiver confortável.']] as const;
const BODY = [
  {
    title: 'Braços acima da cabeça',
    guidance: 'Estique os dois braços para cima até onde for confortável. Mantenha os ombros relaxados e respire naturalmente.',
    image: '01-bracos-acima.webp',
    alt: 'Pessoa com os dois braços estendidos acima da cabeça.',
  },
  {
    title: 'Mobilidade circular do pescoço',
    guidance: 'Faça pequenos movimentos circulares, devagar e dentro de uma amplitude confortável. Evite jogar a cabeça para trás.',
    image: '02-mobilidade-cervical.webp',
    alt: 'Demonstração de mobilidade suave do pescoço.',
  },
  {
    title: 'Olhe por cima do ombro direito',
    guidance: 'Mantenha o tronco voltado para frente e gire a cabeça suavemente para a direita, até onde estiver confortável. Volte ao centro.',
    image: '03-olhar-direita.webp',
    alt: 'Pessoa olhando em direção ao próprio ombro direito.',
  },
  {
    title: 'Olhe por cima do ombro esquerdo',
    guidance: 'Mantenha o tronco voltado para frente e gire a cabeça suavemente para a esquerda, até onde estiver confortável. Volte ao centro.',
    image: '04-olhar-esquerda.webp',
    alt: 'Pessoa olhando em direção ao próprio ombro esquerdo.',
  },
  {
    title: 'Inclinação lateral à direita',
    guidance: 'Incline a cabeça para a direita. Apoie de leve a mão direita sobre a cabeça, sem puxar, e estenda o braço esquerdo confortavelmente.',
    image: '05-lateral-direita.webp',
    alt: 'Pessoa inclinando a cabeça para a direita com apoio da mão direita e o braço esquerdo estendido.',
  },
  {
    title: 'Inclinação lateral à esquerda',
    guidance: 'Incline a cabeça para a esquerda. Apoie de leve a mão esquerda sobre a cabeça, sem puxar, e estenda o braço direito confortavelmente.',
    image: '06-lateral-esquerda.webp',
    alt: 'Pessoa inclinando a cabeça para a esquerda com apoio da mão esquerda e o braço direito estendido.',
  },
  {
    title: 'Cabeça para trás',
    guidance: 'Eleve suavemente o olhar em direção ao teto, sem levar a cabeça ao limite. Volte devagar ao centro.',
    image: '07-cabeca-atras.webp',
    alt: 'Pessoa inclinando levemente a cabeça para trás.',
  },
  {
    title: 'Cabeça para frente',
    guidance: 'Aproxime suavemente o queixo do peito, sem pressionar. Volte devagar ao centro.',
    image: '08-cabeca-frente.webp',
    alt: 'Pessoa inclinando a cabeça para frente.',
  },
];
const BODY_VERSION=2;
const BODY_ASSETS='/foco-verao/minha-voz/alongamentos/';
type Song={title:string,url:string};
type Note={title:string,words:string};
type Notice={id:string,title:string,detail:string,at:string,read:boolean};

// Teacher-only local preview. This is not an authentication or authorization mechanism.
// Never put real student records in the public bundle. Production must supply the
// authenticated profile from the server.
type VocalProfile={id:string,name:string,focus:string,steps:string[],repertoire?:Song[],vocalizeNote?:string,artists?:string[],prioritySong?:boolean};
const authenticatedGroup=(window as Window & {focoVeraoGroup?:VocalProfile[]}).focoVeraoGroup;
const PROFILE_SESSION='fv-preview-vocal-profile-v1';
function validProfile(p:any):p is VocalProfile{return !!p&&typeof p.id==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(p.id)&&typeof p.name==='string'&&p.name.trim().length>0&&p.name.length<=80&&typeof p.focus==='string'&&p.focus.length>0&&p.focus.length<=180&&Array.isArray(p.steps)&&p.steps.length>0&&p.steps.length<=8&&p.steps.every((s:any)=>typeof s==='string'&&s.length>0&&s.length<=700)}
const incomingPreview=location.hash.startsWith('#preview=');
const teacherEntry=new URLSearchParams(location.search).get('professor')==='1';
function getProfile():VocalProfile|null{
  if(authenticatedGroup)return authenticatedGroup[0]??null;
  if(incomingPreview){
    let p:VocalProfile|null=null;
    try{const raw=location.hash.slice(9);if(raw.length<=20000){const parsed=JSON.parse(decodeURIComponent(raw));if(validProfile(parsed))p=parsed}}catch{}
    try{if(p)sessionStorage.setItem(PROFILE_SESSION,JSON.stringify(p));else sessionStorage.removeItem(PROFILE_SESSION)}catch{}
    try{history.replaceState(null,'',location.pathname+location.search)}catch{}
    return p;
  }
  try{if(teacherEntry){sessionStorage.removeItem(PROFILE_SESSION);return null}const p=JSON.parse(sessionStorage.getItem(PROFILE_SESSION)||'null');return validProfile(p)?p:null}catch{return null}
}
const storedProfile=getProfile();
function getGroup():VocalProfile[]{if(authenticatedGroup)return authenticatedGroup;try{const g=JSON.parse(sessionStorage.getItem('fv-preview-group-v1')||'null');return Array.isArray(g)&&g.length>=1&&g.length<=6&&g.every(validProfile)&&new Set(g.map(p=>p.id)).size===g.length&&g.some(p=>p.id===storedProfile?.id)?g:[]}catch{return []}}
const group=getGroup();
const groupId=group.length?'grupo-'+group.map(p=>p.id).sort().join('-'):'';
const plan=(window as Window & {focoVeraoPlan?:{modules:string[],minutes:number,days:number}}).focoVeraoPlan;
const enabled=(module:string)=>!plan||plan.modules.includes(module);
const goalMinutes=plan?.minutes??30;
const personParam=enabled('songs')?new URLSearchParams(location.search).get('person'):null;
const screenModule:Record<string,string>={
  'body-intro':'body',body:'body','breath-list':'breath',breath:'breath','vocal-list':'vocals',vocal:'vocals',
  'practice-intro':'songs','choose-person':'songs',repertoire:'songs',song:'songs',composition:'songs',
};
const allowedScreen=(screen:string)=>!screenModule[screen]||enabled(screenModule[screen]);
const profile=groupId?group.find(p=>p.id===personParam)||null:storedProfile;
const sharedGroup=!!groupId&&!profile;
const personalGroup=!!groupId&&!!profile;
const studentName=profile?.name||(sharedGroup?group.map(p=>p.name).join(' e '):'Valentina');
const scoped=(k:string)=>profile?'fv-profile:'+profile.id+':'+k:groupId?'fv-profile:'+groupId+':'+k:k;
function returnToSharedVoice(view='home'){location.assign('/foco-verao/minha-voz/?view='+encodeURIComponent(view))}
const liveSchool=location.hostname==='escola.focoemcanto.com'&&location.pathname.startsWith('/verao/');
async function postDelivery(path:string,body:BodyInit,contentType?:string){
  const res=await fetch('/verao/api/entregas'+path,{method:'POST',credentials:'same-origin',body,
    headers:contentType?{'Content-Type':contentType}:undefined});
  if(!res.ok){
    const message=await res.json().catch(()=>null);
    throw Error(message?.error||'O envio não foi concluído. Tente novamente.');
  }
  return res.status===204?null:res.json();
}
async function deliverPractice(file:File,kind:'audio'|'video',song:string,note:string,onProgress?:(n:number)=>void){
  if(!profile)throw Error('Escolha a sua área de treino.');
  const smallLimit=20*1024*1024;
  if(file.size<=smallLimit){
    const data=new FormData();
    data.append('file',file);
    data.append('person',profile.id);
    data.append('kind',kind);
    data.append('song',song);
    data.append('note',note);
    return postDelivery('',data);
  }
  if(kind==='audio')throw Error('Escolha um áudio de até 20 MB.');
  if(file.size>160*1024*1024)throw Error('Escolha um vídeo de até 160 MB.');
  const {id,partSize}=await postDelivery('/iniciar',JSON.stringify({
    person:profile.id,fileName:file.name,type:file.type,size:file.size,title:song,note,
  }),'application/json');
  const parts=[];
  try{
    for(let start=0,number=1;start<file.size;start+=partSize,number++){
      const end=Math.min(file.size,start+partSize);
      parts.push(await postDelivery('/'+id+'/parte?numero='+number,file.slice(start,end),'application/octet-stream'));
      onProgress?.(Math.floor(end/file.size*100));
    }
    return await postDelivery('/'+id+'/concluir',JSON.stringify(parts),'application/json');
  }catch(error){
    await postDelivery('/'+id+'/cancelar','').catch(()=>{});
    throw error;
  }
}
function DeliveryHistory(){const [items,setItems]=useState<any[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);useEffect(()=>{let stop=false;if(!liveSchool||!profile){setLoading(false);return}fetch('/verao/api/entregas?person='+encodeURIComponent(profile.id),{credentials:'same-origin'}).then(async r=>{if(!r.ok)throw Error('Não foi possível consultar as entregas.');return r.json()}).then(x=>{if(!stop)setItems(Array.isArray(x.items)?x.items:[])}).catch(e=>{if(!stop)setError(e.message)}).finally(()=>{if(!stop)setLoading(false)});return()=>{stop=true}},[]);if(!liveSchool)return null;return <section className="panel practice-shell"><span className="eyebrow">MEU PROFESSOR</span><h2>Minhas entregas</h2>{loading?<p>Carregando…</p>:error?<p role="alert">{error}</p>:items.length?items.map(x=><div key={x.id} style={{padding:'12px 0',borderBottom:'1px solid #ffffff30'}}><strong>{x.kind==='audio'?'🎙':'🎥'} {x.song}</strong><p>{new Date(x.at).toLocaleString('pt-BR')} · {x.feedback?'Feedback recebido':'Recebido · aguardando feedback'}</p>{x.feedback&&<p>{x.feedback}</p>}<a href={'/verao/gravacao/'+encodeURIComponent(x.id)}>Abrir gravação</a></div>):<p>Envie uma gravação da música para iniciar seu acompanhamento.</p>}</section>}
function ArtistSuggestions(){
  if(!profile?.artists?.length)return null;
  return <section className="panel practice-shell">
    <h2>Sugestões de artistas</h2>
    <p>Explore essas referências ou escolha outras músicas que você queira cantar.</p>
    <ul>{profile.artists.map(artist=><li key={artist}>
      <a href={'https://www.youtube.com/results?search_query='+encodeURIComponent(artist)}
        target="_blank" rel="noopener noreferrer">{artist}</a>
    </li>)}</ul>
  </section>;
}
function VocalizeGuidance(){
  const guidance=group.filter(person=>person.vocalizeNote);
  if(!guidance.length)return null;
  return <aside className="notice" aria-label="Orientação do professor para os vocalizes">
    <strong>Orientação do professor</strong>
    {guidance.map(person=><p key={person.id}>{group.length>1&&<strong>{person.name} · </strong>}{person.vocalizeNote}</p>)}
  </aside>;
}
function TeacherGuidance(){return profile?<section className="panel practice-shell" style={{border:'1px solid #cfa95c88'}}><span className="eyebrow">ORIENTAÇÕES DO PROFESSOR</span><h2>{profile.focus}</h2><ol style={{paddingLeft:24,lineHeight:1.65}}>{profile.steps.map((s,i)=><li key={i} style={{marginBottom:12}}>{s}</li>)}</ol><p>Pratique no seu ritmo. Se sentir desconforto, faça uma pausa.</p></section>:null}
function AudioPractice({song}:{song:string}){const [file,setFile]=useState<File|null>(null),[url,setUrl]=useState(''),[note,setNote]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false);const pick=useRef<HTMLInputElement>(null);useEffect(()=>{if(!file){setUrl('');return}const u=URL.createObjectURL(file);setUrl(u);return()=>URL.revokeObjectURL(u)},[file]);async function send(){if(!file||busy)return;setBusy(true);try{if(liveSchool){await deliverPractice(file,'audio',song,note);setStatus('Áudio entregue ao professor!');return}if(!navigator.canShare?.({files:[file]})){setStatus('Use Baixar áudio para guardar e enviar pelo canal habitual.');return}await navigator.share({files:[file],title:'Minha prática vocal',text:studentName+' · '+song+(note?' · '+note:'')});setStatus('Compartilhamento concluído pelo dispositivo. Entrega ao professor ainda não confirmada.')}catch(e){if((e as Error).name!=='AbortError')setStatus((e as Error).message||'Não foi possível compartilhar. Você pode baixar o áudio.')}finally{setBusy(false)}}return <section className="panel practice-shell"><span className="eyebrow">TREINE UM TRECHO</span><h2>Meu áudio de prática</h2><p>Escolha um áudio de um trecho que deseja mostrar ao professor.</p><input type="file" ref={pick} hidden accept="audio/*,.m4a,.mp3,.wav,.aac" onChange={e=>{const f=e.currentTarget.files?.[0];if(f){setFile(f);setStatus('')}e.currentTarget.value=''}}/><button className="primary" onClick={()=>pick.current?.click()}>🎙 Escolher áudio</button>{file&&<><audio controls src={url} style={{width:'100%'}}/><label htmlFor="audio-note">Qual trecho você quer mostrar?</label><textarea id="audio-note" value={note} onChange={e=>setNote(e.target.value)} rows={2} placeholder="Ex.: transição no refrão"/><button className="primary" disabled={busy} onClick={send} >{liveSchool?'Enviar áudio ao professor':'Compartilhar áudio'}</button>{url&&<a href={url} download={file.name}>Baixar áudio</a>}<button className="secondary" onClick={()=>{setFile(null);setNote('');setStatus('')}}>Remover áudio</button></>}{status&&<p role="status">{status}</p>}</section>}

const noticeKey=scoped('fv-notices-v1');
function addNotice(title:string,detail:string){try{const list=readList<Notice>(noticeKey);studioStorage.setItem(noticeKey,JSON.stringify([{id:Date.now()+'-'+Math.random().toString(36).slice(2),title,detail,at:new Date().toISOString(),read:false},...list].slice(0,50)));}catch{}}
function readList<T>(k:string):T[]{try{const x=JSON.parse(studioStorage.getItem(k)||'[]');return Array.isArray(x)?x:[]}catch{return []}}
function youtube(raw:string){try{const u=new URL(raw.trim());if(u.protocol!=='https:'&&u.protocol!=='http:')return '';let id='';if(['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com'].includes(u.hostname)){id=u.pathname==='/watch'?u.searchParams.get('v')||'':u.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)$/)?.[1]||''}else if(u.hostname==='youtu.be')id=u.pathname.slice(1);return /^[\w-]{11}$/.test(id)?'https://www.youtube.com/watch?v='+id:''}catch{return ''}}
const VOCALS=AQUECIMENTO_STEPS.filter(x=>x.coach&&!x.bonus);
const key=scoped('fv-voice-v1'); const day=()=>new Date().toLocaleDateString('pt-BR',{timeZone:'America/Bahia'});
type Data={bodyVersion:number,date:string,ms:number,body:boolean,breath:number[],vocal:string[],preset:string, resume:string, bodyIndex:number, breathIndex:number, vocalIndex:number, bodySteps:number[], bodyTimes:Partial<Record<number, number>>, songIndex:number};
const fresh=():Data=>({bodyVersion:BODY_VERSION,date:day(),ms:0,body:false,breath:[],vocal:[],preset:'',resume:'body-intro',bodyIndex:0,breathIndex:0,vocalIndex:0,bodySteps:[],bodyTimes:{},songIndex:-1});
function read():Data{try{const x=JSON.parse(studioStorage.getItem(key)||'null'); if(x&&x.date===day()){const n={...fresh(),...x};return x.bodyVersion===BODY_VERSION?n:{...n,bodyVersion:BODY_VERSION,body:false,bodySteps:[],bodyTimes:{},bodyIndex:0,resume:x.resume==='body'?'body-intro':n.resume};}return {...fresh(),preset:x?.preset||''}}catch{return fresh()}}
const fmt=(ms:number)=>{let s=Math.floor(ms/1000);return `${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`};
function App(){const [data,setData]=useState<Data>(read),[screen,setScreen]=useState(()=>{const v=new URLSearchParams(location.search).get('view');return personalGroup?'practice-intro':sharedGroup&&['repertoire','practice-intro','choose-person'].includes(v||'')?'choose-person':v&&allowedScreen(v)&&['home','repertoire','body-intro','practice-intro'].includes(v)?v:'home'}),[running,setRunning]=useState(false),[elapsed,setElapsed]=useState(0),[body,setBody]=useState(()=>Math.min(BODY.length-1,Math.max(0,data.bodyIndex||0))),[breath,setBreath]=useState(()=>Math.min(BREATH.length-1,Math.max(0,data.breathIndex||0))),[vocal,setVocal]=useState(()=>Math.min(VOCALS.length-1,Math.max(0,data.vocalIndex||0))),[stage,setStage]=useState(false),[stageDone,setStageDone]=useState(false),[error,setError]=useState('');
const songKey=scoped('fv-voice-songs-v1');
const [songs,setSongs]=useState<Song[]>(()=>studioStorage.getItem(songKey)===null&&profile?.prioritySong&&profile.repertoire?.[0]
  ?[profile.repertoire[0]]:readList<Song>(songKey)),[songIndex,setSongIndex]=useState(data.songIndex),[songTitle,setSongTitle]=useState(''),[songUrl,setSongUrl]=useState(''),[notes,setNotes]=useState<Note[]>(()=>readList<Note>(scoped('fvnotes'))),[noteIndex,setNoteIndex]=useState(-1),[noteTitle,setNoteTitle]=useState(''),[noteWords,setNoteWords]=useState(''),[video,setVideo]=useState<File|null>(null);
useEffect(()=>{
  if(profile?.prioritySong&&songs.length&&studioStorage.getItem(songKey)===null){
    studioStorage.setItem(songKey,JSON.stringify(songs));
  }
},[]);
const [deleteIndex,setDeleteIndex]=useState<number|null>(null);
const [editIndex,setEditIndex]=useState<number|null>(null);
const [syncStatus,setSyncStatus]=useState('');
useEffect(()=>{
  const listener=(event:Event)=>setSyncStatus((event as CustomEvent<string>).detail);
  window.addEventListener('foco-verao-save',listener);
  return()=>window.removeEventListener('foco-verao-save',listener);
},[]);
const [notices,setNotices]=useState<Notice[]>(()=>readList<Notice>(noticeKey)),[showNotices,setShowNotices]=useState(false);
const [onlineNotices,setOnlineNotices]=useState(0);
useEffect(()=>{
  if(!liveSchool)return;
  let stopped=false, revision='';
  async function update(){
    if(document.hidden)return;
    try{
      const result=await fetch('/verao/api/avisos?versao='+encodeURIComponent(revision));
      if(!result.ok||stopped)return;
      const data=await result.json();
      if(!stopped){revision=data.revision;setOnlineNotices(data.unread);}
    }catch{}
  }
  void update();
  document.addEventListener('visibilitychange',update);
  const timer=window.setInterval(update,120_000);
  return()=>{stopped=true;clearInterval(timer);document.removeEventListener('visibilitychange',update);};
},[]);
const unread=liveSchool?onlineNotices:notices.filter(notice=>!notice.read).length;
function openNotices(){if(liveSchool){pause();location.assign('/foco-verao/?painel=avisos');return}const next=readList<Notice>(noticeKey).map(n=>({...n,read:true}));try{studioStorage.setItem(noticeKey,JSON.stringify(next))}catch{}setNotices(next);setShowNotices(true);}
const [videoUrl,setVideoUrl]=useState(''),[videoNote,setVideoNote]=useState(''),[shareStatus,setShareStatus]=useState(''),[sharing,setSharing]=useState(false);
const recordInput=useRef<HTMLInputElement>(null),fileInput=useRef<HTMLInputElement>(null);
useEffect(()=>{if(!video){setVideoUrl('');return;}const url=URL.createObjectURL(video);setVideoUrl(url);return()=>URL.revokeObjectURL(url)},[video]);
function chooseVideo(file:File|null){if(!file)return;if(file.type&&!file.type.startsWith('video/')){setError('Selecione um arquivo de vídeo.');return;}setVideo(file);setShareStatus('');setError('');}
const dataRef=useRef(data);const live=useRef(0),session=useRef(0),timer=useRef(0),last=useRef(0); const [demo,setDemo]=useState<HTMLAudioElement|null>(null);
function persist(p:Partial<Data>){const n={...dataRef.current,...p};dataRef.current=n;setData(n);try{studioStorage.setItem(key,JSON.stringify(n));studioStorage.setItem(scoped('fv-voice-time:'+n.date),String(n.ms))}catch{setError('Não foi possível salvar o progresso neste navegador.')}}
function pause() {
  if (live.current) {
    const ms = Math.max(0, performance.now() - live.current);
    live.current = 0;
    last.current += ms;
    session.current += ms;
    const saved: Partial<Data> = { ms: dataRef.current.ms + ms };
    if (screen === 'body') {
      saved.bodyTimes = { ...dataRef.current.bodyTimes, [body]: last.current };
    }
    persist(saved);
    if (screen === 'song' && profile && songs[songIndex]?.title) {
      const activityKey = scoped('fv-voice-studied:' + dataRef.current.date);
      const studied = readList<string>(activityKey);
      const title = songs[songIndex].title;
      if (!studied.includes(title)) studioStorage.setItem(activityKey, JSON.stringify([...studied, title].slice(-24)));
    }
  }
  clearInterval(timer.current);
  setRunning(false);
  setElapsed(last.current);
}
function start(){if(live.current)return;live.current=performance.now();setRunning(true);}
useEffect(()=>{if(!running)return;timer.current=window.setInterval(()=>{if(!live.current)return;const now=performance.now();const delta=Math.max(0,now-live.current);setElapsed(last.current+delta)},100);return()=>clearInterval(timer.current)},[running]);
useEffect(() => {
  const suspend = () => { pause(); demo?.pause(); };
  const hide = () => { if (document.hidden) suspend(); };
  document.addEventListener('visibilitychange', hide);
  window.addEventListener('pagehide', suspend);
  return () => {
    document.removeEventListener('visibilitychange', hide);
    window.removeEventListener('pagehide', suspend);
  };
}, [demo, screen, body]);
function reset(){pause();last.current=0;setElapsed(0);demo?.pause();}
function go(s:string){if(!allowedScreen(s))return;if(sharedGroup&&['practice-intro','repertoire','song','composition'].includes(s))s='choose-person';if(personalGroup&&s==='home'){reset();returnToSharedVoice('choose-person');return}reset();setStage(false);setStageDone(false);setScreen(s);if(s!=='home'&&s!=='summary')persist({resume:s});window.scrollTo(0,0)}
function completeSession() {
  go('summary');
  if(session.current>0){addNotice('Prática vocal registrada','Você praticou '+fmt(session.current)+' nesta jornada. Confira seu progresso no painel.');setNotices(readList<Notice>(noticeKey));}
  persist({resume:'body-intro',bodyIndex:0,breathIndex:0,vocalIndex:0});
}
function enterBody(i:number) {
  go('body');
  setBody(i);
  persist({bodyIndex:i});
  last.current = dataRef.current.bodyTimes?.[i] ?? 0;
  setElapsed(last.current);
}
function finishBody(){
  pause();
  if(last.current > 0){
    const steps=[...new Set([...dataRef.current.bodySteps,body])];
    persist({bodySteps:steps,body:steps.length===BODY.length});
  }
  if(body<BODY.length-1)enterBody(body+1);else advance('body');
}
function finishBreath(){const practiced=last.current+(live.current?performance.now()-live.current:0)>0;pause();if(practiced)persist({breath:[...new Set([...dataRef.current.breath,breath])]});if(breath<BREATH.length-1)enterBreath(breath+1);else advance('breath')}
function enterBreath(i:number){if(!enabled('breath'))return;setBreath(i);persist({breathIndex:i});go('breath')}
function enterVocal(i:number){if(!enabled('vocals'))return;setVocal(i);persist({vocalIndex:i});go('vocal')}
const item=VOCALS[vocal];const preset=VOICE_PRESETS[data.preset as keyof typeof VOICE_PRESETS];
const gen=useMemo(()=>{if(!item||!preset)return null;const t=AQUECIMENTO_TEMPLATES.find(x=>x.key===item.templateKey);if(!t)return null;return generateExercise({...t,categorySlug:'aquecimento',params:t.spec} as any,preset.tessitura,0)},[item,preset]);
const startStage=()=>{if(!gen){setError('Escolha uma referência confortável antes de iniciar.');return}demo?.pause();setError('');setStage(true);setStageDone(false);};
const phase=(p:string)=>{if(p==='playing')start();else pause();};
const finishStage=(complete:boolean)=>{pause();if(complete)persist({vocal:[...new Set([...dataRef.current.vocal,item.slug])]});setStageDone(complete);setStage(false);};
function advance(after:string){
  if(after==='body'&&enabled('breath'))enterBreath(0);
  else if(after!=='vocals'&&enabled('vocals'))enterVocal(0);
  else if(enabled('songs'))go('practice-intro');
  else completeSession();
}
const nextVocal=()=>{if(vocal<VOCALS.length-1)enterVocal(vocal+1);else advance('vocals')};
function resume(){const dest=data.resume;if(!allowedScreen(dest)){if(enabled('body'))go('body-intro');else advance('body');return;}if(dest==='breath-list'||dest==='breath')enterBreath(breath);else if(dest==='vocal-list'||dest==='vocal')enterVocal(vocal);else if(dest==='body-intro')go('body-intro');else if(dest==='body')enterBody(Math.min(BODY.length-1,Math.max(0,data.bodyIndex||0)));else go(['practice-intro','repertoire','song','composition','choose-person'].includes(dest)?dest:'body-intro')}
function storeList<T>(k:string,v:T[],setter:(v:T[])=>void){try{studioStorage.setItem(k,JSON.stringify(v));setter(v);setError('');return true}catch{setError('Não foi possível salvar neste dispositivo.');return false}}
function selectSong(i:number){setSongIndex(i);persist({songIndex:i});setVideo(null);setVideoNote('');setShareStatus('');go('song')}
function removeSong(i:number){
 if(!songs[i]){setDeleteIndex(null);return;}
 const next=songs.filter((_,idx)=>idx!==i);
 if(!storeList(scoped('fv-voice-songs-v1'),next,setSongs))return;
 const current=dataRef.current.songIndex;
 const removedCurrent=i===current;
 const newIndex=removedCurrent?-1:(current>i?current-1:current);
 setSongIndex(newIndex);persist({songIndex:newIndex});
 setDeleteIndex(null);
 if(removedCurrent){setVideo(null);setVideoNote('');setShareStatus('');go('repertoire');}
}
function saveRecommended(song:Song){
  const existing=songs.findIndex(item=>item.title===song.title&&item.url===song.url);
  if(existing>=0){selectSong(existing);return;}
  if(songs.length>=50){setError('O repertório já tem 50 músicas.');return;}
  if(storeList(scoped('fv-voice-songs-v1'),[...songs,song],setSongs))selectSong(songs.length);
}
function editSong(i:number){
  setEditIndex(i);
  setSongTitle(songs[i].title);
  setSongUrl(songs[i].url);
  go('repertoire');
  requestAnimationFrame(()=>document.getElementById('song-title')?.focus());
}
function addSong(){const title=songTitle.trim(),url=songUrl.trim()?youtube(songUrl):'';if(!title){setError('Escreva o nome da música.');return}if(songUrl.trim()&&!url){setError('Use um link de vídeo válido do YouTube.');return}if(editIndex===null&&songs.length>=50){setError('O repertório já tem 50 músicas. Remova uma para adicionar outra.');return}
const next=songs.slice(), index=editIndex??next.length;
next[index]={title,url};
if(storeList(scoped('fv-voice-songs-v1'),next,setSongs)){setEditIndex(null);setSongTitle('');setSongUrl('');selectSong(index)}}
function saveNote(){if(!noteTitle.trim()||!noteWords.trim()){setError('Dê um título e escreva sua ideia.');return}const next=notes.slice();const n={title:noteTitle.trim(),words:noteWords};if(noteIndex<0)next.push(n);else next[noteIndex]=n;if(storeList(scoped('fvnotes'),next,setNotes)){setNoteIndex(-1);setNoteTitle('');setNoteWords('')}}
async function shareVideo(){if(!video||sharing)return;setError('');setSharing(true);try{if(liveSchool){await deliverPractice(video,'video',songs[songIndex]?.title||'Minha música',videoNote,n=>setShareStatus('Enviando vídeo… '+n+'%'));setShareStatus('Vídeo entregue ao professor!');addNotice('Vídeo entregue','Seu professor recebeu sua gravação.');setNotices(readList<Notice>(noticeKey));return}if(!navigator.canShare?.({files:[video]})){setError('O compartilhamento direto não está disponível neste navegador. Use Baixar vídeo para guardar e enviar pelo canal habitual.');return}await navigator.share({files:[video],title:'Minha prática vocal',text:studentName+' · '+(songs[songIndex]?.title||'Treino vocal')+(videoNote.trim()?' · '+videoNote.trim():'')});setShareStatus('Compartilhamento concluído pelo dispositivo. A entrega ao professor ainda não foi confirmada pela plataforma.');addNotice('Compartilhamento de vídeo', 'O dispositivo concluiu o compartilhamento de '+(songs[songIndex]?.title||'seu treino')+'. Confirme a entrega pelo canal escolhido.');setNotices(readList<Notice>(noticeKey))}catch(e){if((e as Error).name!=='AbortError')setError((e as Error).message||'Não foi possível compartilhar o vídeo. Tente novamente ou baixe o arquivo.')}finally{setSharing(false)}}
const selectedSong=songs[songIndex];
const movement=BODY[body];
const target=BREATH[breath]?.[1];const shown=data.ms+(live.current?Math.max(0,performance.now()-live.current):0);const pct=Math.min(100,shown/(goalMinutes*60_000)*100);
if(stage&&gen&&preset)return <div className="fv-stage"><PitchStage exercise={gen.exercise} criteria={gen.criteria} band={gen.band} tessitura={preset.tessitura} latencyMs={()=>0} onFrame={()=>{}} onAudioInfo={()=>{}} onRestart={()=>{}} onFinished={finishStage} onPhase={phase} onExit={()=>{pause();setStage(false)}} coach={item.coach} back={{href:'#',label:'Minha Voz'}}/><div className="fv-stage-note">Referência provisória · use fones · sem avaliação de tessitura</div></div>;
return <main className="fv"><style>{"\n.fv .practice-shell{max-width:900px;margin:18px auto}\n.fv .practice-form{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,.8fr);gap:24px;align-items:stretch}\n.fv .practice-form h1,.fv .practice-title h1{font-size:clamp(30px,4vw,46px);line-height:1.1}\n.fv .practice-form p{margin:12px 0 18px}\n.fv .practice-form input:not([type=file]),.fv textarea{display:block;width:100%;min-height:48px;border:1px solid #609688;border-radius:12px;padding:13px 14px;font:inherit;background:#082d2b;color:#f5fbf4;outline:none}\n.fv .practice-form input::placeholder,.fv textarea::placeholder{color:#9ab9ae}\n.fv .practice-form input:focus,.fv textarea:focus{border-color:#ffdb83;outline:2px solid #ffdb8366;outline-offset:2px}\n.fv .practice-art{position:relative;overflow:hidden;min-height:280px;border-radius:17px;border:1px solid #cfa95c88;display:flex;align-items:flex-end;background:linear-gradient(0deg,#051e20f5,transparent 85%),url('/foco-verao/minha-voz/hero.webp') center/cover;padding:20px}\n.fv .practice-art strong{display:block;font:700 25px Georgia,serif;color:#ffdb87}\n.fv .practice-art small{display:block;margin-top:6px}\n.fv .practice-path{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 auto 12px;max-width:900px;color:#b6d4c9;font-size:13px}\n.fv .practice-path span{padding:6px 10px;border-radius:30px;background:#16443e;border:1px solid #4f958066}\n.fv .practice-path .active{background:#f5cb76;color:#152b25;border-color:#ffe0a0;font-weight:800}\n.fv .practice-title{max-width:900px;margin:18px auto;display:grid;grid-template-columns:1.2fr .8fr;gap:22px;align-items:center}\n.fv .practice-title .practice-art{min-height:190px}\n.fv .practice-title a{color:#ffdb83}\n.fv .practice-quick{display:grid;grid-template-columns:1fr 1fr;gap:10px}\n.fv .practice-quick button{margin-top:0}\n.fv .practice-preview{margin:16px 0;display:grid;place-items:center;gap:8px;min-height:180px;border:1px dashed #64dfbf77;border-radius:16px;background:#082b2b;padding:20px;text-align:center}\n.fv .practice-preview .goldicon{font-size:40px}\n.fv .practice-shell .list{margin:0}\n.fv .song-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:stretch}\n.fv .song-row .song-open{display:flex;gap:12px;align-items:center;min-height:56px;background:#0c3531;border:1px solid #4f9580;color:#fff;border-radius:12px;padding:10px;text-align:left;font:inherit;cursor:pointer}\n.fv .song-open strong{flex:1;overflow-wrap:anywhere}\n.fv .danger-button{min-height:44px;border-radius:12px;background:#432e2d;border:1px solid #c17d74;color:#ffd6d0;padding:10px 14px;font:inherit;font-weight:700;cursor:pointer}\n.fv .danger-button:hover{background:#593332}\n.fv .delete-dialog{position:fixed;inset:0;z-index:20;display:grid;place-items:center;background:#031b1bcc;padding:18px}\n.fv .delete-dialog .panel{width:min(100%,440px);margin:0;box-shadow:0 20px 70px #000a}\n.fv .delete-dialog h2{margin:8px 0}\n.fv .delete-dialog .danger-button{width:100%;margin-top:12px}\n.fv .song-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px}\n.fv .song-actions .secondary{flex:1;min-width:150px;width:auto;margin-top:0}\n.fv .song-actions .danger-button{min-height:48px}\n@media(max-width:640px){.fv .practice-form,.fv .practice-title{grid-template-columns:1fr;gap:16px}.fv .practice-art{min-height:170px;order:-1;background-position:center 38%}.fv .practice-title .practice-art{min-height:140px}.fv .practice-quick{grid-template-columns:1fr}.fv .practice-path{font-size:11px;gap:4px}.fv .practice-path span{padding:5px 8px}}\n"}</style><header className="fv-header"><button className="back" aria-label="Voltar" onClick={()=>personalGroup?(screen==='song'?go('repertoire'):returnToSharedVoice('choose-person')):screen==='home'?location.assign('/foco-verao/'):go('home')}>‹</button><span className="brand">FOCO <b>VERÃO</b></span><span className="profile">{studentName} <small>Minha jornada</small></span><button className="back" style={{fontSize:18}} aria-label={"Avisos, "+unread+" não lidos"} onClick={openNotices}>♧{unread>0&&<sup style={{color:"#ffdb83",fontSize:10}}>{unread}</sup>}</button></header>
{error&&<p role="alert" className="notice">{error}</p>}{syncStatus&&<p role="status" className="notice">{syncStatus} <button className="secondary" onClick={flushStudio}>Tentar salvar</button></p>}
{screen==='home'?<><section className="hero"><div className="hero-photo" role="img" aria-label="Cantora jovem com fones e microfone"/><div className="hero-copy"><span className="eyebrow">♪ ESTÚDIO VOCAL</span><h1>Minha Voz</h1><h2>Olá, {studentName}! 👋</h2><p>Seu espaço para desenvolver, praticar e evoluir a sua voz.</p>{profile&&<p><strong>Minha missão: {profile.focus}</strong></p>}<button className="primary" onClick={()=>{session.current=0;resume()}}>▶ Começar / continuar jornada</button>{enabled('songs')&&<button className="secondary" onClick={()=>go('practice-intro')}>Ir direto ao meu treino →</button>}{profile&&<button className="secondary" onClick={()=>location.assign('/foco-verao/')}>Voltar ao meu estúdio</button>}</div><aside className="goal"><span>◎ Meta diária</span><div className="ring" style={{'--pct':`${pct}%`} as React.CSSProperties}><strong>{fmt(shown)}</strong><small> / {goalMinutes} min</small></div><small>No seu ritmo, sem pressão.</small></aside></section><section className="panel"><h2>Sua jornada vocal</h2><div className="steps">{[['1','Aquecimento corporal',data.body,'body'],['2','Respiração',data.breath.length===5,'breath'],['3','Aquecimento vocal',data.vocal.length===VOCALS.length,'vocal'],['4','Minha prática',false,'practice-intro']].filter(([, , , screen])=>allowedScreen(String(screen))).map(([n,label,done,s])=><button key={String(n)} className="step" onClick={()=>s==='body'?go('body-intro'):s==='breath'?enterBreath(0):s==='vocal'?enterVocal(0):go(String(s))}><i>{done?'✓':n}</i><span>{label}</span></button>)}</div></section><section className="cards">{enabled('body')&&<button onClick={()=>go('body-intro')}><img src="/foco-verao/minha-voz/body.webp" alt=""/><strong>Aquecimento corporal</strong><small>Relaxe e prepare o corpo</small></button>}{enabled('breath')&&<button onClick={()=>enterBreath(0)}><img src="/foco-verao/minha-voz/breath.webp" alt=""/><strong>Respiração</strong><small>Controle do ar no seu ritmo</small></button>}{enabled('vocals')&&<button onClick={()=>enterVocal(0)}><img src="/foco-verao/minha-voz/hero.webp" alt=""/><strong>Aquecimento vocal</strong><small>Vocalizes guiados com piano</small></button>}<button onClick={()=>go('summary')}><span className="goldicon">◉</span><strong>Meu progresso</strong><small>Tempo real de prática</small></button></section></>:null}
{screen==='body-intro'&&<section className="panel" style={{maxWidth:660,margin:'18px auto',textAlign:'center'}}><span className="eyebrow">ETAPA 1 · PREPARAÇÃO CORPORAL</span><h1>Aquecimento corporal</h1><p>Prepare o corpo antes de cantar. São oito movimentos guiados, um de cada vez, com demonstração visual.</p><p>Faça tudo com suavidade, respirando naturalmente. Pare se sentir dor, tontura ou desconforto.</p><button className="primary" onClick={()=>enterBody(0)}>Começar alongamentos →</button>{(data.bodyIndex>0||Boolean(data.bodyTimes?.[0]))&&!data.body&&<button className="secondary" onClick={()=>enterBody(Math.min(BODY.length-1,Math.max(0,data.bodyIndex||0)))}>Continuar de onde parei</button>}</section>}
{screen==='body'&&<section className="panel body-practice" aria-labelledby="body-title">
  <div className="body-progress">
    <span className="eyebrow" role="status">ALONGAMENTO {body+1} DE {BODY.length}</span>
    <small>{data.bodySteps.length}/{BODY.length} praticados</small>
  </div>
  <div className="body-progress-track" aria-hidden="true">
    {BODY.map((step,i)=><span key={step.image} className={i===body?'current':data.bodySteps.includes(i)?'practiced':undefined}/>)}
  </div>
  <div key={movement.image} className="body-movement">
    <div className="body-picture">
      <img src={BODY_ASSETS+movement.image} alt={movement.alt} onError={e=>{
        e.currentTarget.hidden=true;
        const message=e.currentTarget.nextElementSibling as HTMLElement|null;
        if(message)message.hidden=false;
      }}/>
      <p hidden>Não foi possível carregar a demonstração deste movimento.</p>
    </div>
    <h1 id="body-title">{movement.title}</h1>
    <p>{movement.guidance}</p>
  </div>
  <div className="body-timer">
    <div className="clock" role="timer" aria-label="Tempo de prática">{fmt(elapsed)}</div>
    <button className="primary" onClick={running?pause:start}>{running?'Ⅱ Pausar':'▶ '+(elapsed?'Retomar':'Iniciar movimento')}</button>
  </div>
  <div className="body-navigation">
    <button className="secondary" onClick={()=>body>0?enterBody(body-1):go('body-intro')}>{body>0?'← Anterior':'← Introdução'}</button>
    <button className="secondary" onClick={finishBody}>{body===BODY.length-1?(enabled('breath')?'Ir à respiração →':'Concluir movimento →'):'Próximo →'}</button>
  </div>
  {enabled('songs')&&<button className="secondary" onClick={()=>go('practice-intro')}>Ir direto ao meu treino →</button>}
</section>}
{screen==='breath'&&<><section className="panel exercise"><img className="scene" src="/foco-verao/minha-voz/breath.webp" alt="Cantora demonstrando saída de ar"/><div><span className="eyebrow">RESPIRAÇÃO · {breath+1} DE 5</span><h1>{BREATH[breath][0]}</h1><p>{BREATH[breath][2]}</p><p className="notice">Se faltar ar ou houver desconforto, interrompa. Não force.</p></div></section><section className="panel transport"><div className="ring large" style={{'--pct':`${target?Math.min(100,elapsed/(target*1000)*100):0}%`} as React.CSSProperties}><strong>{fmt(elapsed)}</strong><small>{target?`Referência: ${target} s`:'Duração livre'}</small></div>{target&&elapsed>=target*1000&&<p role="status">Referência alcançada. Pode concluir agora.</p>}<button className="primary" onClick={running?pause:start}>{running?'Ⅱ Pausar':'▶ '+(elapsed?'Retomar':'Iniciar')}</button><button className="secondary" onClick={finishBreath}>Concluir / próximo →</button><button className="secondary" onClick={()=>breath>0?enterBreath(breath-1):enabled('body')?enterBody(BODY.length-1):go('home')}>Exercício anterior</button></section></>}
{(screen==='vocal-list'||screen==='vocal')&&<><section className="panel exercise"><img className="scene" src="/foco-verao/minha-voz/hero.webp" alt="Cantora usando microfone"/><div><span className="eyebrow">AQUECIMENTO VOCAL · {vocal+1} DE {VOCALS.length}</span><h1>{screen==='vocal'?(item.coach?.syllable+' · '+item.coach?.instruction):'Aquecimento vocal'}</h1><p>{screen==='vocal'?item.coach?.hint:'Vocalizes originais da Escola Foco em Canto, com piano e afinador que ouve a voz.'}</p><VocalizeGuidance/><label htmlFor="preset">Referência vocal provisória (não é diagnóstico)</label><select id="preset" value={data.preset} onChange={e=>persist({preset:e.target.value})}><option value="">Escolha uma região confortável</option>{Object.entries(VOICE_PRESETS).map(([id,p])=><option key={id} value={id}>{p.label} · {midiToBrazilianNoteName(p.tessitura.lowMidi)} a {midiToBrazilianNoteName(p.tessitura.highMidi)}</option>)}</select><small>Se ficar desconfortável, pare ou escolha outra referência. Use fones para o microfone não confundir o piano com sua voz.</small></div></section>{screen==='vocal-list'?<section className="panel list">{VOCALS.map((v,i)=><button key={v.slug} onClick={()=>enterVocal(i)}><i>{data.vocal.includes(v.slug)?'✓':v.coach?.syllable}</i><strong>{v.title}</strong><span>›</span></button>)}{enabled('songs')&&<button className="secondary" onClick={()=>go('practice-intro')}>Ir ao meu treino →</button>}</section>:<section className="panel transport">{item.intro&&<><label>Ouça a demonstração original</label><audio key={item.slug} ref={setDemo} controls preload="metadata" src={item.intro}/></>}{stageDone&&<p role="status">Exercício concluído. Seu tempo real foi registrado.</p>}<button className="primary" disabled={!gen} onClick={startStage}>▶ {stageDone?'Praticar novamente':'Iniciar player guiado'}</button><button className="secondary" onClick={nextVocal}>{vocal===VOCALS.length-1?(enabled('songs')?'Ir ao meu treino →':'Concluir vocalizes →'):'Próximo exercício →'}</button>{enabled('songs')&&<button className="secondary" onClick={()=>go('practice-intro')}>Ir direto ao meu treino</button>}<button className="secondary" onClick={()=>vocal>0?enterVocal(vocal-1):enabled('breath')?enterBreath(BREATH.length-1):go('home')}>Exercício anterior</button></section>}</>}
{screen==='choose-person'&&sharedGroup&&<section className="panel exercise"><img className="scene" src="/foco-verao/minha-voz/hero.webp" alt="Estúdio vocal"/><div><span className="eyebrow">MEU MOMENTO DE TREINO</span><h1>Quem vai cantar agora?</h1><p>Escolha sua música e veja as orientações do professor.</p>{group.map(p=><button key={p.id} className="primary" style={{display:'flex',alignItems:'center',gap:12,width:'100%',margin:'12px 0',minHeight:64,textAlign:'left'}} onClick={()=>location.assign('/foco-verao/minha-voz/?view=practice-intro&person='+encodeURIComponent(p.id))}><span style={{display:'grid',placeItems:'center',width:38,height:38,background:'#143d37',color:'#ffdb83',borderRadius:'50%'}}>{p.name[0].toUpperCase()}</span><span style={{flex:1}}>{p.name}</span><span aria-hidden="true">›</span></button>)}<button className="secondary" onClick={()=>go('home')}>Voltar aos exercícios</button></div></section>}
{screen==='practice-intro'&&<section className="panel exercise"><img className="scene" src="/foco-verao/minha-voz/hero.webp" alt="Estúdio vocal"/><div><span className="eyebrow">MEU MOMENTO DE TREINO</span><h1>{personalGroup?'Seu treino, '+studentName+'!':'Agora é o seu momento de treino!'}</h1>{personalGroup&&<p><strong>{profile?.focus}</strong></p>}<p>Escolha a música do seu treino. Depois de praticar, grave um vídeo ou escolha uma gravação, assista e compartilhe com seu professor.</p><button className="primary" onClick={()=>songs.length?selectSong(Math.min(songs.length-1,Math.max(0,songIndex))):go('repertoire')}>{songs.length?'Treinar minha música →':'Escolher minha música →'}</button>{songs.length>0&&<button className="secondary" onClick={()=>go('repertoire')}>Escolher outra música</button>}{!profile&&!groupId&&<button className="secondary" onClick={()=>go('composition')}>Minhas composições</button>}<button className="secondary" onClick={completeSession}>Concluir sessão</button>{personalGroup&&<button className="secondary" onClick={()=>{pause();returnToSharedVoice(group.length>1?'choose-person':'home')}}>{group.length>1?'Voltar à prática em dupla':'Voltar aos exercícios'}</button>}</div></section>}{screen==='practice-intro'&&personalGroup&&<><ArtistSuggestions/><DeliveryHistory/></>}
{screen==='repertoire'&&<><nav className="practice-path" aria-label="Etapas do treino"><span className="active">1 · Música</span><span>2 · Prática</span><span>3 · Gravação</span></nav><section className="panel practice-shell practice-form"><div><span className="eyebrow">MEU REPERTÓRIO</span><h1>Qual música vamos treinar?</h1><p>{studentName}, escolha uma música para praticar no seu ritmo. Depois, registre sua evolução em vídeo.</p><form onSubmit={e=>{e.preventDefault();addSong()}}><label htmlFor="song-title">Nome da música</label><input id="song-title" value={songTitle} maxLength={200} onChange={e=>setSongTitle(e.target.value)} placeholder="Nome e artista" required/><label htmlFor="song-url">Link do YouTube (opcional)</label><input id="song-url" type="url" inputMode="url" value={songUrl} onChange={e=>setSongUrl(e.target.value)} placeholder="https://youtube.com/..." /><button type="button" className="secondary" disabled={!songTitle.trim()} onClick={()=>window.open('https://www.youtube.com/results?search_query='+encodeURIComponent(songTitle),'_blank','noopener,noreferrer')}>Pesquisar no YouTube ↗</button><button type="submit" className="primary" disabled={!songTitle.trim()}>{editIndex===null?'Salvar e começar o treino →':'Salvar alterações'}</button>{editIndex!==null&&<button type="button" className="secondary" onClick={()=>{setEditIndex(null);setSongTitle('');setSongUrl('')}}>Cancelar edição</button>}</form></div><aside className="practice-art"><div><span className="eyebrow">SEU ESTÚDIO</span><strong>Cante. Pratique. Evolua.</strong><small>Escolha sua música e registre sua prática para o professor.</small></div></aside></section>{<ArtistSuggestions/>}{Boolean(profile?.repertoire?.length)&&<section className="panel list practice-shell"><h2>Repertório indicado pelo professor</h2>{profile?.repertoire?.map((song,i)=><button key={i} className="secondary" onClick={()=>saveRecommended(song)}>{song.title} · Treinar</button>)}</section>}{songs.length>0&&<section className="panel list practice-shell"><h2>Minhas músicas</h2>{songs.map((song,i)=><div className="song-row" key={i}><button className="song-open" onClick={()=>selectSong(i)}><i aria-hidden="true">♪</i><strong>{song.title}</strong><span>Treinar ›</span></button><button type="button" className="danger-button" aria-label={'Excluir '+song.title} onClick={()=>setDeleteIndex(i)}>Excluir</button></div>)}</section>}</>}
{screen==='song'&&<><nav className="practice-path" aria-label="Etapas do treino"><span>1 · Música</span><span className="active">2 · Prática</span><span>3 · Gravação</span></nav><section className="panel practice-title"><div><span className="eyebrow">TREINO PESSOAL</span><h1>{selectedSong?.title||'Minha música'}</h1><p>Pratique com calma, repita os trechos e respeite sua voz.</p>{selectedSong?.url&&<a href={selectedSong.url} target="_blank" rel="noopener noreferrer">Abrir referência no YouTube ↗</a>}<div className="song-actions"><button className="secondary" onClick={()=>go('repertoire')}>Escolher outra música</button>{selectedSong&&<button className="secondary" type="button" onClick={()=>editSong(songIndex)}>Editar música</button>}{selectedSong&&<button className="danger-button" type="button" onClick={()=>setDeleteIndex(songIndex)}>Excluir música</button>}</div></div><aside className="practice-art"><div><span className="eyebrow">MEU MOMENTO</span><strong>Um trecho de cada vez.</strong></div></aside></section><TeacherGuidance/><section className="panel transport"><div className="clock">{fmt(elapsed)}</div><button className="primary" onClick={running?pause:start}>{running?'Ⅱ Pausar':'▶ '+(elapsed?'Retomar':'Iniciar treino')}</button><button className="secondary" onClick={()=>{pause();document.getElementById('record-practice')?.scrollIntoView({behavior:'smooth',block:'start'})}}>Registrar minha prática em vídeo ↓</button></section>
{profile&&<AudioPractice key={songIndex} song={selectedSong?.title||'Minha música'}/>}
<section id="record-practice" className="panel" style={{maxWidth:640,margin:'18px auto',scrollMarginTop:16}}>
<span className="eyebrow">REGISTRO DA SUA EVOLUÇÃO</span><h2 style={{marginTop:8}}>Mostre sua prática ao professor</h2>
<p>Posicione o celular e grave sua execução. Você pode assistir e repetir quantas vezes quiser antes de enviar. Vídeos de até 160 MB.</p>
<input ref={recordInput} type="file" accept="video/*" capture="user" hidden onChange={e=>{chooseVideo(e.target.files?.[0]||null);e.target.value=''}}/>
<input ref={fileInput} type="file" accept="video/*" hidden onChange={e=>{chooseVideo(e.target.files?.[0]||null);e.target.value=''}}/>
{videoUrl&&video?<><video key={videoUrl} src={videoUrl} controls playsInline preload="metadata" style={{width:'100%',maxHeight:'55dvh',background:'#041b1a',borderRadius:16,border:'1px solid #cfa95c88'}}/><p><strong>Vídeo pronto para revisar</strong><br/><small>{video.name} · {(video.size/1048576).toFixed(1)} MB</small></p></>:<div className="practice-preview"><span className="goldicon" aria-hidden="true">◉</span><strong>Seu vídeo aparece aqui</strong><small>Você decide quando compartilhar.</small></div>}
<div className="practice-quick"><button className="primary" onClick={()=>{pause();recordInput.current?.click()}}>{video?'Gravar novamente':'Gravar com a câmera'}</button>
<button className="secondary" onClick={()=>{pause();fileInput.current?.click()}}>Escolher vídeo da galeria</button></div>
{video&&<><label htmlFor="video-note">O que você quer que o professor observe? (opcional)</label><textarea id="video-note" rows={3} value={videoNote} onChange={e=>setVideoNote(e.target.value)} placeholder="Ex.: tive dificuldade no refrão" style={{width:'100%',padding:12,borderRadius:12,background:'#082d2b',color:'white',border:'1px solid #8fc9b1',font:'inherit'}}/><button className="primary" disabled={sharing} onClick={shareVideo}>{sharing?'Enviando…':liveSchool?'Enviar vídeo ao professor':'Compartilhar com o professor'}</button>{videoUrl&&<a href={videoUrl} download={video.name||'minha-pratica.mp4'} style={{display:'block',textAlign:'center',color:'#ffdb83',padding:12}}>Baixar vídeo</a>}<button className="secondary" onClick={()=>{setVideo(null);setShareStatus('');setVideoNote('')}}>Remover vídeo</button></>}
{shareStatus&&<p role="status" className="notice">{shareStatus}</p>}
<small>Prévia de homologação: a câmera abre pelo recurso do dispositivo. O envio confirmado, histórico e feedback dependem da integração segura com o professor. A seleção atual não é salva ao fechar ou recarregar a página.</small>
<button className="secondary" onClick={completeSession}>Concluir sessão e ver progresso →</button></section>
{liveSchool?<DeliveryHistory/>:<section className="panel" style={{maxWidth:640,margin:'18px auto'}}><span className="eyebrow">ORIENTAÇÃO DO PROFESSOR</span><h2 style={{marginTop:8}}>Meu feedback</h2><p>O retorno do professor será exibido junto à gravação correspondente quando o serviço de entregas estiver conectado.</p><small>Sem avaliações disponíveis nesta prévia.</small></section>}</>}
{screen==='composition'&&<><section className="panel exercise"><div><span className="eyebrow">CADERNO CRIATIVO · {studentName.toUpperCase()}</span><h1>Minhas composições</h1><p>Escreva uma ideia, poema ou letra no seu ritmo. Seu caderno é o mesmo do dashboard neste navegador.</p><label htmlFor="note-title">Título</label><input id="note-title" value={noteTitle} onChange={e=>setNoteTitle(e.target.value)}/><label htmlFor="note-words">Minha ideia</label><textarea id="note-words" rows={6} value={noteWords} onChange={e=>setNoteWords(e.target.value)}/><button className="primary" onClick={saveNote}>Salvar ideia</button><button className="secondary" onClick={()=>{setNoteIndex(-1);setNoteTitle('');setNoteWords('')}}>Nova ideia</button><button className="secondary" onClick={()=>go('practice-intro')}>Voltar ao treino</button></div></section>{notes.length>0&&<section className="panel list"><h2>Minhas ideias salvas</h2>{notes.map((n,i)=><button key={i} onClick={()=>{setNoteIndex(i);setNoteTitle(n.title);setNoteWords(n.words)}}><strong>{n.title}</strong><span>›</span></button>)}</section>}</>}
{screen==='summary'&&<section className="panel summary"><span className="goldicon">★</span><h1>Minha prática</h1><p>Cada minuto conta. Continue no seu ritmo!</p><div className="ring large" style={{'--pct':`${pct}%`} as React.CSSProperties}><strong>{fmt(shown)}</strong><small>Hoje · meta de {goalMinutes} min</small></div><p>Tempo nesta jornada: {fmt(session.current)}</p><p>Aquecimento corporal: {data.body?'feito':'a praticar'}</p><p>Respiração: {data.breath.length} de 5</p><p>Vocalizes completos: {data.vocal.length} de {VOCALS.length}</p><button className="primary" onClick={()=>go('home')}>Voltar ao início</button>{enabled('songs')&&<button className="secondary" onClick={()=>go('practice-intro')}>Voltar ao meu treino e gravações</button>}{!personalGroup&&enabled('vocals')&&<button className="secondary" onClick={()=>enterVocal(0)}>Praticar novamente</button>}</section>}
{showNotices&&<div className="delete-dialog"><section className="panel" role="dialog" aria-modal="true" aria-label="Avisos" style={{maxHeight:'85dvh',overflow:'auto'}}><span className="eyebrow">MINHA JORNADA</span><h2>Avisos</h2>{notices.length?notices.map(n=><div key={n.id} style={{borderBottom:'1px solid #4f958066',padding:'12px 0'}}><strong>{n.title}</strong><p style={{margin:'4px 0'}}>{n.detail}</p><small>{new Date(n.at).toLocaleString('pt-BR')}</small></div>):<p>Você ainda não tem avisos neste dispositivo.</p>}<button className="primary" onClick={()=>setShowNotices(false)}>Fechar</button></section></div>}{deleteIndex!==null&&songs[deleteIndex]&&<div className="delete-dialog" onKeyDown={e=>{if(e.key==='Escape')setDeleteIndex(null)}}><section className="panel" role="alertdialog" aria-modal="true" aria-labelledby="delete-song-title" aria-describedby="delete-song-desc"><span className="eyebrow">MEU REPERTÓRIO</span><h2 id="delete-song-title">Excluir música?</h2><p id="delete-song-desc">Você vai remover “{songs[deleteIndex].title}” do seu repertório. Seu tempo de prática já registrado será mantido.{deleteIndex===songIndex&&video?' O vídeo ainda não enviado desta música também será descartado.':''}</p><button autoFocus className="secondary" onClick={()=>setDeleteIndex(null)}>Cancelar</button><button className="danger-button" onClick={()=>removeSong(deleteIndex)}>Sim, excluir música</button></section></div>}<footer>Foco Verão · Sua jornada musical</footer></main>}
function Root(){return <App/>}
createRoot(document.getElementById('root')!).render(<Root/>);
