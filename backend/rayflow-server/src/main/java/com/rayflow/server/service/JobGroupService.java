package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.JobGroupMapper;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobGroup;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class JobGroupService extends ServiceImpl<JobGroupMapper, JobGroup> {

    private static final String RESERVED_ROOT_GROUP = "未分组";

    private final TenantAccessService tenantAccessService;
    private final JobMapper jobMapper;

    public List<String> listCurrentTenantGroups() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Set<String> paths = new LinkedHashSet<>();
        list(new LambdaQueryWrapper<JobGroup>()
                .eq(JobGroup::getTenantId, tenantId)
                .orderByAsc(JobGroup::getGroupPath))
                .forEach(group -> addPathAndParents(paths, normalize(group.getGroupPath())));

        List<Job> jobs = jobMapper.selectList(new QueryWrapper<Job>()
                .select("DISTINCT job_group")
                .eq("tenant_id", tenantId)
                .isNotNull("job_group")
                .ne("job_group", ""));
        jobs.forEach(job -> addPathAndParents(paths, normalize(job.getJobGroup())));
        return paths.stream().sorted(Comparator.naturalOrder()).toList();
    }

    @Transactional
    public void createGroup(String value) {
        String path = validate(value);
        if (RESERVED_ROOT_GROUP.equals(path)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "该目录名称为系统保留名称");
        }
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long userId = tenantAccessService.requireCurrentUser().getId();
        Set<String> paths = new LinkedHashSet<>();
        addPathAndParents(paths, path);
        for (String item : paths) {
            baseMapper.insertIfAbsent(tenantId, item, userId);
        }
    }

    @Transactional
    public void deleteGroup(String value) {
        String path = validate(value);
        if (RESERVED_ROOT_GROUP.equals(path)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "未分组目录不能删除");
        }
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Long jobCount = jobMapper.selectCount(new LambdaQueryWrapper<Job>()
                .eq(Job::getTenantId, tenantId)
                .and(query -> query.eq(Job::getJobGroup, path)
                        .or()
                        .apply("left(job_group, char_length({0}) + 1) = concat({0}, '/')", path)));
        if (jobCount != null && jobCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "目录中仍有作业，请先删除或移动作业");
        }
        remove(new LambdaQueryWrapper<JobGroup>()
                .eq(JobGroup::getTenantId, tenantId)
                .and(query -> query.eq(JobGroup::getGroupPath, path)
                        .or()
                        .apply("left(group_path, char_length({0}) + 1) = concat({0}, '/')", path)));
    }

    @Transactional
    public void moveGroup(String sourceValue, String targetValue) {
        String source = validate(sourceValue);
        String target = validate(targetValue);
        if (source.equals(target) || target.startsWith(source + "/")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不能将目录移动到自己或自己的子目录中");
        }
        if (RESERVED_ROOT_GROUP.equals(source)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "未分组目录不能移动");
        }
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        List<JobGroup> current = list(new LambdaQueryWrapper<JobGroup>()
                .eq(JobGroup::getTenantId, tenantId));
        List<String> moving = current.stream()
                .map(JobGroup::getGroupPath)
                .filter(path -> path.equals(source) || path.startsWith(source + "/"))
                .toList();

        for (String path : current.stream().map(JobGroup::getGroupPath).toList()) {
            if (path.equals(source) || path.startsWith(source + "/")) continue;
            if (path.equals(target) || path.startsWith(target + "/")) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "目标位置已存在同名目录");
            }
        }
        Long conflictingJobs = jobMapper.selectCount(new LambdaQueryWrapper<Job>()
                .eq(Job::getTenantId, tenantId)
                .and(query -> query.eq(Job::getJobGroup, target)
                        .or()
                        .apply("left(job_group, char_length({0}) + 1) = concat({0}, '/')", target)));
        if (conflictingJobs != null && conflictingJobs > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "目标位置已存在同名作业目录");
        }

        Set<String> nextPaths = new LinkedHashSet<>();
        addPathAndParents(nextPaths, target);
        for (String path : moving) addPathAndParents(nextPaths, remap(path, source, target));
        if (nextPaths.stream().anyMatch(path -> path.length() > 128)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "移动后的目录不能超过 128 字符");
        }

        remove(new LambdaQueryWrapper<JobGroup>()
                .eq(JobGroup::getTenantId, tenantId)
                .and(query -> query.eq(JobGroup::getGroupPath, source)
                        .or()
                        .apply("left(group_path, char_length({0}) + 1) = concat({0}, '/')", source)));

        Long userId = tenantAccessService.requireCurrentUser().getId();
        for (String path : nextPaths) baseMapper.insertIfAbsent(tenantId, path, userId);
    }

    private static String validate(String value) {
        String path = normalize(value);
        if (!StringUtils.hasText(path)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业目录不能为空");
        }
        if (path.length() > 128) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业目录不能超过 128 字符");
        }
        return path;
    }

    private static String normalize(String value) {
        if (!StringUtils.hasText(value)) return "";
        List<String> parts = new ArrayList<>();
        for (String part : value.split("/")) {
            String trimmed = part.trim();
            if (!trimmed.isEmpty()) parts.add(trimmed);
        }
        return String.join("/", parts);
    }

    private static void addPathAndParents(Set<String> paths, String path) {
        if (!StringUtils.hasText(path)) return;
        String current = "";
        for (String part : path.split("/")) {
            current = current.isEmpty() ? part : current + "/" + part;
            paths.add(current);
        }
    }

    private static String remap(String path, String source, String target) {
        if (path.equals(source)) return target;
        return target + path.substring(source.length());
    }
}
