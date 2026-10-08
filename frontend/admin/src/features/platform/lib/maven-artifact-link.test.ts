import { describe, expect, it } from 'vitest';
import { dependencyFromMavenCentralLink } from './maven-artifact-link';

describe('dependencyFromMavenCentralLink', () => {
  it('reads coordinates from the Maven Central component page', () => {
    expect(dependencyFromMavenCentralLink(
      'https://central.sonatype.com/artifact/org.apache.flink/flink-connector-kafka/5.0.0-2.2',
    )).toEqual({
      id: 'flink-connector-kafka',
      name: 'flink-connector-kafka',
      groupId: 'org.apache.flink',
      version: '5.0.0-2.2',
      purpose: '',
      loadTarget: 'FLINK_LIB',
    });
  });

  it('reads coordinates from a direct Maven Central JAR URL', () => {
    expect(dependencyFromMavenCentralLink(
      'https://repo.maven.apache.org/maven2/org/apache/flink/flink-connector-kafka/5.0.0-2.2/flink-connector-kafka-5.0.0-2.2.jar',
    )).toMatchObject({ groupId: 'org.apache.flink', id: 'flink-connector-kafka', version: '5.0.0-2.2' });
  });

  it('rejects non-Central sources and classifier artifacts', () => {
    expect(() => dependencyFromMavenCentralLink(
      'https://maven.aliyun.com/repository/public/org/apache/flink/flink-connector-kafka/5.0.0-2.2/flink-connector-kafka-5.0.0-2.2.jar',
    )).toThrow('Maven Central');
    expect(() => dependencyFromMavenCentralLink(
      'https://repo.maven.apache.org/maven2/org/apache/flink/flink-connector-kafka/5.0.0-2.2/flink-connector-kafka-5.0.0-2.2-sources.jar',
    )).toThrow('主 JAR');
  });
});
