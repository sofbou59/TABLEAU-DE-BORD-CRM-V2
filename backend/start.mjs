import {spawn} from 'node:child_process'
import {openSync,closeSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'

async function ready(){
 try{
  const res=await fetch('http://127.0.0.1:3000/',{signal:AbortSignal.timeout(800)})
  return res.ok && (await res.text()).includes('Q3 · Cabinet')
 }catch{return false}
}
if(!await ready()){
 const log=openSync('/tmp/q3-v2.log','a')
 const child=spawn(process.execPath,['backend/server.js'],{detached:true,stdio:['ignore',log,log]})
 closeSync(log)
 child.unref()
 for(let n=0;n<50;n++){
  await delay(200)
  if(await ready())break
  if(child.exitCode!==null)break
 }
 if(!await ready())throw Error('Serveur Q3 indisponible. Consulter /tmp/q3-v2.log')
}
console.log('CRM Q3 prêt sur le port 3000')
