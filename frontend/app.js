let entity='E',page='Accueil',data,current
const $=id=>document.getElementById(id),esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const unit=()=>entity==='E'?'Q3 Expertise':'Q3 Social'
const button=(title,act,key='',cls='')=>`<button type="button" class="${cls}" data-act="${act}" data-key="${key}">${esc(title)}</button>`
const input=(title,name,value='',type='text',attrs='required')=>`<label>${title}<input type="${type}" name="${name}" value="${esc(value)}" ${attrs}></label>`
function select(title,name,options,value='',required=true){
 return '<label>'+title+'<select name="'+name+'" '+(required?'required':'')+'>'+options.map(x=>{
 const [k,v]=Array.isArray(x)?x:[x,x];return '<option value="'+esc(k)+'" '+(k==value?'selected':'')+'>'+esc(v)+'</option>'}).join('')+'</select></label>'
}
const form=(action,fields,title='Enregistrer')=>'<form data-action="'+action+'">'+fields+'<button class="primary wide">'+title+'</button></form>'
const table=(cols,rows,empty)=>rows.length?'<table><thead><tr>'+cols.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table>':'<p class="empty">'+empty+'</p>'
const section=(title,html)=>'<section><h2>'+title+'</h2>'+html+'</section>'
const nameOf=id=>esc(data.clients.find(c=>c.id==id)?.name)
const staffName=id=>esc(data.staff.find(s=>s.id==id)?.name||'À affecter')
const date=d=>d.split('-').reverse().join('/')
const today=()=>new Date().toLocaleDateString('sv-SE')
const menu=['Accueil','Dossiers','Échéances','Prestations','Équipe','Assistant']
function identity(c={}){
 return input('Raison sociale','name',c.name)+input('SIREN','siren',c.siren,'text','required pattern="[0-9]{9}" maxlength="9"')+input('E-mail commun','email',c.email,'email','')
}
function show(title,html){
 document.body.append($('error'))
 $('modal').innerHTML='<div class="row"><h2>'+title+'</h2>'+button('Fermer','close')+'</div><br>'+html
 $('modal').showModal()
}
function render(){
 document.body.className=entity==='S'?'social':''
 $('nav').innerHTML='<img src="/logo-q3.png" alt="Q3 Expertise"><small>MON CABINET</small>'+menu.map(t=>button(t,'page',t,t===page?'active':'')).join('')+'<small>ADMINISTRATEUR</small><p>Version locale · Test</p>'
 $('head').innerHTML='<div>'+['E','S'].map(e=>button(e==='E'?'Q3 Expertise':'Q3 Social','entity',e,e===entity?'active':'')).join(' ')+'</div>'+button('＋ Nouveau dossier','new','','primary')
 const cases=data.cases, tasks=data.tasks.sort((a,b)=>a.due.localeCompare(b.due)),open=tasks.filter(t=>!t.done)
 const taskList=ts=>table(['Échéance','Dossier','Type','Action',''],ts.map(t=>['<b class="'+(!t.done&&t.due<today()?'late':'')+'">'+date(t.due)+'</b>',button(data.clients.find(c=>c.id===t.client).name,'open',t.client),esc(t.kind),esc(t.title),button(t.done?'Rouvrir':'Terminer','done',t.id)]),'Aucune action à afficher.')
 const list=cs=>table(['Société','SIREN','Étape','Lettre','Titulaire'],cs.map(c=>{let x=data.clients.find(x=>x.id===c.client);return [button(x.name,'open',x.id),x.siren,'<span class="tag">'+esc(c.stage)+'</span>',esc(c.letter),staffName(c.owner)]}),'Aucun dossier dans cette sélection.')
 let html='<h1>'+esc(page)+'</h1>'
 if(page==='Accueil'){
 html='<h1>Suivi du cabinet</h1><div class="grid stats">'+[['Clients actifs',cases.filter(c=>c.stage==='Client').length],['Lettres à signer',cases.filter(c=>c.letter==='Envoyée'&&c.stage!=='Clos').length],['Actions en retard',open.filter(t=>t.due<today()).length]].map(([t,n])=>'<section>'+t+'<strong>'+n+'</strong></section>').join('')+'</div>'+section('Prochaines actions',taskList(open.slice(0,5)))+section('Dossiers sans prochaine action',list(cases.filter(c=>c.stage!=='Clos'&&!open.some(t=>t.client===c.client))))
 }
 if(page==='Dossiers')html+=section('Portefeuille · '+unit(),'<input id="filter" placeholder="Société ou SIREN" aria-label="Rechercher"><div id="results">'+list(cases)+'</div>')
 if(page==='Échéances')html+=section('À traiter',taskList(open))+section('Terminées',taskList(tasks.filter(t=>t.done)))
 if(page==='Équipe')html+='<div class="grid">'+section('Créer un poste',form('role',input('Intitulé','name'))+'<p>'+data.roles.map(r=>esc(r.name)).join(' · ')+'</p>')+section('Ajouter un collaborateur',data.roles.length?form('staff',input('Nom complet','name')+input('E-mail professionnel','email','','email')+select('Poste','role',data.roles.map(r=>[r.id,r.name]))):'<p>Crée un poste pour commencer.</p>')+'</div>'+section(unit(),table(['Nom','E-mail','Poste'],data.staff.map(s=>[esc(s.name),esc(s.email),esc(data.roles.find(r=>r.id===s.role).name)]),'Aucun collaborateur.'))
 if(page==='Fiche'){
 const x=data.clients.find(x=>x.id==current),c=cases.find(c=>c.client==current),people=[['','Non affecté'],...data.staff.map(s=>[s.id,s.name])]
 html='<p>'+button('‹ Dossiers','page','Dossiers')+'</p><div class="row"><h1>'+esc(x.name)+'</h1>'+button('Modifier la fiche commune','edit')+'</div><p>SIREN '+x.siren+' · '+esc(x.email)+'</p><div class="grid">'+section('Mission · '+unit(),form('case',select('Étape','stage',['Prospect','Proposition','Signature','Client','Clos'],c.stage)+select('Lettre de mission','letter',['À préparer','Préparée','Envoyée','Signée'],c.letter)+input('Honoraires annuels HT (€)','fees',c.fees==null?'':c.fees/100,'number','min="0" step="0.01"')+input('Début de facturation','start',c.start,'date','')+input('Référence client Pennylane','pl',c.pl,'text','')+select('Titulaire','owner',people,c.owner,false)+select('Suppléant','backup',people,c.backup,false)+'<input type="hidden" name="version" value="'+c.version+'">'))+section('Prochaine action',form('task',select('Type','kind',['Relance','Pièce manquante','Signature','Obligation','Ticket','Facturation',...(entity==='S'?['Paie']:['Clôture','AGO','Dépôt des comptes','Création','Modification','Dissolution'])])+input('Échéance','due',today(),'date')+input('Objet','title'),'Ajouter')+'<p>Les actions restent propres à '+unit()+'. Aucun envoi automatique.</p>')+'</div>'+section('Suivi du dossier',taskList(tasks.filter(t=>t.client==current)))
 }
 if(page==='Prestations')html+=section('Catalogue · '+unit(),button('Ajouter une prestation','product')+table(['Code','Libellé','Prix HT',''],data.products.map(p=>[p.code,esc(p.label),p.price===null?'À renseigner':money(p.price),button('Modifier','product',p.code)]),'Catalogue vide'))
 if(page==='Assistant')html+=section('Rédaction gratuite','<p>Choisis un modèle et copie uniquement la consigne générique. Complète les champs confidentiels après rédaction, hors du service IA.</p><iframe title="Modèles isolés" sandbox="" referrerpolicy="no-referrer" src="/redaction" style="width:100%;height:315px;border:0"></iframe><p><a target="_blank" rel="noopener noreferrer" href="https://chatgpt.com/">Ouvrir ChatGPT</a> · <a target="_blank" rel="noopener noreferrer" href="https://claude.ai/">Ouvrir Claude</a></p><small>API et MCP non connectés · Aucun transfert automatique</small>')
 if(page==='Fiche'){
 const r=data.reviews.find(r=>r.client===current)
 html=html.replace('<div class="grid">','<section>'+button('Acceptation · '+(r?.decision||'À faire'),'review')+' '+button('Proposition et facturation','quote')+(entity==='E'?' · <a target="_blank" rel="noopener noreferrer" href="https://www.societe.com/solutions/formalites">Formalités Societe.com ↗</a>':'')+'</section><div class="grid">')
 }
 if(page==='Prestations'&&entity==='S')html+=section('Volumes de paie','<p>Colle les données agrégées au format Q3, une ligne par dossier, mois et prestation. Aucun nom de salarié. En cas d’erreur, rien n’est ajouté.</p>'+form('batch','<textarea class="wide" rows="5" name="csv" required>siren;mois;code;quantite\n</textarea>','Ajouter aux préparations locales')+table(['Dossier','Mois','Prestation','Quantité','HT'],data.lines.filter(l=>l.period!=='Devis').map(l=>[button(data.clients.find(c=>c.id===l.client).name,'open',l.client),l.period,esc(l.label),l.qty,money(l.qty*l.price)]),'Aucun volume saisi.'))
 $('view').innerHTML=html
 if($('filter'))$('filter').oninput=ev=>{$('results').innerHTML=list(cases.filter(c=>(nameOf(c.client)+' '+data.clients.find(x=>x.id===c.client).siren).toLowerCase().includes(ev.target.value.toLowerCase())))}
}
let busy=false
async function sync(body,target=entity){
 if(busy)return
 busy=true
 $('error').textContent=''
 try{
 const r=await fetch('/api/'+target,{method:body?'POST':'GET',headers:{'X-Q3':'admin'},body:body ? JSON.stringify(body) : undefined})
 if(!r.ok)throw Error(await r.text())
 data=await r.json()
 if(target!==entity){page='Accueil';current=null;entity=target}
 if(['link','create'].includes(body?.action)){current=data.id;page='Fiche'}
 document.body.append($('error'));$('modal').close();render()
 }catch(err){
 const box=$('error');($('modal').open?$('modal'):$('head')).append(box);box.textContent=err.message}
 finally{busy=false}
}
document.addEventListener('click',ev=>{
 const a=ev.target.dataset.act,k=ev.target.dataset.key
 if(!a||busy)return
 $('error').textContent=''
 document.body.append($('error'))
 if(a==='entity')return sync(null,k)


 if(a==='product'){
 const p=data.products.find(p=>p.code===k)
 show('Prestation · '+unit(),form('product',input('Code','code',k,'text',k?'readonly':'required')+input('Libellé','label',p?.label)+input('Prix unitaire HT','price',p?.price==null?'':p.price/100,'number','min="0" step="0.01" required')+(k?'<input type="hidden" name="edit" value="1">':'')))
 }
 if(a==='review')review()
 if(a==='quote')quote()
 if(a==='remove'){
 const l=data.lines[+k]
 sync({action:'removeLine',client:current,code:l.code,period:l.period})
 }
 if(a==='close')return $('modal').close()
 if(a==='done')return sync({action:'done',id:k})
 if(a==='page'){page=k;current=null;render()}
 if(a==='open'){page='Fiche';current=+k;render()}
 if(a==='edit')show('Identité commune aux deux entités',form('identity',identity(data.clients.find(c=>c.id==current))))
 if(a==='new'){
 const other=data.clients.filter(x=>!data.cases.some(c=>c.client===x.id))
 show('Nouveau dossier · '+unit(),(other.length?form('link',select('Fiche existante','client',other.map(x=>[x.id,x.name+' · '+x.siren])),'Rattacher à '+unit())+'<hr>':'')+form('create',identity()+'<label><input type="checkbox" name="both"> Ouvrir dans les deux entités</label>','Créer le dossier'))
 }
})
document.addEventListener('submit',ev=>{ev.preventDefault();sync({client:current,...Object.fromEntries(new FormData(ev.target)),action:ev.target.dataset.action})})
const money=n=>(n/100).toLocaleString('fr-FR',{style:'currency',currency:'EUR'})
function review(){
 const history=data.reviews.filter(r=>r.client===current),r=history[0],answers=JSON.parse(r?.answers||'{}')
 const fields=data.questions.map(q=>'<div class="wide" id="q_'+q.id+'">'+select(esc(q.label),q.id,[['','À vérifier'],...(q.risk?[['E','Élevé'],['M','Moyen'],['F','Faible']]:[['oui','Oui'],['non','Non']])],answers[q.id],false)+'</div>').join('')
 show('Rendez-vous · '+unit(),form('review',fields+'<div class="wide"><h3>Bénéficiaires effectifs</h3><a target="_blank" rel="noopener noreferrer" href="https://www.experts-comptables.fr/mon-espace">Mon espace de l’Ordre ↗</a><p>Consultation manuelle avec un accès habilité. Conserver le document dans la GED.</p></div>'+select('Résultat','rbe',['À consulter','Déclaration obtenue','Absence de déclaration','À vérifier'],r?.rbe)+select('Accès déclaré','accessType',['Expert-comptable','Délégataire'],r?.accessType)+input('Consulté par','operator',r?.operator,'text','')+input('Date de consultation','checkedOn',r?.checkedOn,'date','max="'+today()+'"')+input('Référence du justificatif RBE','proof',r?.proof,'text','')+input('Responsable de la décision','reviewer',r?.reviewer)+input('Motivation','note',r?.note,'text','')+select('Décision','decision',['En cours','Acceptée','Refusée'],r?.decision),'Enregistrer la revue')+history.map(x=>'<details><summary>'+esc(x.created)+' UTC · '+esc(x.decision)+' · '+esc(x.reviewer)+'</summary><p>'+esc(x.note)+' · '+[x.rbe,x.accessType,x.operator,x.checkedOn,x.proof].filter(Boolean).map(esc).join(' · ')+'</p>'+data.questions.map(q=>esc(q.label)+' — '+esc(JSON.parse(x.answers)[q.id]||'—')).join('<br>')+'</details>').join(''))
 const field=document.querySelector('[name=confrere_deja]')
 field.onchange=()=>{for(const id of ['lettre','opposition'])$('q_confrere_'+id).hidden=field.value!=='oui'}
 field.onchange()
}
function quote(){
 const products=data.products.filter(p=>p.price!==null),lines=data.lines.filter(l=>l.client===current)
 const body=products.length?form('line',select('Prestation','code',products.map(p=>[p.code,p.label+' · '+money(p.price)]))+input('Quantité','qty',1,'number','min="1" required')+input('Devis ou mois AAAA-MM','period','Devis','text','required pattern="Devis|[0-9]{4}-[0-9]{2}"'),'Ajouter la ligne'):'<p>Renseigne un prix dans Prestations.</p>'
 show(unit()+' · '+data.clients.find(x=>x.id===current).name.replaceAll('&','&amp;').replaceAll('<','&lt;'),'<p>Préparation locale uniquement. Une ligne par code et par période. Les prix sont figés à l’ajout.</p>'+body+[...new Set(lines.map(l=>l.period))].map(period=>{
 const group=lines.filter(l=>l.period===period)
 return '<h3>'+esc(period)+' · '+money(group.reduce((sum,l)=>sum+l.price*l.qty,0))+' HT</h3>'+table(['Libellé','Qté','Total HT',''],group.map(l=>[esc(l.label),l.qty,money(l.price*l.qty),button('Retirer','remove',data.lines.indexOf(l))]))
 }).join(''))
}
sync()

