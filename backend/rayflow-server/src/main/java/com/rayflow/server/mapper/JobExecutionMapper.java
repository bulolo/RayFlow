package com.rayflow.server.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.enums.FlinkExecutionStatus;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Result;
import org.apache.ibatis.annotations.Results;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.util.List;

@Mapper
public interface JobExecutionMapper extends BaseMapper<JobExecution> {

    @Results({
            @Result(property = "jobId", column = "jobId"),
            @Result(property = "startTime", column = "startTime"),
            @Result(property = "createdBy", column = "createdBy")
    })
    @Select("""
            <script>
            SELECT DISTINCT ON (job_id)
                   job_id AS "jobId",
                   COALESCE(start_time, created_at) AS "startTime",
                   created_by AS "createdBy"
              FROM rf_job_execution
             WHERE tenant_id = #{tenantId}
               AND deleted = 0
               AND job_id IN
               <foreach collection='jobIds' item='jobId' open='(' separator=',' close=')'>#{jobId}</foreach>
             ORDER BY job_id, COALESCE(start_time, created_at) DESC NULLS LAST, id DESC
            </script>
            """)
    List<JobExecution> selectLastRunTimes(@Param("jobIds") List<Long> jobIds, @Param("tenantId") Long tenantId);

    @Results({
            @Result(property = "jobId", column = "jobId"),
            @Result(property = "operatorStatusSnapshot", column = "operatorStatusSnapshot")
    })
    @Select("""
            <script>
            SELECT j.id AS "jobId", e.operator_status_snapshot AS "operatorStatusSnapshot"
              FROM rf_job j
              LEFT JOIN rf_job_execution e
                ON e.id = j.current_execution_id
               AND e.job_id = j.id
               AND e.tenant_id = j.tenant_id
               AND e.deleted = 0
             WHERE j.tenant_id = #{tenantId}
               AND j.deleted = 0
               AND j.id IN
               <foreach collection='jobIds' item='jobId' open='(' separator=',' close=')'>#{jobId}</foreach>
            </script>
            """)
    List<JobExecution> selectCurrentOperatorSnapshots(
            @Param("jobIds") List<Long> jobIds,
            @Param("tenantId") Long tenantId);

    @Delete("DELETE FROM rf_job_execution WHERE job_id = #{jobId} AND tenant_id = #{tenantId}")
    int hardDeleteByJob(@Param("jobId") Long jobId, @Param("tenantId") Long tenantId);

    @Select("""
            SELECT COUNT(*)
              FROM rf_job_execution
             WHERE job_id = #{jobId}
               AND tenant_id = #{tenantId}
               AND (status IS NULL OR status NOT IN
            """ + FlinkExecutionStatus.TERMINAL_SQL_VALUES + """
            )
            """)
    long countNonTerminalByJob(@Param("jobId") Long jobId, @Param("tenantId") Long tenantId);

    @Delete("""
            DELETE FROM rf_job_execution
             WHERE id = #{executionId}
               AND job_id = #{jobId}
               AND tenant_id = #{tenantId}
               AND status IN
            """ + FlinkExecutionStatus.TERMINAL_SQL_VALUES)
    int hardDeleteTerminalById(
            @Param("executionId") Long executionId,
            @Param("jobId") Long jobId,
            @Param("tenantId") Long tenantId);

    @Delete("""
            DELETE FROM rf_job_execution
             WHERE job_id = #{jobId}
               AND tenant_id = #{tenantId}
               AND deleted = 1
               AND status IN
            """ + FlinkExecutionStatus.TERMINAL_SQL_VALUES)
    int hardDeletePreviouslyHiddenTerminalByJob(@Param("jobId") Long jobId, @Param("tenantId") Long tenantId);

    @Select("""
            SELECT e.id, e.job_id, e.status, e.tenant_id, e.start_time
              FROM rf_job_execution e
              JOIN rf_job j ON j.current_execution_id = e.id
             WHERE e.deleted = 0
               AND j.deleted = 0
               AND e.status IN ('SUBMITTING', 'RUNNING')
               AND j.status IN ('SUBMITTING', 'RUNNING')
               AND e.submit_payload IS NOT NULL
               AND e.submit_payload::jsonb ->> 'jobType' IN ('SHELL', 'DB_SQL', 'STARROCKS_SQL')
            """)
    List<JobExecution> selectInterruptedLocalExecutions();

    @Select("""
            <script>
            SELECT
              id,
              job_id,
              version_id,
              version_name,
              flink_job_id,
              k8s_deployment_name,
              status,
              CASE
                WHEN submit_payload IS NOT NULL AND length(submit_payload) &gt; #{maxTextLength}
                THEN substring(submit_payload from 1 for #{maxTextLength}) || E'\\n... [truncated by RayFlow]'
                ELSE submit_payload
              END AS submit_payload,
              CASE
                WHEN error_log IS NOT NULL AND length(error_log) &gt; #{maxTextLength}
                THEN substring(error_log from 1 for #{maxTextLength}) || E'\\n... [truncated by RayFlow]'
                ELSE error_log
              END AS error_log,
              runtime_cluster_id,
              CASE
                WHEN operator_status_snapshot IS NOT NULL AND length(operator_status_snapshot) &gt; #{maxTextLength}
                THEN substring(operator_status_snapshot from 1 for #{maxTextLength}) || E'\\n... [truncated by RayFlow]'
                ELSE operator_status_snapshot
              END AS operator_status_snapshot,
              cleanup_status,
              cleanup_after,
              cleanup_attempts,
              cleanup_claimed_at,
              cleanup_completed_at,
              CASE
                WHEN cleanup_error IS NOT NULL AND length(cleanup_error) &gt; #{maxTextLength}
                THEN substring(cleanup_error from 1 for #{maxTextLength}) || E'\\n... [truncated by RayFlow]'
                ELSE cleanup_error
              END AS cleanup_error,
              start_time,
              end_time,
              duration,
              tenant_id,
              created_by,
              created_at,
              updated_at
            FROM rf_job_execution
            WHERE id = #{executionId}
              AND job_id = #{jobId}
              AND tenant_id = #{tenantId}
              AND deleted = 0
            LIMIT 1
            </script>
            """)
    JobExecution selectDetailByJob(
            @Param("jobId") Long jobId,
            @Param("executionId") Long executionId,
            @Param("tenantId") Long tenantId,
            @Param("maxTextLength") int maxTextLength);

    @Select("""
            SELECT
              id,
              status,
              cleanup_status,
              start_time,
              end_time
            FROM rf_job_execution
            WHERE id = #{executionId}
              AND deleted = 0
            LIMIT 1
            """)
    JobExecution selectSyncStateById(@Param("executionId") Long executionId);

    @Update("""
            UPDATE rf_job_execution
               SET status = 'RESTARTING',
                   flink_restart_observed_ms = GREATEST(
                       flink_restart_observed_ms, #{observedRestartTime,jdbcType=BIGINT}),
                   error_log = CASE
                       WHEN CAST(#{errorLog,jdbcType=VARCHAR} AS TEXT) <> ''
                       THEN CAST(#{errorLog,jdbcType=VARCHAR} AS TEXT)
                       ELSE error_log
                   END,
                   updated_at = CURRENT_TIMESTAMP
             WHERE id = #{executionId}
               AND deleted = 0
               AND status IN ('SUBMITTING', 'RUNNING')
            """)
    int markRestartingIfChanged(
            @Param("executionId") Long executionId,
            @Param("errorLog") String errorLog,
            @Param("observedRestartTime") Long observedRestartTime);

    @Update("""
            UPDATE rf_job_execution
               SET flink_restart_observed_ms = #{eventTime}
             WHERE id = #{executionId}
               AND deleted = 0
               AND status IN ('SUBMITTING', 'RUNNING', 'RESTARTING')
               AND flink_restart_observed_ms < #{eventTime}
            """)
    int claimFlinkRestart(@Param("executionId") Long executionId, @Param("eventTime") long eventTime);

    // The legacy OOM cursor now tracks observations from the same application Pod scan.
    @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
    @Select(value = """
            WITH previous AS (
                SELECT id, jobmanager_oom_observed_ms AS observed_ms
                  FROM rf_job_execution
                 WHERE id = #{executionId}
                   AND deleted = 0
                   AND status IN ('SUBMITTING', 'RUNNING', 'RESTARTING')
                   AND jobmanager_oom_observed_ms < #{eventTime}
                 FOR UPDATE
            )
            UPDATE rf_job_execution e
               SET jobmanager_oom_observed_ms = #{eventTime}
              FROM previous
             WHERE e.id = previous.id
            RETURNING previous.observed_ms
            """, affectData = true)
    Long claimKubernetesObservations(@Param("executionId") Long executionId, @Param("eventTime") long eventTime);

    @Update("""
            UPDATE rf_job_execution
               SET status = 'RUNNING',
                   updated_at = CURRENT_TIMESTAMP
             WHERE id = #{executionId}
               AND deleted = 0
               AND status = 'SUBMITTING'
            """)
    int markLocalRunningIfSubmitting(@Param("executionId") Long executionId);

    @Update("""
            UPDATE rf_job_execution
               SET status = #{status},
                   error_log = #{output},
                   end_time = CURRENT_TIMESTAMP,
                   duration = CASE
                       WHEN start_time IS NULL THEN NULL
                       ELSE (EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - start_time)) * 1000)::BIGINT
                   END,
                   updated_at = CURRENT_TIMESTAMP
             WHERE id = #{executionId}
               AND deleted = 0
               AND status IN ('SUBMITTING', 'RUNNING')
            """)
    int markLocalTerminalIfActive(
            @Param("executionId") Long executionId,
            @Param("status") String status,
            @Param("output") String output);

    @Update("""
            UPDATE rf_job_execution
               SET cleanup_status = 'CLEANING',
                   cleanup_attempts = cleanup_attempts + 1,
                   cleanup_claimed_at = CURRENT_TIMESTAMP,
                   updated_at = CURRENT_TIMESTAMP
             WHERE id = #{id}
               AND deleted = 0
               AND cleanup_after <= CURRENT_TIMESTAMP
               AND (
                    cleanup_status IN ('PENDING', 'FAILED')
                    OR (cleanup_status = 'CLEANING'
                        AND cleanup_claimed_at < CURRENT_TIMESTAMP - INTERVAL '5 minutes')
               )
            """)
    int claimCleanup(@Param("id") Long id);
}
