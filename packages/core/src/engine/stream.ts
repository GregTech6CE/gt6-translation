import type { ProjectConfigV2 } from '../types/config';
import type { LangEntry } from '../types/lang';
import type { GenerationResult } from './apply';
import { applyCandidatesWithModel, buildFallbackMap } from './apply';
import type { Candidate } from './matcher';
import type { GeneratorModel, ResolvedEntry, TemplatePart } from './model';
import { buildModel } from './model';
import { createTimer } from './timing';

function isGeneratorModel(input: ProjectConfigV2 | GeneratorModel): input is GeneratorModel {
  return 'resolveGroup' in input;
}

function cmpCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function reverseStr(s: string): string {
  let out = '';
  for (let i = s.length - 1; i >= 0; i--) out += s[i]!;
  return out;
}

function lowerBound(sorted: readonly string[], prefix: string): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid]! < prefix) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

interface PrefixBucketIndex {
  readonly nonEmpty: boolean;
  hasPrefix(prefix: string): boolean;
}

function buildPrefixIndex(values: Iterable<string>): PrefixBucketIndex {
  const buckets = new Map<number, string[]>();
  let total = 0;
  for (const v of values) {
    total++;
    if (v.length === 0) continue;
    const ch = v.charCodeAt(0);
    let list = buckets.get(ch);
    if (!list) buckets.set(ch, (list = []));
    list.push(v);
  }
  for (const list of buckets.values()) list.sort(cmpCodeUnit);
  const nonEmpty = total > 0;
  return {
    nonEmpty,
    hasPrefix(prefix: string): boolean {
      if (prefix.length === 0) return nonEmpty;
      const list = buckets.get(prefix.charCodeAt(0));
      if (!list) return false;
      const idx = lowerBound(list, prefix);
      return idx < list.length && list[idx]!.startsWith(prefix);
    },
  };
}

interface SuffixBucketIndex {
  hasSuffix(suffix: string): boolean;
}

function buildSuffixIndex(values: Iterable<string>): SuffixBucketIndex {
  const buckets = new Map<number, string[]>();
  let total = 0;
  for (const v of values) {
    total++;
    if (v.length === 0) continue;
    const ch = v.charCodeAt(v.length - 1);
    let list = buckets.get(ch);
    if (!list) buckets.set(ch, (list = []));
    list.push(reverseStr(v));
  }
  for (const list of buckets.values()) list.sort(cmpCodeUnit);
  const nonEmpty = total > 0;
  return {
    hasSuffix(suffix: string): boolean {
      if (suffix.length === 0) return nonEmpty;
      const list = buckets.get(suffix.charCodeAt(suffix.length - 1));
      if (!list) return false;
      const rev = reverseStr(suffix);
      const idx = lowerBound(list, rev);
      return idx < list.length && list[idx]!.startsWith(rev);
    },
  };
}

interface IndexedEntry {
  readonly origIdx: number;
  readonly entry: ResolvedEntry;
}

function findAnchorSlots(srcParts: readonly TemplatePart[]): {
  leadLit: string;
  firstSlot: number;
  afterFirstLit: string;
  beforeLastLit: string;
  lastSlot: number;
  trailLit: string;
} {
  let leadLit = '';
  let firstSlot = -1;
  let afterFirstLit = '';
  for (let i = 0; i < srcParts.length; i++) {
    const p = srcParts[i]!;
    if (typeof p === 'number') {
      firstSlot = p;
      const next = srcParts[i + 1];
      if (typeof next === 'string') afterFirstLit = next;
      break;
    }
    leadLit += p;
  }

  let trailLit = '';
  let lastSlot = -1;
  let beforeLastLit = '';
  for (let i = srcParts.length - 1; i >= 0; i--) {
    const p = srcParts[i]!;
    if (typeof p === 'number') {
      lastSlot = p;
      const prev = srcParts[i - 1];
      if (typeof prev === 'string') beforeLastLit = prev;
      break;
    }
    trailLit = p + trailLit;
  }

  return { leadLit, firstSlot, afterFirstLit, beforeLastLit, lastSlot, trailLit };
}

/** 单条规则原始笛卡尔积超过此阈值时，才按需惰性构建前缀/后缀索引做锚点剪枝。 */
const PREFIX_PRUNE_THRESHOLD = 250_000;
const SUFFIX_PRUNE_THRESHOLD = 250_000;

/**
 * 双向（前缀 + 按需后缀）锚点剪枝流式引擎。
 *
 * 1. 仅物化被其他规则 `subs` 引用的组（`referenced`）；
 * 2. 对输入原文集构建按首字符分桶的 UTF-16 有序前缀索引（及大扇出规则惰性构建的后缀索引），
 *    在进入笛卡尔积前直接过滤首/尾槽位候选并保留原始 `origIdx` 精确还原 `combo`；
 * 3. 与 C++ / `forward` / `pattern` 保持 100% 一致的 `(gen, ri, combo)` 优先级与 `conflictKeys` 口径，
 *    兼顾 `real`/`scale4` 绝对速度与 `explode`（400 万对高扇出）亚秒级剪枝能力。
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
  let prefixIndex: PrefixBucketIndex | undefined;
  const getPrefixIndex = (): PrefixBucketIndex => {
    if (!prefixIndex) prefixIndex = buildPrefixIndex(inputValues);
    return prefixIndex;
  };
  let suffixIndex: SuffixBucketIndex | undefined;
  const getSuffixIndex = (): SuffixBucketIndex => {
    if (!suffixIndex) suffixIndex = buildSuffixIndex(inputValues);
    return suffixIndex;
  };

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

      // 单槽规则直接线性扫描，无需索引构建或笛卡尔积
      if (count === 1) {
        const arr = arrays[0]!;
        if (prefixIndex !== undefined) {
          const anchor = findAnchorSlots(srcParts);
          if (anchor.leadLit.length > 0 && !prefixIndex.hasPrefix(anchor.leadLit)) continue;
        }
        for (let i = 0; i < arr.length; i++) {
          const item = arr[i]!;
          let source = '';
          for (let p = 0; p < srcParts.length; p++) {
            const part = srcParts[p]!;
            source += typeof part === 'number' ? item.s : part;
          }
          if (!inputValues.has(source)) continue;
          const namespace = model.combineNs(generator.namespace, item.ns);
          if (namespace === null) continue;
          let target = '';
          for (let p = 0; p < tgtParts.length; p++) {
            const part = tgtParts[p]!;
            target += typeof part === 'number' ? item.t : part;
          }
          addCandidate(source, {
            target,
            namespace,
            idx: i,
            generatorId: generator.id,
            rule: ri,
            combo: i,
          });
        }
        continue;
      }

      // 计算原始笛卡尔积规模：中小规则直接走紧凑循环（避免为真实语料白建 100k 排序索引）；
      // 高扇出规则（如 explode 400 万对）按需惰性构建前缀/后缀索引做双向锚点剪枝。
      let rawProduct = 1;
      for (let s = 0; s < count; s++) rawProduct *= arrays[s]!.length;

      if (rawProduct <= PREFIX_PRUNE_THRESHOLD && prefixIndex === undefined) {
        if (count === 2) {
          const arr0 = arrays[0]!;
          const arr1 = arrays[1]!;
          const len1 = arr1.length;
          const genNs = generator.namespace;
          for (let i0 = 0; i0 < arr0.length; i0++) {
            const e0 = arr0[i0]!;
            const ns0 = model.combineNs(genNs, e0.ns);
            if (ns0 === null) continue;
            const baseCombo = i0 * len1;
            for (let i1 = 0; i1 < len1; i1++) {
              const e1 = arr1[i1]!;
              let source = '';
              for (let p = 0; p < srcParts.length; p++) {
                const part = srcParts[p]!;
                source += typeof part === 'number' ? (part === 0 ? e0.s : e1.s) : part;
              }
              if (!inputValues.has(source)) continue;
              const namespace = model.combineNs(ns0, e1.ns);
              if (namespace === null) continue;
              let target = '';
              for (let p = 0; p < tgtParts.length; p++) {
                const part = tgtParts[p]!;
                target += typeof part === 'number' ? (part === 0 ? e0.t : e1.t) : part;
              }
              const combo = baseCombo + i1;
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
          continue;
        }

        const pos = Array.from({ length: count }, () => 0);
        let combo = 0;
        while (true) {
          let source = '';
          for (let p = 0; p < srcParts.length; p++) {
            const part = srcParts[p]!;
            source += typeof part === 'number' ? arrays[part]![pos[part]!]!.s : part;
          }
          if (inputValues.has(source)) {
            let namespace: string | null = generator.namespace;
            for (let slot = 0; slot < count; slot++) {
              namespace = model.combineNs(namespace, arrays[slot]![pos[slot]!]!.ns);
              if (namespace === null) break;
            }
            if (namespace !== null) {
              let target = '';
              for (let p = 0; p < tgtParts.length; p++) {
                const part = tgtParts[p]!;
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
        continue;
      }

      const pIdx = getPrefixIndex();
      const anchor = findAnchorSlots(srcParts);
      if (anchor.leadLit.length > 0 && !pIdx.hasPrefix(anchor.leadLit)) continue;

      // 计算原始槽位 stride，确保剪枝后命中条目的 combo 与原版完全一致
      const strides = Array.from({ length: count }, () => 1);
      for (let s = count - 2; s >= 0; s--) {
        strides[s] = strides[s + 1]! * arrays[s + 1]!.length;
      }

      const filtered: Array<IndexedEntry[] | undefined> = Array.from({ length: count }, () => undefined);
      let empty = false;

      // 1. 首槽前缀锚点剪枝
      if (anchor.firstSlot >= 0) {
        const raw = arrays[anchor.firstSlot]!;
        const kept: IndexedEntry[] = [];
        for (let i = 0; i < raw.length; i++) {
          const item = raw[i]!;
          if (pIdx.hasPrefix(anchor.leadLit + item.s + anchor.afterFirstLit)) {
            kept.push({ origIdx: i, entry: item });
          }
        }
        if (kept.length === 0) continue;
        filtered[anchor.firstSlot] = kept;
      }

      let product = 1;
      for (let s = 0; s < count; s++) {
        const len = filtered[s] ? filtered[s]!.length : arrays[s]!.length;
        product *= len;
      }

      // 2. 若过滤后组合数仍超过阈值（或后缀索引已就绪），再做尾槽后缀锚点剪枝
      if (anchor.lastSlot >= 0 && (product > SUFFIX_PRUNE_THRESHOLD || suffixIndex !== undefined)) {
        const sIdx = getSuffixIndex();
        if (anchor.trailLit.length > 0 && !sIdx.hasSuffix(anchor.trailLit)) continue;
        const baseList: IndexedEntry[] =
          filtered[anchor.lastSlot] ?? arrays[anchor.lastSlot]!.map((entry, origIdx) => ({ origIdx, entry }));
        const kept: IndexedEntry[] = [];
        for (let i = 0; i < baseList.length; i++) {
          const item = baseList[i]!;
          if (sIdx.hasSuffix(anchor.beforeLastLit + item.entry.s + anchor.trailLit)) {
            kept.push(item);
          }
        }
        if (kept.length === 0) continue;
        filtered[anchor.lastSlot] = kept;
      }

      for (let s = 0; s < count; s++) {
        if (!filtered[s]) {
          const raw = arrays[s]!;
          const wrapped: IndexedEntry[] = [];
          for (let i = 0; i < raw.length; i++) wrapped.push({ origIdx: i, entry: raw[i]! });
          filtered[s] = wrapped;
        }
        if (filtered[s]!.length === 0) {
          empty = true;
          break;
        }
      }
      if (empty) continue;

      // 2-slot 特化快路径（覆盖绝大多数规则）
      if (count === 2) {
        const list0 = filtered[0]!;
        const list1 = filtered[1]!;
        const stride0 = strides[0]!;
        const genNs = generator.namespace;
        for (let i0 = 0; i0 < list0.length; i0++) {
          const item0 = list0[i0]!;
          const e0 = item0.entry;
          const ns0 = model.combineNs(genNs, e0.ns);
          if (ns0 === null) continue;
          const baseCombo = item0.origIdx * stride0;
          for (let i1 = 0; i1 < list1.length; i1++) {
            const item1 = list1[i1]!;
            const e1 = item1.entry;
            let source = '';
            for (let p = 0; p < srcParts.length; p++) {
              const part = srcParts[p]!;
              source += typeof part === 'number' ? (part === 0 ? e0.s : e1.s) : part;
            }
            if (!inputValues.has(source)) continue;
            const namespace = model.combineNs(ns0, e1.ns);
            if (namespace === null) continue;
            let target = '';
            for (let p = 0; p < tgtParts.length; p++) {
              const part = tgtParts[p]!;
              target += typeof part === 'number' ? (part === 0 ? e0.t : e1.t) : part;
            }
            const combo = baseCombo + item1.origIdx;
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
        continue;
      }

      // 通用 k >= 3 槽位：复用下标进位循环
      const pos = Array.from({ length: count }, () => 0);
      while (true) {
        let source = '';
        for (let p = 0; p < srcParts.length; p++) {
          const part = srcParts[p]!;
          source += typeof part === 'number' ? filtered[part]![pos[part]!]!.entry.s : part;
        }

        if (inputValues.has(source)) {
          let namespace: string | null = generator.namespace;
          for (let slot = 0; slot < count; slot++) {
            namespace = model.combineNs(namespace, filtered[slot]![pos[slot]!]!.entry.ns);
            if (namespace === null) break;
          }
          if (namespace !== null) {
            let target = '';
            for (let p = 0; p < tgtParts.length; p++) {
              const part = tgtParts[p]!;
              target += typeof part === 'number' ? filtered[part]![pos[part]!]!.entry.t : part;
            }
            let combo = 0;
            for (let slot = 0; slot < count; slot++) {
              combo += filtered[slot]![pos[slot]!]!.origIdx * strides[slot]!;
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

        let slot = count - 1;
        while (slot >= 0) {
          pos[slot]!++;
          if (pos[slot]! < filtered[slot]!.length) break;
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
