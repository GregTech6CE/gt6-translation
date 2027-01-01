import type { ProjectConfigV2 } from '../types/config';
import type { LangEntry } from '../types/lang';
import type { GenerationResult } from './apply';
import { applyCandidatesWithModel, buildFallbackMap } from './apply';
import type { Candidate } from './matcher';
import type { GeneratorModel } from './model';
import { buildModel } from './model';
import { createTimer } from './timing';

function isGeneratorModel(input: ProjectConfigV2 | GeneratorModel): input is GeneratorModel {
  return 'resolveGroup' in input;
}

/**
 * 忠实复刻原始 C++ 替换器（`Replacer::generate_map`）的全量正向物化引擎。
 *
 * 先展开全部 `completed` 生成器组的笛卡尔积存入 `Map<原文, Candidate[]>`，
 * 再对输入词条逐键查找、按命名空间前缀过滤并按 `(gen, ri, combo)` 取最后。
 * 内存随总生成对数 $P$ 线性增长，用作基准对照与原理解析基线。
 */
export function generateWithForward(
  configOrModel: ProjectConfigV2 | GeneratorModel,
  sourceEntries: readonly LangEntry[],
  fallbackEntries: readonly LangEntry[],
): GenerationResult {
  const timer = createTimer('forward');
  const model = isGeneratorModel(configOrModel) ? configOrModel : buildModel(configOrModel);
  timer.mark('model');

  const candidatesByValue = new Map<string, Candidate[]>();
  const completedGroups = new Set<string>();
  for (const generator of model.gens) {
    if (generator.completed) completedGroups.add(generator.group);
  }

  for (const group of completedGroups) {
    const entries = model.resolveGroup(group);
    for (const entry of entries) {
      if (!model.gens[entry.gen]?.completed) continue;
      let list = candidatesByValue.get(entry.s);
      if (!list) candidatesByValue.set(entry.s, (list = []));
      list.push({
        target: entry.t,
        namespace: entry.ns,
        idx: entry.idx,
        generatorId: entry.gen,
        rule: entry.ri,
        combo: entry.combo,
      });
    }
  }
  timer.mark('materialize');

  const applied = applyCandidatesWithModel(model, sourceEntries, candidatesByValue, buildFallbackMap(fallbackEntries));
  timer.mark('apply');

  return {
    ...applied,
    candidatesByValue,
    timings: timer.finish(),
    budgetExceededKeys: 0,
  };
}
