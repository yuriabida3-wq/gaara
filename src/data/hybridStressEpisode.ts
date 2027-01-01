import { OPTIMUS_EPISODE } from './optimusEpisode.ts';
import type { Episode } from '../types/episode.ts';

/**
 * Non-destructive hybrid stress-test copy of the real flagship episode
 * `optimus-vs-figure03` (10 scenes, 64.0s total).
 * Combines existing TechPulse Remotion documentary layouts with live
 * ExplainerStage Three.js/Canvas styles, procedural BGM (`editorial_pulse`),
 * and frame-accurate Foley SFX cues.
 */
export const OPTIMUS_HYBRID_STRESS_EPISODE: Episode = {
  ...OPTIMUS_EPISODE,
  id: 'optimus-hybrid-stress',
  slug: 'optimus-hybrid-stress',
  title: `${OPTIMUS_EPISODE.title} [Hybrid Remotion + ExplainerStage]`,
  render_engine: 'hybrid',
  bgm_style: 'editorial_pulse',
  scenes: OPTIMUS_EPISODE.scenes.map((scene) => {
    if (scene.id === 's02-hand-dof') {
      return {
        ...scene,
        engine: 'explainer_stage',
        style_id: 'branch-hardware-3d',
        sfx_events: [
          { t: 0.08, sfx: 'whoosh', gain: 0.7 },
          { t: 1.6, sfx: 'data_tick', gain: 0.55 },
          { t: 3.4, sfx: 'pop', gain: 0.65 },
          { t: 5.1, sfx: 'chime', gain: 0.6 },
        ],
      };
    }
    if (scene.id === 's03-autonomy-proof') {
      return {
        ...scene,
        engine: 'explainer_stage',
        style_id: 'vox-halftone',
        sfx_events: [
          { t: 0.1, sfx: 'paper_flip', gain: 0.7 },
          { t: 1.8, sfx: 'shutter', gain: 0.6 },
          { t: 3.9, sfx: 'radar_ping', gain: 0.55 },
        ],
      };
    }
    return {
      ...scene,
      engine: 'remotion',
      sfx_events: [
        {
          t: 0.08,
          sfx: scene.sfx === 'impact' ? 'stamp' : scene.sfx === 'ping' ? 'radar_ping' : scene.sfx === 'riser' ? 'riser' : 'whoosh',
          gain: 0.72,
        },
        ...(scene.duration_sec >= 6.5 ? [{ t: Number((scene.duration_sec * 0.55).toFixed(2)), sfx: 'data_tick' as const, gain: 0.45 }] : []),
      ],
    };
  }),
};
