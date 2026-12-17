import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {LAB_RECIPES,recipeSignature} from '../src/recipes.js';
import {samples,sampleFor,makeSampleDerivative,sampleCover} from '../src/samples.js';

const read=src=>readFileSync(new URL('../public'+src,import.meta.url));
const hash=src=>createHash('sha256').update(read(src)).digest('hex');
const ids=new Map(LAB_RECIPES.map(recipe=>[recipe.id,recipe]));
assert.equal(ids.size,LAB_RECIPES.length);
let count=0;
for(const [src,row] of samples){
  const photo={id:'source',src,name:'Source',kind:'photo'};
  for(const [id,path] of Object.entries(row)){
    const recipe=ids.get(id);
    assert.ok(recipe,id);
    assert.ok(read(sampleCover(recipe)).length);
    const provenance=JSON.parse(read(path.replace(/\.[^.]+$/,'.provenance.json')));
    assert.equal(provenance.original_source_path??provenance.source_path??provenance.referenced_image_paths?.[0],'public'+src);
    assert.equal(provenance.asset_path??provenance.accepted_output_path??'public/styles/'+provenance.asset,'public'+path);
    assert.equal(recipeSignature({...recipe,prompt:provenance.canonical_style_description??provenance.canonical_recipe??provenance.prompt.match(/Primary request: (.+)/)[1]}),recipeSignature(recipe));
    assert.ok(read(path).length);
    if(provenance.assetSha256)assert.equal(hash(path),provenance.assetSha256);
    if(provenance.sourceSha256)assert.equal(hash(src),provenance.sourceSha256);
    assert.equal(sampleFor(photo,recipe),path);
    assert.equal(sampleFor({...photo,src:'data:image/jpeg;base64,upload'},recipe),null);
    for(const change of [{prompt:recipe.prompt+' more stars'},{preserve:false},{reference:{src:'ref'}}]){
      assert.equal(sampleFor(photo,{...recipe,...change}),null);
    }
    const snapshot=JSON.stringify(photo);
    const derived=makeSampleDerivative(photo,recipe,'new-id','2026-11-02');
    assert.equal(JSON.stringify(photo),snapshot);
    assert.equal(derived.parentPhotoId,photo.id);
    assert.equal(derived.src,photo.src);
    assert.equal(derived.generationSrc,path);
    assert.equal(derived.renderedSrc,path);
    assert.equal(derived.generationSource,'pregenerated-demo');
    assert.equal(sampleFor(derived,recipe),null);
    count++;
  }
}
for(const id of ['paper','clay','comic'])for(const src of ['/photos/1067.jpg','/photos/1060.jpg','/photos/fjord-demo.png']){
  assert.ok(sampleFor({src},ids.get(id)));
}
const custom={id:'test',prompt:'No bundled preview',preserve:true};
assert.equal(sampleCover(custom),null);
assert.throws(()=>makeSampleDerivative({src:'/photos/1067.jpg'},custom,'new-id','2026-11-02'));
assert.equal(sampleFor({src:'/photos/1060.jpg'},ids.get('cinematic')),null);
console.log('PASS:',count,'verified samples for',ids.size,'recipes');
