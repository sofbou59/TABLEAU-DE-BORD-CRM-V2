import {useEffect,useState} from 'react'
import {ArrowUpRight,ArrowRight,ChevronLeft,ChevronRight,Inbox,PhoneCall,FileCheck2,Mail,CalendarDays,TicketCheck,BriefcaseBusiness,UsersRound,Search,Plus,ChevronDown,PanelLeftClose,PanelLeftOpen,LayoutDashboard,CalendarRange,FolderOpen,ScrollText,Timer,Settings2,LogOut,ShieldCheck,PenLine,MoveUpRight,ChartNoAxesCombined,X, 
} from 'lucide-react'
import type {ProspectClient} from '../types'
import type {Ticket} from '../utils/ticketsApi'
import type {MailQueueItem} from './MailQueuePanel'
import './workspace.css'

export type Page='dossier_client'|'today'|'prospects'|'prospects_suivi'|'appel_client'|'portefeuille'|'tickets'|'agenda'|'juridique'|'temps'|'emails'|'settings'|'recherche'|'controle'
export type Jump=(page:Page,id?:number,step?:number,ticket?:string)=>void
type EventRow={titre:string;debut:string;fin:string;journee:boolean;cal:string;uid:string}
export const dateKey=(d:Date)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
const fmt=(d:Date,options:Intl.DateTimeFormatOptions)=>d.toLocaleDateString('fr-FR',options)
const dateAt=(d:Date,n:number)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n,12)
const profileName=(p:ProspectClient)=>p.raisonSociale||[p.repPrenom,p.repNom].filter(Boolean).join(' ')||'Projet en création'
const stages=['Premier appel','Rendez-vous','Acceptation','Honoraires','Pièces','Signature']
const segments=['#4564d9','#8072d6','#b18ada','#e9a155','#38a6a4','#21836a']
export function Navigation({page,go,social,admin,profile,emailCount,tickets,change,logout,secure,neutral,formalities}:{
 page:string;go:Jump;social:boolean;admin:boolean;profile:{initiales:string;prenom:string;nom:string;roleLabel:string};emailCount:number;tickets:number;change?:()=>void;logout:()=>void;secure?:()=>void;neutral:()=>void;formalities:()=>void
}){
 const [mini,fold]=useState(false),[switching,toggle]=useState(false)
 const item=(key:Page,label:string,Icon:typeof Search,count=0)=><button key={key} type="button" className={'q-link '+(page===key||(key==='juridique'&&['controle','ago'].includes(page))||(key==='portefeuille'&&page==='dossier_client')?'on':'')} title={label} onClick={()=>go(key)}><Icon/><span>{label}</span>{count>0&&<b>{count}</b>}</button>
 return <aside className={'nav2 '+(mini?'slim':'')}><div className="navBrand"><img style={{maxWidth:'70%',height:42,objectFit:'contain'}} src={social?'/logo-social.png':'/logo-q3.png'} alt={social?'Q3 Social':'Q3 Expertise'}/><button title={mini?'Déplier le menu':'Réduire le menu'} onClick={()=>fold(!mini)}>{mini?<PanelLeftOpen/>:<PanelLeftClose/>}</button></div>
 <div className="navCab"><button disabled={!change} onClick={()=>toggle(!switching)} title={social?'Q3 Social':'Q3 Expertise'}><BriefcaseBusiness/><span>Q3 {social?'Social':'Expertise'}</span>{change&&<ChevronDown/>}</button>
 {switching&&<button className="altCab" onClick={()=>{toggle(false);change?.()}}><MoveUpRight/><span>Q3 {social?'Expertise':'Social'}</span></button>}</div>
 <nav><small>Mon espace</small>{item('today','Ma journée',LayoutDashboard)}{item('agenda','Agenda',CalendarRange)}{item('tickets','Tickets',TicketCheck,tickets)}{item('emails','Envois à relire',Mail,emailCount)}
 <small>Relation client</small>{item('recherche','Recherche',Search)}{item('prospects','Fiche prospect',PhoneCall)}{item('prospects_suivi','Suivi commercial',ChartNoAxesCombined)}{item('appel_client','Appels clients',UsersRound)}
 <small>Production</small>{item('portefeuille','Portefeuille',FolderOpen)}{item('juridique',social?'Contrats & avenants':'Juridique & contrôle',ScrollText)}{item('temps','Temps & facturation',Timer)}
 <button className="q-link" title="Rédaction neutre" onClick={neutral}><PenLine/><span>Rédaction</span></button>
 {!social&&<button className="q-link" title="Societe.com" onClick={formalities}><ArrowUpRight/><span>Formalités</span></button>}</nav>
 <footer>{admin&&item('settings','Paramètres',Settings2)}{secure&&<button className="q-link" title="Activer la double authentification" onClick={secure}><ShieldCheck/><span>Sécuriser mon accès</span></button>}
 <div className="q-account"><b>{profile.initiales}</b><span>{profile.prenom} {profile.nom}<small>{profile.roleLabel}</small></span><button aria-label="Déconnexion" title="Déconnexion" onClick={logout}><LogOut/></button></div></footer></aside>
}
function Skyline(){
 const houses=[[5,103,63],[61,82,57],[116,116,76],[195,95,52],[249,106,65],[314,77,59],[368,94,58],[433,106,57],[490,72,61],[550,97,68]]
 return <svg className="sky" viewBox="0 0 620 180" preserveAspectRatio="xMaxYMax meet" aria-hidden="true">
 <circle cx="430" cy="93" r="79" fill="#ffda96"/><circle cx="430" cy="93" r="89" fill="none" stroke="#fff" opacity=".34"/>
 <path d="M60 100Q210 32 374 85T625 20V180H60" fill="#ffffff" opacity=".1"/>
 <g fill="#e1edff" opacity=".8"><path d="M86 54h155l-45-4q-12-20-44-5l-20 1-10 5Z"/><path d="M444 49h153l-32-3q-17-20-40-7l-30 2-7 5Z"/></g>
 <g fill="none" stroke="#294176" strokeWidth="1.8" strokeLinecap="round"><path d="M224 27q6-1 10 5 3-6 10-7m8 17q5-2 8 3 3-5 8-5m236-20q5-1 8 4 3-5 9-6"/></g>
 <path fill="#172f62" opacity=".38" d="M0 180v-42h74v-19h63V96h10l10-25 9 25h10v33h88V74h15V60h4v14h9v44h96v-16h38v20h33V95h9l5-25 6 25h14v21h65v-12h71v76Z"/>
 <g fill="#153158" stroke="#a8d1e4" strokeWidth="1"><path d="M330 180l5-93h-5V76h4V57l8-5 5-13 5 13 8 5v19h4v11h-5l5 93Z"/><path d="M335 58l4-13-3-7 5-5v-6l6-15 6 15v6l5 5-3 7 4 13Zm12-46V1M332 76h31m-30 9h30m-25-47h18"/><circle cx="347" cy="69" r="6" fill="#ffda96"/><path d="M347 65v4l3 2" stroke="#122542"/><path d="M341 92v56m6-56v56m6-56v56"/></g>
 {houses.map(([x,y,w],i)=><g key={i} transform={'translate('+x+' '+y+')'}><path fill={['#305590','#16396b','#3968a4','#213e71'][i%4]} stroke="#a6cfe2" d={'M0 110V18h6V9h5V1h6v-8h'+(w-34)+'v8h6v8h5v9h6v92Z'}/><path d={'M1 22H'+(w-1)+'M2 50H'+(w-2)} stroke="#90bad8"/><circle cx={w/2} cy="9" r="4" fill="#f3d09d"/>{Array.from({length:9},(_,j)=><rect key={j} x={w*(j%3+1)/4-3} y={28+Math.floor(j/3)*26} width="6" height="13" rx="2" fill={(i+j)%3?'#8fb8d8':'#ffdd9e'}/>)}</g>)}
 <path d="M0 177Q120 139 288 165T620 157V180H0" fill="#122d54"/></svg>
}
type Props={prospects:ProspectClient[];tickets:Ticket[];mails:MailQueueItem[];step:(p:ProspectClient)=>number;go:Jump;firstName:string;newFile:()=>void;events:(du:string,au:string)=>Promise<{evenements:EventRow[];erreurs:unknown[]}>;today?:Date;demo?:boolean}
export function Day({prospects,tickets,mails,step,go,firstName,newFile,events,today=new Date(),demo}:Props){
 const [filter,set]=useState('Tout'),[offset,move]=useState(0),[evts,plan]=useState<EventRow[]>([]),[message,notify]=useState(''),[phase,choose]=useState(0),[query,search]=useState('')
 const date=dateAt(today,offset),key=dateKey(today),start=dateAt(date,-((date.getDay()+6)%7)),du=dateKey(start),au=dateKey(dateAt(start,6))
 useEffect(()=>{let active=true;plan([]);notify('Chargement…');events(du,au).then(r=>{if(active){plan(r.evenements||[]);notify(r.erreurs?.length?'Certains agendas sont indisponibles.':'')}}).catch(()=>{if(active)notify('Agenda indisponible. Vérifier la connexion.')});return()=>{active=false}},[du,au,events])
 const all=prospects.filter(p=>!p.supprime&&!p.isTestClient&&p.statut!=='ARCHIVE'&&p.statut!=='PERDU')
 const pipe=all.filter(p=>p.statut==='PROSPECT'&&!p.brouillon)
 const groups=stages.map((_,i)=>pipe.filter(p=>step(p)===i+1))
 const display=(p:ProspectClient)=>go(p.statut==='ACTIF'?'dossier_client':'prospects',p.id,step(p))
 const open=(p:ProspectClient)=>()=>display(p)
 const result=all.filter(p=>[profileName(p),p.siren,p.repTel,p.repNom,p.numClient,p.repMail].join(' ').toLowerCase().includes(query.trim().toLowerCase())).slice(0,6)
 const actions=[
 ...tickets.map(t=>({type:'Tickets',title:t.titre,sub:t.dossierNom||'Cabinet',due:t.echeance?.slice(0,10)||'',urgent:t.priorite==='urgente',action:()=>go('tickets',undefined,undefined,t.id),icon:TicketCheck})),
 ...pipe.filter(p=>p.urgent||(!p.expertContactedAt&&p.stage<3&&(p.synthesisSentAt||p.stage===2))).map(p=>({type:'Rappels',title:p.urgent?'Rappeler le prospect':'Confirmer le rendez-vous expert',sub:profileName(p),due:'',urgent:!!p.urgent,action:open(p),icon:PhoneCall})),
 ...mails.map(m=>({type:'E-mails',title:'Relire la relance de clôture',sub:all.find(p=>p.id===m.clientId)?.raisonSociale||'Dossier client',due:'',urgent:false,action:()=>go('emails'),icon:Mail})),
 ...pipe.filter(p=>!p.urgent&&step(p)>=3).map(p=>({type:'Missions',title:['','','Examiner l’acceptation','Chiffrer la mission','Vérifier les pièces','Vérifier la signature'][step(p)-1],sub:profileName(p),due:'',urgent:false,action:open(p),icon:FileCheck2}))
 ].sort((a,b)=>Number(b.urgent)-Number(a.urgent)||(a.due||'z').localeCompare(b.due||'z'))
 const filtered=actions.filter(a=>filter==='Tout'||a.type===filter)
 const dayEvents=(d:Date)=>evts.filter(e=>e.journee?e.debut.slice(0,10)<=dateKey(d)&&e.fin.slice(0,10)>dateKey(d):e.debut.slice(0,10)===dateKey(d)).sort((a,b)=>a.debut.localeCompare(b.debut))
 const agenda=dayEvents(date),urgent=actions.filter(a=>a.urgent||a.due&&a.due<key).length
 return <div className="day2">
 <header><div className="find2"><Search/><input placeholder="Rechercher un client, un SIREN, un téléphone…" value={query} onChange={e=>search(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')search('');if(e.key==='Enter'&&result[0])display(result[0])}}/>{query?<button aria-label="Effacer" onClick={()=>search('')}><X/></button>:<button onClick={()=>go('recherche')}>Recherche avancée <ArrowUpRight/></button>}
 {query.trim()&&<div className="drop2">{result.map(p=><button key={p.id} onClick={open(p)}>{profileName(p)} <span>{p.siren||p.repTel}</span></button>)}{!result.length&&<p>Aucun dossier trouvé</p>}</div>}</div><button className="primary2" onClick={newFile}><Plus/>Nouveau prospect</button></header>
 <section className="hero2"><Skyline/><div><small>{demo?'DÉMONSTRATION   /   ':''}{fmt(today,{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</small><h1>Bonjour{firstName?', '+firstName:''}</h1>
 <p>{urgent?<><b>{urgent} priorité{urgent>1?'s':''}</b> à traiter · </>:'Aucune urgence · '}{dayEvents(today).length} rendez-vous aujourd’hui</p></div></section>
 <div className="split2"><section className="sheet2 queue2"><div className="heading2"><h2>À traiter <sup>{actions.length}</sup></h2><button onClick={()=>go('tickets')}>Mes tickets <ArrowUpRight/></button></div>
 <div className="filters2">{['Tout','Tickets','Rappels','E-mails','Missions'].map(x=><button className={filter===x?'picked':''} key={x} onClick={()=>set(x)}>{x}</button>)}</div>
 <div className="rows2">{filtered.map(({title,sub,type,due,urgent,icon:Icon,action},i)=><button key={i} onClick={action}><i data-type={type}><Icon/></i><span><b>{title}</b><small>{sub}</small></span>
 <em className={urgent||due&&due<key?'red2':due===key?'gold2':''}>{due&&due<key?'En retard':urgent?'Urgent':due===key?'Aujourd’hui':due?due.slice(5).split('-').reverse().join('/') :type==='E-mails'?'À relire':type==='Rappels'?'À rappeler':'À suivre'}</em><ArrowUpRight/></button>)}
 {!filtered.length&&<div className="empty2"><Inbox/><b>{filter==='Tout'?'Aucune action en attente':'Rien à traiter dans cette catégorie'}</b><button onClick={()=>filter==='Tout'?go('portefeuille'):set('Tout')}>{filter==='Tout'?'Voir le portefeuille':'Toutes les actions'} <ArrowRight/></button></div>}</div>
 </section>
 <section className="sheet2 diary2"><div className="heading2"><h2>Agenda</h2><button onClick={()=>go('agenda')}>Ouvrir <ArrowUpRight/></button></div>
 <div className="month2"><button aria-label="Semaine précédente" onClick={()=>move(offset-7)}><ChevronLeft/></button><button title="Revenir à aujourd’hui" onClick={()=>move(0)}>{fmt(date,{month:'long',year:'numeric'})}</button><button aria-label="Semaine suivante" onClick={()=>move(offset+7)}><ChevronRight/></button></div>
 <div className="days2">{Array.from({length:7},(_,i)=>{const d=dateAt(start,i);return <button key={i} aria-pressed={dateKey(date)===dateKey(d)} onClick={()=>move(offset+i-(date.getDay()+6)%7)}><small>{['Lu','Ma','Me','Je','Ve','Sa','Di'][i]}</small><b>{d.getDate()}</b><i className={dayEvents(d).length?'dot':''}/></button>})}</div>
 <div className="meet2">{agenda.map((e,i)=><button key={i} onClick={()=>go('agenda')}><time>{e.journee?'Jour':e.debut.slice(11,16)}</time><span style={{borderColor:segments[i%6]}}><b>{e.titre}</b><small>{e.journee?'Toute la journée':e.debut.slice(11,16)+' – '+e.fin.slice(11,16)}</small></span></button>)}
 {message&&<p>{message}</p>}{!agenda.length&&!message&&<div className="empty2"><CalendarDays/>Pas de rendez-vous ce jour</div>}</div></section></div>
 <section className="sheet2 flow2"><div className="heading2"><h2>Parcours des prospects <sup>{pipe.length}</sup></h2><button onClick={()=>go('prospects_suivi')}>Suivi commercial <ArrowUpRight/></button></div>
 <div className="flowGrid">{stages.map((stage,i)=><button key={stage} onClick={()=>choose(phase===i+1?0:i+1)} aria-pressed={phase===i+1}><i style={{background:segments[i]}}/><b>{groups[i].length}</b><span>{stage}</span></button>)}</div>
 {phase>0&&<div className="phase2">{groups[phase-1].map(p=><button onClick={open(p)} key={p.id}>{profileName(p)} <ArrowRight/></button>)}{!groups[phase-1].length&&<p>Aucun prospect à cette étape.</p>}</div>}</section>
 </div>
}
