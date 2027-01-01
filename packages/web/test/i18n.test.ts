import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { enUSMessages } from '../src/i18n/en-US';
import { formatTemplate, MESSAGES_BY_LOCALE, UI_LOCALES } from '../src/i18n/index';
import { jaJPMessages } from '../src/i18n/ja-JP';
import { zhCNMessages } from '../src/i18n/zh-CN';

function collectLeafKeys(obj: unknown, prefix = ''): string[] {
  if (obj === null || typeof obj !== 'object') return [prefix];
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object') {
      keys.push(...collectLeafKeys(v, next));
    } else {
      keys.push(next);
    }
  }
  return keys.sort();
}

describe('Web UI i18n dictionaries', () => {
  it('zh-CN, en-US, and ja-JP share identical nested key sets with non-empty values', () => {
    const zhKeys = collectLeafKeys(zhCNMessages);
    const enKeys = collectLeafKeys(enUSMessages);
    const jaKeys = collectLeafKeys(jaJPMessages);

    assert.ok(zhKeys.length > 80, `expected > 80 UI keys, got ${zhKeys.length}`);
    assert.deepEqual(enKeys, zhKeys, 'en-US keys must match zh-CN keys exactly');
    assert.deepEqual(jaKeys, zhKeys, 'ja-JP keys must match zh-CN keys exactly');

    for (const locale of UI_LOCALES) {
      const dict = MESSAGES_BY_LOCALE[locale];
      for (const path of zhKeys) {
        const value = path.split('.').reduce<unknown>((acc, seg) => (acc as Record<string, unknown>)[seg], dict);
        assert.equal(typeof value, 'string', `${locale}.${path} must be a string`);
        assert.ok((value as string).trim().length > 0, `${locale}.${path} must be non-empty`);
      }
    }
  });

  it('formatTemplate substitutes placeholders and preserves unknown tokens', () => {
    assert.equal(
      formatTemplate('Loaded: {label} ({count})', { label: 'GT6CE', count: 14071 }),
      'Loaded: GT6CE (14071)',
    );
    assert.equal(formatTemplate('Hello {missing}', {}), 'Hello {missing}');
  });
});
