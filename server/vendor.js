// node_modules から配信に必要なファイルだけを public/vendor へコピーする
import { cpSync, mkdirSync } from 'node:fs';
const T = 'node_modules/three/', O = 'public/vendor/three/';
mkdirSync(O + 'addons/postprocessing', { recursive: true });
mkdirSync(O + 'addons/shaders', { recursive: true });
for (const f of ['three.module.js', 'three.core.js']) cpSync(T + 'build/' + f, O + f);
cpSync(T + 'LICENSE', O + 'LICENSE');
for (const f of ['EffectComposer', 'RenderPass', 'UnrealBloomPass', 'OutputPass', 'ShaderPass', 'MaskPass', 'Pass'])
  cpSync(`${T}examples/jsm/postprocessing/${f}.js`, `${O}addons/postprocessing/${f}.js`);
for (const f of ['CopyShader', 'LuminosityHighPassShader', 'OutputShader'])
  cpSync(`${T}examples/jsm/shaders/${f}.js`, `${O}addons/shaders/${f}.js`);
cpSync('node_modules/peerjs/dist/peerjs.min.js', 'public/vendor/peerjs.min.js');
cpSync('node_modules/peerjs/LICENSE', 'public/vendor/peerjs.LICENSE');
