import {useState} from 'react'
import {apiJson,getEspace,getServerIdentity} from '../serverSync'
export function ImportSocial({onDone}:{onDone:()=>void}){
 const [csv,set]=useState('siren;mois;code;quantite\n'),[msg,info]=useState(''),[busy,wait]=useState(false)
 if(getEspace().structure!=='social'||getServerIdentity()?.role!=='admin')return null
 return <details className="rounded-xl bg-white border border-emerald-200 p-4"><summary className="cursor-pointer font-bold text-emerald-800">Importer les volumes de paie</summary>
 <p className="my-2">Format Q3 · clients actifs · un acte par dossier et par mois · aucun nom de salarié. Les lignes restent à valider.</p>
 <textarea className="w-full font-mono p-3 rounded-lg border" rows={4} value={csv} onChange={e=>set(e.target.value)}/>
 <button className="rounded-lg bg-emerald-700 text-white p-2" disabled={busy} onClick={async()=>{wait(true);try{const r=await apiJson('/api/temps/volumes',{method:'POST',body:JSON.stringify({csv})});info(r.count+' lignes ajoutées.');onDone()}catch(err:any){info(err.message)}finally{wait(false)}}}>Importer les actes</button> <span role="status">{msg}</span></details>
}