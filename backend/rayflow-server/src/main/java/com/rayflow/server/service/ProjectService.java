package com.rayflow.server.service;

import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.server.mapper.ProjectMapper;
import com.rayflow.server.model.entity.Project;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

/**
 * 项目服务
 */
@Slf4j
@Service
public class ProjectService extends ServiceImpl<ProjectMapper, Project> {
}
