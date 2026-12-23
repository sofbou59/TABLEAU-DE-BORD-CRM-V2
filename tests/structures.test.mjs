import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
test('Deux dossiers, une identité, honoraires et actes indépendants',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'crm-v2-'))
 const children=[]
 t.after(async()=>{for(const child of children){if(child.exitCode===null){const done=once(child,'exit');child.kill();await done}}rmSync(dir,{recursive:true,force:true})})
 async function start(structure,port){
 const base='http://127.0.0.1:'+port
 children.push(spawn(process.execPath,['dist-server/index.mjs'],{stdio:'ignore',env:{...process.env,PORT:String(port),DATA_DIR:join(dir,structure),Q3_IDENTITIES:join(dir,'common.sqlite'),STRUCTURE:structure,COOKIE_SECURE:'0',NODE_ENV:'production',SETUP_TOKEN:'test-only'}}))
 for(let i=0;i<80;i++){if(await fetch(base+'/healthz').then(r=>r.ok,()=>false))break;await new Promise(r=>setTimeout(r,100))}
 let cookie=''
 const send=(path,body,method=body?'POST':'GET')=>fetch(base+'/api/'+path,{method,headers:{cookie,'X-Q3-Request':'1','Content-Type':'application/json'},body:JSON.stringify(body)})
 const r=await send('setup',{code:'test-only',login:'admin@example.org',password:'Admin1234Secure'})
 assert.equal(r.status,200)
 cookie=r.headers.get('set-cookie').split(';')[0]
 return {send,write:async data=>assert.equal((await send('store/q3_prospects_crm_v8',{value:JSON.stringify([data])},'PUT')).status,200),read:async()=>JSON.parse((await (await send('store')).json()).entries.q3_prospects_crm_v8.value)[0]}
 }
 const a=await start('compta',3592),b=await start('social',3593)
 const row={siren:'000000001',id:10,statut:'ACTIF',raisonSociale:'Essai',honoHT:500}
 await a.write(row);await b.write({...row,id:20,honoHT:900,raisonSociale:''})
 assert.equal((await b.read()).raisonSociale,'Essai')
 await b.write({...await b.read(),raisonSociale:'Nom partagé'})
 assert.equal((await a.read()).raisonSociale,'Nom partagé')
 assert.equal((await a.read()).honoHT,500)
 assert.equal((await b.read()).honoHT,900)
 const items=await (await b.send('temps/prestations')).json()
 const act=items.find(x=>x.pole==='social'&&x.code&&x.prixHT>0&&x.unite==='acte')
 assert.ok(act)
 const csv='siren;mois;code;quantite\n000000001;2026-10;'+act.code+';12'
 assert.equal((await a.send('temps/volumes',{csv})).status,403)
 assert.equal((await b.send('temps/volumes',{csv})).status,200)
 assert.equal((await b.send('temps/volumes',{csv})).status,400)
})