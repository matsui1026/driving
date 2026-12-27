import { buildTrack } from './track.js';
import { buildTerrain } from './terrain.js';
export function buildWorld() { const track = buildTrack(); return { track, terrain: buildTerrain(track) }; }
