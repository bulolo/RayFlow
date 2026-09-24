import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ResourceNameCell } from './resource-name-cell';

describe('resource name and description', () => {
  it('renders the description below the name and preserves badges', () => {
    const html = renderToStaticMarkup(<ResourceNameCell name="paimon" description="测试环境" badge={<span>系统</span>} />);
    expect(html).toContain('paimon');
    expect(html).toContain('系统');
    expect(html).toContain('测试环境');
    expect(html.indexOf('paimon')).toBeLessThan(html.indexOf('测试环境'));
    expect(html).toContain('whitespace-pre-wrap');
  });

  it('omits blank descriptions and escapes markup', () => {
    expect(renderToStaticMarkup(<ResourceNameCell name="server" description="  " />)).not.toContain('whitespace-pre-wrap');
    expect(renderToStaticMarkup(<ResourceNameCell description="<script>test</script>" />)).toContain('&lt;script&gt;');
  });
});
