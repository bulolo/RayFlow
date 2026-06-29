package com.rayflow.server.service;

import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.server.mapper.FlussTopicMapper;
import com.rayflow.server.model.entity.FlussTopic;
import org.springframework.stereotype.Service;

/**
 * Fluss Topic 服务
 */
@Service
public class FlussTopicService extends ServiceImpl<FlussTopicMapper, FlussTopic> {
}
