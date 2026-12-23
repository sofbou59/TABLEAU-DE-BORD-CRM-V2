import {DatabaseSync} from 'node:sqlite'

const fields=['raisonSociale','forme','siegeSociale','cpSiege','villeSiege','codeApe','activite','rcs','capital','repCiv','repNom','repPrenom','repTel','repMail'] as const
let shared:DatabaseSync|undefined
let version=-1
// Seuls les champs d’identité sont partagés. Une mission reste locale à son espace.
export function identities(value:string,prior:string|undefined|null,read:boolean){
 const file=process.env.Q3_IDENTITIES
 if(!file)return value
 if(!shared){
  shared=new DatabaseSync(file)
  shared.exec('PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS entreprises(siren TEXT PRIMARY KEY, fiche TEXT NOT NULL)')
 }
 const db=shared
 const rev=Number(db.prepare('PRAGMA data_version').get()?.data_version)
 if(read&&rev===version)return value
 const rows=JSON.parse(value)
 if(!Array.isArray(rows))return value
 const old=new Map<number,any>((JSON.parse(prior||'[]')||[]).map((p:any)=>[p.id,p]))
 let changed=false
 db.exec(read?'BEGIN':'BEGIN IMMEDIATE')
 try{
  const get=db.prepare('SELECT fiche FROM entreprises WHERE siren=?')
  const put=db.prepare('INSERT OR REPLACE INTO entreprises VALUES(?,?)')
  for(const p of rows){
   const key=String(p.siren||'').replace(/\s/g,'')
   if(p.isTestClient||p.supprime||p.isSocieteACreer||!/^\d{9}$/.test(key))continue
   const raw=get.get(key)?.fiche
   if(!raw&&read)continue
   const card=JSON.parse(String(raw||'{}')), prev=old.get(p.id)
   for(const k of fields){
    if(!read&&p[k]!==undefined&&(!raw||!(k in card)||(prev&&prev.siren===p.siren&&p[k]!==prev[k])))card[k]=p[k]
    if(k in card&&card[k]!==p[k]){p[k]=card[k];changed=true}
   }
   if(!read&&raw!==JSON.stringify(card))put.run(key,JSON.stringify(card))
  }
  db.exec('COMMIT')
  if(read)version=rev
  return changed?JSON.stringify(rows):value
 }catch(err){db.exec('ROLLBACK');throw err}
}