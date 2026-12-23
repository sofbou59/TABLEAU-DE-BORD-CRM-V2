import {readFileSync} from 'node:fs'
const json=name=>JSON.parse(readFileSync(new URL(name,import.meta.url)))
const questions=json('questions.json')
export function modules(db){
 db.exec(`CREATE TABLE IF NOT EXISTS products(entity TEXT,code TEXT,label TEXT,price INTEGER, PRIMARY KEY(entity,code));
 CREATE TABLE IF NOT EXISTS reviews(id INTEGER PRIMARY KEY, entity TEXT,client INTEGER, answers TEXT, decision TEXT, reviewer TEXT, note TEXT, proof TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(entity,client) REFERENCES cases(entity,client));
 CREATE TABLE IF NOT EXISTS lines(entity TEXT,client INTEGER,period TEXT,code TEXT,label TEXT,qty INTEGER,price INTEGER,PRIMARY KEY(entity,client,period,code),FOREIGN KEY(entity,client) REFERENCES cases(entity,client),FOREIGN KEY(entity,code) REFERENCES products(entity,code));`)
 for(const col of ['rbe','accessType','operator','checkedOn']){
  if(!db.prepare('PRAGMA table_info(reviews)').all().some(x=>x.name===col))db.exec('ALTER TABLE reviews ADD COLUMN '+col+' TEXT')
 }
 for(const item of json('labels.json'))db.prepare('INSERT OR IGNORE INTO products(entity,code,label) VALUES(?,?,?)').run(...item)
 const run=(sql,...args)=>db.prepare(sql).run(...args)
 const must=(v,m='Champ obligatoire ou valeur invalide')=>{if(!v)throw Error(m)}
 return {
 read(e){
 const rows=t=>db.prepare('SELECT * FROM '+t+' WHERE entity=? ORDER BY rowid DESC').all(e)
 return {questions,products:rows('products'),reviews:rows('reviews'),lines:rows('lines')}
 },
 save(e,b,c){
 const code=String(b.code??'').trim().toUpperCase()
 if(b.action==='review'){
 const answers={}
 must(['En cours','Acceptée','Refusée'].includes(b.decision))
 must(b.reviewer?.trim())
 for(const q of questions){
 if(['confrere_lettre','confrere_opposition'].includes(q.id)&&b.confrere_deja!=='oui')continue
 const value=b[q.id]||''
 must(!value||(q.risk?['E','M','F']:['oui','non']).includes(value))
 if(b.decision==='Acceptée'){
 must(value,'Complète toutes les réponses avant acceptation.')
 if((q.expected&&q.expected!==value)||value==='E')must(b.note?.trim(),'Motive la décision pour les risques élevés ou les réponses inhabituelles.')
 }
 answers[q.id]=value
 }
 if(b.decision==='Refusée')must(b.note?.trim(),'Indique le motif du refus.')
 const rbe=b.rbe||'À consulter'
 must(['À consulter','Déclaration obtenue','Absence de déclaration','À vérifier'].includes(rbe))
 const consulted=rbe!=='À consulter'
 if(consulted){
 must(['Expert-comptable','Délégataire'].includes(b.accessType)&&b.operator?.trim(),'Précise qui a consulté le registre.')
 must(/^\d{4}-\d{2}-\d{2}$/.test(b.checkedOn)&&!isNaN(Date.parse(b.checkedOn))&&new Date(b.checkedOn).toISOString().startsWith(b.checkedOn)&&b.checkedOn<=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Paris'}),'Date de consultation invalide.')
 }
 run('INSERT INTO reviews(entity,client,answers,decision,reviewer,note,proof,rbe,accessType,operator,checkedOn) VALUES(?,?,?,?,?,?,?,?,?,?,?)',e,c,JSON.stringify(answers),b.decision,b.reviewer,b.note||'',b.proof||'',rbe,consulted?b.accessType:null,consulted?b.operator:null,consulted?b.checkedOn:null)
 return
 }
 must(/^[A-Z0-9._-]{1,48}$/.test(code))
 if(b.action==='product'){
 must(b.label?.trim()&&/^\d{1,7}(\.\d{1,2})?$/.test(b.price))
 const args=[b.label.trim(),Math.round(Number(b.price)*100),e,code]
 if(b.edit)must(run('UPDATE products SET label=?,price=? WHERE entity=? AND code=?',...args).changes)
 else run('INSERT INTO products(label,price,entity,code) VALUES(?,?,?,?)',...args)
 return
 }
 const period=b.period
 must(period==='Devis'||/^\d{4}-(0[1-9]|1[012])$/.test(period))
 if(b.action==='removeLine'){must(run('DELETE FROM lines WHERE entity=? AND client=? AND period=? AND code=?',e,c,period,code).changes);return}
 const p=db.prepare('SELECT * FROM products WHERE entity=? AND code=?').get(e,code)
 must(p&&p.price!==null,'Tarif à renseigner dans Prestations.')
 must(/^\d{1,6}$/.test(b.qty)&&+b.qty>0)
 run('INSERT INTO lines VALUES(?,?,?,?,?,?,?)',e,c,period,code,p.label,+b.qty,p.price)
 }
 }
}
