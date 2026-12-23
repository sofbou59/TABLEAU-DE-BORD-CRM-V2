import test from 'node:test'
import assert from 'node:assert/strict'
import {application} from './server.js'
test('Indépendance des structures',async t=>{
 const app=application(':memory:').listen(0,'127.0.0.1')
 await new Promise(resolve=>app.once('listening',resolve))
 const drafting=await fetch('http://127.0.0.1:'+app.address().port+'/redaction')
 assert.match(drafting.headers.get('content-security-policy'),/sandbox; default-src 'none'/)
 assert.doesNotMatch(await drafting.text(),/<script|<input|<textarea|\/api\//i)
 t.after(()=>app.close())
 const call=async(e,body,status=200)=>{
 const r=await fetch('http://127.0.0.1:'+app.address().port+'/api/'+e,{method:body?'POST':'GET',headers:{'X-Q3':'admin'},body:JSON.stringify(body)})
 const raw=await r.text();assert.equal(r.status,status,raw)
 if(r.ok)return JSON.parse(raw)}
 const create={action:'create',siren:'000000001',name:'Test',both:true}
 await call('E',create);await call('S',create,400)
 for(const e of ['E','S'])await call(e,{action:'role',name:'Responsable'})
 const person={action:'staff',role:1,email:'test@example.test',name:'Test'}
 await call('E',person);await call('S',{...person,role:2},400)
 const edit={action:'case',client:1,version:1,stage:'Client',letter:'Signée',fees:'129.25',owner:'1',pl:'REF'}
 await call('E',edit);await call('E',edit,400);await call('S',edit,400)
 assert.equal((await call('S')).cases[0].letter,'À préparer')
 await call('S',{...edit,owner:'',fees:'50',letter:'Envoyée'})
 await call('S',{action:'task',client:1,due:'2027-01-11',kind:'Paie',title:'Test'})
 await call('E',{action:'done',id:1},400)
 const e=await call('E');assert.equal(e.tasks.length,0);assert.equal(e.cases[0].fees,12925);assert.equal(e.cases[0].letter,'Signée')
 assert.equal((await call('S')).cases[0].fees,5000)
 await call('E',{action:'identity',client:1,name:'Nouveau',siren:create.siren})
 assert.equal((await call('S')).clients[0].name,'Nouveau')
 await call('E',{...create,siren:'000000002',both:false})
 assert.equal((await call('S')).cases.length,1)
 assert.equal((await call('S',{action:'link',client:2})).cases.length,2)
 const product={action:'product',code:'BP',price:'12.50',label:'Bulletin'}
 await call('S',product)
 const batch={action:'batch',csv:'siren;mois;code;quantite\n000000001;2026-10;BP;20'}
 await call('E',batch,400)
 await call('S',{...batch,csv:batch.csv+'\n000000002;2026-10;ABSENT;1'},400)
 assert.equal((await call('S')).lines.length,0)
 assert.equal((await call('S',batch)).lines[0].qty,20)
 await call('S',batch,400)
 assert.equal((await call('S',{...product,edit:1,price:'25'})).lines[0].price,1250)
 const review={action:'review',client:1,decision:'Acceptée',reviewer:'Test'}
 await call('E',review,400)
 for(const q of e.questions)review[q.id]=q.risk?'F':q.expected||'non'
 assert.equal((await call('E',review)).reviews.length,1)
 assert.equal((await call('S')).reviews.length,0)
 const rbe={...review,rbe:'Déclaration obtenue',accessType:'Délégataire',checkedOn:'2026-01-01'}
 await call('E',rbe,400)
 assert.equal((await call('E',{...rbe,operator:'Test'})).reviews[0].operator,'Test')
})
