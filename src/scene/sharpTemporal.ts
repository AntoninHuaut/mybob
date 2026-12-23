import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
// Registers Babylon's shader now: its lazy loader only fills an empty entry.
import { taaPixelShader } from '@babylonjs/core/Shaders/taa.fragment';

/** Weight of the current image once a pixel moves by a pixel or more; at rest Babylon's `factor` applies. */
export const MOVING_FACTOR = 0.1;

const HISTORY_READ = 'vec4 h=texture2D(historySampler,vUV+v.xy);';
const BLEND = 'gl_FragColor=mix(h,c,factor);';
export const SHARP_TEMPORAL_MARK = 'float blend=max(factor,';

/** Five-tap Catmull-Rom (corners dropped, renormalised); on a texel centre it returns that texel. */
const SHARP_HISTORY_READ = `vec2 size=vec2(textureSize(historySampler,0));
vec2 at=(vUV+v.xy)*size;vec2 centre=floor(at-0.5)+0.5;vec2 f=at-centre;
vec2 w0=f*(-0.5+f*(1.0-0.5*f));vec2 w1=1.0+f*f*(-2.5+1.5*f);
vec2 w2=f*(0.5+f*(2.0-1.5*f));vec2 w3=f*f*(-0.5+0.5*f);vec2 w12=w1+w2;
vec2 p0=(centre-1.0)/size;vec2 p12=(centre+w2/w12)/size;vec2 p3=(centre+2.0)/size;
float top=w12.x*w0.y;float left=w0.x*w12.y;float middle=w12.x*w12.y;
float right=w3.x*w12.y;float bottom=w12.x*w3.y;
vec4 h=(texture2D(historySampler,vec2(p12.x,p0.y))*top
+texture2D(historySampler,vec2(p0.x,p12.y))*left
+texture2D(historySampler,p12)*middle
+texture2D(historySampler,vec2(p3.x,p12.y))*right
+texture2D(historySampler,vec2(p12.x,p3.y))*bottom)/(top+left+middle+right+bottom);`;

const SHARP_BLEND = `#ifdef TAA_REPROJECT_HISTORY
${SHARP_TEMPORAL_MARK}${MOVING_FACTOR}*min(length(v.xy*size),1.0));
#else
float blend=factor;
#endif
gl_FragColor=mix(h,c,blend);`;

/**
 * Babylon re-reads the moving history with a bilinear fetch, which blurs it again at every image.
 * Throws when its shader changed shape, so that an upgrade is re-read rather than half patched.
 */
export function patchTemporalShader(source: string): string {
  if (source.includes(SHARP_TEMPORAL_MARK)) return source;
  if (source.split(HISTORY_READ).length !== 2 || source.split(BLEND).length !== 2)
    throw new Error('taa: unexpected Babylon shader, moving views stay soft');
  // The blend shares its line with the closing brace; a directive needs a line of its own.
  return source.replace(HISTORY_READ, SHARP_HISTORY_READ).replace(BLEND, `\n${SHARP_BLEND}`);
}

/** Installs the patched shader; another shape leaves Babylon's own in place, with a warning. */
export function installSharpTemporal(): void {
  const store = ShaderStore.ShadersStore;
  try {
    store[taaPixelShader.name] = patchTemporalShader(
      store[taaPixelShader.name] ?? taaPixelShader.shader,
    );
  } catch (error) {
    console.warn(`[visite] ${error instanceof Error ? error.message : String(error)}`);
  }
}
