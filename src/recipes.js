// A recipe can ship without a cover or a demonstration. Keep legacy signatures stable.
const definitions = [
  {"id":"cinematic","name":"Cinematic Light","prompt":"Transform this photo into a photorealistic cinematic still. Preserve framing, camera perspective, identities, subject positions and geometry. Where sky is visible, sculpt rolling clouds into deep layers. Break strong side-backlight through them in volumetric shafts, visibly illuminating parts of the scene. Give shadows cool depth and highlights warm, controlled brilliance. Keep natural textures and believable reflections. Avoid HDR halos, excessive saturation or invented objects.","group":"Light"},
  {"id":"golden","name":"Golden Hour","prompt":"Relight the photograph in the last warm minutes before sunset. Low honey-colored light grazes edges and surfaces, casting long, soft shadows. Add peach haze in the distance, a gentle apricot sky where present, luminous warm reflections and delicate detail in the shade. Photographic realism, no dramatic storm clouds or artificial flares.","group":"Light"},
  {"id":"blue","name":"Blue Hour","prompt":"Recreate the same scene twenty minutes after sunset. Deep cobalt ambient light and a subtle pink horizon contrast with small amber practical lights in existing windows and streets. Preserve fine shadow detail, believable reflections and the still atmosphere of a long exposure. No daylight, sci-fi neon or new structures.","group":"Light"},
  {"id":"analog","name":"Analog 400","prompt":"Render as a scanned 35 mm ISO 400 color negative. Soft midday light, muted mint and pale cyan tones, creamy sunlit whites, lifted warm blacks, restrained saturation and fine visible organic grain. Retain natural textures with gently rolled highlights. A quiet analog travel photograph, no film frame, leaks or text.","group":"Film"},
  {"id":"digicam","name":"2000s Digicam","prompt":"Give this photograph the candid look of a 2003 compact digital camera. Punchy direct light, electric cyan blues, hard clipped whites, crushed shadows, slight edge sharpening, subtle purple fringing and authentic small-sensor chroma noise. Use direct flash only on close subjects. Keep it photographic, without borders, dates, stamps or text.","group":"Film"},
  {"id":"documentary","name":"B&W Documentary","prompt":"Create a timeless black-and-white documentary photograph on silver gelatin paper. Pure monochrome, luminous whites, rich inky shadows with textured midtones. Emphasize geometry and depth through directional light, tactile grain and restrained local contrast. Preserve the original scene exactly, without sepia or added elements.","group":"Film"},
  {"id":"poster","name":"Travel Poster","prompt":"Reinterpret the scene as a vintage screen-printed travel poster. Simplify forms into bold angular silhouettes and large flat layers of ink in deep petrol, vermilion, warm cream and faded turquoise. Use subtle paper grain and graphic shadows. Keep landmarks recognizable, edge-to-edge artwork without text, border or logos.","group":"Creative"},
  {"id":"miniature","name":"Miniature World","prompt":"Turn the same composition into a meticulously crafted architectural scale model photographed through a tilt-shift macro lens. Tiny painted details, matte molded surfaces, crisp central focus, shallow depth of field toward the near and far edges and soft studio light. Make everything feel convincingly miniature without adding a tabletop or changing the viewpoint.","group":"Creative"},
  {"id":"editorial","name":"Editorial Magazine","prompt":"Reimagine the photograph as a luxury editorial travel feature. Sophisticated restrained palette of limestone, charcoal and muted dusty rose. Sculptural directional light, finely defined textures, crisp clean lines and rich matte contrast. Refined large-format photography, no typography, masthead, layout elements or border.","group":"Creative"},
  {"id":"paper","name":"Paper cut","prompt":"Layered paper sculpture. Keep the composition. Moss green, deep blue, paper fibers and soft side light.","legacy":"将照片重绘为层叠纸雕，保留主体与构图，深蓝与苔绿配色，纸张纤维清晰，柔和侧光。","group":"Art"},
  {"id":"clay","name":"Clay world","prompt":"Handmade clay, stop-motion feel. Keep the composition. Rounded forms, tactile textures and soft light.","legacy":"将照片重绘为黏土定格动画场景，保留主体与构图，圆润手工造型、可见黏土纹理与柔和自然光。","group":"Art"},
  {"id":"comic","name":"Vintage print","prompt":"Vintage comic print. Keep the composition. Ink lines, halftone, moss green and warm paper.","legacy":"将照片重绘为旧版印刷漫画，保留主体与构图，清晰墨线、网点与轻微套印偏移，苔绿、深蓝和暖纸色。","group":"Art"}
];
export const LAB_RECIPES = definitions.map(({id,name,prompt,group})=>({
  id,name,prompt,group,preserve:true,reference:null,
}));
const aliases=new Map(definitions.filter(r=>r.legacy).map(r=>[r.prompt,r.legacy]));
export function recipeSignature(recipe) {
  const prompt=recipe.prompt.trim();
  return JSON.stringify([aliases.get(prompt)||prompt,Boolean(recipe.preserve),recipe.reference?.src||null]);
}
export function matchingRecipe(recipe) {
  const signature=recipeSignature(recipe);
  return LAB_RECIPES.find(item=>recipeSignature(item)===signature)||null;
}
