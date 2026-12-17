import {putGalleryFile} from './photo-purge.ts';
import {digest,jpegDimensions} from './image-integrity.ts';
import type {GalleryEnv,Identity} from './api.ts';
import {body,boundedBytes,fail,identifier,json} from './http.ts';
import {deliverEvent,eventConnection,STYLE_EVENT,SUBSCRIPTION_MODEL} from './cloud-events.ts';
import {executorOwner} from './executor-auth.ts';
import {cancelInactiveJobs} from './trash.ts';
import {photoMime} from '../src/services/photo-format.js';
import {calendarDay} from '../src/services/organization.js';
import {photoDimensions,validateOutputSize,editSignature} from '../src/services/output-size.js';
export const EDIT_MODEL='@cf/black-forest-labs/flux-2-klein-4b';
export type EditRow={id:string;owner_id:string;photo_id:string;model_id:string;input:string;state:string;result:string|null;error_code:string|null;lease_token:string|null;lease_until:number|null;};
const enabled=(env:GalleryEnv)=>env.MOMENT_IMAGE_EDIT_ENABLED==='true'&&env.MOMENT_BACKGROUND_ENABLED==='true'&&Boolean(env.MOMENT_EXECUTOR_KEY);
export function presentEdit(row:EditRow){const input=JSON.parse(row.input),outputChoice=input.outputChoice||{mode:'custom',width:512,height:512};return {id:row.id,photoId:row.photo_id,kind:'edit',provider:row.model_id===SUBSCRIPTION_MODEL?'openai-subscription':'cloudflare',delivery:row.model_id===SUBSCRIPTION_MODEL&&row.state==='queued'&&(!input.delivery||(input.delivery.state==='sending'&&input.delivery.leaseUntil<=Date.now()))?{state:'failed',accepted:false}:input.delivery||null,state:row.state,result:row.result?JSON.parse(row.result):null,errorCode:row.error_code,recipe:input.recipe,recipeSignature:editSignature(input.recipe,outputChoice),outputChoice,output:row.model_id===SUBSCRIPTION_MODEL?null:input.output||{width:512,height:512}};}
function base64(bytes:Uint8Array){let value='';for(let i=0;i<bytes.length;i+=8192)value+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(value);}
export async function imageInput(env:GalleryEnv,owner:string,src:string){
  const id=/^\/api\/files\/([a-zA-Z0-9_-]{1,100})$/.exec(src)?.[1];
  if(id){const row=await env.DB.prepare("SELECT object_key,mime,size FROM files WHERE id=? AND owner_id=? AND status='ready'").bind(id,owner).first<{object_key:string;mime:string;size:number}>();
    if(!row||row.size>2*1024*1024||!['image/jpeg','image/png','image/webp'].includes(row.mime))fail(400,'Use a web-compatible preview or reference up to 2 MiB.');
    const object=await env.BUCKET.get(row.object_key);if(!object)fail(400,'The image is unavailable.');return {mime:row.mime,base64:base64(await boundedBytes(object.body,2*1024*1024))};}
  if(/^\/photos\/(?:\d+\.jpg|fjord-demo\.png)$/.test(src)&&env.ASSETS){const response=await env.ASSETS.fetch(new Request('https://assets.invalid'+src));if(!response.ok)fail(400,'The sample image is unavailable.');const bytes=await boundedBytes(response.body,2*1024*1024),mime=photoMime(bytes);if(!mime||mime==='image/heic')fail(400,'Invalid sample image.');return {mime,base64:base64(bytes)};}
  fail(400,'Use an owned photo or bundled sample.');
}
export async function createEditJobs(env:GalleryEnv,user:Identity,data:Record<string,any>){
  const subscription=data.provider==='openai-subscription',model=subscription?SUBSCRIPTION_MODEL:EDIT_MODEL;
  if(subscription){if(!(await eventConnection(env,user.userId,STYLE_EVENT)).ready)fail(503,'OpenAI cloud is not connected. Try again when the connection is restored.');}
  else if(!enabled(env))fail(503,'Live image editing is not enabled.');
  if(!Array.isArray(data.photoIds)||!data.photoIds.length||data.photoIds.length>(subscription?4:20)||new Set(data.photoIds).size!==data.photoIds.length)fail(400,subscription?'Select up to 4 original photos per cloud request.':'Select 1 to 20 original photos.');
  const requestId=identifier(data.requestId),raw=data.recipe;
  const choice=data.output;if(!choice||!(subscription?choice.mode==='native':['original','custom'].includes(choice.mode)))fail(400,subscription?'Choose OpenAI native output.':'Choose Original or Custom output dimensions.');
  const outputChoice=subscription?{mode:'native'}:choice.mode==='original'?{mode:'original'}:{mode:'custom',width:choice.width,height:choice.height};
  if(!raw||typeof raw.prompt!=='string'||!raw.prompt.trim()||raw.prompt.length>1500||typeof raw.preserve!=='boolean')fail(400,'Enter a prompt up to 1500 characters.');
  if(raw.reference&&(typeof raw.reference.src!=='string'||typeof raw.reference.name!=='string'||raw.reference.name.length>200))fail(400,'Invalid style reference.');
  const recipe={name:typeof raw.name==='string'?raw.name.trim().slice(0,40)||'Custom style':'Custom style',prompt:raw.prompt.trim(),preserve:raw.preserve,reference:raw.reference?{src:raw.reference.src,name:raw.reference.name}:null};
  const now=Date.now(),values:{id:string;workKey:string;input:Record<string,any>;previous:EditRow|null}[]=[];
  if(data.inputs!==undefined&&(!subscription||!Array.isArray(data.inputs)||data.inputs.length!==data.photoIds.length))fail(400,'Invalid input list.');
  for(const [index,id] of data.photoIds.map(identifier).entries()){
    const photo=await env.DB.prepare('SELECT data FROM photos WHERE id=? AND owner_id=? AND deleted_at IS NULL').bind(id,user.userId).first<{data:string}>();if(!photo)fail(404,'Photo not found.');
    const source=JSON.parse(photo.data);if((source.kind||'photo')!=='photo')fail(400,'Select original photos for image editing.');
    let output=null;try{if(!subscription)output=validateOutputSize(outputChoice.mode==='original'?(photoDimensions(source)||data.sourceSizes?.[id]):outputChoice);}catch(error){fail(400,error instanceof Error?error.message:'Invalid dimensions.');}
    const preview=data.inputs?.[index];
    if(preview!=null){
      const fileId='input-'+requestId+'-'+index;
      if(preview!=='/api/files/'+fileId||!await env.DB.prepare(
        "SELECT 1 FROM files WHERE id=? AND owner_id=? AND purpose='edit-input' AND status='ready' AND mime='image/jpeg' AND size<=2097152"
      ).bind(fileId,user.userId).first())fail(400,'Invalid edit preview.');
    }
    const input={outputChoice,output,originalSrc:source.src,previewSrc:preview||source.thumbnailSrc||source.src,sourceName:source.name,originalMime:source.originalMime||null,thumbnailSrc:source.thumbnailSrc||null,recipe,recipeSignature:editSignature(recipe,outputChoice)};
    const workKey=(subscription?'subscription-edit|':'edit|')+requestId+'|'+id;
    const previous=await env.DB.prepare('SELECT * FROM jobs WHERE owner_id=? AND work_key=?').bind(user.userId,workKey).first<EditRow>();
    if(previous&&immutableEditInput(previous.input)!==JSON.stringify(input))fail(409,'This request ID already describes another edit.');
    values.push({id,workKey,input,previous});
  }
  // Every insert in the D1 transaction checks the whole batch. Excluding this
  // request's own keys preserves retries without admitting overlapping requests.
  const keys=values.map(v=>v.workKey),sourcePairs=values.map(v=>[v.id,v.input.originalSrc]).flat();
  const conflict=`SELECT 1 FROM jobs WHERE owner_id=? AND kind='edit' AND model_id=? AND state IN ('queued','running','unknown') AND json_extract(input,'$.recipeSignature')=? AND work_key NOT IN (${keys.map(()=>'?').join(',')}) AND (${values.map(()=>"(photo_id=? AND json_extract(input,'$.originalSrc')=?)").join(' OR ')})`;
  const active=`(SELECT count(*) FROM photos WHERE owner_id=? AND deleted_at IS NULL AND id IN (${values.map(()=>'?').join(',')}))=?`;
  const inserts=values.filter(v=>!v.previous).map(v=>env.DB.prepare(`INSERT OR IGNORE INTO jobs(id,owner_id,work_key,kind,photo_id,input,model_id,state,next_run_at,created_at,updated_at) SELECT ?,?,?,'edit',?,?,?,'queued',?,?,? WHERE NOT EXISTS (${conflict}) AND ${active}
    AND NOT EXISTS (SELECT 1 FROM json_tree(?) t JOIN files f ON t.atom='/api/files/'||f.id
      WHERE f.owner_id=? AND f.status IN ('cleaning','purging','purged'))`).bind(crypto.randomUUID(),user.userId,v.workKey,v.id,JSON.stringify(v.input),model,now,now,now,user.userId,model,editSignature(recipe,outputChoice),...keys,...sourcePairs,user.userId,...values.map(v=>v.id),values.length,JSON.stringify(values.map(v=>v.input)),user.userId));if(inserts.length)await env.DB.batch(inserts);
  let rows=(await env.DB.prepare(`SELECT * FROM jobs WHERE owner_id=? AND work_key IN (${values.map(()=>'?').join(',')})`).bind(user.userId,...values.map(v=>v.workKey)).all<EditRow>()).results;
  if(rows.length!==values.length)fail(409,'An edit with this style is already pending for one of these photos.');
  if(rows.some(row=>immutableEditInput(row.input)!==JSON.stringify(values.find(v=>v.id===row.photo_id)!.input)))fail(409,'This request ID already describes another edit.');
  if(subscription){
    await Promise.all(rows.filter(row=>row.state==='queued').map(row=>deliverEvent(env,user.userId,row.id,STYLE_EVENT)));
    rows=(await env.DB.prepare(`SELECT * FROM jobs WHERE owner_id=? AND work_key IN (${keys.map(()=>'?').join(',')})`).bind(user.userId,...keys).all<EditRow>()).results;
  }
  return json({jobs:rows.map(presentEdit)},202);
}
function immutableEditInput(value:string){const {delivery,...input}=JSON.parse(value);return JSON.stringify(input);}
export async function claimEdit(env:GalleryEnv,owner:string){
  if(!enabled(env))return null;await cancelInactiveJobs(env,owner,'edit');const now=Date.now(),lease=crypto.randomUUID();
  await env.DB.prepare("UPDATE jobs SET state='unknown',error_code='RESULT_UNKNOWN',lease_token=NULL,lease_until=NULL,updated_at=? WHERE owner_id=? AND kind='edit' AND model_id=? AND state='running' AND lease_until<=?").bind(now,owner,EDIT_MODEL,now).run();
  const row=await env.DB.prepare("UPDATE jobs SET state='running',lease_token=?,lease_until=?,attempts=attempts+1,updated_at=? WHERE id=(SELECT id FROM jobs WHERE owner_id=? AND kind='edit' AND model_id=? AND state='queued' AND next_run_at<=? ORDER BY created_at,id LIMIT 1) RETURNING *").bind(lease,now+180000,now,owner,EDIT_MODEL,now).first<EditRow>();if(!row)return null;
  try{const input=JSON.parse(row.input),images=[await imageInput(env,owner,input.previewSrc)];if(input.recipe.reference)images.push(await imageInput(env,owner,input.recipe.reference.src));
    return {jobId:row.id,leaseToken:lease,model:EDIT_MODEL,prompt:input.recipe.prompt+(input.recipe.preserve?' Preserve the composition, subjects and viewpoint of image 0.':'')+(images.length>1?' Use image 1 as a style reference only.':''),images,...(input.output||{width:512,height:512}),seed:42};
  }catch(error){await env.DB.prepare("UPDATE jobs SET state='failed',error_code='INPUT_UNAVAILABLE',lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=? AND lease_token=?").bind(Date.now(),row.id,lease).run();return null;}
}
/** Store one result at the explicitly requested dimensions. */
export async function finishEditJob(request:Request,env:GalleryEnv,id:string){
  const owner=await executorOwner(request,env),lease=request.headers.get('x-job-lease');
  const row=await env.DB.prepare("SELECT * FROM jobs WHERE id=? AND owner_id=? AND kind='edit' AND model_id=?").bind(identifier(id),owner,EDIT_MODEL).first<EditRow>();if(!row)fail(404,'Task not found.');
  if(!lease)fail(401,'A task lease is required.');
  if(row.state==='succeeded')return json({processed:1,result:JSON.parse(row.result!)});
  if(row.state!=='running'||row.lease_token!==lease||!row.lease_until||row.lease_until<Date.now())fail(409,'This task lease has expired.');
  if((request.headers.get('content-type')||'').startsWith('application/json')){
    const data=await body(request),code=['FREE_QUOTA_EXCEEDED','PROVIDER_REJECTED','INVALID_OUTPUT','RESULT_UNKNOWN'].includes(data.errorCode)?data.errorCode:'RESULT_UNKNOWN';
    await env.DB.prepare("UPDATE jobs SET state=?,error_code=?,lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=? AND state='running' AND lease_token=? AND lease_until>=?").bind(code==='RESULT_UNKNOWN'?'unknown':'failed',code,Date.now(),id,lease,Date.now()).run();return json({processed:1,failed:1});
  }
  const bytes=await boundedBytes(request.body,3*1024*1024),mime=photoMime(bytes),dimensions=jpegDimensions(bytes);if(mime!=='image/jpeg'||!dimensions||dimensions.width<1||dimensions.height<1||dimensions.width>2048||dimensions.height>2048)fail(400,'The model did not return a valid JPEG result.');
  const requested=JSON.parse(row.input).output||{width:512,height:512};
  if(dimensions.width!==requested.width||dimensions.height!==requested.height){await env.DB.prepare("UPDATE jobs SET state='failed',error_code='OUTPUT_SIZE_MISMATCH',lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=? AND state='running' AND lease_token=?").bind(Date.now(),id,lease).run();return json({processed:1,failed:1});}
  return json({processed:1,result:await commitEdit(env,row,lease,bytes,dimensions)});
}

/** Store the actual bytes as a new photo. The lease and source both fence the commit. */
export async function commitEdit(env:GalleryEnv,row:EditRow,lease:string,bytes:Uint8Array,dimensions:{width:number;height:number},expectedSha?:string){
  const id=row.id,owner=row.owner_id,subscription=row.model_id===SUBSCRIPTION_MODEL;
  const sha=await digest(bytes),fileId=(subscription?'subscription-edit-':'edit-')+id,objectKey='owners/'+owner+'/'+fileId,input=JSON.parse(row.input),now=Date.now();
  if(expectedSha!==undefined&&sha!==expectedSha)fail(400,'Result checksum mismatch.');
  if(row.state==='succeeded'){const result=JSON.parse(row.result!);if(result.sha256!==sha)fail(409,'This edit already saved a different image.');return result;}
  const source=await env.DB.prepare('SELECT data FROM photos WHERE id=? AND owner_id=? AND deleted_at IS NULL').bind(row.photo_id,owner).first<{data:string}>();
  if(!source||JSON.parse(source.data).src!==input.originalSrc)fail(409,'The original source changed.');
  const mime='image/jpeg';
  await putGalleryFile(env,owner,fileId,objectKey,bytes,mime);
  const stored=await env.BUCKET.get(objectKey);if(!stored||await digest(new Uint8Array(await stored.arrayBuffer()))!==sha)fail(409,'This result file already contains different bytes.');
  const src='/api/files/'+fileId,photoId=fileId,result={photoId,src,sha256:sha,...dimensions};
  const photo={id:photoId,name:(input.sourceName+' · '+input.recipe.name).slice(0,200),src:input.originalSrc,originalMime:input.originalMime,thumbnailSrc:input.thumbnailSrc,renderedSrc:src,generationSrc:src,parentPhotoId:row.photo_id,kind:'generation',style:'generated',category:'创作',date:calendarDay(now),recipeName:input.recipe.name,recipe:input.recipe,recipeSignature:input.recipeSignature,generationSource:subscription?'openai-subscription':'cloudflare-ai',generation:{provider:subscription?'openai-subscription-cloud':'cloudflare',model:row.model_id,jobId:id,sha256:sha,...dimensions}};
  const fence="EXISTS(SELECT 1 FROM jobs WHERE id=? AND owner_id=? AND state='running' AND lease_token=? AND lease_until>=?) AND EXISTS(SELECT 1 FROM photos WHERE id=? AND owner_id=? AND deleted_at IS NULL AND json_extract(data,'$.src')=?)",args=[id,owner,lease,Date.now(),row.photo_id,owner,input.originalSrc];
  const file=env.DB.prepare(`INSERT OR IGNORE INTO files(id,owner_id,name,mime,size,object_key,purpose,status,created_at) SELECT ?,?,?,?,?,?,'generation','ready',? WHERE ${fence}`).bind(fileId,owner,input.recipe.name+'.jpg',mime,bytes.length,objectKey,now,...args);
  const record=env.DB.prepare(`INSERT OR IGNORE INTO photos(id,owner_id,data,revision,created_at,updated_at,timeline_day,date_source) SELECT ?,?,?,1,?,?,?,'record-date' WHERE ${fence}`).bind(photoId,owner,JSON.stringify(photo),now,now,photo.date,...args);
  const done=env.DB.prepare(`UPDATE jobs SET state='succeeded',result=?,error_code=NULL,lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=? AND ${fence}`).bind(JSON.stringify(result),now,id,...args);
  const committed=await env.DB.batch([file,record,done]);
  if(committed[2].meta.changes!==1){
    const winner=await env.DB.prepare("SELECT result FROM jobs WHERE id=? AND owner_id=? AND state='succeeded'").bind(id,owner).first<{result:string}>();
    if(winner&&JSON.parse(winner.result).sha256===sha)return JSON.parse(winner.result);
    fail(409,'This result was not committed because its source or lease changed.');
  }
  return result;
}
