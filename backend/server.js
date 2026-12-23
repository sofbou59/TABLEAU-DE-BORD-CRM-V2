import {DatabaseSync} from 'node:sqlite'
import {modules} from './modules.js'
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

export function application(file){
 const db=new DatabaseSync(file)
 db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS clients(id INTEGER PRIMARY KEY, name TEXT NOT NULL, siren TEXT UNIQUE, email TEXT);
 CREATE TABLE IF NOT EXISTS roles(id INTEGER PRIMARY KEY, entity TEXT,name TEXT COLLATE NOCASE, UNIQUE(entity,name), UNIQUE(entity,id));
 CREATE TABLE IF NOT EXISTS staff(id INTEGER PRIMARY KEY,entity TEXT, name TEXT,email TEXT UNIQUE,role INTEGER, UNIQUE(entity,id), FOREIGN KEY(entity,role) REFERENCES roles(entity,id));
 CREATE TABLE IF NOT EXISTS cases(entity TEXT, client INTEGER REFERENCES clients,stage TEXT,letter TEXT,fees INTEGER,start TEXT,pl TEXT,owner INTEGER,backup INTEGER,version INTEGER DEFAULT 1, PRIMARY KEY(entity,client),UNIQUE(entity,pl), FOREIGN KEY(entity,owner) REFERENCES staff(entity,id), FOREIGN KEY(entity,backup) REFERENCES staff(entity,id));
 CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY,entity TEXT,client INTEGER,kind TEXT,title TEXT,due TEXT,done INTEGER DEFAULT 0, FOREIGN KEY(entity,client) REFERENCES cases(entity,client));`)
 const run=(sql,...args)=>db.prepare(sql).run(...args)
 const check=x=>{if(!x)throw Error('Vérifie les champs et les rattachements du dossier.')}
 const extra=modules(db)
 function change(e,b){
  const str=k=>String(b[k]??'').trim()
  const required=k=>{check(str(k));return str(k)}
  const date=k=>{let d=str(k);check(/^\d{4}-\d\d-\d\d$/.test(d)&&!isNaN(Date.parse(d))&&new Date(d).toISOString().startsWith(d));return d}
  let c=Number(b.client)
  switch(b.action){
   case 'batch':{
    check(e==='S')
    const [header,...rows]=required('csv').replaceAll('\r','').split('\n')
    check(header==='siren;mois;code;quantite'&&rows.length)
    for(const [i,row] of rows.entries()){
     try{
      const [siren,period,code,qty,...rest]=row.split(';').map(x=>x.trim())
      check(!rest.length&&period!=='Devis'&&/^\d{9}$/.test(siren))
      const target=db.prepare('SELECT id FROM clients JOIN cases ON client=id WHERE entity=? AND siren=?').get(e,siren)
      if(!target)throw Error('Dossier social introuvable')
      extra.save(e,{action:'line',period,code,qty},target.id)
     }catch(err){throw Error('Import annulé, ligne '+(i+2)+' — '+(err.message.includes('UNIQUE')?'Prestation déjà saisie pour ce mois':err.message))}
    }
    break
   }
   case 'review':case 'product':case 'line':case 'removeLine':extra.save(e,b,c);break
   case 'create':
   case 'identity':{
    const s=required('siren');check(/^\d{9}$/.test(s))
    const args=[required('name'),s,str('email')]
    if(b.action==='identity'){check(run('UPDATE clients SET name=?,siren=?,email=? WHERE id=?',...args,c).changes);break}
    c=run('INSERT INTO clients(name,siren,email) VALUES(?,?,?)',...args).lastInsertRowid
    for(const entity of b.both?['E','S']:[e]) link(entity,c)
    break}
   case 'link':link(e,c);break
   case 'role':run('INSERT INTO roles(entity,name) VALUES(?,?)',e,required('name'));break
   case 'staff':run('INSERT INTO staff(entity,name,email,role) VALUES(?,?,?,?)',e,required('name'),required('email').toLowerCase(),Number(required('role')));break
   case 'case':{
    check(['Prospect','Proposition','Signature','Client','Clos'].includes(b.stage))
    check(['À préparer','Préparée','Envoyée','Signée'].includes(b.letter))
    check(!b.owner||b.owner!==b.backup)
    check(!str('fees')||/^\d{1,10}(\.\d{1,2})?$/.test(str('fees')))
    if(!run('UPDATE cases SET stage=?,letter=?,fees=?,start=?,pl=?,owner=?,backup=?,version=version+1 WHERE entity=? AND client=? AND version=?',b.stage,b.letter,str('fees')?Math.round(Number(b.fees)*100):null,str('start')?date('start'):null,str('pl')||null,b.owner||null,b.backup||null,e,c,Number(b.version)).changes)throw Error('Dossier modifié. Actualise la page.')
    break}
   case 'task':run('INSERT INTO tasks(entity,client,kind,title,due) VALUES(?,?,?,?,?)',e,c,required('kind'),required('title'),date('due'));break
   case 'done':check(run('UPDATE tasks SET done=1-done WHERE entity=? AND id=?',e,Number(b.id)).changes);break
   default:check(false)
  }
  return c||null
 }
 function link(e,c){run("INSERT INTO cases(entity,client,stage,letter) VALUES(?,?,'Prospect','À préparer')",e,c)}
 return createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
  try{
   const cloudHost=process.env.CODESPACES==='true'&&process.env.CODESPACE_NAME&&process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN
   check(/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host)||(cloudHost&&req.headers.host===process.env.CODESPACE_NAME+'-3000.'+cloudHost))
   let p=req.url
   res.setHeader('Referrer-Policy','no-referrer')
   if(p==='/redaction'){
    res.setHeader('Content-Security-Policy',"sandbox; default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'")
    res.setHeader('Content-Type','text/html; charset=utf-8')
    return res.end(readFileSync(new URL('../frontend/redaction.html',import.meta.url)))
   }
   if(['/','/app.js','/logo-q3.png'].includes(p)){
    res.setHeader('Content-Type',p==='/'?'text/html; charset=utf-8':p.endsWith('js')?'text/javascript':'image/png')
    return res.end(readFileSync(new URL('../frontend'+(p==='/'?'/index.html':p),import.meta.url)))}
   check(/^\/api\/[ES]$/.test(p)&&req.headers['x-q3']==='admin')
   let e=p.at(-1),id=null
   if(req.method==='POST'){
    let raw='';req.setEncoding('utf8')
    for await(const part of req){raw+=part;check(raw.length<16000)}
    db.exec('BEGIN IMMEDIATE')
    try{id=change(e,JSON.parse(raw));db.exec('COMMIT')}catch(err){db.exec('ROLLBACK');throw err}
   }
   const data={id,...extra.read(e),clients:db.prepare('SELECT * FROM clients ORDER BY name').all()}
   for(let t of ['cases','roles','staff','tasks'])data[t]=db.prepare('SELECT * FROM '+t+' WHERE entity=?').all(e)
   res.setHeader('Content-Type','application/json')
   res.end(JSON.stringify(data))
  }catch(err){res.statusCode=400;res.end(err.message.includes('UNIQUE')?'Doublon. Vérifie le SIREN, le rattachement, le poste, l’adresse ou la référence Pennylane.':err.message)}
 }).on('close',()=>db.close())
}
if(resolve(process.argv[1])===fileURLToPath(import.meta.url))application('q3.sqlite').listen(3000,'127.0.0.1',()=>console.log('http://127.0.0.1:3000'))

