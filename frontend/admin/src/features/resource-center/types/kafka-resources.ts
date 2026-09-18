import { type KafkaTopicRequest } from '@/shared/api';

export type KafkaTopicForm = KafkaTopicRequest & { configsJson: string };

export type KafkaManageTab = 'brokers' | 'topics' | 'consumers';

export type KafkaTopicDetailTab = 'overview' | 'messages' | 'partitions' | 'configs';
