/**
 * The NL-007 chapter board: the real NL-007 script and storyboard, carried in the
 * repository as a focused fixture for the chapter/anchor location.
 *
 * The source is the real product artifact of the NL-007 personal short film — the same
 * board the `nl007-pmi-storyboard-fragment` fixture was cut from, but with the whole
 * script and the whole shot list, because a chapter index needs more than one paragraph
 * and more than one chapter to mean anything.
 *
 * What is verbatim from the source:
 * - the six script paragraphs, with their real ids and their real text;
 * - the eleven storyboard shots, with their real ids, paragraph bindings, durations and
 *   asset ids;
 * - the five explainer scenes, with their real ids, shot bindings, paragraph bindings,
 *   durations and their real `timing_binding` (the narration digest, the cue digest and
 *   the absolute `shot_start_frame` of each scene).
 *
 * What is omitted: the scene geometry (the layers and primitives of every scene) and
 * the fifty-two subtitle cues. Neither carries an identity this module reads — the
 * location of a chapter is the paragraph id, of a shot the shot id and of a scene the
 * scene id — and the geometry is kept by the `nl007-pmi-storyboard-fragment` fixture
 * for the tests that do need it.
 *
 * `provenance` pins where the data came from and what a reader with the source artifact
 * can recompute: the scene `shot_start_frame` values are the source's own absolute
 * frame positions, so they are the independent check that the frame layout derived
 * from the shot durations is the layout the producer actually published.
 */

export interface ChapterBoardScene {
  readonly scene_id: string;
  readonly shot_id: string;
  readonly paragraph_id: string;
  readonly duration_frames: number;
  readonly timing_binding: {
    readonly narration_sha256: string;
    readonly shot_start_frame: number;
    readonly subtitle_cues_sha256: string;
  };
}

export const NL013_BOARD_PROVENANCE = {
  fixture: 'narralens.agent-driven.test-fixture@1',
  description:
    'The whole NL-007 script (6 paragraphs) and the whole NL-007 storyboard (11 shots, 5 scenes), '
    + 'verbatim in their identities, bindings and durations. The scene geometry and the 52 subtitle cues are omitted.',
  source_script_artifact: 'docs/execution/nl-007-personal-v1/runtime/actual-script-artifact.json',
  source_script_artifact_sha256: 'e80c4834e23e990fc8faea858405710c989e8e904ce56daa148eccf880df1013',
  source_storyboard_artifact: 'docs/execution/nl-007-personal-v1/runtime/actual-storyboard-artifact.json',
  source_storyboard_artifact_sha256: 'fc83b0d100179492ac3b849d2034ae478420859f2e8a578b73db2987aeac0fe4',
  source_ref: {
    id: 'artifact-75fb7e59-2a6d-4fce-96dc-3b664c7e2099',
    version: 1,
    sha256: '97de701f7b0ed9a1f978962f769498bb1eae05e5f02435725d57cfd16fd36225',
  },
  fps: 30,
  total_frames: 4549,
  omitted: 'the geometry of the 5 scenes (layers and primitives) and the 52 subtitle cues',
  verification:
    'Every scene keeps the source\'s own timing_binding.shot_start_frame. The frame layout the chapter index '
    + 'derives from the shot durations has to reproduce those five absolute positions exactly.',
} as const;

/** The real script of the NL-007 board: six paragraphs, the film's only stable identity. */
export const NL013_SCRIPT = {
  kind: 'script',
  paragraphs: [
    {
      paragraph_id: 'p-nl007-c01',
      text: '你看车间，机器已经转起来了。再问一句，订单呢？这两件事可以同时给你不同的答案。要判断复苏，我们得先搞清楚，手里拿的是哪一把尺。',
    },
    {
      paragraph_id: 'p-nl007-c02',
      text: '四类经济周期，是四个时间尺度。库存调得快，企业买设备要慢一些，从盖房子到整个行业调整，通常更长。再往外，是技术变迁塑造的长周期。它们可以一起影响经济，也可以各走各的。一条 GDP 曲线，拆出几条波形，不能替代库存、设备和房地产的数据。',
    },
    {
      paragraph_id: 'p-nl007-c03',
      text: '美林时钟换了一个问题。它看的是增长相对趋势在改善还是转弱，通胀在往上走还是往下走。原版用美国历史数据归纳了四个阶段。名字可以记，别急着给国家贴标签。增长数字高一点，和增长正在改善，是两件事。',
    },
    {
      paragraph_id: 'p-nl007-c04',
      text: '回到中国。二〇二六年十一月，制造业生产指数是五十点五，新订单只有四十九点四。一边在扩张，一边还在五十这条线下面。十月居民消费价格同比涨了百分之零点七。它给了我们一条价格线索，但单月的价格和景气数据，还不能给整个经济盖章。',
    },
    {
      paragraph_id: 'p-nl007-c05',
      text: '跨国比较也有个容易踩的坑。再看美国劳工统计局。二〇二六年十月的总体消费价格同比，没公布。因为一年前的调查缺了数据。这一格留空。拿美国的环比填进去，两个数字再整齐，也答不了同一个问题。',
    },
    {
      paragraph_id: 'p-nl007-c06',
      text: '所以，弱修复可以是一个待检验的判断。下一步，我会盯订单能不能跟上生产，价格回升能不能持续。看到这两条线都在变，才值得重新问一句，复苏是不是接上了。',
    },
  ],
} as const;

/** The real storyboard of the NL-007 board: eleven shots, five bound scenes. */
export const NL013_BOARD = {
  kind: 'storyboard',
  fps: 30,
  shots: [
    { shot_id: 'nl007-practical-1', paragraph_id: 'p-nl007-c01', asset_id: 'asset_564abdc703c8ffd557c083dcea4db2d86370229b883bf2f413b5c333', duration_frames: 300, caption: '', concept_text: '' },
    { shot_id: 'nl007-mechanism-motion-1', paragraph_id: 'p-nl007-c01', asset_id: 'asset_f6201a3a1dcc3b131b2cc37486f1b7711e5fd5b7e8d6a51a9e0e21d3', duration_frames: 140, caption: '', concept_text: '' },
    { shot_id: 'nl007-mechanism-hold-1', paragraph_id: 'p-nl007-c01', asset_id: 'asset_d2f09ad9e9ee7873ccafbba59e04b93d86c0dea2418b48301848e98f', duration_frames: 90, caption: '', concept_text: '' },
    { shot_id: 'shot-nl007-c01', paragraph_id: 'p-nl007-c02', asset_id: 'asset_5b679699fcb3fbe765bb4eac8b4cdbb1dfc249d188b82f58eff27640', duration_frames: 968, caption: '', concept_text: '' },
    { shot_id: 'shot-nl007-c02', paragraph_id: 'p-nl007-c03', asset_id: 'asset_dccf71ea762c7a219b8e770838078832eb5d0db4bbd31e196e3e60df', duration_frames: 778, caption: '', concept_text: '' },
    { shot_id: 'shot-nl007-pmi', paragraph_id: 'p-nl007-c04', asset_id: 'asset_685b9d791fc781426b97425d64465224d6c84f8694fe771336128e62', duration_frames: 484, caption: '', concept_text: '' },
    { shot_id: 'shot-nl007-china-cpi', paragraph_id: 'p-nl007-c04', asset_id: 'asset_b008ee7ae88d69cb2cdeeb8f04ad72dd6df950f70cd81e3605697a63', duration_frames: 433, caption: '', concept_text: '' },
    { shot_id: 'shot-nl007-comparability', paragraph_id: 'p-nl007-c05', asset_id: 'asset_60d7454c6db32e42b45d5ee2ea995edd8badfaacea9b2136f52e1bf0', duration_frames: 756, caption: '', concept_text: '' },
    { shot_id: 'nl007-practical-6', paragraph_id: 'p-nl007-c06', asset_id: 'asset_564abdc703c8ffd557c083dcea4db2d86370229b883bf2f413b5c333', duration_frames: 210, caption: '', concept_text: '' },
    { shot_id: 'nl007-mechanism-motion-6', paragraph_id: 'p-nl007-c06', asset_id: 'asset_f6201a3a1dcc3b131b2cc37486f1b7711e5fd5b7e8d6a51a9e0e21d3', duration_frames: 140, caption: '', concept_text: '' },
    { shot_id: 'nl007-mechanism-hold-6', paragraph_id: 'p-nl007-c06', asset_id: 'asset_d2f09ad9e9ee7873ccafbba59e04b93d86c0dea2418b48301848e98f', duration_frames: 250, caption: '', concept_text: '' },
  ],
  scenes: [
    {
      scene_id: 'scene-nl007-c01-scale', shot_id: 'shot-nl007-c01', paragraph_id: 'p-nl007-c02', duration_frames: 968,
      timing_binding: {
        narration_sha256: 'bfa3f4cd09ebf75e3996ca5a4957f1334a7d1f30838470385ce584edfeea56d9',
        shot_start_frame: 530,
        subtitle_cues_sha256: '48eb78d87651eda588a6bea990d2f3a8e88cf5bdeafdf914d502be79bf335b8e',
      },
    },
    {
      scene_id: 'scene-nl007-c02-clock', shot_id: 'shot-nl007-c02', paragraph_id: 'p-nl007-c03', duration_frames: 778,
      timing_binding: {
        narration_sha256: 'bfa3f4cd09ebf75e3996ca5a4957f1334a7d1f30838470385ce584edfeea56d9',
        shot_start_frame: 1498,
        subtitle_cues_sha256: '48eb78d87651eda588a6bea990d2f3a8e88cf5bdeafdf914d502be79bf335b8e',
      },
    },
    {
      scene_id: 'scene-nl007-pmi', shot_id: 'shot-nl007-pmi', paragraph_id: 'p-nl007-c04', duration_frames: 484,
      timing_binding: {
        narration_sha256: 'bfa3f4cd09ebf75e3996ca5a4957f1334a7d1f30838470385ce584edfeea56d9',
        shot_start_frame: 2276,
        subtitle_cues_sha256: '48eb78d87651eda588a6bea990d2f3a8e88cf5bdeafdf914d502be79bf335b8e',
      },
    },
    {
      scene_id: 'scene-nl007-china-cpi', shot_id: 'shot-nl007-china-cpi', paragraph_id: 'p-nl007-c04', duration_frames: 433,
      timing_binding: {
        narration_sha256: 'bfa3f4cd09ebf75e3996ca5a4957f1334a7d1f30838470385ce584edfeea56d9',
        shot_start_frame: 2760,
        subtitle_cues_sha256: '48eb78d87651eda588a6bea990d2f3a8e88cf5bdeafdf914d502be79bf335b8e',
      },
    },
    {
      scene_id: 'scene-nl007-comparability', shot_id: 'shot-nl007-comparability', paragraph_id: 'p-nl007-c05', duration_frames: 756,
      timing_binding: {
        narration_sha256: 'bfa3f4cd09ebf75e3996ca5a4957f1334a7d1f30838470385ce584edfeea56d9',
        shot_start_frame: 3193,
        subtitle_cues_sha256: '48eb78d87651eda588a6bea990d2f3a8e88cf5bdeafdf914d502be79bf335b8e',
      },
    },
  ],
} as const;
