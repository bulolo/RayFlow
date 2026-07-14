import { describe, expect, it } from 'vitest';
import { formatJsonObject, validateJsonObject } from '@/features/resource-center/lib/resource-center-forms';

describe('Paimon advanced options JSON', () => {
  it('formats a JSON object with two-space indentation', () => {
    expect(formatJsonObject('{"s3.endpoint":"http://rustfs:9000","s3.path.style.access":"true"}')).toBe(`{
  "s3.endpoint": "http://rustfs:9000",
  "s3.path.style.access": "true"
}`);
  });

  it('keeps invalid input so the user can correct it', () => {
    expect(formatJsonObject('{"s3.endpoint":')).toBe('{"s3.endpoint":');
    expect(validateJsonObject('{"s3.endpoint":')).toBe('JSON 格式不正确');
  });

  it('only accepts JSON objects', () => {
    expect(validateJsonObject('["value"]')).toBe('请输入 JSON 对象');
    expect(validateJsonObject('')).toBeUndefined();
  });
});
