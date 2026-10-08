import type { DependencyArtifact } from '@/shared/api/flink-dependencies';

const MAVEN_CENTRAL_REPOSITORY_HOSTS = new Set(['repo.maven.apache.org', 'repo1.maven.org']);

export function dependencyFromMavenCentralLink(value: string): DependencyArtifact {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error('请粘贴有效的 Maven Central 组件页或 JAR 链接');
  }

  if (url.protocol !== 'https:' || url.username || url.password || url.port) {
    throw new Error('请使用 Maven Central 官方 HTTPS 链接');
  }

  const path = url.pathname.split('/').filter(Boolean);
  let groupId = '';
  let artifactId = '';
  let version = '';
  const hostname = url.hostname.toLowerCase();

  if (hostname === 'central.sonatype.com' && path[0] === 'artifact' && path.length === 4) {
    [, groupId, artifactId, version] = path;
  } else if (MAVEN_CENTRAL_REPOSITORY_HOSTS.has(hostname) && path[0] === 'maven2' && path.length >= 5) {
    const coordinates = path.slice(1);
    artifactId = coordinates.at(-3) ?? '';
    version = coordinates.at(-2) ?? '';
    const filename = coordinates.at(-1) ?? '';
    groupId = coordinates.slice(0, -3).join('.');
    if (filename !== `${artifactId}-${version}.jar`) {
      throw new Error('请使用主 JAR 文件链接，不支持 sources、javadoc 或 classifier 文件');
    }
  } else {
    throw new Error('请使用 central.sonatype.com 组件页或 Maven Central 主 JAR 链接');
  }

  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(artifactId) || artifactId.includes('..')
      || !/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/.test(groupId)
      || !/^[0-9][A-Za-z0-9._+-]{0,63}$/.test(version) || version.includes('..')) {
    throw new Error('链接中的 Maven 坐标格式不合法');
  }

  return {
    id: artifactId,
    name: artifactId,
    groupId,
    version,
    purpose: '',
    loadTarget: 'FLINK_LIB',
  };
}
