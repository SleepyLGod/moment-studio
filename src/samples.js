import {matchingRecipe,recipeSignature} from './recipes.js';

// Only explicitly registered source/recipe pairs have a static result.
export const samples = new Map(Object.entries({
  "/photos/1067.jpg": {
    "paper": "/styles/paper-city.png",
    "clay": "/styles/clay-city.png",
    "comic": "/styles/comic-city.png",
    "cinematic": "/styles/cinematic-city.webp",
    "golden": "/styles/golden-city.webp",
    "blue": "/styles/blue-city.webp",
    "analog": "/styles/analog-city.webp",
    "digicam": "/styles/digicam-city.webp",
    "documentary": "/styles/documentary-city.webp",
    "poster": "/styles/poster-city.webp",
    "miniature": "/styles/miniature-city.webp",
    "editorial": "/styles/editorial-city.webp"
  },
  "/photos/1060.jpg": {
    "paper": "/styles/paper-coffee.png",
    "clay": "/styles/clay-coffee.png",
    "comic": "/styles/comic-coffee.png"
  },
  "/photos/fjord-demo.png": {
    "paper": "/styles/paper-fjord.png",
    "clay": "/styles/clay-fjord.png",
    "comic": "/styles/comic-fjord.png"
  }
}));
export const samplePaths = new Set([...samples.values()].flatMap(row=>Object.values(row)));
export function sampleFor(photo,recipe) {
  if(!photo||(photo.kind||'photo')!=='photo')return null;
  const row=samples.get(photo.src);
  const match=row&&matchingRecipe(recipe);
  return match&&Object.hasOwn(row,match.id)?row[match.id]:null;
}
export function sampleCover(recipe){
  if(['paper','clay','comic'].includes(recipe.id))return '/styles/'+recipe.id+'-cover.webp';
  for(const row of samples.values())if(Object.hasOwn(row,recipe.id))return row[recipe.id];
  return null;
}
export function makeSampleDerivative(photo,recipe,id,date) {
  const result=sampleFor(photo,recipe);
  if(!result)throw new Error('No pre-generated sample for this photo or recipe.');
  return {...photo,id,name:photo.name+' · '+recipe.name,src:photo.src,renderedSrc:result,generationSrc:result,
    category:'创作',style:'generated',kind:'generation',parentPhotoId:photo.id,recipeName:recipe.name,
    recipe:{prompt:recipe.prompt,preserve:recipe.preserve,reference:recipe.reference||null},
    recipeSignature:recipeSignature(recipe),generationSource:'pregenerated-demo',date};
}
