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
 * 流式正向枚举 + 原文优先立即过滤引擎。
 *
 * 1. 仅物化被其他规则 `subs` 引用的组（`referenced`）；
 * 2. 对 `completed-only` 规则使用显式下标进位循环枚举笛卡尔积，先拼接原文并查 `inputValues.has(src)`，
 *    命中输入集合后才合并命名空间与拼接译文；
 * 3. 与 C++ / `forward` / `pattern` 保持完全一致的 `(gen, ri, combo)` 优先级与 `conflictKeys` 口径，
 *    内存只与被引用组及实际命中数成正比，适合作为 `pattern` 溢出/超预算的安全回退引擎。
 */
export function generateWithStream(
  configOrModel: ProjectConfigV2 | GeneratorModel,
  sourceEntries: readonly LangEntry[],
  fallbackEntries: readonly LangEntry[],
): GenerationResult {
  const timer = createTimer('stream');
  const model = isGeneratorModel(configOrModel) ? configOrModel : buildModel(configOrModel);
  timer.mark('model');

  const inputValues = new Set<string>();
  for (const entry of sourceEntries) inputValues.add(entry.value);

  const referenced = new Set<string>();
  for (const generator of model.gens) {
    if (generator.kind !== 'rule') continue;
    for (const rule of generator.payload) {
      for (const sub of rule.subs) referenced.add(sub);
    }
  }

  const candidatesByValue = new Map<string, Candidate[]>();
  const addCandidate = (source: string, candidate: Candidate) => {
    let list = candidatesByValue.get(source);
    if (!list) candidatesByValue.set(source, (list = []));
    list.push(candidate);
  };

  for (const group of referenced) {
    const entries = model.resolveGroup(group);
    for (const entry of entries) {
      if (!model.gens[entry.gen]?.completed) continue;
      if (!inputValues.has(entry.s)) continue;
      addCandidate(entry.s, {
        target: entry.t,
        namespace: entry.ns,
        idx: entry.idx,
        generatorId: entry.gen,
        rule: entry.ri,
        combo: entry.combo,
      });
    }
  }
  timer.mark('referenced');

  for (const generator of model.gens) {
    if (!generator.completed || referenced.has(generator.group)) continue;

    if (generator.kind === 'dict') {
      let combo = 0;
      for (const [source, target] of generator.payload) {
        if (inputValues.has(source)) {
          addCandidate(source, {
            target,
            namespace: generator.namespace,
            idx: combo,
            generatorId: generator.id,
            rule: 0,
            combo,
          });
        }
        combo++;
      }
      continue;
    }

    for (const [ri, rule] of generator.payload.entries()) {
      if (rule.subs.length === 0) continue;
      const arrays = rule.subs.map((sub) => model.resolveGroup(sub));
      if (arrays.some((array) => array.length === 0)) continue;

      const srcParts = model.compileTemplate(rule.s);
      const tgtParts = model.compileTemplate(rule.t);
      const count = arrays.length;
      const pos = Array.from({ length: count }, () => 0);
      let combo = 0;

      while (true) {
        let source = '';
        for (const part of srcParts) {
          source += typeof part === 'number' ? arrays[part]![pos[part]!]!.s : part;
        }

        if (inputValues.has(source)) {
          let namespace = generator.namespace;
          let valid = true;
          for (let slot = 0; slot < count; slot++) {
            const next = model.combineNs(namespace, arrays[slot]![pos[slot]!]!.ns);
            if (next === null) {
              valid = false;
              break;
            }
            namespace = next;
          }
          if (valid) {
            let target = '';
            for (const part of tgtParts) {
              target += typeof part === 'number' ? arrays[part]![pos[part]!]!.t : part;
            }
            addCandidate(source, {
              target,
              namespace,
              idx: combo,
              generatorId: generator.id,
              rule: ri,
              combo,
            });
          }
        }

        combo++;
        let slot = count - 1;
        while (slot >= 0) {
          pos[slot]!++;
          if (pos[slot]! < arrays[slot]!.length) break;
          pos[slot] = 0;
          slot--;
        }
        if (slot < 0) break;
      }
    }
  }
  timer.mark('stream');

  const applied = applyCandidatesWithModel(model, sourceEntries, candidatesByValue, buildFallbackMap(fallbackEntries));
  timer.mark('apply');

  return {
    ...applied,
    candidatesByValue,
    timings: timer.finish(),
    budgetExceededKeys: 0,
  };
}
