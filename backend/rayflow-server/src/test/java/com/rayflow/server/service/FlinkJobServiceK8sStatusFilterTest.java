package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper;
import com.rayflow.server.model.entity.FlinkJob;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.mockito.Answers;
import org.springframework.test.util.ReflectionTestUtils;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

class FlinkJobServiceK8sStatusFilterTest {

    @BeforeAll
    static void initializeTableMetadata() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), FlinkJob.class);
    }

    @Test
    void runningRequiresCurrentJobToStillBeRunning() {
        LambdaQueryWrapper<FlinkJob> wrapper = applyFilter("running");

        assertThat(wrapper.getSqlSegment())
                .contains("status")
                .contains("k8s_deployment_name")
                .contains("operator_status_snapshot")
                .contains("jobState")
                .contains("lifecycleState")
                .contains("jobManagerDeploymentStatus");
        assertThat(wrapper.getParamNameValuePairs().values())
                .contains("k8s-application", "RUNNING");
    }

    @Test
    void canceledUsesCurrentStatusInsteadOfStaleOperatorSnapshot() {
        LambdaQueryWrapper<FlinkJob> wrapper = applyFilter("canceled");

        assertThat(wrapper.getSqlSegment())
                .contains("status")
                .doesNotContain("operator_status_snapshot");
        assertThat(wrapper.getParamNameValuePairs().values())
                .contains("k8s-application", "CANCELED", "CANCELLED")
                .doesNotContain("RUNNING");
    }

    @Test
    void notRunningMatchesTheDeploymentNameUsedByTheTable() {
        LambdaQueryWrapper<FlinkJob> wrapper = applyFilter("not_running");

        assertThat(wrapper.getSqlSegment())
                .contains("k8s_deployment_name")
                .doesNotContain("flink_job_id");
    }

    @SuppressWarnings("unchecked")
    private LambdaQueryWrapper<FlinkJob> applyFilter(String filter) {
        FlinkJobService service = mock(FlinkJobService.class, Answers.CALLS_REAL_METHODS);
        LambdaQueryChainWrapper<FlinkJob> query = new LambdaQueryChainWrapper<>(FlinkJob.class);

        ReflectionTestUtils.invokeMethod(service, "applyK8sStatusFilter", query, filter);

        return (LambdaQueryWrapper<FlinkJob>) query.getWrapper();
    }
}
