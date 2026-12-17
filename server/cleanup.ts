import type {GalleryEnv} from './api.ts';
import {body,fail,identifier,json} from './http.ts';

// Only disposable files. Trash counts as a reference. Never collect originals,
// saved generation outputs, or files reserved by the photo purge flow.
const eligible = `
  (files.status='cleaning' OR
    (files.status IN ('pending','ready') AND files.created_at<? AND
     files.purpose IN ('preview','rendered','edit-input')))
  AND NOT EXISTS (SELECT 1 FROM photos p,json_tree(p.data) t
    WHERE p.owner_id=files.owner_id AND t.atom='/api/files/'||files.id)
  AND NOT EXISTS (SELECT 1 FROM styles s,json_tree(s.data) t
    WHERE s.owner_id=files.owner_id AND t.atom='/api/files/'||files.id)
  AND NOT EXISTS (SELECT 1 FROM jobs j,json_tree(j.input) t
    WHERE j.owner_id=files.owner_id AND j.state IN ('queued','running','unknown')
    AND t.atom='/api/files/'||files.id)`;

export async function cleanup(request:Request,env:GalleryEnv,owner:string){
  const cutoff=Date.now()-7*86400000;
  if(request.method==='GET'){
    const {results}=await env.DB.prepare(`SELECT id,size FROM files WHERE owner_id=? AND ${eligible}
      ORDER BY created_at,id LIMIT 25`).bind(owner,cutoff).all<{id:string;size:number}>();
    return json({ids:results.map(f=>f.id),bytes:results.reduce((total,f)=>total+f.size,0)});
  }
  if(request.method!=='POST')fail(405,'Use GET or POST.');
  const {ids,confirmed}=await body(request);
  if(confirmed!==true||!Array.isArray(ids)||!ids.length||ids.length>25)fail(400,'Review the files first.');
  const selection=JSON.stringify(ids.map(identifier));
  // Recheck and reserve in one statement. A failed R2 operation can be retried.
  const {results}=await env.DB.prepare(`UPDATE files SET status='cleaning' WHERE owner_id=?
    AND id IN (SELECT value FROM json_each(?)) AND ${eligible} RETURNING id,object_key`)
    .bind(owner,selection,cutoff).all<{id:string;object_key:string}>();
  if(results.length){
    await env.BUCKET.delete(results.map(f=>f.object_key));
    await env.DB.prepare(`UPDATE files SET status='purged',size=0,name='',object_key=''
      WHERE owner_id=? AND status='cleaning' AND id IN (SELECT value FROM json_each(?))`)
      .bind(owner,JSON.stringify(results.map(f=>f.id))).run();
  }
  return json({removed:results.length});
}
