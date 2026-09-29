import { describe, expect, it } from 'vitest';
import { isFlinkJarCompatible } from './flink-jar-compatibility';

describe('Flink JAR compatibility', () => {
  it('supports major, line and exact patch metadata without crossing a line', () => {
    for (const metadata of ['2.x', '2.2', '2.2.x', '2.2.1']) expect(isFlinkJarCompatible(metadata, '2.2.1')).toBe(true);
    for (const metadata of ['2.3', '2.3.x', '2.2.2', undefined, '']) expect(isFlinkJarCompatible(metadata, '2.2.1')).toBe(false);
    expect(isFlinkJarCompatible('2.2', '2.20.0')).toBe(false);
    expect(isFlinkJarCompatible('2.4.x', '2.4.0')).toBe(true);
  });
  it('allows choosing dependencies before a runtime is selected', () => {
    expect(isFlinkJarCompatible('2.3.x', undefined)).toBe(true);
  });
});
