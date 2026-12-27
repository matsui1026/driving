// node_modules から配信に必要なファイルだけを public/vendor へコピーする
import { cpSync, mkdirSync } from 'node:fs';
const T = 'node_modules/three/', O = 'public/vendor/three/';
mkdirSync(O, { recursive: true });
for (const f of ['three.module.js', 'three.core.js']) cpSync(T + 'build/' + f, O + f);
cpSync(T + 'LICENSE', O + 'LICENSE');
cpSync('node_modules/peerjs/dist/peerjs.min.js', 'public/vendor/peerjs.min.js');
cpSync('node_modules/peerjs/LICENSE', 'public/vendor/peerjs.LICENSE');
