import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// Final colour grade, matched to the PC game's screenshots (refs/): nothing in
// that game is ever black. Its darkest walls sit in a navy haze by day and a
// plum one at night, so blacks are lifted toward that colour here. Then a warm
// touch in the highlights and a soft vignette. Shared with the model preview.
const DUSK_LIFT = new THREE.Color().setRGB(0.1, 0.15, 0.36);
const NIGHT_LIFT = new THREE.Color().setRGB(0.09, 0.05, 0.14);

export function makeGrade() {
  const pass = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uLift: { value: DUSK_LIFT.clone() } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform vec3 uLift; varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        float peak = max(c.r, max(c.g, c.b));
        c.rgb += uLift * (1.0 - c.rgb) * pow(1.0 - peak, 1.5); // only the darks: lit bulbs keep their colour
        float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
        c.rgb += vec3(0.05, 0.025, -0.02) * smoothstep(0.55, 1.0, l);
        vec2 d = vUv - 0.5;
        c.rgb *= 1.0 - smoothstep(0.45, 0.95, length(d * vec2(1.15, 1.0))) * 0.2;
        gl_FragColor = c;
      }`,
  });
  pass.setNight = (n) => pass.uniforms.uLift.value.lerpColors(DUSK_LIFT, NIGHT_LIFT, n);
  return pass;
}
