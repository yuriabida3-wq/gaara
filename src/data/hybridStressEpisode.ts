import { OPTIMUS_EPISODE } from './optimusEpisode.ts';
import type { Episode } from '../types/episode.ts';

const SCENE_STYLE_MAP: Record<string, string> = {
  's02-hand-dof': 'branch-hardware-3d',
  's03-autonomy-proof': 'exploded-3d',
  's09-power-dock': 'agent-swarm-orch',
};

/**
 * Pure upgraded ExplainerStage edition of the flagship 10-scene episode (64.0s).
 * Zero legacy blue cards, zero HyperFrames fallback — every scene animates
 * natively inside vendor/explainer-video (Three.js 3D, GLSL cutaways, and
 * data-driven editorial-stage-pro motion).
 */
export const OPTIMUS_HYBRID_STRESS_EPISODE: Episode = {
  ...OPTIMUS_EPISODE,
  id: 'optimus-hybrid-demo',
  slug: 'optimus-hybrid-demo',
  title: `${OPTIMUS_EPISODE.title}`,
  accent: 'amber',
  backdrop_theme: 'studio',
  render_engine: 'explainer_stage',
  bgm_style: 'editorial_pulse',
  scenes: OPTIMUS_EPISODE.scenes.map((scene) => {
    const cleanScene = { ...scene };
    delete cleanScene.footage_clip;
    const styleId = SCENE_STYLE_MAP[scene.id] || 'editorial-stage-pro';
    return {
      ...cleanScene,
      engine: 'explainer_stage',
      style_id: styleId,
      sfx_events: [
        {
          t: 0.08,
          sfx:
            scene.sfx === 'impact'
              ? 'stamp'
              : scene.sfx === 'ping'
                ? 'radar_ping'
                : scene.sfx === 'riser'
                  ? 'riser'
                  : 'whoosh',
          gain: 0.72,
        },
        ...(scene.duration_sec >= 6.5
          ? [{ t: Number((scene.duration_sec * 0.52).toFixed(2)), sfx: 'data_tick' as const, gain: 0.48 }]
          : []),
      ],
    };
  }),
};
